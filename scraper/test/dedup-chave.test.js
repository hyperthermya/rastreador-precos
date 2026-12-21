import { test } from "node:test";
import assert from "node:assert/strict";
import { chaveOferta } from "../index.js";

const ml = (url, preco = 199.9) => ({ fonte: "mercadolivre", loja: "Mercado Livre", titulo: "Amplificador Fone", preco, url });

test("ML: vendedores diferentes com mesmo título e preço NÃO colapsam (IDs MLB diferentes)", () => {
  const a = ml("https://www.mercadolivre.com.br/amp/p/MLB-1111111");
  const b = ml("https://www.mercadolivre.com.br/amp/p/MLB-2222222");
  assert.notEqual(chaveOferta(a), chaveOferta(b));
});

test("ML: o mesmo anúncio em duas URLs de busca colapsa (mesmo MLB)", () => {
  const a = ml("https://www.mercadolivre.com.br/amp-x/p/MLB1111111?pdp_filters=x");
  const b = ml("https://produto.mercadolivre.com.br/MLB-1111111-amp-x_JM#position=3");
  assert.equal(chaveOferta(a), chaveOferta(b));
});

test("comparador: mesma loja, mesmo preço e título em URLs diferentes colapsa", () => {
  const a = { fonte: "zoom", loja: "Loja Exemplo", titulo: "Amp Fone", preco: 150, url: "https://zoom.com.br/x" };
  const b = { fonte: "buscape", loja: "Loja Exemplo", titulo: "Amp Fone", preco: 150, url: "https://buscape.com.br/y" };
  assert.equal(chaveOferta(a), chaveOferta(b));
});

test("preço 1234.5 e \"1234.5\" são a mesma chave; preço com milhar é outra (sem coerção)", () => {
  const base = { fonte: "zoom", loja: "L", titulo: "T" };
  assert.equal(chaveOferta({ ...base, preco: 1234.5 }), chaveOferta({ ...base, preco: "1234.5" }));
  assert.notEqual(chaveOferta({ ...base, preco: 1299.9 }), chaveOferta({ ...base, preco: "1.299,90" }));
});

test("MLB na URL de outra fonte (query) não vira identidade de anúncio", () => {
  const a = { fonte: "zoom", loja: "Loja X", titulo: "Amp", preco: 150, url: "https://zoom.com.br/x?ref=MLB999" };
  const b = { fonte: "buscape", loja: "Loja X", titulo: "Amp", preco: 150, url: "https://buscape.com.br/y?ref=MLB999" };
  assert.equal(chaveOferta(a), chaveOferta(b));
});

test("chave do ML: mesmo MLB com preços diferentes colapsa (o preço muda entre capturas)", async () => {
  const { chaveOferta } = await import("../index.js");
  const a = chaveOferta({ fonte: "mercadolivre", loja: "Mercado Livre", titulo: "x", preco: 199.9, url: "https://produto.mercadolivre.com.br/MLB-111-x" });
  const b = chaveOferta({ fonte: "mercadolivre", loja: "Mercado Livre", titulo: "x", preco: 179.9, url: "https://produto.mercadolivre.com.br/MLB-111-x" });
  assert.equal(a, b);
});

test("chaveOferta: anuncioId de outra fonte não identifica anúncio do ML", () => {
  const outra = { fonte: "zoom", loja: "Zoom", titulo: "Amplificador", preco: 10, anuncioId: "MLB1234567890" };
  const outra2 = { fonte: "zoom", loja: "Zoom", titulo: "Outro produto", preco: 20, anuncioId: "MLB1234567890" };
  assert.notEqual(chaveOferta(outra), chaveOferta(outra2));
  assert.ok(!chaveOferta(outra).includes("MLB"));
});
