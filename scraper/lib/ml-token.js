// Token OAuth (client_credentials) do Mercado Livre, guardado só em memória.
// O token expira em expires_in segundos; renovamos 60 s antes. Nunca logamos o secret.
const URL_TOKEN = "https://api.mercadolibre.com/oauth/token";
const MARGEM_MS = 60_000;
const TIMEOUT_MS = 20_000;

let cache = null; // { token, expiraEm }

export function limparCacheToken() {
  cache = null;
}

export async function obterToken({ clientId, clientSecret, fetchFn = fetch, agora = Date.now }) {
  if (cache && agora() < cache.expiraEm) return cache.token;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  });
  const r = await fetchFn(URL_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // falha no token é credencial recusada (400/401/403): não conta no disjuntor
  if ([400, 401, 403].includes(r.status)) throw new Error(`mercadolivre credencial recusada (${r.status})`);
  if (!r.ok) throw new Error(`mercadolivre token HTTP ${r.status}`);
  const json = await r.json();
  if (!json.access_token) throw new Error("mercadolivre token sem access_token");
  cache = {
    token: json.access_token,
    expiraEm: agora() + (json.expires_in ?? 0) * 1000 - MARGEM_MS,
  };
  return cache.token;
}
