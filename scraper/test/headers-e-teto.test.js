import { test } from "node:test";
import assert from "node:assert/strict";
import { headersNavegador } from "../lib.js";
import { limiteFirefox, reservarFirefox, devolverFirefox, usosDoFirefox } from "../sources/mercadolivre.js";

const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0";

test("Chrome recebe os três client hints coerentes com a versão do UA", () => {
  const h = headersNavegador(CHROME_WIN);
  assert.equal(h["sec-ch-ua-platform"], '"Windows"');
  assert.equal(h["sec-ch-ua-mobile"], "?0");
  assert.match(h["sec-ch-ua"], /"Google Chrome";v="159"/);
});

test("Firefox não recebe nenhum client hint", () => {
  const h = headersNavegador(FIREFOX);
  for (const k of ["sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform"]) assert.equal(k in h, false);
});

test("UA Android vira plataforma Android e mobile ?1", () => {
  const h = headersNavegador("Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36");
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

const EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/137.0.0.0";
const GOOGLEBOT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/159.0.0.0 Safari/537.36";
const TABLET = "Mozilla/5.0 (Linux; Android 10; SM-T870) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

test("Edge não recebe hints (marca Edge não capturada de navegador real)", () => {
  assert.equal("sec-ch-ua" in headersNavegador(EDGE), false);
});

test("Googlebot não recebe client hints", () => {
  const h = headersNavegador(GOOGLEBOT);
  assert.equal("sec-ch-ua" in h, false);
});

test("tablet Android não é reportado como mobile", () => {
  assert.equal(headersNavegador(TABLET)["sec-ch-ua-mobile"], "?0");
});

test("FIREFOX_MAX_POR_RODADA negativo = sem teto", () => {
  const antigo = process.env.FIREFOX_MAX_POR_RODADA;
  process.env.FIREFOX_MAX_POR_RODADA = "-1";
  assert.equal(limiteFirefox(), Infinity);
  if (antigo === undefined) delete process.env.FIREFOX_MAX_POR_RODADA;
  else process.env.FIREFOX_MAX_POR_RODADA = antigo;
});

test("major sem sec-ch-ua capturado (137) não recebe hints", () => {
  const h = headersNavegador("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36");
  assert.equal("sec-ch-ua" in h, false);
});

test("EdgA (Edge Android) não recebe hints", () => {
  const h = headersNavegador("Mozilla/5.0 (Linux; Android 10; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36 EdgA/159.0.0.0");
  assert.equal("sec-ch-ua" in h, false);
});

test("devolverFirefox devolve um slot (caso de falha ao abrir o navegador)", () => {
  const antes = usosDoFirefox();
  assert.equal(reservarFirefox(1), true);
  assert.equal(reservarFirefox(1), false);
  devolverFirefox();
  assert.equal(reservarFirefox(1), true);
  devolverFirefox();
  assert.equal(usosDoFirefox(), antes);
});

test("pool tem 4 identidades; a primeira tentativa é Firefox e nenhuma se repete em 4 tentativas", async () => {
  const { UAS_DESKTOP } = await import("../lib.js");
  assert.equal(UAS_DESKTOP.length, 4);
  assert.match(UAS_DESKTOP[0], /Firefox/);
  assert.equal(new Set(UAS_DESKTOP).size, 4);
});

test("Chrome 159 recebe a trinca capturada de navegador real", () => {
  const h = headersNavegador("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36");
  assert.equal(h["sec-ch-ua"], '"Google Chrome";v="159", "Not/A)Brand";v="8", "Chromium";v="159"');
  assert.equal(h["sec-ch-ua-platform"], '"Linux"');
});
