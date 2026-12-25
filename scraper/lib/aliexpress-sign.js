// Assinatura da API de Afiliados do AliExpress (Open Platform). Função pura: sem I/O.
// Regra usada: params sem `sign`, ordenados por chave ASCII asc, concatenados chave+valor,
// prefixados com "/sync", HMAC-SHA256 com o app_secret, hex MAIÚSCULO.
// ATENÇÃO: o prefixo "/sync" e o esquema não foram confirmados contra a documentação oficial.
import crypto from "node:crypto";

export const METODO = "aliexpress.affiliate.product.query";
export const PARAMS_FIXOS = {
  sign_method: "sha256",
  format: "json",
  v: "2.0",
  target_currency: "BRL",
  ship_to_country: "BR",
};

export function montarParams({ appKey, trackingId, keywords, pageSize = 10, pageNo = 1, timestamp }) {
  return {
    method: METODO,
    app_key: appKey,
    timestamp: String(timestamp),
    ...PARAMS_FIXOS,
    tracking_id: trackingId,
    keywords,
    page_size: String(pageSize),
    page_no: String(pageNo),
  };
}

// Payload assinado: chaves ASCII asc (sort sem comparador, NÃO trocar por localeCompare),
// valores null/undefined excluídos, valores crus (sem encodeURI). Não confundir com o body enviado.
export function montarPayload(params) {
  return "/sync" + Object.keys(params)
    .filter((k) => k !== "sign" && params[k] !== undefined && params[k] !== null)
    .sort()
    .map((k) => k + String(params[k]))
    .join("");
}

export function assinar(params, secret) {
  return crypto.createHmac("sha256", secret).update(montarPayload(params), "utf8").digest("hex").toUpperCase();
}
