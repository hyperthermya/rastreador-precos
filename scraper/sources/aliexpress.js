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
  const regex =
    /"productId":"(\d+)"[\s\S]{0,200}?"displayTitle":"([^"]+)"[\s\S]{0,300}?"minPrice":([\d.]+)/g;
  const anuncios = [];
  const vistos = new Set();
  for (const m of html.matchAll(regex)) {
    const [, productId, titulo, precoStr] = m;
    if (vistos.has(productId)) continue;
    vistos.add(productId);
    const preco = Number(precoStr);
    if (!Number.isFinite(preco)) continue;
    anuncios.push({
      fonte: "aliexpress",
      loja: "AliExpress",
      titulo,
      preco,
      url: `https://pt.aliexpress.com/item/${productId}.html`,
    });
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

// Limite (em BRL) a partir do qual um importado deixa de valer e só o envio do Brasil entra.
// Regra: US$ 50 ou R$ 200, o que vier primeiro (o menor dos dois). Sem câmbio, vale só R$ 200.
// Campos opcionais no produto: aliexpressLocalAcimaUSD (padrão 50), aliexpressLocalAcimaBRL (padrão 200).
export function limiteEnvioBrasilBRL(produto, taxaUSD) {
  const limites = [produto.aliexpressLocalAcimaBRL ?? 200];
  if (taxaUSD != null) limites.push((produto.aliexpressLocalAcimaUSD ?? 50) * taxaUSD);
  return Math.min(...limites);
}

// Junta as duas buscas. Abaixo do limite entra tudo que a geral trouxe (importado ou não);
// acima do limite só o que é enviado do Brasil, que é tudo que a busca só-Brasil devolve.
// Sem repetir o mesmo anúncio (mesma URL). Função pura (testável).
export function combinarPorLimite(geral, soBrasil, limiteBRL) {
  const vistos = new Set();
  const saida = [];
  for (const o of [...geral.filter((x) => x.preco < limiteBRL), ...soBrasil]) {
    if (vistos.has(o.url)) continue;
    vistos.add(o.url);
    saida.push(o);
  }
  return saida;
}

async function lerBusca(page, url, timeoutMs) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
  // dá um tempo pro _dida_config_ terminar de montar (mesmo sendo SSR, alguns
  // campos são hidratados/ajustados por JS logo após o DOM inicial)
  await new Promise((r) => setTimeout(r, 1500));
  return parseAliExpress(await page.content());
}

export async function buscar(produto, { timeoutMs = 45000, freteGratis = false, limite = 5 } = {}) {
  const termo = produto.aliexpressBusca ?? produto.palavrasChave;
  const slug = paraSlug(termo);
  const base = `https://pt.aliexpress.com/w/wholesale-${slug}.html`;
  // filtro "Enviado de: Brasil" do próprio site
  const urlBrasil = `${base}?g=y&SearchText=${encodeURIComponent(termo).replace(/%20/g, "+")}&selectedSwitches=filterCode:shipfrom`;
  const urlGeral = `${base}${freteGratis ? "?g=y" : ""}`;
  const soBrasil = ehDoBrasil(produto);

  // câmbio só entra no limite de US$ (produtos de envio do Brasil não usam limite)
  let taxaUSD = null;
  if (!soBrasil) {
    try {
      taxaUSD = await taxaParaBRL("USD");
    } catch (e) {
      console.log(`  aliexpress: câmbio indisponível (${e.message}); limite só em R$ 200`);
    }
  }
  const limiteBRL = limiteEnvioBrasilBRL(produto, taxaUSD);

  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1366, height: 900 });
    await page.setExtraHTTPHeaders({ "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7" });
    // força região/moeda do Brasil (o IP do runner do GitHub é dos EUA e, sem isso, o filtro
    // "Enviado de: Brasil" não aparece nos resultados)
    await page.setCookie(
      { name: "aep_usuc_f", value: "site=bra&c_tp=BRL&region=BR&b_locale=pt_BR", domain: ".aliexpress.com", path: "/" },
      { name: "intl_locale", value: "pt_BR", domain: ".aliexpress.com", path: "/" }
    );
    // "aquece" a sessão visitando a home antes da busca — um fetch/navegação
    // direta pra URL de busca sem isso cai na página de bloqueio anti-bot
    // (confirmado comparando com HAR de navegação real: cookies como
    // `xman_us_f` só existem depois de passar pela home).
    await page.goto("https://pt.aliexpress.com/", { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await new Promise((r) => setTimeout(r, 1500));

    const filtrar = (lista) =>
      lista
        .filter((o) => tituloRelevante(o.titulo, produto))
        .filter((o) => o.preco >= (produto.precoMin ?? 0) && o.preco <= (produto.precoMax ?? Infinity));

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
        limiteBRL
      );
    }

    const relevantes = candidatos.sort((a, b) => a.preco - b.preco).slice(0, limite);
    return { ofertas: relevantes };
  } catch (e) {
    return { erro: e.message };
  } finally {
    await page.close().catch(() => {});
  }
}
