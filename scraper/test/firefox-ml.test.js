// Testes do caminho Firefox com servidor local (sem requisição ao Mercado Livre).
// Só rodam com FIREFOX_PATH apontando para um Firefox; sem ele, são pulados.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { paginaNoFirefox } from "../sources/mercadolivre.js";

const FF = process.env.FIREFOX_PATH;
const opts = FF ? {} : { skip: "defina FIREFOX_PATH para rodar" };

// nome da classe montado por concatenação: o texto do script não pode contar como card
const SCRIPT_CARDS = `
  const g = document.getElementById('g');
  window.addCards = (n) => { for (let i = 0; i < n; i++) {
    const li = document.createElement('li'); li.className = 'ui-search-' + 'layout__item'; g.appendChild(li);
  } };`;

function servir(corpo) {
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(corpo);
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv)));
}
const contarCards = (html) => (html.match(/<li[^>]*ui-search-layout__item/g) || []).length;

test("firefox ML: duas ondas de cards (1 em 2 s, 19 em 5 s) são capturadas por inteiro", opts, async () => {
  const srv = await servir(`<!doctype html><html><body><ol id="g"></ol><script>${SCRIPT_CARDS}
    setTimeout(() => addCards(1), 2000); setTimeout(() => addCards(19), 5000);
  </script></body></html>`);
  try {
    const html = await paginaNoFirefox(`http://127.0.0.1:${srv.address().port}/`);
    assert.equal(contarCards(html), 20);
  } finally { srv.close(); }
});

test("firefox ML: texto 'requires JavaScript' dentro de script não corta a espera de uma página com cards", opts, async () => {
  const srv = await servir(`<!doctype html><html><body><ol id="g"></ol>
    <script>var aviso = "requires JavaScript";</script><script>${SCRIPT_CARDS}
    setTimeout(() => addCards(20), 1500);
  </script></body></html>`);
  try {
    const html = await paginaNoFirefox(`http://127.0.0.1:${srv.address().port}/`);
    assert.equal(contarCards(html), 20);
  } finally { srv.close(); }
});

test("firefox ML: viewport aplicado é 1920x1080", opts, async () => {
  const srv = await servir(`<!doctype html><html><body><div id="v"></div><script>
    document.getElementById('v').setAttribute('data-w', window.innerWidth + 'x' + window.innerHeight);
  </script></body></html>`);
  try {
    const html = await paginaNoFirefox(`http://127.0.0.1:${srv.address().port}/`);
    assert.match(html, /data-w="1920x1080"/);
  } finally { srv.close(); }
});

test("firefox ML: página só com JSON (sem card no DOM) cai no fallback e devolve o HTML para o parser", opts, async () => {
  const srv = await servir(`<!doctype html><html><body><script>var x = {"polycard":{"a":1}};</script></body></html>`);
  try {
    const t0 = Date.now();
    const html = await paginaNoFirefox(`http://127.0.0.1:${srv.address().port}/`);
    const s = (Date.now() - t0) / 1000;
    assert.match(html, /polycard/);
    // custo medido: espera de 20 s (sem card no DOM) + 6 s de fallback
    assert.ok(s >= 24, `levou ${s.toFixed(1)} s`);
  } finally { srv.close(); }
});

test("firefox ML: marcador em script não encerra a espera antes dos cards (cards em 5 s)", opts, async () => {
  const srv = await servir(`<!doctype html><html><body><ol id="g"></ol>
    <script>var aviso = "requires JavaScript";</script><script>${SCRIPT_CARDS}
    setTimeout(() => addCards(20), 5000);
  </script></body></html>`);
  try {
    const html = await paginaNoFirefox(`http://127.0.0.1:${srv.address().port}/`);
    assert.equal(contarCards(html), 20);
  } finally { srv.close(); }
});

test("firefox ML: página que nunca silencia não espera o teto inteiro (cards + mutações a cada 800 ms)", opts, async () => {
  const srv = await servir(`<!doctype html><html><body><ol id="g"></ol><script>${SCRIPT_CARDS}
    addCards(20);
    setInterval(() => document.body.appendChild(document.createElement('div')), 800);
  </script></body></html>`);
  try {
    // mede a partir da primeira requisição da página (início do goto), sem contar o lançamento do Firefox
    // (~12 s sob carga, medido em 21/12): a espera de 15 s é o que o teste precisa provar
    let t0 = 0;
    srv.on("request", () => { if (!t0) t0 = Date.now(); });
    const html = await paginaNoFirefox(`http://127.0.0.1:${srv.address().port}/`);
    assert.ok(t0 > 0, "nenhuma requisição chegou ao servidor local");
    const s = (Date.now() - t0) / 1000;
    assert.equal(contarCards(html), 20);
    // espera de 15 s fixos; o teto (20 s + 6 s de fallback) daria mais de 25 s
    assert.ok(s < 25, `espera levou ${s.toFixed(1)} s`);
  } finally { srv.close(); }
});

test("firefox ML: marcador em script + cards só em 10 s ainda captura os cards", opts, async () => {
  const srv = await servir(`<!doctype html><html><body><ol id="g"></ol>
    <script>var aviso = "requires JavaScript";</script><script>${SCRIPT_CARDS}
    setTimeout(() => addCards(20), 10000);
  </script></body></html>`);
  try {
    const html = await paginaNoFirefox(`http://127.0.0.1:${srv.address().port}/`);
    assert.equal(contarCards(html), 20);
  } finally { srv.close(); }
});

test("firefox ML: 1 card em 1 s e grade completa em 12 s (onda depois do piso de 8 s)", opts, async () => {
  const srv = await servir(`<!doctype html><html><body><ol id="g"></ol><script>${SCRIPT_CARDS}
    addCards(1);
    setTimeout(() => addCards(19), 12000);
  </script></body></html>`);
  try {
    const html = await paginaNoFirefox(`http://127.0.0.1:${srv.address().port}/`);
    assert.equal(contarCards(html), 20);
  } finally { srv.close(); }
});
