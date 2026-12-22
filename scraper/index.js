// Orquestrador: roda as fontes para cada produto, grava os JSONs do
// dashboard e dispara os alertas. Falha de uma fonte não derruba a rodada.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as amazon from "./sources/amazon.js";
import * as mercadolivre from "./sources/mercadolivre.js";
import * as zoom from "./sources/zoom.js";
import * as buscape from "./sources/buscape.js";
import * as pelando from "./sources/pelando.js";
import * as promobit from "./sources/promobit.js";
import { precoNaFaixa, tituloRelevante } from "./lib.js";
import { realpathSync } from "node:fs";
import { processarAlertas } from "./alert.js";
import { buscarCupons, alertarCuponsNovos } from "./cupons.js";

const aqui = fileURLToPath(import.meta.url);
const raiz = path.resolve(path.dirname(aqui), "..");
const dataDir = path.join(raiz, "docs", "data");

// Tolerância antes de uma fonte ser marcada como "dado velho" no dashboard. As coletas
// (nuvem + PC) rodam a cada 3h e se intercalam, então 6h cobre uma falha pontual sem
// rebaixar o dado de quem coletou por último.
const STALE_MS = 6 * 60 * 60 * 1000;

// amazon/ml/zoom/buscape entregam preço de loja (entram na melhor oferta);
// pelando/promobit entregam promoções/cupons relacionados.
const FONTES = { amazon, mercadolivre, zoom, buscape, pelando, promobit };

function lerJson(arquivo, padrao) {
  try {
    return JSON.parse(fs.readFileSync(arquivo, "utf8"));
  } catch {
    return padrao;
  }
}

// Disjuntor: se uma fonte é bloqueada (anti-robô/403) várias vezes seguidas, para de
// tentar nela no resto da rodada. Sem isso, cada produto gasta todas as tentativas e
// timeouts numa fonte que o IP do runner não consegue acessar (rodada passa de 90 min).
const LIMITE_BLOQUEIOS = 3;
const bloqueiosSeguidos = {};
// textos reais de bloqueio e de página ruim em ML e AliExpress ("bloqueada", "sem anúncios válidos")
export const ehBloqueio = (msg) =>
  /bloquead[oa]|HTTP 403|captcha|sem anúncios válidos|layout (não reconhecido|com campos ausentes)|moeda não USD/i.test(msg);

async function buscarComDisjuntor(nome, mod, produto) {
  if ((bloqueiosSeguidos[nome] ?? 0) >= LIMITE_BLOQUEIOS) {
    return { pulada: true };
  }
  try {
    const r = await mod.buscar(produto);
    if (r?.erro && ehBloqueio(r.erro)) bloqueiosSeguidos[nome] = (bloqueiosSeguidos[nome] ?? 0) + 1;
    else bloqueiosSeguidos[nome] = 0;
    return r;
  } catch (e) {
    if (ehBloqueio(e?.message ?? "")) bloqueiosSeguidos[nome] = (bloqueiosSeguidos[nome] ?? 0) + 1;
    else bloqueiosSeguidos[nome] = 0;
    throw e;
  }
}

// Reaproveita as ofertas/promoções já coletadas de uma fonte que não rodou nesta rodada,
// para que ela não suma do painel enquanto o disjuntor estiver aberto. O selo
// "desatualizado" segue a mesma tolerância (STALE_MS) usada no resto do coletor.
function reaproveitarAnteriores(nome, resultado, anterior, produto, agora) {
  const ultimoOkEm = anterior?.fontes?.[nome]?.ultimoOkEm ?? null;
  const idadeMs = ultimoOkEm ? Date.parse(agora) - Date.parse(ultimoOkEm) : Infinity;
  const fresco = idadeMs < STALE_MS;
  // AliExpress não entra aqui: a falha é tratada no runner (aliexpress-run.mjs), que mantém as ofertas antigas marcadas como desatualizadas
  const reaproveitar = nome !== "aliexpress";
  const ofertas = (anterior?.ofertas ?? []).filter(
    (o) => reaproveitar && o.fonte === nome && tituloRelevante(o.titulo, produto) && precoNaFaixa(o.preco, produto)
  );
  const promocoes = (anterior?.promocoes ?? []).filter((o) => reaproveitar && o.fonte === nome);
  resultado.ofertas.push(...ofertas.map((o) => ({ ...o, desatualizado: !fresco })));
  resultado.promocoes.push(...promocoes.map((o) => ({ ...o, desatualizado: !fresco })));
  return { ultimoOkEm, fresco };
}

// Mesma oferta = mesmo anúncio do mesmo vendedor. No Mercado Livre todas as ofertas têm
// loja "Mercado Livre", então o vendedor/anúncio é o ID MLB na URL. Nas demais fontes, a loja
// é o vendedor (merchantName/storeName), e a chave usa loja + título + preço.
export function chaveOferta(o) {
  // MLB só conta para a fonte mercadolivre: em outras URLs, um "MLB" na query não é o anúncio
  // o anuncioId também só vale para o Mercado Livre (guarda na fonte, não só na URL)
  const mlb = o.fonte === "mercadolivre" ? (o.anuncioId ?? (String(o.url ?? "").match(/MLB-?U?\d+/i) || [])[0]) : undefined;
  const alvo = mlb
    ? `anuncio:${mlb.toUpperCase().replace("-", "")}`
    : `loja:${String(o.loja ?? o.fonte).trim().toLowerCase()}|titulo:${String(o.titulo).trim().toLowerCase()}`;
  // o anúncio do ML é identificado pelo MLB: o preço muda entre capturas e não identifica o anúncio
  if (mlb) return alvo;
  return `${alvo}|preco:${String(o.preco ?? "").trim()}`;
}

async function coletarProduto(produto, anterior, agora, fontes = FONTES) {
  // config embutida para o dashboard (products.json da raiz não é servido pelo Pages)
  const resultado = {
    config: {
      nome: produto.nome,
      precoAlvo: produto.precoAlvo,
      precoMin: produto.precoMin,
      precoMax: produto.precoMax,
      palavrasChave: produto.palavrasChave,
      grupo: produto.grupo,
      subgrupo: produto.subgrupo,
    },
    ofertas: [],
    promocoes: [],
    fontes: {},
  };

  const execucoes = await Promise.allSettled(
    Object.entries(fontes).map(async ([nome, mod]) => [nome, await buscarComDisjuntor(nome, mod, produto)])
  );

  for (let i = 0; i < execucoes.length; i++) {
    const nome = Object.keys(fontes)[i];
    const exec = execucoes[i];
    if (exec.status === "fulfilled") {
      const [, r] = exec.value;
      if (r.pulada) {
        // fonte bloqueada nesta rodada: mantém as ofertas antigas (o selo de dado velho
        // vem de STALE_MS, não é forçado aqui) e segue para a próxima fonte
        const { ultimoOkEm } = reaproveitarAnteriores(nome, resultado, anterior, produto, agora);
        resultado.fontes[nome] = { ok: true, pulada: true, em: agora, ...(ultimoOkEm ? { ultimoOkEm } : {}) };
        continue;
      }
      const novas = (r.ofertas ?? []).map((o) => ({ ...o, coletadoEm: agora }));
      const promos = (r.promocoes ?? []).map((o) => ({ ...o, coletadoEm: agora }));
      resultado.ofertas.push(...novas);
      resultado.promocoes.push(...promos);
      resultado.fontes[nome] = { ok: true, em: agora, ultimoOkEm: agora };
    } else {
      const erro = exec.reason?.message ?? String(exec.reason);
      // Merge por fonte: uma falha NÃO rebaixa um dado recente coletado por outra
      // rodada (ex.: nuvem falha ML/Zoom, mas o PC os pegou há pouco). Mantém o
      // último sucesso, preservando seu horário, e só marca "velho" após STALE_MS.
      // reaproveita só o que ainda passa nos filtros ATUAIS do produto (helper único, igual ao da fonte pulada)
      const { ultimoOkEm, fresco } = reaproveitarAnteriores(nome, resultado, anterior, produto, agora);
      resultado.fontes[nome] = { ok: fresco, erro, em: agora, ultimoOkEm };
      console.error(`  [${produto.id}] fonte ${nome} falhou: ${erro}${fresco ? " (usando dado recente de outra coleta)" : ""}`);
    }
  }

  // Zoom e Buscapé (mesmo grupo) frequentemente repetem a mesma oferta loja+preço;
  // remove duplicatas; entre cópias da mesma oferta, mantém a fresca (ver chaveOferta)
  // Ao duplicar, prevalece o dado fresco: uma cópia velha (fonte pulada) não pode
  // ocupar o lugar da fresca de outra fonte com a mesma oferta.
  // String(preco): 1234.5 e "1234.5" geram a mesma chave; Number() daria NaN para "1.299,90"
  // Mesma oferta = mesmo anúncio do mesmo vendedor. No Mercado Livre todas as ofertas têm
  // loja "Mercado Livre", então o vendedor/anúncio é o ID MLB na URL. Nas demais fontes, a loja
  // é o vendedor (merchantName/storeName), e a chave usa loja + título + preço.
  const porChave = new Map();
  for (const o of resultado.ofertas) {
    const k = chaveOferta(o);
    const atual = porChave.get(k);
    if (!atual || (atual.desatualizado && !o.desatualizado)) porChave.set(k, o);
  }
  resultado.ofertas = [...porChave.values()];

  // melhor oferta: lojas diretas + promoções do Promobit com preço estruturado,
  // sempre dentro da faixa de preço plausível; prefere dado fresco, mas cai para o
  // último conhecido (marcado como desatualizado) se todas as fontes de preço falharem
  const candidatas = [
    ...resultado.ofertas,
    ...resultado.promocoes.filter((p) => p.fonte === "promobit" && p.preco != null),
  ].filter((o) => precoNaFaixa(o.preco, produto));
  const frescas = candidatas.filter((o) => !o.desatualizado);
  resultado.melhorOferta = (frescas.length ? frescas : candidatas).sort((a, b) => a.preco - b.preco)[0] ?? null;
  return resultado;
}

async function main() {
  const agora = new Date().toISOString();
  const { products, lojasCupons = [] } = JSON.parse(fs.readFileSync(path.join(raiz, "products.json"), "utf8"));
  const latestAnterior = lerJson(path.join(dataDir, "latest.json"), { produtos: {} });
  const history = lerJson(path.join(dataDir, "history.json"), {});
  const state = lerJson(path.join(dataDir, "state.json"), {});

  const latest = { geradoEm: agora, produtos: {} };
  for (const produto of products) {
    console.log(`Coletando: ${produto.nome} (início ${new Date().toISOString()})`);
    const t0 = Date.now();
    latest.produtos[produto.id] = await coletarProduto(produto, latestAnterior.produtos?.[produto.id], agora);
    console.log(`  tempo do produto: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    const melhor = latest.produtos[produto.id].melhorOferta;
    console.log(melhor ? `  melhor: R$ ${melhor.preco} (${melhor.fonte})` : "  nenhuma oferta válida nesta rodada");

    // histórico só recebe preço fresco — e só quando muda, para não inflar com pontos
    // repetidos a cada rodada (várias coletas/dia republicam o mesmo melhor preço)
    if (melhor && !melhor.desatualizado) {
      const serie = (history[produto.id] ??= []);
      if (serie.length === 0 || serie[serie.length - 1].preco !== melhor.preco) {
        serie.push({ em: agora, preco: melhor.preco, fonte: melhor.fonte });
        if (serie.length > 2000) history[produto.id] = serie.slice(-2000);
      }
    }
  }

  // cupons gerais de loja (campanhas tipo "MEIOCAMPO"), independentes de produto
  let cupons = { geradoEm: agora, lojas: [] };
  if (lojasCupons.length) {
    console.log(`Buscando cupons de ${lojasCupons.length} loja(s)...`);
    const lojas = await buscarCupons(lojasCupons, agora);
    cupons = { geradoEm: agora, lojas };
    const total = lojas.reduce((n, l) => n + l.cupons.length, 0);
    console.log(`  ${total} cupons ativos (${lojas.filter((l) => !l.ok).map((l) => l.loja + " falhou").join(", ") || "todas as lojas ok"})`);
  }

  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, "latest.json"), JSON.stringify(latest, null, 1));
  fs.writeFileSync(path.join(dataDir, "history.json"), JSON.stringify(history, null, 1));
  // preserva cupons da rodada anterior se esta não trouxe nenhum (ex.: site fora do ar)
  const cuponsAnterior = lerJson(path.join(dataDir, "cupons.json"), null);
  if (cupons.lojas.some((l) => l.cupons.length) || !cuponsAnterior) {
    fs.writeFileSync(path.join(dataDir, "cupons.json"), JSON.stringify(cupons, null, 1));
  }
  // a coleta completa também alerta cupons novos, compartilhando o estado com o vigia leve
  if (cupons.lojas.length) {
    const cuponsState = lerJson(path.join(dataDir, "cupons-state.json"), { codigos: {} });
    const { novoState: cs, novos } = await alertarCuponsNovos(cupons.lojas, cuponsState, agora);
    fs.writeFileSync(path.join(dataDir, "cupons-state.json"), JSON.stringify(cs, null, 1));
    if (novos.length) console.log(`  ${novos.length} cupom(ns) novo(s) alertável(is)`);
  }

  const novoState = await processarAlertas(products, latest, state);
  fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify(novoState, null, 1));
  console.log("Rodada concluída.");
}

const invocadoDiretamente = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(path.resolve(process.argv[1])) === realpathSync(aqui);
  } catch {
    return false;
  }
})();
if (invocadoDiretamente) {
  main().catch((e) => {
    console.error("Falha fatal na rodada:", e);
    process.exit(1);
  });
}

export { buscarComDisjuntor, coletarProduto, main, LIMITE_BLOQUEIOS, STALE_MS };
