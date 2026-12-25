// Aviso no topo do painel: fonte parada há mais de 48 h, ou fonte sem link configurado.
// Lê data/latest.json (o mesmo que app.js usa). Não depende de chave nem de serviço externo.
// Uma fonte entra no aviso quando, em pelo menos metade dos produtos, ela falhou
// ou não tem link configurado, E o último sucesso dela (se houve) tem mais de 48 h.
(() => {
  const LIMITE_H = 48;
  const LIMITE_FRACAO = 0.5;
  const NOMES = {
    mercadolivre: "Mercado Livre",
    amazon: "Amazon",
    pelando: "Pelando",
    promobit: "Promobit",
    zoom: "Zoom",
    buscape: "Buscapé",
    aliexpress: "AliExpress",
  };

  const css = document.createElement("style");
  css.textContent = `
    .aviso-fontes {
      position: sticky; top: 0; z-index: 99;
      padding: .6rem 1rem; font-size: .85rem; line-height: 1.4;
      background: #3a1d1d; color: #ffd9d9; border-bottom: 1px solid #7a3b3b;
    }
    .aviso-fontes strong { color: #fff; }
  `;
  document.head.appendChild(css);

  function analisar(latest) {
    const produtos = Object.values(latest.produtos ?? {});
    const total = produtos.length;
    const falhas = {};    // fonte -> nº de produtos com ok === false
    const semLink = {};   // fonte -> nº de produtos pulada sem nenhum sucesso anterior
    const ultimoOk = {};  // fonte -> data ISO do sucesso mais recente

    for (const p of produtos) {
      for (const [fonte, st] of Object.entries(p.fontes ?? {})) {
        if (st.ultimoOkEm && (!ultimoOk[fonte] || st.ultimoOkEm > ultimoOk[fonte])) {
          ultimoOk[fonte] = st.ultimoOkEm;
        }
        if (st.ok === false) falhas[fonte] = (falhas[fonte] ?? 0) + 1;
        if (st.pulada && !st.ultimoOkEm) semLink[fonte] = (semLink[fonte] ?? 0) + 1;
      }
    }

    const paradas = [];
    if (total === 0) return paradas;
    for (const fonte of new Set([...Object.keys(falhas), ...Object.keys(semLink)])) {
      const n = Math.max(falhas[fonte] ?? 0, semLink[fonte] ?? 0);
      if (n / total < LIMITE_FRACAO) continue;
      const ultimo = ultimoOk[fonte];
      const horas = ultimo ? (Date.now() - Date.parse(ultimo)) / 36e5 : Infinity;
      if (horas <= LIMITE_H) continue;
      paradas.push({
        nome: NOMES[fonte] ?? fonte,
        texto: Number.isFinite(horas)
          ? `sem coleta há ${Math.floor(horas / 24)} dia(s)`
          : "nenhum produto com link configurado",
      });
    }
    return paradas;
  }

  function mostrar(paradas) {
    if (!paradas.length) return;
    const el = document.createElement("div");
    el.className = "aviso-fontes";
    el.setAttribute("role", "status");
    el.innerHTML = paradas
      .map((p) => `<strong>${p.nome}</strong>: ${p.texto}`)
      .join(" · ") + " — o preço dessas fontes pode estar defasado.";
    document.body.prepend(el);
  }

  fetch("data/latest.json?t=" + Date.now(), { cache: "no-store" })
    .then((r) => r.json())
    .then((latest) => mostrar(analisar(latest)))
    .catch(() => { /* sem dados: não mostra aviso; app.js já mostra o erro */ });
})();
