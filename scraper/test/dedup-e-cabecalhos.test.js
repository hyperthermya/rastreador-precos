import test from "node:test";
import assert from "node:assert/strict";
import { coletarProduto, LIMITE_BLOQUEIOS, STALE_MS } from "../index.js";
import { headersNavegador } from "../lib.js";

const produto = { id: "p-dedup", nome: "Tablet", precoMin: 1000, precoMax: 5000, palavrasChave: ["tablet lenovo"], termosObrigatorios: ["lenovo"] };
const agora = "2026-01-10T00:00:00.000Z";
const titulo = "Tablet Lenovo Ideatab 4gb 128gb Wifi";
const velho = new Date(Date.parse(agora) - STALE_MS - 86_400_000).toISOString();
const oferta = (fonte, loja, preco, t) => ({ fonte, loja, preco, titulo: t, url: "u-" + fonte });

test("dedup: cópia velha de fonte pulada não ocupa o lugar da fresca de outra fonte", async () => {
  const bloqueada = { buscar: async () => ({ erro: "HTTP 403 bloqueado" }) };
  const fresca = { buscar: async () => ({ ofertas: [oferta("buscapeDedup", "Loja X", 1500, titulo)] }) };
  const fontes = { zoomDedup: bloqueada, buscapeDedup: fresca };
  const anterior = {
    fontes: { zoomDedup: { ok: true, em: velho, ultimoOkEm: velho } },
    ofertas: [oferta("zoomDedup", "Loja X", 1500, titulo)],
    promocoes: [],
  };
  let r;
  for (let i = 0; i < LIMITE_BLOQUEIOS + 1; i++) r = await coletarProduto(produto, anterior, agora, fontes);
  assert.equal(r.fontes.zoomDedup.pulada, true);
  assert.equal(r.ofertas.length, 1);
  assert.equal(r.ofertas[0].fonte, "buscapeDedup");
  assert.ok(!r.ofertas[0].desatualizado, "oferta fresca não é marcada como desatualizada");
  assert.ok(!r.melhorOferta.desatualizado, "melhor oferta fresca");
});

test("cabeçalhos: Firefox não recebe client hints do Chrome", () => {
  const h = headersNavegador("Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0");
  assert.equal("sec-ch-ua-platform" in h, false);
  assert.equal(h["User-Agent"].includes("Firefox/162.0"), true);
});

test("cabeçalhos: Chrome recebe a plataforma do próprio UA", () => {
  const win = headersNavegador("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36");
  const mac = headersNavegador("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36");
  assert.equal(win["sec-ch-ua-platform"], '"Windows"');
  assert.equal(mac["sec-ch-ua-platform"], '"macOS"');
});

test("aliexpress: a faixa de preço do produto (R$) continua valendo para ofertas do AliExpress", async () => {
  // 300 está abaixo do precoMin do produto (1000): a oferta do AliExpress sai do painel
  const aliexpress = { buscar: async () => ({ ofertas: [oferta("aliexpress", "AliExpress", 300, titulo)] }) };
  const r = await coletarProduto(produto, null, agora, { aliexpress });
  assert.equal(r.melhorOferta, null, "oferta fora da faixa não vira melhor oferta");
});

test("aliexpress: falha nesta rodada não reaproveita ofertas antigas (D-3: o produto não aparece)", async () => {
  const falha = { buscar: async () => { throw new Error("HTTP 403 bloqueado"); } }; // lança: é o caminho que reaproveita
  const anterior = {
    fontes: { aliexpress: { ok: true, em: agora, ultimoOkEm: agora } },
    ofertas: [oferta("aliexpress", "AliExpress", 1200, titulo)], // dentro da faixa (1000 a 5000): só o reaproveitar barra
    promocoes: [],
  };
  const r = await coletarProduto(produto, anterior, agora, { aliexpress: falha });
  assert.equal(r.ofertas.filter((o) => o.fonte === "aliexpress").length, 0, "nenhuma oferta antiga do AliExpress");
});
