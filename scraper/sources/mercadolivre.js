import puppeteer from "puppeteer";
import {
  UA_GOOGLEBOT,
  UAS_DESKTOP,
  fetchComRetry,
  parsePrecoBR,
  normalizar,
  tituloRelevante,
  precoNaFaixa,
  decodificarEntidades,
} from "../lib.js";

// Alterna entre o UA do Googlebot (costuma passar direto, ML libera bots de
// busca) e UAs de navegador real nas tentativas seguintes — só Googlebot fixo
// se torna previsível sob volume alto de requisições e passa a ser bloqueado
// junto (2026-07-16: observado em sessão de teste intensa).
function uaPorTentativa(tentativa) {
  if (tentativa === 0) return UA_GOOGLEBOT;
  return UAS_DESKTOP[(tentativa - 1) % UAS_DESKTOP.length];
}

// Layout "Nordic" (2026-11): os anúncios vêm como JSON dentro de
// `_n.ctx.s["nr"].q("...")`, um card por `"polycard":{...}`, sem as classes
// `ui-search-layout__item` do layout antigo.
function parseNordic(html) {
  const marcador = '_n.ctx.s["nr"].q("';
  const anuncios = [];
  let pos = 0;
  for (;;) {
    const ini = html.indexOf(marcador, pos);
    if (ini < 0) break;
    let j = ini + marcador.length;
    while (html[j] !== '"' && j < html.length) j += html[j] === "\\" ? 2 : 1;
    pos = j;
    let texto;
    try {
      texto = JSON.parse(`"${html.slice(ini + marcador.length, j)}"`);
    } catch {
      continue;
    }
    for (const card of texto.split('"polycard":{').slice(1)) {
      // aceita um nível de objeto aninhado antes de "url" (um regex [^}]* parava no primeiro })
      // extrai o objeto "metadata" contando chaves (respeitando strings), sem limite de aninhamento
      const mi = card.indexOf('"metadata":{');
      const objMeta = mi >= 0 ? objetoEm(card, mi + '"metadata":'.length) : null;
      // só chaves do primeiro nível de metadata: "url" de dentro de picture/tracking não é o anúncio
      const url = objMeta ? valorDeNivelUm(objMeta, "url") : undefined;
      const anuncioId = objMeta ? valorDeNivelUm(objMeta, "id") : undefined;
      const tituloBruto = (card.match(/"type":"title","id":"title","title":\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1];
      const preco = Number((card.match(/"current_price":\{"value":([\d.]+)/) || [])[1]);
      const link = urlNordic(url);
      if (!link || !tituloBruto || !(preco > 0)) continue;
      let titulo = tituloBruto;
      try {
        titulo = JSON.parse(`"${tituloBruto}"`);
      } catch {}
      anuncios.push({
        fonte: "mercadolivre",
        loja: "Mercado Livre",
        titulo: decodificarEntidades(titulo),
        preco,
        url: link,
        // ID do anúncio (MLB...) do próprio card: identidade do vendedor, independe da URL
        // aceita MLB-123 e MLB123 (o mesmo formato que a URL usa); guarda sem hífen
        anuncioId: /^MLB-?U?\d+$/.test(anuncioId ?? "") ? anuncioId.replace("-", "") : undefined,
      });
    }
  }
  return anuncios;
}

// Quando o HTTP é barrado (verificação anti-robô, página sem cards), a página é lida por um Firefox
// controlado (Puppeteer/BiDi), que carrega a busca como um navegador comum.
// Só ativo com FIREFOX_PATH definido (caminho do executável do Firefox). Sem ele, o
// erro de bloqueio segue como antes. Um perfil novo e vazio é usado a cada página:
// sem cookies, sem login e sem trocar identidade para contornar a verificação.
export async function paginaNoFirefox(url) {
  let browser;
  try {
    browser = await puppeteer.launch({
      browser: "firefox",
      headless: true,
      executablePath: process.env.FIREFOX_PATH,
      args: ["--no-remote"],
      // idioma por preferência do navegador, em vez de setExtraHTTPHeaders (que intercepta a requisição no BiDi)
      extraPrefsFirefox: { "intl.accept_languages": "pt-BR,pt" },
      timeout: 90000,
    });
  } catch (e) {
    // o slot já foi contado em buscar(): tentativa que falha ao abrir também gasta cota,
    // senão um FIREFOX_PATH errado faria o ML rodar em todos os produtos sem teto
    throw e;
  }
  try {
    const page = await browser.newPage();
    // viewport desktop: o padrão do Puppeteer é 800x600, e o layout muda abaixo disso
    // guarda: se o viewport falhar, segue com o tamanho padrão em vez de perder a busca inteira
    await page.setViewport({ width: 1920, height: 1080 }).catch(() => {});
    await page.goto(url, { waitUntil: "load", timeout: 60000 });
    // espera: com cards, observa 15 s fixos e só então encerra. Sem cards, o timeout de 20 s e o fallback de 6 s.
    // Silêncio do DOM NÃO foi usado como critério: medido em servidor local (1 card em 1 s e 19 em 12 s),
    // encerrar por silêncio em 8 s capturava 1 de 20. Custo: 15 s por busca com cards.
    // O bloqueio não encerra a espera: uma página silenciosa antes da grade pareceria bloqueada.
    await page
      .waitForFunction(
        () => {
          // ??= : se o contexto mudar durante o carregamento (redirecionamento), o início é refeito, e não vira NaN
          window.__mlInicio ??= Date.now();
          const decorrido = Date.now() - window.__mlInicio;
          const n = document.querySelectorAll('li.ui-search-layout__item, [class*="polycard"]').length;
          return n > 0 && decorrido >= 15000;
        },
        { timeout: 20000, polling: 500 }
      )
      .catch(() => new Promise((r) => setTimeout(r, 6000)));
    return await page.content();
  } finally {
    await browser.close().catch(() => {});
  }
}

// Teto de acionamentos do Firefox por processo (uma rodada = um processo). Cada uso custa
// 40 a 90 s, então sem teto uma rodada com todas as buscas barradas passa de uma hora só no ML.
// Padrão 20; ajustável por FIREFOX_MAX_POR_RODADA. Quando o teto acaba, o erro original segue.
let usosFirefox = 0;
export function limiteFirefox() {
  const v = process.env.FIREFOX_MAX_POR_RODADA;
  if (v === undefined || v.trim() === "") return 100;
  const n = Number(v);
  if (Number.isNaN(n)) return 100;
  if (n < 0) return Infinity; // negativo = sem teto
  return Math.floor(n);
}
// Teste: zera o contador de acionamentos (uso só em testes)
export function resetarFirefox() {
  usosFirefox = 0;
}
export function reservarFirefox(limite = limiteFirefox()) {
  if (usosFirefox >= limite) return false;
  usosFirefox++;
  return true;
}
export function usosDoFirefox() {
  return usosFirefox;
}
// Decisão do fallback após falha do HTTP (função pura, testável). "original": relança o erro do HTTP
// (sem Firefox configurado ou teto 0); "teto": teto da rodada atingido; "firefox": pode usar o Firefox.
export function acaoFallbackFirefox({ firefoxConfigurado, teto, usos }) {
  if (!firefoxConfigurado || teto === 0) return "original";
  if (usos >= teto) return "teto";
  return "firefox";
}

// Objeto JSON que começa em texto[i] == "{", respeitando strings e escapes. null se não fechar.
function objetoEm(texto, i) {
  let prof = 0;
  let emStr = false;
  for (let k = i; k < texto.length; k++) {
    const c = texto[k];
    if (emStr) {
      if (c === "\\") k++;
      else if (c === '"') emStr = false;
    } else if (c === '"') emStr = true;
    else if (c === "{") prof++;
    else if (c === "}" && --prof === 0) return texto.slice(i, k + 1);
  }
  return null;
}

// Valor de uma chave do primeiro nível de um objeto JSON (ignora chaves de níveis mais fundos e strings).
// Valor de chave de nível 1 de um objeto JSON. Aceita string e valor não-string (número, true).
// null literal e valor vazio devolvem undefined. Chave com o mesmo texto dentro de um valor string não casa.
export function valorDeNivelUm(obj, chave) {
  const chaveQuotada = `"${chave}"`;
  let prof = 0;
  let emStr = false;
  for (let k = 0; k < obj.length; k++) {
    const c = obj[k];
    if (emStr) {
      if (c === "\\") k++;
      else if (c === '"') emStr = false;
      continue;
    }
    if (c === '"') {
      if (prof === 1 && obj.startsWith(chaveQuotada, k)) {
        // tolera espaço antes e depois dos dois-pontos; sem dois-pontos, não é esta chave
        let ini = k + chaveQuotada.length;
        while (ini < obj.length && /\s/.test(obj[ini])) ini++;
        if (obj[ini] !== ":") { emStr = true; continue; }
        ini++;
        while (ini < obj.length && /\s/.test(obj[ini])) ini++;
        if (obj[ini] === '"') {
          const fim = obj.indexOf('"', ini + 1);
          return fim < 0 ? undefined : obj.slice(ini + 1, fim);
        }
        // valor sem aspas: lê até o próximo separador
        const cru = obj.slice(ini).match(/^[^,}\]]*/)[0].trim();
        // null literal não é valor: sem isso, url "null" viraria string
        return cru === "" || cru === "null" ? undefined : cru;
      }
      emStr = true;
    } else if (c === "{") prof++;
    else if (c === "}") prof--;
  }
  return undefined;
}

// URL do card Nordic: com esquema, protocolo relativo, caminho absoluto ou sem esquema de host.
// Devolve null se não for uma URL de host (ex.: "javascript:..."), e o card é descartado.
function urlNordic(u) {
  if (!u) return null;
  if (/^https?:\/\//.test(u)) return u;
  if (u.startsWith("//")) return "https:" + u;
  if (u.startsWith("/")) return "https://www.mercadolivre.com.br" + u;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(u)) return "https://" + u;
  return null;
}

// Extrai anúncios da página de busca do Mercado Livre. Função pura (testável).
export function parseMercadoLivre(html) {
  // marcadores de bloqueio só valem quando não há nenhum anúncio: a string "suspicious-traffic"
  // pode aparecer dentro de um script de página boa, e antes disso bloqueava a busca inteira
  const nordic = parseNordic(html);
  if (nordic.length > 0) return { anuncios: nordic };
  const cards = html.split(/<li class="ui-search-layout__item/).slice(1);
  if (cards.length === 0) {
    if (html.includes("suspicious-traffic")) return { erro: "bloqueado (verificação anti-robô)" };
    if (html.includes("micro-landing") || html.includes("requires JavaScript")) {
      return { erro: "bloqueado (página exige JavaScript)" };
    }
    return { erro: "nenhum card de resultado na página" };
  }

  const anuncios = [];
  for (const card of cards) {
    const titulo = decodificarEntidades((card.match(/poly-component__title[^>]*>([^<]+)</) || [])[1]);
    const url = (card.match(/href="(https:\/\/(?:www\.|produto\.|click1\.)?mercadolivre\.com[^"]+)"/) || [])[1];
    if (!titulo || !url) continue;

    // um card pode ter preço antigo riscado ("--previous") e o preço atual; pegamos o atual
    let preco = null;
    for (const bloco of card.matchAll(
      /class="andes-money-amount([^"]*)"[\s\S]{0,400}?andes-money-amount__fraction[^>]*>([\d.]+)(?:[\s\S]{0,160}?andes-money-amount__cents[^>]*>(\d{1,2}))?/g
    )) {
      if (bloco[1].includes("previous") || bloco[1].includes("polylabel")) continue;
      preco = parsePrecoBR(`${bloco[2]},${bloco[3] ?? "00"}`);
      break;
    }
    if (preco == null) continue;
    anuncios.push({ fonte: "mercadolivre", loja: "Mercado Livre", titulo, preco, url: url.split("#")[0] });
  }
  // cards sem nenhum preço/link válido não é resultado vazio: é página ruim, e o fallback precisa rodar
  if (anuncios.length === 0) return { erro: "cards sem anúncios válidos na página" };
  return { anuncios };
}

// Além da busca padrão por palavras-chave, um produto pode informar
// `mercadoLivreUrls`: URLs de busca/categoria já filtradas (ex.: usados,
// faixa de preço, "com bateria removível") coladas direto da navegação manual.
// Todas são buscadas e os anúncios combinados antes do filtro de relevância.
export async function buscar(produto, { freteGratis = false, limite = 5 } = {}) {
  const slug = normalizar(produto.palavrasChave).replace(/[^a-z0-9 ]/g, "").trim().replace(/\s+/g, "-");
  const sufixoFrete = freteGratis ? "_CustoFrete_Gratis_NoIndex_True" : "";
  const urls = [`https://lista.mercadolivre.com.br/${slug}${sufixoFrete}`, ...(produto.mercadoLivreUrls ?? [])];

  const anuncios = [];
  const erros = [];
  for (const url of urls) {
    try {
      let html;
      let viaFirefox = false;
      try {
        html = await fetchComRetry(url.split("#")[0], {
          // com Firefox configurado, o HTTP não entrega cards (ver revisão 9): uma tentativa só
          // (teto 0 desliga o Firefox: então o HTTP volta a ter as 4 tentativas)
          tentativas: process.env.FIREFOX_PATH && limiteFirefox() > 0 ? 1 : 4,
          headers: (tentativa) => ({
            "User-Agent": uaPorTentativa(tentativa),
            Accept: "text/html,*/*",
            "Accept-Language": "pt-BR,pt;q=0.9",
          }),
          validar: (h) => parseMercadoLivre(h).erro ?? null,
        });
      } catch (e) {
        // HTTP barrado de qualquer forma (verificação, página sem cards, 403): tenta o Firefox,
        // respeitando o teto da rodada
        const limite = limiteFirefox();
        const acao = acaoFallbackFirefox({ firefoxConfigurado: !!process.env.FIREFOX_PATH, teto: limite, usos: usosDoFirefox() });
        // sem Firefox ou com teto 0: devolve o erro original, sem teto nem mensagem de teto
        if (acao === "original") throw e;
        // a mensagem REPETE a causa (desde 09f753d): um bloqueio real que chegou ao teto conta como strike
        // no disjuntor; o teto em si não é bloqueio, mas a causa precisa aparecer no log
        if (acao === "teto" || !reservarFirefox(limite)) {
          throw new Error(`teto de Firefox atingido (${usosDoFirefox()}/${limite}); busca não tentada (causa: ${e.message})`);
        }
        console.log(`ml firefox ${usosDoFirefox()}/${limite} ${produto.id ?? produto.nome}`);
        viaFirefox = true;
        try {
          html = await paginaNoFirefox(url.split("#")[0]);
        } catch (e2) {
          throw new Error(`${e.message}; firefox: ${e2.message}`, { cause: e2 });
        }
      }
      const r = parseMercadoLivre(html);
      // erro vindo do HTML do Firefox ganha prefixo: no log, bloqueio do Firefox não se confunde com o do HTTP
      if (r.erro) throw new Error(viaFirefox ? `firefox: ${r.erro}` : r.erro);
      anuncios.push(...r.anuncios);
    } catch (e) {
      erros.push(e);
    }
  }
  // só falha se NENHUMA das URLs deu resultado
  if (anuncios.length === 0 && erros.length > 0) throw erros[0];

  const relevantes = anuncios
    .filter((a) => tituloRelevante(a.titulo, produto) && precoNaFaixa(a.preco, produto))
    .sort((a, b) => a.preco - b.preco);
  // dedupe pela URL sem query string (o mesmo anúncio pode aparecer em buscas
  // diferentes com parâmetros de rastreio/pdp_filters distintos), ficam os 5 mais baratos
  const vistos = new Set();
  const ofertas = [];
  for (const a of relevantes) {
    const chave = a.url.split("?")[0];
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    ofertas.push(a);
    if (ofertas.length >= limite) break;
  }
  return { ofertas };
}
