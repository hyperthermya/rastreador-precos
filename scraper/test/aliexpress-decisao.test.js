import { test } from "node:test";
import assert from "node:assert/strict";
import { erroDeExcecao, decidirResultadoAliexpress, deveDesistirDoNavegador, LIMITE_FALHAS_NAVEGADOR } from "../aliexpress-decisao.js";

const agora = "2026-12-22T12:00:00.000Z";
const antiga = { fonte: "aliexpress", preco: 50, desatualizado: true };
const nova = { fonte: "aliexpress", preco: 40 };

test("erroDeExcecao: Error, string, objeto sem message e string vazia viram texto não vazio", () => {
  assert.equal(erroDeExcecao(new Error("boom")), "boom");
  assert.equal(erroDeExcecao("texto"), "texto");
  assert.equal(erroDeExcecao({ message: "" }), "[object Object]");
  assert.equal(erroDeExcecao(""), "erro desconhecido");
  assert.equal(erroDeExcecao(undefined), "undefined");
});

test("decisão: sucesso com ofertas usa as novas e a data da rodada", () => {
  const d = decidirResultadoAliexpress({ ofertas: [nova] }, [antiga], "2026-12-20T00:00:00Z", agora);
  assert.equal(d.ok, true);
  assert.equal(d.em, agora);
  assert.deepEqual(d.ofertas, [nova]);
});

test("decisão: falha mantém as antigas marcadas desatualizado e a data da última coleta boa", () => {
  const d = decidirResultadoAliexpress({ erro: "HTTP 403" }, [antiga], "2026-12-20T00:00:00Z", agora);
  assert.equal(d.ok, false);
  assert.equal(d.erro, "HTTP 403");
  assert.equal(d.em, "2026-12-20T00:00:00Z");
  assert.deepEqual(d.ofertas, [antiga]);
});

test("decisão: falha sem coleta boa anterior usa a data da rodada e lista vazia", () => {
  const d = decidirResultadoAliexpress({ erro: "navegador não abre" }, [], undefined, agora);
  assert.equal(d.ok, false);
  assert.equal(d.em, agora);
  assert.deepEqual(d.ofertas, []);
});

test("decisão: zero ofertas com sucesso mantém as antigas (D-16)", () => {
  const d = decidirResultadoAliexpress({ ofertas: [] }, [antiga], "2026-12-20T00:00:00Z", agora);
  assert.equal(d.ok, true);
  assert.equal(d.mantidas, 1);
  assert.deepEqual(d.ofertas, [antiga]);
  assert.equal(d.em, "2026-12-20T00:00:00Z");
});

test("decisão: zero ofertas sem antigas é sucesso vazio com data da rodada", () => {
  const d = decidirResultadoAliexpress({ ofertas: [] }, [], undefined, agora);
  assert.equal(d.ok, true);
  assert.equal(d.em, agora);
  assert.deepEqual(d.ofertas, []);
});


test("decisão: zero ofertas sem antigas mantém a data da última coleta com dado (D-13)", () => {
  const anterior = "2026-12-09T00:55:29.251Z";
  const d = decidirResultadoAliexpress({ ofertas: [] }, [], anterior, agora);
  assert.equal(d.ok, true);
  assert.equal(d.em, anterior);
  assert.deepEqual(d.ofertas, []);
});

test("disjuntor do navegador: para só depois de LIMITE falhas seguidas", () => {
  assert.equal(deveDesistirDoNavegador(LIMITE_FALHAS_NAVEGADOR - 1), false);
  assert.equal(deveDesistirDoNavegador(LIMITE_FALHAS_NAVEGADOR), true);
  assert.equal(deveDesistirDoNavegador(0), false);
});
