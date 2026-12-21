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

test("Nordic (F2): link é o de metadata.url, não a imagem de um objeto aninhado", () => {
  const c = `{"metadata":{"picture":{"url":"https://http2.mlstatic.com/x.jpg"},"url":"www.mercadolivre.com.br/amp-p2/up/MLB9"},"type":"title","id":"title","title":{"text":"Amp"},"current_price":{"value":10}}`;
  assert.equal(parseMercadoLivre(paginaNordic([c])).anuncios[0].url, "https://www.mercadolivre.com.br/amp-p2/up/MLB9");
});

test("Nordic (F5): esquema que não é host (javascript:) descarta o card", () => {
  const c = `{"metadata":{"url":"javascript:void(0)"},"type":"title","id":"title","title":{"text":"Amp"},"current_price":{"value":10}}`;
  const r = parseMercadoLivre(paginaNordic([c]));
  assert.equal((r.anuncios ?? []).length, 0);
});

test("Nordic (F3): anuncioId do card separa vendedores mesmo sem MLB na URL", async () => {
  const { chaveOferta } = await import("../index.js");
  const card = (id, url) => `{"metadata":{"id":"${id}","url":"${url}"},"type":"title","id":"title","title":{"text":"Amp"},"current_price":{"value":199.9}}`;
  const r = parseMercadoLivre(paginaNordic([
    card("MLB5551", "www.mercadolivre.com.br/redirect?u=x"),
    card("MLB5552", "www.mercadolivre.com.br/redirect?u=y"),
  ]));
  assert.equal(r.anuncios.length, 2);
  assert.notEqual(chaveOferta(r.anuncios[0]), chaveOferta(r.anuncios[1]));
});

import { parseMercadoLivre as parseLegacyML } from "../sources/mercadolivre.js";
test("legado: cards sem preço válido viram erro (aciona o fallback), não resultado vazio", () => {
  const html = '<li class="ui-search-layout__item"><h2 class="poly-component__title">Tablet</h2><a href="https://www.mercadolivre.com.br/x/MLB1">l</a></li>';
  const r = parseLegacyML(html);
  assert.ok(r.erro, "esperava erro");
  assert.equal(r.anuncios, undefined);
});
