// Utilidades compartilhadas pelas fontes.
import { readFileSync } from "node:fs";
// Palavras que eliminam o anúncio em QUALQUER produto: `termosProibidosGlobais` no products.json
// (minúsculo, sem acento; basta aparecer no título). As de um item só ficam em `termosProibidos` dele.
let TERMOS_PROIBIDOS_GLOBAIS = [];
try {
  TERMOS_PROIBIDOS_GLOBAIS = JSON.parse(readFileSync(new URL("../products.json", import.meta.url), "utf8")).termosProibidosGlobais ?? [];
} catch {}

export const UAS_DESKTOP = [
  "Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
];

export const UA_GOOGLEBOT =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/137.0.0.0 Safari/537.36";

// Plataforma (client hint) derivada do próprio UA, para não misturar Firefox com
// "Windows" ou marcas de Chrome. Só Chrome/Edge enviam sec-ch-ua*; Firefox não envia.
function plataformaDoUA(ua) {
  if (/Windows/.test(ua)) return '"Windows"';
  if (/Macintosh/.test(ua)) return '"macOS"';
  if (/Android/.test(ua)) return '"Android"';
  if (/CrOS/.test(ua)) return '"Chrome OS"';
  if (/Linux/.test(ua)) return '"Linux"';
  return null;
}

// sec-ch-ua de Chrome 159 REAL, capturado com google-chrome headless em servidor local
// (ordem: Google Chrome, Not/A)Brand, Chromium). A marca GREASE e a ordem mudam por major, então
// só as majors listadas aqui recebem hints. Outras versões não recebem nenhum (valor errado é
// pior que ausência). Assumido: a mesma major tem a mesma trinca em Windows/macOS/Linux.
const GREASE_POR_MAJOR = {
  159: '"Google Chrome";v="159", "Not/A)Brand";v="8", "Chromium";v="159"',
};

export function headersNavegador(ua) {
  const h = {
    "User-Agent": ua,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
    "sec-fetch-dest": "document",
    "sec-fetch-mode": "navigate",
    "sec-fetch-site": "none",
    "upgrade-insecure-requests": "1",
  };
  // Chrome envia os três client hints juntos, coerentes com a versão do UA. Googlebot não envia.
  const chrome = ua.match(/Chrome\/(\d+)\./);
  const plataforma = plataformaDoUA(ua);
  if (chrome && GREASE_POR_MAJOR[chrome[1]] && plataforma && !/Googlebot/.test(ua)) {
    const versao = chrome[1];
    const marca = /Edg(?:A)?\//.test(ua) ? "Microsoft Edge" : null;
    // Edge não foi capturado: sem marca verificada, não envia hints para Edge
    if (!marca) {
      h["sec-ch-ua"] = GREASE_POR_MAJOR[versao];
      h["sec-ch-ua-mobile"] = /Mobile/.test(ua) ? "?1" : "?0";
      h["sec-ch-ua-platform"] = plataforma;
    }
  }
  return h;
}

// Busca uma URL com tentativas e backoff. Lança erro se todas falharem.
// `headers` pode ser um objeto fixo ou uma função (tentativa) => headers, útil para
// rotacionar user-agent a cada tentativa contra bloqueios intermitentes (Amazon).
export async function fetchComRetry(url, { headers, tentativas = 3, timeoutMs = 25000, validar } = {}) {
  let ultimoErro;
  for (let i = 0; i < tentativas; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 4000 * i + Math.floor(Math.random() * 4000)));
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      const h = typeof headers === "function" ? headers(i) : headers;
      const resp = await fetch(url, { headers: h, redirect: "follow", signal: ctl.signal });
      clearTimeout(t);
      const html = await resp.text();
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      if (validar) {
        const problema = validar(html);
        if (problema) throw new Error(problema);
      }
      return html;
    } catch (e) {
      ultimoErro = e;
    }
  }
  throw ultimoErro;
}

// "1.999,90" -> 1999.9 | "1.999" -> 1999
export function parsePrecoBR(texto) {
  if (texto == null) return null;
  const limpo = String(texto).replace(/[^\d.,]/g, "");
  if (!limpo) return null;
  const n = Number(limpo.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

// minúsculas + sem acentos, para comparação de palavras-chave
export function normalizar(s) {
  return (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

// título contém todos os termos obrigatórios do produto?
// cada termo pode ser uma string (precisa aparecer) ou um array de alternativas
// (basta uma delas aparecer) — ex.: [["bicicleta", "bike"], "48v"] exige
// ("bicicleta" OU "bike") E "48v".
export function tituloRelevante(titulo, produto) {
  const t = normalizar(titulo);
  const obrigOk = (produto.termosObrigatorios ?? []).every((termo) =>
    Array.isArray(termo) ? termo.some((alt) => t.includes(normalizar(alt))) : t.includes(normalizar(termo))
  );
  const proibOk = ![...TERMOS_PROIBIDOS_GLOBAIS, ...(produto.termosProibidos ?? [])].some((termo) => t.includes(normalizar(termo)));
  return obrigOk && proibOk;
}

// preço dentro da faixa plausível do produto?
export function precoNaFaixa(preco, produto) {
  if (preco == null) return false;
  const min = produto.precoMin ?? 0;
  const max = produto.precoMax ?? Infinity;
  return preco >= min && preco <= max;
}

export function decodificarEntidades(s) {
  return (s ?? "")
    // entidades numéricas (&#225; -> á, &#x27; -> ') — comum em descrições de cupom
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&") // por último: não recriar entidades decodificadas acima
    .replace(/\s+/g, " ")
    .trim();
}
