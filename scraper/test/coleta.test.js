// Coleta de um produto com fontes falsas: sem rede.
import test from "node:test";
import assert from "node:assert/strict";
import { coletarProduto } from "../index.js";

const produto = {
  id: "p1", nome: "Sensor", grupo: "Estufa", subgrupo: "Sensores",
  palavrasChave: "sensor", precoAlvo: 10, precoMin: 2, precoMax: 50, termosObrigatorios: ["sensor"],
};
const agora = Date.parse("2026-12-25T12:00:00.000Z");
const iso = (ms) => new Date(ms).toISOString();

test("fonte que volta sem nenhuma oferta mantém a oferta de 1 h atrás, não marcada desatualizada", async () => {
  const anterior = {
    ofertas: [{ fonte: "zoom", titulo: "Sensor DS18B20", preco: 12, url: "https://z/1", coletadoEm: iso(agora - 3600e3) }],
    fontes: { zoom: { ok: true, ultimoOkEm: iso(agora - 3600e3) } },
  };
  const fontes = { zoom: { buscar: async () => ({ ofertas: [] }) } };
  const r = await coletarProduto(produto, anterior, iso(agora), fontes);
  assert.equal(r.ofertas.length, 1);
  assert.equal(r.ofertas[0].preco, 12);
  assert.ok(!r.ofertas[0].desatualizado, "dado de 1 h atrás não pode aparecer como desatualizado");
  assert.equal(r.fontes.zoom.ok, true);
});

test("fonte sem nenhuma oferta e sem coleta recente: a oferta antiga sai marcada como desatualizada", async () => {
  const anterior = {
    ofertas: [{ fonte: "zoom", titulo: "Sensor DS18B20", preco: 12, url: "https://z/1", coletadoEm: iso(agora - 30 * 3600e3) }],
    fontes: { zoom: { ok: true, ultimoOkEm: iso(agora - 30 * 3600e3) } },
  };
  const fontes = { zoom: { buscar: async () => ({ ofertas: [] }) } };
  const r = await coletarProduto(produto, anterior, iso(agora), fontes);
  assert.equal(r.ofertas[0].desatualizado, true);
});
