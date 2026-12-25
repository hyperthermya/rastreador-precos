// Coletor do AliExpress pela API oficial de Afiliados (Open Platform). Sem HTML, sem navegador.
// Sem ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET ou ALIEXPRESS_TRACKING_ID a fonte fica pulada (não lança).
import { montarParams, assinar } from "../lib/aliexpress-sign.js";
import { tituloRelevante, precoNaFaixa } from "../lib.js";

const GATEWAY = "https://api-sg.aliexpress.com/sync";
const TIMEOUT_MS = 20_000;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Credencial/assinatura recusada aborta a fonte inteira na rodada (não adianta repetir).
// Estado de módulo: vale para o processo, que é uma rodada. resetarRodada() existe para testes.
const CODIGOS_CREDENCIAL = /IncompleteSignature|InvalidSignature|Signature|app_key/i;
let credencialRecusada = null;

export function resetarRodada() {
  credencialRecusada = null;
}

function abortarCredencial(status, corpo) {
  credencialRecusada = `aliexpress credencial recusada (${status ?? "API"}), fonte parada nesta rodada: ${String(corpo).slice(0, 120)}`;
  throw new Error(credencialRecusada);
}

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
  if (credencialRecusada) throw new Error(credencialRecusada); // não chama a API de novo nesta rodada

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
  if (!r.ok) {
    const corpo = await r.text().catch(() => "");
    if (r.status === 401 || CODIGOS_CREDENCIAL.test(corpo)) abortarCredencial(r.status, corpo);
    if (r.status === 403) throw new Error("aliexpress bloqueado (403)");
    if (r.status >= 400 && r.status < 500) throw new Error(`aliexpress bloqueado (${r.status})`);
    throw new Error(`aliexpress HTTP ${r.status}`);
  }

  const json = await r.json();
  // a API pode devolver erro com HTTP 200
  if (json?.error_response) {
    const erro = json.error_response;
    if (CODIGOS_CREDENCIAL.test(JSON.stringify(erro))) abortarCredencial("API", JSON.stringify(erro));
    throw new Error(`aliexpress erro da API: ${erro.code ?? "sem código"}`);
  }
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
