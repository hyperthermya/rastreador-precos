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
