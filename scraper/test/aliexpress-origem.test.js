import { test } from "node:test";
import assert from "node:assert/strict";
import { ehDoBrasil, limiteEnvioBrasilBRL, combinarPorLimite } from "../sources/aliexpress.js";

const anuncio = (preco, url) => ({ fonte: "aliexpress", preco, url });

test("aliexpress: grupo Bike é só Brasil por padrão; demais grupos aceitam importados", () => {
  assert.equal(ehDoBrasil({ grupo: "Bike" }), true);
  assert.equal(ehDoBrasil({ grupo: "Estufa" }), false);
  assert.equal(ehDoBrasil({ grupo: "Bike", aliexpressDoBrasil: false }), false);
  assert.equal(ehDoBrasil({ grupo: "Estufa", aliexpressDoBrasil: true }), true);
});

test("aliexpress: limite é o menor entre US$ 50 e R$ 200 (câmbio 5.0 -> R$ 200; câmbio 3.0 -> R$ 150)", () => {
  const estufa = { grupo: "Estufa" };
  assert.equal(limiteEnvioBrasilBRL(estufa, 5.0), 200);
  assert.equal(limiteEnvioBrasilBRL(estufa, 3.0), 150);
});

test("aliexpress: câmbio abaixo de 4,00 faz o termo em dólar virar o limite (3,9 -> R$ 195); 4,00 empata", () => {
  assert.equal(limiteEnvioBrasilBRL({ grupo: "Estufa" }, 3.9), 195);
  assert.equal(limiteEnvioBrasilBRL({ grupo: "Estufa" }, 4.0), 200);
});

test("aliexpress: sem câmbio o limite é só R$ 200", () => {
  assert.equal(limiteEnvioBrasilBRL({ grupo: "Estufa" }, null), 200);
});

test("aliexpress: limites podem ser alterados no produto", () => {
  assert.equal(limiteEnvioBrasilBRL({ aliexpressLocalAcimaBRL: 100 }, 5.0), 100);
  assert.equal(limiteEnvioBrasilBRL({ aliexpressLocalAcimaUSD: 20 }, 5.0), 100);
});

test("aliexpress: abaixo do limite entra o que a geral trouxe; acima só o enviado do Brasil", () => {
  const geral = [anuncio(150, "importado-barato"), anuncio(250, "importado-caro")];
  const brasil = [anuncio(260, "br-caro")];
  assert.deepEqual(combinarPorLimite(geral, brasil, 200).map((o) => o.url), ["importado-barato", "br-caro"]);
});

test("aliexpress: item nacional abaixo do limite não some quando a geral não o trouxe", () => {
  const r = combinarPorLimite([anuncio(300, "importado-caro")], [anuncio(100, "br-barato")], 200);
  assert.deepEqual(r.map((o) => o.url), ["br-barato"]);
});

test("aliexpress: o mesmo anúncio nas duas buscas aparece uma vez", () => {
  const r = combinarPorLimite([anuncio(150, "mesmo")], [anuncio(150, "mesmo")], 200);
  assert.deepEqual(r.map((o) => o.url), ["mesmo"]);
});

test("aliexpress: preço igual ao limite não entra pela geral (vale a busca só-Brasil)", () => {
  const r = combinarPorLimite([anuncio(200, "geral-no-limite")], [anuncio(200, "br-no-limite")], 200);
  assert.deepEqual(r.map((o) => o.url), ["br-no-limite"]);
});
