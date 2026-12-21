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

test("aliexpress: sem câmbio o limite é só R$ 200", () => {
  assert.equal(limiteEnvioBrasilBRL({ grupo: "Estufa" }, null), 200);
});

test("aliexpress: limites podem ser alterados no produto", () => {
  assert.equal(limiteEnvioBrasilBRL({ aliexpressLocalAcimaBRL: 100 }, 5.0), 100);
  assert.equal(limiteEnvioBrasilBRL({ aliexpressLocalAcimaUSD: 20 }, 5.0), 100);
});

test("aliexpress: abaixo do limite vale a busca geral; acima só o que é enviado do Brasil", () => {
  const geral = [anuncio(150, "importado-barato"), anuncio(250, "importado-caro")];
  const brasil = [anuncio(180, "br-barato"), anuncio(260, "br-caro")];
  const r = combinarPorLimite(geral, brasil, 200);
  assert.deepEqual(r.map((o) => o.url), ["importado-barato", "br-caro"]);
});

test("aliexpress: importado acima do limite some quando não há equivalente enviado do Brasil", () => {
  const r = combinarPorLimite([anuncio(300, "importado")], [], 200);
  assert.deepEqual(r, []);
});

test("aliexpress: preço igual ao limite vai para a lista só-Brasil, não para a geral", () => {
  const r = combinarPorLimite([anuncio(200, "geral-no-limite")], [anuncio(200, "br-no-limite")], 200);
  assert.deepEqual(r.map((o) => o.url), ["br-no-limite"]);
});

test("aliexpress: sem câmbio o limite é R$ 200 (não há US$ 50 pulando para cima)", () => {
  assert.equal(limiteEnvioBrasilBRL({ grupo: "Estufa" }, null), 200);
  const r = combinarPorLimite([anuncio(199, "geral")], [anuncio(199.5, "br")], 200);
  assert.deepEqual(r.map((o) => o.url), ["geral"]);
});

test("aliexpress: câmbio abaixo de 4,00 faz o termo em dólar virar o limite (3,9 -> R$ 195)", () => {
  assert.equal(limiteEnvioBrasilBRL({ grupo: "Estufa" }, 3.9), 195);
  assert.equal(limiteEnvioBrasilBRL({ grupo: "Estufa" }, 4.0), 200);
});
