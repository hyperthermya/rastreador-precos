// Testes do aviso de saúde contra fixture SINTÉTICA (test/fixtures/latest-sintetico.json). Sem rede.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const aqui = path.dirname(fileURLToPath(import.meta.url));
const { estadoProduto, resumo, textoAviso, LIMITE_H } = require("../../docs/health.js");
const latest = JSON.parse(fs.readFileSync(path.join(aqui, "fixtures", "latest-sintetico.json"), "utf8"));
const agora = Date.parse("2026-12-25T12:00:00.000Z");

test("estado: produto com oferta recente é ok", () => {
  assert.equal(estadoProduto(latest.produtos["ok-fresco"], agora), "ok");
});

test("estado: produto sem oferta é 'sem coleta'", () => {
  assert.equal(estadoProduto(latest.produtos["sem-oferta"], agora), "sem coleta");
});

test("estado: oferta mais recente com mais de 72 h é 'preço antigo'", () => {
  assert.equal(estadoProduto(latest.produtos["preco-antigo"], agora), "preço antigo");
  assert.equal(LIMITE_H, 72);
});

test("resumo: fonte pulada não conta como saudável e aparece à parte", () => {
  const r = resumo(latest, agora);
  assert.deepEqual(r.fontesPuladas, ["aliexpress"]);
  assert.deepEqual(r.fontesFalhando, ["mercadolivre", "zoom"]);
  assert.equal(r.semColeta, 1);
  assert.equal(r.precoAntigo, 1);
  assert.equal(r.total, 5);
});

test("texto: sem problema nenhum, o aviso fica vazio", () => {
  const limpo = { produtos: { a: { ofertas: [{ preco: 5, coletadoEm: "2026-12-25T11:00:00.000Z" }], fontes: {} } } };
  assert.equal(textoAviso(resumo(limpo, agora)), "");
});

test("texto: cita sem coleta, preço antigo, fonte pulada e fonte com falha", () => {
  const txt = textoAviso(resumo(latest, agora));
  assert.match(txt, /1 produto\(s\) sem coleta/);
  assert.match(txt, /1 com preço antigo/);
  assert.match(txt, /fontes sem coleta: aliexpress/);
  assert.match(txt, /fontes com falha: mercadolivre, zoom/);
});

test("produto sem oferta e com a única fonte pulada sai como 'sem coleta', não como saudável", () => {
  const p = { ofertas: [], fontes: { aliexpress: { ok: true, pulada: true } } };
  assert.equal(estadoProduto(p, agora), "sem coleta");
});

test("preço string inválido ou null não vira 'ok'", () => {
  const comStringInvalida = { ofertas: [{ preco: "consulte o site", coletadoEm: "2026-12-25T11:59:00.000Z" }], fontes: {} };
  const comNull = { ofertas: [{ preco: null, coletadoEm: "2026-12-25T11:59:00.000Z" }], fontes: {} };
  assert.equal(estadoProduto(comStringInvalida, agora), "sem coleta");
  assert.equal(estadoProduto(comNull, agora), "sem coleta");
});
