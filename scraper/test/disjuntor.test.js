// Disjuntor do coletor: testes com fonte falsa, sem rede.
import test from "node:test";
import assert from "node:assert/strict";
import { buscarComDisjuntor, zerarEstadoDaRodada, PULADA_NA_RODADA } from "../index.js";

const produto = { id: "p", palavrasChave: "x" };

// fonte falsa que sempre responde 403: conta como bloqueio
function fonteBloqueada() {
  const fonte = { chamadas: 0 };
  fonte.mod = {
    buscar: async () => {
      fonte.chamadas++;
      throw new Error("mercadolivre bloqueado (403)");
    },
  };
  return fonte;
}

test("disjuntor: após 3 bloqueios seguidos a fonte não é mais chamada, e o contador não volta a zero", async () => {
  zerarEstadoDaRodada();
  const f = fonteBloqueada();
  for (let i = 0; i < 3; i++) {
    await assert.rejects(buscarComDisjuntor("fonteX", f.mod, produto), /bloqueado \(403\)/);
  }
  assert.equal(f.chamadas, 3);
  // o 4º e o 5º produto são pulados pelo disjuntor, sem chamar a fonte
  await assert.rejects(buscarComDisjuntor("fonteX", f.mod, produto), (e) => e.message === PULADA_NA_RODADA);
  await assert.rejects(buscarComDisjuntor("fonteX", f.mod, produto), (e) => e.message === PULADA_NA_RODADA);
  assert.equal(f.chamadas, 3, "a pulada pelo disjuntor não pode zerar o contador nem chamar a fonte");
  zerarEstadoDaRodada();
});

test("zerarEstadoDaRodada reabre a fonte para uma nova rodada no mesmo processo", async () => {
  zerarEstadoDaRodada();
  const f = fonteBloqueada();
  for (let i = 0; i < 3; i++) await assert.rejects(buscarComDisjuntor("fonteY", f.mod, produto));
  zerarEstadoDaRodada();
  await assert.rejects(buscarComDisjuntor("fonteY", f.mod, produto), /bloqueado \(403\)/);
  assert.equal(f.chamadas, 4, "depois de zerar, a fonte volta a ser chamada");
  zerarEstadoDaRodada();
});
