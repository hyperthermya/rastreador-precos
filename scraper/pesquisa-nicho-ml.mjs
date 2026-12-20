// Pesquisa de nicho no Mercado Livre (uso pessoal): para cada termo, abre a busca num
// navegador headless e lê de cada card: título, preço, "vendidos", loja oficial, frete grátis.
// Saída: notas/nicho-ml-<data>.json + resumo no console.
// Uso: node pesquisa-nicho-ml.mjs "estanho solda 60/40" "malha dessoldadora" ...
//      (sem argumentos usa a lista PADRAO abaixo)
import puppeteer from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normalizar } from "./lib.js";

puppeteer.use(StealthPlugin());

const PADRAO = [
  "estanho solda 60/40",
  "malha dessoldadora",
  "fluxo de solda pasta",
  "pinça esd antiestática",
  "fita kapton",
  "protoboard 830 pontos",
  "kit jumper arduino",
  "sensor ds18b20",
  "módulo esp32 devkit",
  "borne terminal wago",
];

const termos = process.argv.slice(2).length ? process.argv.slice(2) : PADRAO;
const slug = (t) => normalizar(t).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// "+1 mil vendidos" -> 1000 ; "+500 vendidos" -> 500 ; "12 vendidos" -> 12
function parseVendidos(txt) {
  const m = txt.match(/\+?\s*(\d+(?:[.,]\d+)?)\s*(mil|k)?\s*vendidos?/i);
  if (!m) return null;
  let n = parseFloat(m[1].replace(".", "").replace(",", "."));
  if (m[2]) n *= 1000;
  return Math.round(n);
}

async function lerBusca(page, termo) {
  await page.goto(`https://lista.mercadolivre.com.br/${slug(termo)}`, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
  // o ML serve primeiro uma página de desafio JS que recarrega sozinha (frame "detached"):
  // tenta ler os cards até a página estabilizar
  let prontos = 0;
  for (let t = 0; t < 12 && !prontos; t++) {
    await espera(2500);
    prontos = await page
      .evaluate(() => document.querySelectorAll(".poly-card, li.ui-search-layout__item").length)
      .catch(() => 0);
  }
  if (!prontos) throw new Error("nenhum card após esperar (bloqueio ou layout novo)");
  const cards = await page.evaluate(() => {
    const els = [...document.querySelectorAll(".poly-card, li.ui-search-layout__item")];
    return els.map((el) => {
      const a = el.querySelector("a[href*='mercadolivre.com']");
      const preco = el.querySelector(".poly-price__current .andes-money-amount__fraction, .andes-money-amount__fraction");
      const cents = el.querySelector(".poly-price__current .andes-money-amount__cents, .andes-money-amount__cents");
      return {
        titulo: (el.querySelector(".poly-component__title, .poly-box a, h2, h3")?.innerText || "").trim(),
        url: a?.href?.split("#")[0] || "",
        precoTxt: preco ? `${preco.innerText}${cents ? "," + cents.innerText : ",00"}` : "",
        loja: (el.querySelector(".poly-component__seller")?.innerText || "").trim(),
        texto: el.innerText.replace(/\s+/g, " "),
      };
    });
  });
  return cards
    .map((c) => ({
      titulo: c.titulo,
      url: c.url,
      preco: Number(c.precoTxt.replace(/\./g, "").replace(",", ".")) || null,
      vendidos: parseVendidos(c.texto),
      maisVendido: /MAIS VENDIDO/.test(c.texto),
      patrocinado: /\bAd\s*$/.test(c.texto.trim()),
      nota: Number((c.texto.match(/\s([1-5][.,]\d)\s+R\$/) || [])[1]?.replace(",", ".")) || null,
      loja: c.loja.replace(/^por\s+/i, ""),
      freteGratis: /gr[aá]tis/i.test(c.texto),
    }))
    .filter((c) => c.titulo && c.preco)
    .filter((c, i, a) => a.findIndex((x) => x.url.split("?")[0] === c.url.split("?")[0]) === i);
}

// "+X vendidos" só aparece na página do produto (a busca não mostra)
async function vendidosDoProduto(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
  for (let t = 0; t < 6; t++) {
    await espera(2000);
    const txt = await page.evaluate(() => document.body.innerText).catch(() => "");
    if (txt.length > 500) return parseVendidos(txt.match(/.{0,20}vendidos?/i)?.[0] ?? "");
  }
  return null;
}

const mediana = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
const resultado = {};
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.setExtraHTTPHeaders({ "Accept-Language": "pt-BR,pt;q=0.9" });
  await page.goto("https://www.mercadolivre.com.br/", { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
  await espera(1500);
  for (const termo of termos) {
    try {
      const itens = await lerBusca(page, termo);
      const orgs = itens.filter((i) => !i.patrocinado).slice(0, 4);
      for (const it of orgs) {
        it.vendidos = await vendidosDoProduto(page, it.url);
        await espera(2000 + Math.random() * 1500);
      }
      resultado[termo] = itens;
      const precos = itens.map((i) => i.preco);
      const comVenda = itens.filter((i) => i.vendidos != null);
      const top = [...comVenda].sort((a, b) => b.vendidos - a.vendidos)[0];
      console.log(
        `\n== ${termo}: ${itens.length} anúncios | mediana R$ ${mediana(precos)?.toFixed(2)} | ` +
          `selo MAIS VENDIDO: ${itens.filter((i) => i.maisVendido).length} | patrocinados: ${itens.filter((i) => i.patrocinado).length} | ` +
          `top-4 orgânicos com vendas lidas: ${comVenda.length} (>=100: ${comVenda.filter((i) => i.vendidos >= 100).length})`
      );
      if (top) console.log(`   mais vendido: ${top.vendidos}+ — R$ ${top.preco} — ${top.titulo.slice(0, 70)}`);
    } catch (e) {
      resultado[termo] = { erro: e.message };
      console.log(`\n== ${termo}: ERRO ${e.message}`);
    }
    // ritmo humano, evita bloqueio; PAUSA_S=90 node ... aumenta o intervalo entre termos
    await espera((Number(process.env.PAUSA_S) || 3) * 1000 + Math.random() * 2000);
  }
} finally {
  await browser.close();
}
const dir = fileURLToPath(new URL("../notas/", import.meta.url));
mkdirSync(dir, { recursive: true });
const arq = `${dir}nicho-ml-${new Date().toISOString().slice(0, 10)}.json`;
writeFileSync(arq, JSON.stringify(resultado, null, 2));
console.log(`\nsalvo em ${arq}`);
