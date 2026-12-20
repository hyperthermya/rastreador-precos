// ==UserScript==
// @name         Rastreador: coletor Mercado Livre
// @match        https://lista.mercadolivre.com.br/*
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";
  const RECEPTOR = "http://127.0.0.1:3456/coletar";

  // Layout Nordic: anúncios em JSON dentro de _n.ctx.s["nr"].q("..."), um "polycard" por card.
  function lerJsonEmbutido() {
    const marcador = '_n.ctx.s["nr"].q("';
    const ofertas = [];
    for (const s of document.scripts) {
      const t = s.textContent;
      let ini = t.indexOf(marcador);
      while (ini >= 0) {
        let j = ini + marcador.length;
        while (t[j] !== '"' && j < t.length) j += t[j] === "\\" ? 2 : 1;
        let texto;
        try {
          texto = JSON.parse(`"${t.slice(ini + marcador.length, j)}"`);
        } catch {
          texto = "";
        }
        for (const card of texto.split('"polycard":{').slice(1)) {
          const url = (card.match(/"metadata":\{[^}]*?"url":"([^"]+)"/) || [])[1];
          const tit = (card.match(/"type":"title","id":"title","title":\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1];
          const preco = Number((card.match(/"current_price":\{"value":([\d.]+)/) || [])[1]);
          if (!url || !tit || !(preco > 0)) continue;
          ofertas.push({ titulo: JSON.parse(`"${tit}"`), preco, url: `https://${url}` });
        }
        ini = t.indexOf(marcador, j);
      }
    }
    return ofertas;
  }

  // Alternativa: lê os cards já desenhados na página.
  function lerDom() {
    const ofertas = [];
    for (const card of document.querySelectorAll(".poly-card, li.ui-search-layout__item")) {
      const a = card.querySelector("a.poly-component__title, a[href*='mercadolivre.com.br']");
      const fr = card.querySelector(".poly-price__current .andes-money-amount__fraction, .andes-money-amount__fraction");
      if (!a || !fr) continue;
      const cents = card.querySelector(".andes-money-amount__cents");
      const preco = Number(fr.textContent.replace(/\./g, "") + "." + (cents?.textContent ?? "00"));
      ofertas.push({ titulo: a.textContent.trim(), preco, url: a.href.split("#")[0] });
    }
    return ofertas;
  }

  let ofertas = lerJsonEmbutido();
  if (ofertas.length === 0) ofertas = lerDom();
  if (ofertas.length === 0) return;

  GM_xmlhttpRequest({
    method: "POST",
    url: RECEPTOR,
    headers: { "Content-Type": "application/json" },
    data: JSON.stringify({ pagina: location.href.split("#")[0], ofertas }),
    onload: (r) => console.log("[coletor ML] enviado", ofertas.length, "ofertas, status", r.status),
    onerror: () => console.warn("[coletor ML] receptor local não está rodando"),
  });
})();
