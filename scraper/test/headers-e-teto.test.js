import { test } from "node:test";
import assert from "node:assert/strict";
import { headersNavegador } from "../lib.js";
import { limiteFirefox, reservarFirefox } from "../sources/mercadolivre.js";

const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0";

test("Chrome recebe os três client hints coerentes com a versão do UA", () => {
  const h = headersNavegador(CHROME_WIN);
  assert.equal(h["sec-ch-ua-platform"], '"Windows"');
  assert.equal(h["sec-ch-ua-mobile"], "?0");
  assert.match(h["sec-ch-ua"], /"Google Chrome";v="137"/);
});

test("Firefox não recebe nenhum client hint", () => {
  const h = headersNavegador(FIREFOX);
  for (const k of ["sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform"]) assert.equal(k in h, false);
});

test("UA Android vira plataforma Android e mobile ?1", () => {
  const h = headersNavegador("Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36");
  assert.equal(h["sec-ch-ua-platform"], '"Android"');
  assert.equal(h["sec-ch-ua-mobile"], "?1");
});

test("FIREFOX_MAX_POR_RODADA=0 desliga o fallback", () => {
  const antigo = process.env.FIREFOX_MAX_POR_RODADA;
  process.env.FIREFOX_MAX_POR_RODADA = "0";
  assert.equal(limiteFirefox(), 0);
  assert.equal(reservarFirefox(), false);
  if (antigo === undefined) delete process.env.FIREFOX_MAX_POR_RODADA;
  else process.env.FIREFOX_MAX_POR_RODADA = antigo;
});
