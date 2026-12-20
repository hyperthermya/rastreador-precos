import { test } from "node:test";
import assert from "node:assert/strict";
import { ehDoBrasil, precoDentroDoTeto } from "../sources/aliexpress.js";

test("aliexpress: grupo Bike é só Brasil por padrão; demais grupos aceitam importados", () => {
  assert.equal(ehDoBrasil({ grupo: "Bike" }), true);
  assert.equal(ehDoBrasil({ grupo: "Estufa" }), false);
  assert.equal(ehDoBrasil({ grupo: "Bike", aliexpressDoBrasil: false }), false);
  assert.equal(ehDoBrasil({ grupo: "Estufa", aliexpressDoBrasil: true }), true);
});

test("aliexpress: importado acima de US$ 50 é descartado (câmbio 5.0 -> teto R$ 250)", () => {
  const estufa = { grupo: "Estufa" };
  assert.equal(precoDentroDoTeto(250, estufa, 5.0), true);
  assert.equal(precoDentroDoTeto(250.01, estufa, 5.0), false);
  assert.equal(precoDentroDoTeto(120, estufa, 5.0), true);
});

test("aliexpress: teto em dólar pode ser alterado no produto", () => {
  assert.equal(precoDentroDoTeto(160, { grupo: "Estufa", aliexpressImportadoMaxUSD: 30 }, 5.0), false);
  assert.equal(precoDentroDoTeto(150, { grupo: "Estufa", aliexpressImportadoMaxUSD: 30 }, 5.0), true);
});

test("aliexpress: produto de envio do Brasil não tem teto de importado", () => {
  assert.equal(precoDentroDoTeto(4000, { grupo: "Bike" }, 5.0), true);
});

test("aliexpress: sem câmbio (taxa null) não aplica teto", () => {
  assert.equal(precoDentroDoTeto(9999, { grupo: "Estufa" }, null), true);
});
