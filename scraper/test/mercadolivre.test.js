// Testes do coletor do Mercado Livre contra API mockada: sem rede.
import test from "node:test";
import assert from "node:assert/strict";
import { buscar } from "../sources/mercadolivre.js";
import { limparCacheToken } from "../lib/ml-token.js";

const produto = { palavrasChave: "sensor ds18b20", precoMin: 2, precoMax: 25, termosObrigatorios: ["ds18b20"] };
const credenciais = { ML_CLIENT_ID: "id-falso", ML_CLIENT_SECRET: "segredo-falso" };

function resposta(status, corpo) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => corpo,
  };
}

// fetch falso: responde pela sequência de URLs/métodos informada
function fetchComFila(filas) {
  const chamadas = [];
  const fetchFn = async (url, opts) => {
    chamadas.push({ url: String(url), opts });
    const proxima = filas.shift();
    if (!proxima) throw new Error("fetch inesperado: " + url);
    return proxima;
  };
  return { fetchFn, chamadas };
}

test("sem credencial: fonte pulada, sem chamada de rede e sem exceção", async () => {
  limparCacheToken();
  const { fetchFn, chamadas } = fetchComFila([]);
  const r = await buscar(produto, { fetchFn, env: {} });
  assert.deepEqual(r, { ofertas: [], pulada: true, motivo: "sem credencial" });
  assert.equal(chamadas.length, 0);
});

test("token: 401 na busca descarta o token, renova e repete uma vez", async () => {
  limparCacheToken();
  const { fetchFn, chamadas } = fetchComFila([
    resposta(200, { access_token: "T1", expires_in: 21600 }), // token inicial
    resposta(401, { message: "invalid_token" }),              // busca recusada
    resposta(200, { access_token: "T2", expires_in: 21600 }), // renovação
    resposta(200, { results: [] }),                           // busca repetida
  ]);
  const r = await buscar(produto, { fetchFn, env: credenciais });
  assert.deepEqual(r, { ofertas: [] });
  assert.equal(chamadas.length, 4);
  assert.match(chamadas[0].url, /oauth\/token$/);
  assert.match(chamadas[3].url, /sites\/MLB\/search/);
  assert.equal(chamadas[3].opts.headers.authorization, "Bearer T2");
  assert.match(chamadas[1].opts.headers.authorization, /^Bearer T1$/);
});

test("parser: devolve ofertas com preço e permalink, dedup por id, descarta preço zero", async () => {
  limparCacheToken();
  const { fetchFn } = fetchComFila([
    resposta(200, { access_token: "T3", expires_in: 21600 }),
    resposta(200, {
      results: [
        { id: "MLB1", title: "Sensor DS18B20 à prova d'água", price: 17, permalink: "https://www.mercadolivre.com.br/a", seller: { id: 7 }, shipping: { free_shipping: true }, available_quantity: 3 },
        { id: "MLB1", title: "Sensor DS18B20 duplicado", price: 17, permalink: "https://www.mercadolivre.com.br/a" },
        { id: "MLB2", title: "Sensor DS18B20 sem preço", price: 0, permalink: "https://www.mercadolivre.com.br/b" },
        { id: "MLB3", title: "Sensor DS18B20 kit", price: 19.9, permalink: "https://www.mercadolivre.com.br/c" },
      ],
    }),
  ]);
  const r = await buscar(produto, { fetchFn, env: credenciais });
  assert.equal(r.ofertas.length, 2);
  assert.deepEqual(r.ofertas.map((o) => o.id), ["MLB1", "MLB3"]);
  assert.equal(r.ofertas[0].preco, 17);
  assert.equal(r.ofertas[0].url, "https://www.mercadolivre.com.br/a");
  assert.equal(r.ofertas[0].fonte, "mercadolivre");
  assert.equal(r.ofertas[0].freteGratis, true);
});

test("erro HTTP da busca vira exceção (a fonte falha, o job segue)", async () => {
  limparCacheToken();
  const { fetchFn } = fetchComFila([
    resposta(200, { access_token: "T4", expires_in: 21600 }),
    resposta(500, {}),
  ]);
  await assert.rejects(buscar(produto, { fetchFn, env: credenciais }), /HTTP 500/);
});

test("403 da busca é bloqueio (conta no disjuntor); 401 é credencial recusada (não conta)", async () => {
  const contaNoDisjuntor = (msg) => /bloqueado|HTTP 403|captcha/i.test(msg);
  limparCacheToken();
  const { fetchFn: f403 } = fetchComFila([resposta(200, { access_token: "T5", expires_in: 21600 }), resposta(403, {})]);
  await assert.rejects(buscar(produto, { fetchFn: f403, env: credenciais }), (e) => {
    assert.match(e.message, /bloqueado \(403\)/);
    assert.equal(contaNoDisjuntor(e.message), true);
    return true;
  });
  limparCacheToken();
  const { fetchFn: f401 } = fetchComFila([
    resposta(200, { access_token: "T6", expires_in: 21600 }),
    resposta(401, {}),
    resposta(200, { access_token: "T7", expires_in: 21600 }),
    resposta(401, {}),
  ]);
  await assert.rejects(buscar(produto, { fetchFn: f401, env: credenciais }), (e) => {
    assert.match(e.message, /credencial recusada \(401\)/);
    assert.equal(contaNoDisjuntor(e.message), false);
    return true;
  });
});

test("falha no /oauth/token (400, 401, 403) é credencial recusada e não conta no disjuntor", async () => {
  const contaNoDisjuntor = (msg) => /bloqueado|HTTP 403|captcha/i.test(msg);
  for (const status of [400, 401, 403]) {
    limparCacheToken();
    const { fetchFn } = fetchComFila([resposta(status, {})]);
    await assert.rejects(buscar(produto, { fetchFn, env: credenciais }), (e) => {
      assert.match(e.message, /credencial recusada/);
      assert.equal(contaNoDisjuntor(e.message), false);
      return true;
    });
  }
});

test("renovação de token acontece só em 401 da busca, não em 403", async () => {
  limparCacheToken();
  const { fetchFn, chamadas } = fetchComFila([
    resposta(200, { access_token: "T8", expires_in: 21600 }),
    resposta(403, {}),
  ]);
  await assert.rejects(buscar(produto, { fetchFn, env: credenciais }), /bloqueado \(403\)/);
  assert.equal(chamadas.length, 2, "403 na busca não pode disparar novo token");
});
