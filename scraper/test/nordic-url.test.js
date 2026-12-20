import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMercadoLivre } from "../sources/mercadolivre.js";

// Monta uma página no formato Nordic: JSON de `nr` escapado dentro de _n.ctx.s["nr"].q("...").
function paginaNordic(cards) {
  const texto = cards.map((c) => `"polycard":${c}`).join("");
  const corpo = JSON.stringify(texto).slice(1, -1);
  return `<script>_n.ctx.s["nr"].q("${corpo}")</script>`;
}
const card = (url) =>
  `{"metadata":{"url":"${url}"},"type":"title","id":"title","title":{"text":"Amplificador Fone"},"current_price":{"value":199.9}}`;

test("Nordic: URL sem esquema recebe https://", () => {
  const r = parseMercadoLivre(paginaNordic([card("www.mercadolivre.com.br/amp-p2/up/MLB1")]));
  assert.equal(r.anuncios[0].url, "https://www.mercadolivre.com.br/amp-p2/up/MLB1");
});

test("Nordic: URL já com https:// não ganha outro https://", () => {
  const r = parseMercadoLivre(paginaNordic([card("https://www.mercadolivre.com.br/amp-p2/up/MLB2")]));
  assert.equal(r.anuncios[0].url, "https://www.mercadolivre.com.br/amp-p2/up/MLB2");
  assert.equal(r.anuncios[0].url.includes("https://https://"), false);
});

test("Nordic: objeto aninhado antes de url não derruba o card", () => {
  const c = `{"metadata":{"meta2":{"a":1},"url":"www.mercadolivre.com.br/amp-p2/up/MLB3"},"type":"title","id":"title","title":{"text":"Amplificador Fone"},"current_price":{"value":199.9}}`;
  const r = parseMercadoLivre(paginaNordic([c]));
  assert.equal(r.anuncios.length, 1);
  assert.equal(r.anuncios[0].url, "https://www.mercadolivre.com.br/amp-p2/up/MLB3");
});

test("Nordic: objeto com dois níveis de aninhamento antes de url não derruba o card", () => {
  const c = `{"metadata":{"a":{"b":{"c":1}},"url":"www.mercadolivre.com.br/amp-p2/up/MLB4"},"type":"title","id":"title","title":{"text":"Amp"},"current_price":{"value":10}}`;
  assert.equal(parseMercadoLivre(paginaNordic([c])).anuncios.length, 1);
});

test("Nordic: URL relativa, protocolo relativo e caminho absoluto", () => {
  const casos = [
    ["/MLB-123/up", "https://www.mercadolivre.com.br/MLB-123/up"],
    ["//www.mercadolivre.com.br/x", "https://www.mercadolivre.com.br/x"],
    ["www.mercadolivre.com.br/y", "https://www.mercadolivre.com.br/y"],
  ];
  for (const [entrada, saida] of casos) {
    assert.equal(parseMercadoLivre(paginaNordic([card(entrada)])).anuncios[0].url, saida, entrada);
  }
});
