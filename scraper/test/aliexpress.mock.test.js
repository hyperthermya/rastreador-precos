// shape não confirmado por resposta real; substituir por fixture na primeira execução
// Testes do coletor do AliExpress (API de Afiliados), sem rede. A resposta do parser é um MOCK
// com os campos documentados no plano, não uma resposta real.
import test from "node:test";
import assert from "node:assert/strict";
import { assinar, montarParams, montarPayload } from "../lib/aliexpress-sign.js";
import { buscar, resetarRodada } from "../sources/aliexpress.js";

const produto = { palavrasChave: "sensor ds18b20", precoMin: 2, precoMax: 25, termosObrigatorios: ["ds18b20"] };
const credenciais = { ALIEXPRESS_APP_KEY: "123", ALIEXPRESS_APP_SECRET: "segredo-falso", ALIEXPRESS_TRACKING_ID: "tid-falso" };

function resposta(status, corpo) {
  return { ok: status >= 200 && status < 300, status, json: async () => corpo, text: async () => JSON.stringify(corpo) };
}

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

const base = { appKey: "123", trackingId: "default", keywords: "sensor ds18b20", timestamp: 1700000000000 };

test("assinatura: regressão de hash para parâmetros e segredo fixos (não é vetor oficial)", () => {
  const p = montarParams(base);
  assert.equal(
    assinar(p, "segredo-teste"),
    "C163C3736DCE0B24ABDDDF5E5E32C9E752B6AB9EB463A342BF4D14E03CA5E4A5"
  );
});

test("payload: literal fixo, caractere a caractere", () => {
  const esperado =
    "/sync" +
    "app_key123" +
    "formatjson" +
    "keywordssensor ds18b20" +
    "methodaliexpress.affiliate.product.query" +
    "page_no1" +
    "page_size10" +
    "ship_to_countryBR" +
    "sign_methodsha256" +
    "target_currencyBRL" +
    "timestamp1700000000000" +
    "tracking_iddefault" +
    "v2.0";
  assert.equal(montarPayload(montarParams(base)), esperado);
});

test("payload: valor null ou undefined não entra no cálculo", () => {
  const p = montarParams(base);
  const comNulos = { ...p, promocao: null, cupom: undefined };
  assert.equal(montarPayload(comNulos), montarPayload(p));
  assert.ok(!montarPayload(comNulos).includes("undefined"));
  assert.ok(!montarPayload(comNulos).includes("null"));
});

test("assinatura: a ordem de entrada dos parâmetros não muda o resultado", () => {
  const p = montarParams(base);
  const invertido = Object.fromEntries(Object.entries(p).reverse());
  assert.equal(assinar(p, "segredo-teste"), assinar(invertido, "segredo-teste"));
});

test("assinatura: o campo sign é excluído do cálculo", () => {
  const p = montarParams(base);
  assert.equal(assinar(p, "segredo-teste"), assinar({ ...p, sign: "X" }, "segredo-teste"));
});

test("sem credencial: fonte pulada, sem chamada de rede e sem exceção", async () => {
  const { fetchFn, chamadas } = fetchComFila([]);
  const r = await buscar(produto, { fetchFn, env: {} });
  assert.deepEqual(r, { ofertas: [], pulada: true, motivo: "sem credencial" });
  assert.equal(chamadas.length, 0);
});

test("sem ALIEXPRESS_TRACKING_ID: fonte pulada, mesmo com key e secret", async () => {
  const { fetchFn, chamadas } = fetchComFila([]);
  const env = { ALIEXPRESS_APP_KEY: "123", ALIEXPRESS_APP_SECRET: "segredo-falso" };
  const r = await buscar(produto, { fetchFn, env });
  assert.deepEqual(r, { ofertas: [], pulada: true, motivo: "sem credencial" });
  assert.equal(chamadas.length, 0);
});

test("parser: devolve ofertas BRL com preço numérico e url; descarta moeda diferente", async () => {
  const mock = {
    aliexpress_affiliate_product_query_response: {
      resp_result: {
        result: {
          products: {
            product: [
              { product_id: "1", product_title: "Sensor DS18B20 prova d'água", product_detail_url: "https://pt.aliexpress.com/item/1.html", target_sale_price: "17.90", target_sale_price_currency: "BRL", promotion_link: "https://s.click/1", evaluate_rate: "4.8" },
              { product_id: "2", product_title: "Sensor DS18B20 cabo", product_detail_url: "https://pt.aliexpress.com/item/2.html", target_sale_price: "2.10", target_sale_price_currency: "BRL" },
              { product_id: "3", product_title: "Sensor DS18B20 em dólar", product_detail_url: "https://pt.aliexpress.com/item/3.html", target_sale_price: "3.50", target_sale_price_currency: "USD" },
            ],
          },
        },
      },
    },
  };
  const { fetchFn, chamadas } = fetchComFila([resposta(200, mock)]);
  const r = await buscar(produto, { fetchFn, env: credenciais, agora: () => 1700000000000 });
  assert.deepEqual(r.ofertas.map((o) => o.id), ["1", "2"]);
  assert.equal(typeof r.ofertas[0].preco, "number");
  assert.equal(r.ofertas[0].preco, 17.9);
  assert.equal(r.ofertas[0].url, "https://pt.aliexpress.com/item/1.html");
  assert.equal(r.ofertas[0].fonte, "aliexpress");
  assert.equal(chamadas.length, 1);
  assert.match(chamadas[0].url, /api-sg\.aliexpress\.com\/sync$/);
  assert.match(String(chamadas[0].opts.body), /sign=[0-9A-F]{64}/);
});

test("401 e 403 com assinatura: fonte abortada no primeiro produto, segunda chamada não acontece", async () => {
  resetarRodada();
  const { fetchFn, chamadas } = fetchComFila([resposta(400, { code: "InvalidSignature" })]);
  await assert.rejects(buscar(produto, { fetchFn, env: credenciais }), /credencial recusada/);
  await assert.rejects(buscar({ ...produto, palavrasChave: "outro termo" }, { fetchFn, env: credenciais }), /credencial recusada/);
  assert.equal(chamadas.length, 1, "a segunda busca não pode chamar a API");
  resetarRodada();
});

test("erro de assinatura com HTTP 200 (error_response) também aborta a fonte", async () => {
  resetarRodada();
  const { fetchFn, chamadas } = fetchComFila([resposta(200, { error_response: { code: "IncompleteSignature" } })]);
  await assert.rejects(buscar(produto, { fetchFn, env: credenciais }), /credencial recusada/);
  await assert.rejects(buscar(produto, { fetchFn, env: credenciais }), /credencial recusada/);
  assert.equal(chamadas.length, 1);
  resetarRodada();
});

test("outros 4xx contam como bloqueio e não abortam: a próxima busca ainda chama a API", async () => {
  resetarRodada();
  const { fetchFn, chamadas } = fetchComFila([resposta(400, {}), resposta(200, { aliexpress_affiliate_product_query_response: { resp_result: { result: { products: { product: [] } } } } })]);
  await assert.rejects(buscar(produto, { fetchFn, env: credenciais }), /bloqueado \(400\)/);
  const r = await buscar(produto, { fetchFn, env: credenciais });
  assert.deepEqual(r, { ofertas: [] });
  assert.equal(chamadas.length, 2);
  resetarRodada();
});

test("403 sem assinatura conta como bloqueio (403)", async () => {
  resetarRodada();
  const { fetchFn } = fetchComFila([resposta(403, {})]);
  await assert.rejects(buscar(produto, { fetchFn, env: credenciais }), /bloqueado \(403\)/);
  resetarRodada();
});
