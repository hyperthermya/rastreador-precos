import { test } from "node:test";
import assert from "node:assert/strict";
import { reservarFirefox, usosDoFirefox, limiteFirefox, acaoFallbackFirefox } from "../sources/mercadolivre.js";

test("acaoFallbackFirefox: sem Firefox ou com teto 0, o erro do HTTP é relançado", () => {
  assert.equal(acaoFallbackFirefox({ firefoxConfigurado: false, teto: 100, usos: 0 }), "original");
  assert.equal(acaoFallbackFirefox({ firefoxConfigurado: true, teto: 0, usos: 0 }), "original");
});

test("acaoFallbackFirefox: teto atingido vira 'teto'; abaixo dele, 'firefox'; teto negativo (Infinity) nunca atinge", () => {
  assert.equal(acaoFallbackFirefox({ firefoxConfigurado: true, teto: 2, usos: 2 }), "teto");
  assert.equal(acaoFallbackFirefox({ firefoxConfigurado: true, teto: 2, usos: 1 }), "firefox");
  assert.equal(acaoFallbackFirefox({ firefoxConfigurado: true, teto: Infinity, usos: 999 }), "firefox");
});

test("reservarFirefox respeita o teto e não conta além dele", () => {
  const antes = usosDoFirefox();
  assert.equal(reservarFirefox(2), true);
  assert.equal(reservarFirefox(2), true);
  assert.equal(reservarFirefox(2), false);
  assert.equal(reservarFirefox(2), false);
  assert.equal(usosDoFirefox() - antes, 2);
});

test("limiteFirefox usa FIREFOX_MAX_POR_RODADA ou 100 por padrão", () => {
  const antigo = process.env.FIREFOX_MAX_POR_RODADA;
  delete process.env.FIREFOX_MAX_POR_RODADA;
  assert.equal(limiteFirefox(), 100);
  process.env.FIREFOX_MAX_POR_RODADA = "5";
  assert.equal(limiteFirefox(), 5);
  if (antigo === undefined) delete process.env.FIREFOX_MAX_POR_RODADA;
  else process.env.FIREFOX_MAX_POR_RODADA = antigo;
});

test("teto 0 (FIREFOX_MAX_POR_RODADA=0) desliga o fallback: reservar devolve falso sem contar", async () => {
  const { reservarFirefox, resetarFirefox, usosDoFirefox } = await import("../sources/mercadolivre.js");
  resetarFirefox();
  assert.equal(reservarFirefox(0), false);
  assert.equal(usosDoFirefox(), 0);
});
