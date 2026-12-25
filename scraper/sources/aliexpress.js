// Coletor do AliExpress pela API oficial de Afiliados (Open Platform). Sem HTML, sem navegador.
// Sem ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET ou ALIEXPRESS_TRACKING_ID a fonte fica pulada (não lança).
import { montarParams, assinar } from "../lib/aliexpress-sign.js";
import { tituloRelevante, precoNaFaixa } from "../lib.js";

const GATEWAY = "https://api-sg.aliexpress.com/sync";
const TIMEOUT_MS = 20_000;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function chamar(params, secret, fetchFn) {
  const sign = assinar(params, secret);
  const corpo = new URLSearchParams({ ...params, sign });
  return fetchFn(GATEWAY, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: corpo,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

export async function buscar(produto, { fetchFn = fetch, env = process.env, agora = Date.now } = {}) {
  const appKey = env.ALIEXPRESS_APP_KEY;
  const secret = env.ALIEXPRESS_APP_SECRET;
  const trackingId = env.ALIEXPRESS_TRACKING_ID;
  if (!appKey || !secret || !trackingId) return { ofertas: [], pulada: true, motivo: "sem credencial" };

  // cada chamada assina com timestamp atual
  const montar = () =>
    montarParams({
      appKey,
      trackingId,
      keywords: produto.palavrasChave,
      pageSize: 10,
      pageNo: 1,
      timestamp: agora(),
    });

  let r = await chamar(montar(), secret, fetchFn);
  if (r.status === 429) {
    await esperar(2000);
    r = await chamar(montar(), secret, fetchFn);
  }
  if (r.status === 401) throw new Error("aliexpress credencial recusada (401)");
  if (r.status === 403) throw new Error("aliexpress bloqueado (403)");
  if (!r.ok) throw new Error(`aliexpress HTTP ${r.status}`);

  const json = await r.json();
  const itens =
    json?.aliexpress_affiliate_product_query_response?.resp_result?.result?.products?.product ?? [];

  let moedaInvalida = 0;
  const ofertas = [];
  for (const item of itens) {
    if (item.target_sale_price_currency !== "BRL") {
      moedaInvalida++;
      continue;
    }
    const preco = Number(item.target_sale_price);
    if (!Number.isFinite(preco) || preco <= 0) continue;
    if (!tituloRelevante(item.product_title, produto) || !precoNaFaixa(preco, produto)) continue;
    ofertas.push({
      fonte: "aliexpress",
      loja: "AliExpress",
      titulo: item.product_title,
      preco,
      url: item.product_detail_url,
      id: item.product_id,
      promocao: item.promotion_link ?? null,
      avaliacao: item.evaluate_rate ?? null,
    });
  }
  if (moedaInvalida) console.error(`  aliexpress: ${moedaInvalida} oferta(s) descartada(s) por moeda diferente de BRL`);
  return { ofertas };
}
