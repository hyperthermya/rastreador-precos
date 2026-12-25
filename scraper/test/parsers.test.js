import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAmazon, parseAmazonBusca } from "../sources/amazon.js";
import { parseComparador } from "../sources/comparador.js";
import { parsePrecoBR, normalizar, tituloRelevante } from "../lib.js";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const fixture = (nome) => fs.readFileSync(path.join(aqui, "fixtures", nome), "utf8");

test("lib: parsePrecoBR", () => {
  assert.equal(parsePrecoBR("1.999,90"), 1999.9);
  assert.equal(parsePrecoBR("R$ 1.799"), 1799);
  assert.equal(parsePrecoBR("53"), 53);
  assert.equal(parsePrecoBR(""), null);
});

test("lib: normalizar remove acentos e caixa", () => {
  assert.equal(normalizar("Eletrônicos e Áudio"), "eletronicos e audio");
});

test("lib: tituloRelevante exige todos os termos", () => {
  const produto = { termosObrigatorios: ["lenovo", "128"] };
  assert.equal(tituloRelevante("Tablet Lenovo Ideatab 4gb 128gb Wifi", produto), true);
  assert.equal(tituloRelevante("Capa para Tablet Lenovo", produto), false);
});

test("lib: tituloRelevante filtra termos proibidos", () => {
  const produto = { termosObrigatorios: ["tablet"], termosProibidos: ["capinha", "película"] };
  assert.equal(tituloRelevante("Tablet Lenovo", produto), true);
  assert.equal(tituloRelevante("Capinha Tablet Lenovo", produto), false);
  assert.equal(tituloRelevante("Película para Tablet", produto), false);
});

test("amazon: extrai título e preço do fixture real", () => {
  const r = parseAmazon(fixture("amazon.html"));
  assert.equal(r.erro, undefined);
  assert.match(r.titulo, /Lenovo Idea Tab/i);
  assert.equal(r.preco, 1799);
});

test("amazon: busca por termo extrai título/preço/prime do fixture real", () => {
  const r = parseAmazonBusca(fixture("amazon-busca.html"));
  assert.equal(r.erro, undefined);
  assert.ok(r.anuncios.length >= 30, `esperava >=30 anúncios, veio ${r.anuncios.length}`);
  const comPrime = r.anuncios.filter((a) => a.prime);
  assert.equal(comPrime.length, 11, "página real tem 11 cards com badge Prime");
  for (const a of r.anuncios) assert.ok(a.preco > 0 && a.preco < 1000000);
});

for (const [nome, base] of [
  ["zoom", "https://www.zoom.com.br"],
  ["buscape", "https://www.buscape.com.br"],
]) {
  test(`${nome}: extrai ofertas com loja, preço e link do __NEXT_DATA__`, () => {
    const r = parseComparador(fixture(`${nome}.html`), base);
    assert.equal(r.erro, undefined);
    assert.ok(r.ofertas.length >= 10, `esperava >=10 ofertas, veio ${r.ofertas.length}`);
    // o comparador agrega várias lojas (Casas Bahia, Ponto, Magalu, Amazon...)
    const lojas = new Set(r.ofertas.map((o) => o.loja));
    assert.ok(lojas.size >= 3, `esperava >=3 lojas distintas, veio ${[...lojas].join(",")}`);
    for (const o of r.ofertas) {
      assert.ok(o.titulo && o.preco > 0);
      assert.match(o.url, new RegExp(`^${base.replace(/\./g, "\\.")}/`));
    }
  });
}

test("comparador: __NEXT_DATA__ ausente vira erro, não dados", () => {
  assert.ok(parseComparador("<html><body>bloqueado</body></html>", "https://x").erro);
});


test("comparador: página válida com hits vazio é resultado sem ofertas, não erro", () => {
  const html = '<html><script id="__NEXT_DATA__">{"props":{"initialReduxState":{"hits":{"hits":[]}}}}</script></html>';
  const r = parseComparador(html, "https://x");
  assert.equal(r.erro, undefined);
  assert.deepEqual(r.ofertas, []);
});

test("comparador: sem __NEXT_DATA__ continua sendo erro", () => {
  assert.ok(parseComparador("<html><body>sem nada</body></html>", "https://x").erro);
});
