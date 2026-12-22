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
  // zero ofertas sem antigas: não é coleta com dado, então 'em' segue a última coleta com dado (D-13)
  if (r.ofertas.length === 0) return { ok: true, em: emAntiga ?? agora, ofertas: r.ofertas };
  return { ok: true, em: agora, ofertas: r.ofertas };
}

// Disjuntor do navegador (D-17): exceções seguidas de buscar() (navegador não abre, página não cria)
// significam que o ambiente está quebrado, não o produto. Após LIMITE_FALHAS_NAVEGADOR seguidas, o
// runner para de tentar e marca o restante como falha, em vez de gastar cada produto num lançamento.
export const LIMITE_FALHAS_NAVEGADOR = 5;
export function deveDesistirDoNavegador(falhasSeguidas, limite = LIMITE_FALHAS_NAVEGADOR) {
  return falhasSeguidas >= limite;
}
