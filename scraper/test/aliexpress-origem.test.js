import { test } from "node:test";
import assert from "node:assert/strict";
import { ehDoBrasil, limiteEnvioBrasilUSD, combinarPorLimite, paraBRL } from "../sources/aliexpress.js";

const anuncio = (preco, url) => ({ fonte: "aliexpress", preco, url });

test("aliexpress: grupo Bike é só Brasil por padrão; demais grupos aceitam importados", () => {
  assert.equal(ehDoBrasil({ grupo: "Bike" }), true);
  assert.equal(ehDoBrasil({ grupo: "Estufa" }), false);
  assert.equal(ehDoBrasil({ grupo: "Bike", aliexpressDoBrasil: false }), false);
  assert.equal(ehDoBrasil({ grupo: "Estufa", aliexpressDoBrasil: true }), true);
});

test("aliexpress: limite padrão é US$ 45, sem depender de câmbio", () => {
  assert.equal(limiteEnvioBrasilUSD({ grupo: "Estufa" }), 45);
});

test("aliexpress: limite em US$ pode ser alterado no produto", () => {
  assert.equal(limiteEnvioBrasilUSD({ aliexpressLocalAcimaUSD: 30 }), 30);
});

test("aliexpress: abaixo de US$ 45 entra o que a geral trouxe; acima só o enviado do Brasil", () => {
  const geral = [anuncio(30, "importado-barato"), anuncio(60, "importado-caro")];
  const brasil = [anuncio(70, "br-caro")];
  assert.deepEqual(combinarPorLimite(geral, brasil, 45).map((o) => o.url), ["importado-barato", "br-caro"]);
});

test("aliexpress: item nacional abaixo do limite não some quando a geral não o trouxe", () => {
  const r = combinarPorLimite([anuncio(60, "importado-caro")], [anuncio(20, "br-barato")], 45);
  assert.deepEqual(r.map((o) => o.url), ["br-barato"]);
});

test("aliexpress: o mesmo anúncio nas duas buscas aparece uma vez", () => {
  const r = combinarPorLimite([anuncio(30, "mesmo")], [anuncio(30, "mesmo")], 45);
  assert.deepEqual(r.map((o) => o.url), ["mesmo"]);
});

test("aliexpress: preço igual ao limite não entra pela geral (vale a busca só-Brasil)", () => {
  const r = combinarPorLimite([anuncio(45, "geral-no-limite")], [anuncio(45, "br-no-limite")], 45);
  assert.deepEqual(r.map((o) => o.url), ["br-no-limite"]);
});

test("aliexpress: saída em R$ pelo câmbio do dia, com o valor em US$ preservado", () => {
  const [o] = paraBRL([anuncio(10, "x")], 5.5);
  assert.equal(o.preco, 55);
  assert.equal(o.precoUSD, 10);
});

test("aliexpress: oferta sem URL não colapsa com outras sem URL", () => {
  const r = combinarPorLimite([{ preco: 10 }, { preco: 11 }], [], 45);
  assert.equal(r.length, 2);
});

test("aliexpress: taxa de câmbio é função pura de conversão (preço em US$ x taxa)", () => {
  const [o] = paraBRL([{ preco: 2, url: "u" }], 5.6);
  assert.equal(o.preco, 11.2);
});
