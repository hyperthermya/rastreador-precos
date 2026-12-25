// Aviso de saúde no topo do painel. Lê data/latest.json (o mesmo que app.js usa).
// Regras por produto:
//   - "sem coleta": nenhuma oferta com preço;
//   - "preço antigo": a oferta mais recente tem coletadoEm com mais de 72 h;
//   - "ok": caso contrário.
// Fonte pulada NÃO conta como saudável: aparece à parte, como "fonte sem coleta".
(function (raiz) {
  const LIMITE_H = 72;

  function horasDesde(iso, agora) {
    const t = Date.parse(iso);
    return Number.isFinite(t) ? (agora - t) / 36e5 : Infinity;
  }

  function estadoProduto(p, agora) {
    // preço pode vir como string em algum caminho: converte antes de validar
    const ofertas = (p.ofertas ?? []).filter((o) => o.preco != null && Number.isFinite(Number(o.preco)));
    if (!ofertas.length) return "sem coleta";
    const maisRecente = ofertas.reduce((m, o) => (o.coletadoEm && o.coletadoEm > (m ?? "") ? o.coletadoEm : m), null);
    if (maisRecente === null || horasDesde(maisRecente, agora) > LIMITE_H) return "preço antigo";
    return "ok";
  }

  function resumo(latest, agora) {
    const r = { total: 0, semColeta: 0, precoAntigo: 0, fontesPuladas: [], fontesFalhando: [] };
    const puladas = {};
    const falhando = {};
    for (const p of Object.values(latest.produtos ?? {})) {
      r.total++;
      const estado = estadoProduto(p, agora);
      if (estado === "sem coleta") r.semColeta++;
      if (estado === "preço antigo") r.precoAntigo++;
      for (const [fonte, st] of Object.entries(p.fontes ?? {})) {
        if (st.pulada) puladas[fonte] = (puladas[fonte] ?? 0) + 1;
        if (st.ok === false) falhando[fonte] = (falhando[fonte] ?? 0) + 1;
      }
    }
    r.fontesPuladas = Object.keys(puladas).sort();
    r.fontesFalhando = Object.keys(falhando).sort();
    return r;
  }

  function textoAviso(r) {
    const partes = [];
    if (r.semColeta) partes.push(`${r.semColeta} produto(s) sem coleta`);
    if (r.precoAntigo) partes.push(`${r.precoAntigo} com preço antigo (mais de ${LIMITE_H} h)`);
    if (r.fontesPuladas.length) partes.push(`fontes sem coleta: ${r.fontesPuladas.join(", ")}`);
    if (r.fontesFalhando.length) partes.push(`fontes com falha: ${r.fontesFalhando.join(", ")}`);
    return partes.join(" · ");
  }

  const api = { estadoProduto, resumo, textoAviso, LIMITE_H };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }

  // navegador: mostra o aviso só quando há algo a dizer
  const css = document.createElement("style");
  css.textContent = `
    .aviso-saude {
      position: sticky; top: 0; z-index: 99;
      padding: .6rem 1rem; font-size: .85rem; line-height: 1.4;
      background: #3a2d1d; color: #ffe9c7; border-bottom: 1px solid #7a5b3b;
    }
  `;
  document.head.appendChild(css);
  fetch("data/latest.json?t=" + Date.now(), { cache: "no-store" })
    .then((x) => x.json())
    .then((latest) => {
      const texto = textoAviso(resumo(latest, Date.now()));
      if (!texto) return;
      const el = document.createElement("div");
      el.className = "aviso-saude";
      el.setAttribute("role", "status");
      el.textContent = texto;
      document.body.prepend(el);
    })
    .catch(() => { /* sem dados: app.js já mostra o erro */ });
})(this);
