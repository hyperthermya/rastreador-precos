// Coletor do AliExpress via navegador headless (Puppeteer + stealth).
//
// Diferente das outras fontes (fetch simples + regex), a busca do AliExpress
// tem proteção anti-bot ativa (fetch simples cai numa página de "punição") —
// por isso essa fonte roda separada (`aliexpress-run.mjs`, workflow diário),
// não a cada 3h junto com o restante em `index.js`.
//
// 2026-07-16: reescrito depois de analisar um HAR de navegação real. Duas
// correções importantes descobertas ali:
//   1. A URL de busca certa é `/w/wholesale-<slug-com-tracos>.html`, não
//      `/wholesale?SearchText=...` (a antiga sempre batia na página de
//      punição, então os "seletores desatualizados" nunca eram o problema
//      real — a URL é que estava errada).
//   2. Os resultados vêm embutidos como JSON no próprio HTML inicial, em
//      `window._dida_config_._init_data_` (campo `itemList.content[]`, cada
//      item com `productId`, `title.displayTitle`, `prices.salePrice.minPrice`).
//      Isso é muito mais estável que depender de classes CSS (`multi--...`)
//      que mudam a cada redesign do site.
import puppeteer from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import { normalizar, tituloRelevante } from "../lib.js";
import { taxaParaBRL } from "./currency.js";

puppeteer.use(StealthPlugin());

let browserPromise;
async function getBrowser() {
  // reaproveita o mesmo navegador entre produtos da mesma rodada (mais rápido, menos memória);
  // se ele caiu (o site às vezes derruba a conexão), abre outro em vez de falhar o resto da rodada
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    if (b?.connected) return b;
    browserPromise = undefined;
  }
  browserPromise = puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  return browserPromise;
}

export async function fecharBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    await b?.close().catch(() => {});
    browserPromise = undefined;
  }
}

// Extrai productId + título + preço mínimo do JSON embutido no HTML da busca.
// Função pura (testável) — não depende de seletor CSS, só da chave JSON.
export function parseAliExpress(html) {
  if (!html.includes("_dida_config_")) {
    return { erro: "página bloqueada (anti-bot) ou fora do padrão esperado" };
  }
  // cada anúncio vai do seu "productId" até o próximo: título e preço são procurados só dentro
  // desse trecho, para que um anúncio sem título nunca leve o título de outro (com a URL de um terceiro)
  const anuncios = [];
  const vistos = new Set();
  // aceita "productId":"123" e "productId":123 (a forma numérica não está observada; é defesa)
  const partes = html.split(/"productId":"?/).slice(1);
  if (partes.length === 0) return { erro: "layout não reconhecido: nenhum productId no JSON embutido" };
  let descartadosPorMoeda = 0;
  let descartadosSemMoeda = 0;
  let descartadosSemCampos = 0;
  for (let i = 0; i < partes.length; i++) {
    // só o último trecho precisa de teto (os demais já terminam no próximo productId);
    // o teto é generoso: o payload real de um anúncio é longo (imagem, selling points)
    // o último trecho carrega o resto da página: corta no fim do script, não por tamanho fixo
    const parte = i === partes.length - 1 && partes[i].includes("</script>")
      ? partes[i].slice(0, partes[i].indexOf("</script>"))
      : partes[i];
    const id = parte.match(/^(\d+)/)?.[1];
    if (!id || vistos.has(id)) continue;
    // string JSON: aceita aspas escapadas (título com polegada, ex.: 26\\") e desfaz o escape
    const tituloBruto = parte.match(/"displayTitle":"((?:[^"\\]|\\.)*)"/)?.[1];
    let titulo = tituloBruto;
    try {
      if (tituloBruto !== undefined) titulo = JSON.parse(`"${tituloBruto}"`);
    } catch {
      // escape inválido: fica o texto bruto, e o anúncio não é descartado por isso
    }
    const precoStr = parte.match(/"minPrice":([\d.]+)/)?.[1];
    if (!titulo || precoStr === undefined) {
      descartadosSemCampos++;
      continue;
    }
    // campo de moeda ausente é layout; moeda diferente de USD é o cookie de dólar que não valeu
    const moeda = parte.match(/"currencyCode":"([A-Z]{3})"/)?.[1];
    if (moeda === undefined) {
      descartadosSemMoeda++;
      continue;
    }
    if (moeda !== "USD") {
      descartadosPorMoeda++;
      continue;
    }
    const preco = Number(precoStr);
    if (!Number.isFinite(preco)) continue;
    vistos.add(id);
    anuncios.push({
      fonte: "aliexpress",
      loja: "AliExpress",
      titulo,
      preco,
      url: `https://www.aliexpress.com/item/${id}.html`,
    });
  }
  // sem nenhum anúncio: a causa dominante dá o rótulo; as duas contagens vão sempre na mensagem
  if (anuncios.length === 0 && descartadosPorMoeda + descartadosSemMoeda + descartadosSemCampos > 0) {
    const resumo = `sem título/preço: ${descartadosSemCampos}; sem currencyCode: ${descartadosSemMoeda}; outra moeda: ${descartadosPorMoeda}`;
    if (descartadosPorMoeda > 0 && descartadosPorMoeda >= descartadosSemMoeda + descartadosSemCampos) {
      const descartados = descartadosPorMoeda === 1 ? "anúncio descartado" : "anúncios descartados";
      return { erro: `moeda não USD: ${descartadosPorMoeda} ${descartados} (o cookie de dólar não valeu) [${resumo}]` };
    }
    return { erro: `layout com campos ausentes: ${resumo}` };
  }
  if (anuncios.length === 0) return { erro: "nenhum produto encontrado no JSON embutido da página" };
  return { anuncios };
}

// slug no formato que a URL /w/wholesale-<slug>.html espera: minúsculo,
// espaços e caracteres especiais viram hífen.
function paraSlug(termo) {
  return normalizar(termo)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// `produto.aliexpressBusca` (opcional) sobrescreve `palavrasChave` quando o termo em
// português não existe no catálogo do AliExpress (ex.: peças de e-bike em inglês/chinês).
// Modo de envio: true = só anúncios enviados do Brasil (grupo Bike por padrão);
// false = importados permitidos, mas acima de um limite de preço só entram anúncios enviados do Brasil.
export function ehDoBrasil(produto) {
  return produto.aliexpressDoBrasil ?? produto.grupo === "Bike";
}

// Limite em US$ a partir do qual um importado só vale se for enviado do Brasil.
// Padrão US$ 45 (campo aliexpressLocalAcimaUSD no produto). Sem câmbio: o preço já é em dólar.
export function limiteEnvioBrasilUSD(produto) {
  return produto.aliexpressLocalAcimaUSD ?? 45;
}

// Junta as duas buscas (preços em US$). Abaixo do limite entra tudo que a geral trouxe;
// acima do limite, só o que é enviado do Brasil. Sem repetir a mesma URL. Função pura (testável).
export function combinarPorLimite(geral, soBrasil, limiteUSD) {
  const vistos = new Set();
  const saida = [];
  for (const o of [...geral.filter((x) => x.preco < limiteUSD), ...soBrasil]) {
    // sem URL (undefined ou null) não há como saber se é o mesmo anúncio: não deduplica
    if (o.url != null) {
      if (vistos.has(o.url)) continue;
      vistos.add(o.url);
    }
    saida.push(o);
  }
  return saida;
}

// O painel trabalha em R$: converte o preço de US$ para R$ pelo câmbio do dia.
// Guarda o valor original em precoUSD. Função pura (testável).
export function paraBRL(ofertas, taxa) {
  return ofertas.map((o) => ({
    ...o,
    precoUSD: o.preco,
    preco: Math.round(o.preco * taxa * 100) / 100,
  }));
}

async function lerBusca(page, url, timeoutMs) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
  // dá um tempo pro _dida_config_ terminar de montar (mesmo sendo SSR, alguns
  // campos são hidratados/ajustados por JS logo após o DOM inicial)
  await new Promise((r) => setTimeout(r, 1500));
  return parseAliExpress(await page.content());
}

// Decide a taxa usada numa busca. Função pura (testável).
// resultado: { taxa } (obtida), { erro } (API falhou) ou { emCooldown: true } (falha recente, não tenta de novo).
// ultima: { valor, em } da última taxa válida, ou null. Devolve { valor, nova, falhou, aviso } ou { erro }.
export function decidirTaxa({ resultado, ultima, agora }) {
  const JANELA_USO_MS = 12 * 60 * 60 * 1000; // 12 h: variação de câmbio mexe na faixa de preço em R$
  if ("taxa" in resultado) {
    if (Number.isFinite(resultado.taxa) && resultado.taxa > 0) {
      return { valor: resultado.taxa, nova: { valor: resultado.taxa, em: agora }, falhou: false };
    }
    resultado = { erro: `taxa inválida (${resultado.taxa})` };
  }
  const motivo = resultado.emCooldown ? `falha recente (${resultado.motivo ?? "API de câmbio"})` : resultado.erro;
  if (ultima && agora - ultima.em <= JANELA_USO_MS) {
    const horas = Math.round((agora - ultima.em) / 3600000);
    return {
      valor: ultima.valor,
      nova: null,
      falhou: true,
      aviso: `câmbio indisponível (${motivo}); usando taxa de ${horas < 1 ? "menos de 1" : horas} h atrás`,
    };
  }
  return { erro: `câmbio indisponível (${motivo}); preço do AliExpress não convertido`, falhou: true };
}

// estado do câmbio entre buscas da mesma rodada
let ultimaTaxa = null;
let falhaCambioEm = 0;
let motivoFalhaCambio = null;
const COOLDOWN_CAMBIO_MS = 5 * 60 * 1000;

// transição do estado do câmbio depois de uma decisão. Função pura (testável).
// Sucesso zera a falha; falha real marca o instante e o motivo; cooldown não remarca.
// contrato: `ultima: null` = não altera a última taxa válida (quem chama só substitui se vier não-nulo)
export function proximoEstadoCambio({ d, emCooldown, falhaEm, motivo, agora }) {
  if (d.nova) return { ultima: d.nova, falhaEm: 0, motivo: null };
  if (d.falhou && !emCooldown) return { ultima: null, falhaEm: agora, motivo };
  return { ultima: null, falhaEm, motivo: motivo ?? null };
}

export function resetarCambio() {
  ultimaTaxa = null;
  falhaCambioEm = 0;
  motivoFalhaCambio = null;
}

export async function buscar(produto, { timeoutMs = 45000, freteGratis = false, limite = 5 } = {}) {
  // a saída é em R$: sem taxa (nem recente) a busca devolve erro
  const agora = Date.now();
  let resultado;
  if (falhaCambioEm && agora - falhaCambioEm < COOLDOWN_CAMBIO_MS) {
    resultado = { emCooldown: true, motivo: motivoFalhaCambio };
  } else {
    try {
      resultado = { taxa: await taxaParaBRL("USD") };
    } catch (e) {
      resultado = { erro: e.message };
    }
  }
  const d = decidirTaxa({ resultado, ultima: ultimaTaxa, agora });
  const estado = proximoEstadoCambio({
    d,
    emCooldown: !!resultado.emCooldown,
    falhaEm: falhaCambioEm,
    motivo: resultado.erro ?? ("taxa" in resultado ? `taxa inválida (${resultado.taxa})` : motivoFalhaCambio),
    agora,
  });
  if (estado.ultima) ultimaTaxa = estado.ultima;
  falhaCambioEm = estado.falhaEm;
  motivoFalhaCambio = estado.motivo;
  if (d.erro) return { erro: d.erro };
  if (d.aviso) console.log(`  aliexpress: ${d.aviso}`);
  const taxa = d.valor;
  const termo = produto.aliexpressBusca ?? produto.palavrasChave;
  const slug = paraSlug(termo);
  const base = `https://www.aliexpress.com/w/wholesale-${slug}.html`;
  // filtro "Enviado de: Brasil" do próprio site
  const urlBrasil = `${base}?g=y&SearchText=${encodeURIComponent(termo).replace(/%20/g, "+")}&selectedSwitches=filterCode:shipfrom`;
  const urlGeral = `${base}${freteGratis ? "?g=y" : ""}`;
  const soBrasil = ehDoBrasil(produto);
  const limiteUSD = limiteEnvioBrasilUSD(produto);

  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    // mesma guarda do ML: falha de viewport não derruba a busca do produto
    await page.setViewport({ width: 1366, height: 900 }).catch(() => {});
    await page.setExtraHTTPHeaders({ "Accept-Language": "en-US,en;q=0.9" });
    // região Brasil (filtro de envio), moeda dólar e idioma inglês
    await page.setCookie(
      { name: "aep_usuc_f", value: "site=glo&c_tp=USD&region=BR&b_locale=en_US", domain: ".aliexpress.com", path: "/" },
      { name: "intl_locale", value: "en_US", domain: ".aliexpress.com", path: "/" }
    );
    // "aquece" a sessão pela home antes da busca (sem isso a busca cai no bloqueio anti-bot)
    await page.goto("https://www.aliexpress.com/", { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await new Promise((r) => setTimeout(r, 1500));

    // limites de preço do produto são em R$: a comparação é feita convertendo o preço para R$
    const filtrar = (lista) =>
      lista
        .filter((o) => tituloRelevante(o.titulo, produto))
        .filter((o) => {
          const brl = o.preco * taxa;
          return brl >= (produto.precoMin ?? 0) && brl <= (produto.precoMax ?? Infinity);
        });

    const local = await lerBusca(page, urlBrasil, timeoutMs);
    let candidatos;
    if (soBrasil) {
      if (local.erro) return { erro: local.erro };
      candidatos = filtrar(local.anuncios);
    } else {
      const geral = await lerBusca(page, urlGeral, timeoutMs);
      // uma busca que falha não derruba a outra; só falham as duas juntas
      if (local.erro && geral.erro) return { erro: geral.erro };
      if (local.erro) console.log(`  aliexpress: busca só-Brasil falhou (${local.erro}); usando a geral`);
      if (geral.erro) console.log(`  aliexpress: busca geral falhou (${geral.erro}); usando a só-Brasil`);
      candidatos = combinarPorLimite(
        geral.erro ? [] : filtrar(geral.anuncios),
        local.erro ? [] : filtrar(local.anuncios),
        limiteUSD
      );
    }

    const relevantes = candidatos.sort((a, b) => a.preco - b.preco).slice(0, limite);
    return { ofertas: paraBRL(relevantes, taxa) };
  } catch (e) {
    return { erro: e.message };
  } finally {
    await page.close().catch(() => {});
  }
}
