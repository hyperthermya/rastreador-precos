// Coletor do Mercado Livre pela API oficial (OAuth client_credentials).
// Endpoint JSON documentado; sem HTML, sem navegador.
// Sem ML_CLIENT_ID/ML_CLIENT_SECRET a fonte fica pulada (não lança).
import { obterToken, limparCacheToken } from "../lib/ml-token.js";
import { tituloRelevante, precoNaFaixa } from "../lib.js";

const BASE = "https://api.mercadolibre.com";
const TIMEOUT_MS = 20_000;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function urlBusca(termo) {
  return `${BASE}/sites/MLB/search?q=${encodeURIComponent(termo)}&limit=50&condition=new`;
}

async function buscarApi(termo, token, fetchFn) {
  return fetchFn(urlBusca(termo), {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

export async function buscar(produto, { fetchFn = fetch, env = process.env } = {}) {
  const clientId = env.ML_CLIENT_ID;
  const clientSecret = env.ML_CLIENT_SECRET;
  if (!clientId || !clientSecret) return { ofertas: [], pulada: true, motivo: "sem credencial" };

  const credenciais = { clientId, clientSecret, fetchFn };
  const termo = produto.palavrasChave;

  let r = await buscarApi(termo, await obterToken(credenciais), fetchFn);
  if (r.status === 401) {
    // token expirou ou foi recusado: descarta e renova uma vez
    limparCacheToken();
    r = await buscarApi(termo, await obterToken(credenciais), fetchFn);
  }
  if (r.status === 429) {
    await esperar(3000);
    r = await buscarApi(termo, await obterToken(credenciais), fetchFn);
  }
  if (r.status === 401) throw new Error("mercadolivre credencial recusada (401)");
  if (r.status === 403) throw new Error("mercadolivre bloqueado (403)");
  if (!r.ok) throw new Error(`mercadolivre HTTP ${r.status}`);

  const json = await r.json();
  const vistos = new Set();
  const ofertas = [];
  for (const item of json.results ?? []) {
    if (!item.id || vistos.has(item.id)) continue;
    vistos.add(item.id);
    const preco = Number(item.price);
    if (!Number.isFinite(preco) || preco <= 0) continue;
    if (!tituloRelevante(item.title, produto) || !precoNaFaixa(preco, produto)) continue;
    ofertas.push({
      fonte: "mercadolivre",
      loja: "Mercado Livre",
      titulo: item.title,
      preco,
      url: item.permalink,
      id: item.id,
      vendedor: item.seller?.id ?? null,
      freteGratis: item.shipping?.free_shipping === true,
      estoque: item.available_quantity ?? null,
    });
  }
  return { ofertas };
}
