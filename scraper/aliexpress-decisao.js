// Decisões do runner do AliExpress, em funções puras (testáveis sem rede nem navegador).
// Regras vigentes (22/12): falha mantém as ofertas antigas marcadas como desatualizadas
// (decisão do dono, 4aeddd6); zero ofertas com sucesso também mantém as antigas (D-16);
// o campo `em` é a data da última coleta boa, ou a da rodada se nunca houve uma.

// Exceção vinda de buscar() vira texto não vazio (a326c58, b8dedf4).
export function erroDeExcecao(e) {
  return e?.message || String(e) || "erro desconhecido";
}

// r: resultado de buscar() ({ erro } ou { ofertas }); antigas: ofertas anteriores já marcadas desatualizado.
export function decidirResultadoAliexpress(r, antigas, emAntiga, agora) {
  if (r.erro) {
    return { ok: false, erro: r.erro, em: emAntiga ?? agora, ofertas: antigas };
  }
  if (r.ofertas.length === 0 && antigas.length > 0) {
    return { ok: true, em: emAntiga ?? agora, ofertas: antigas, mantidas: antigas.length };
  }
  return { ok: true, em: agora, ofertas: r.ofertas };
}
