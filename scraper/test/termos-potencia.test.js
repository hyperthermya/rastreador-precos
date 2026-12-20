import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tituloRelevante } from "../lib.js";

const produto = JSON.parse(readFileSync(new URL("../../products.json", import.meta.url), "utf8"))
  .products.find((p) => p.id === "ebike-motor-tongsheng-tsdz8-750w");

test("TSDZ8: título de 750 W é aceito", () => {
  assert.equal(tituloRelevante("Motor Tongsheng TSDZ8 750W 48V", produto), true);
});

test("TSDZ8: títulos de outras potências são excluídos", () => {
  for (const t of ["Motor TSDZ8 1500W", "Motor TSDZ8 1000 W", "Motor TSDZ8 350w", "Motor TSDZ8 500W"]) {
    assert.equal(tituloRelevante(t, produto), false, t);
  }
});
