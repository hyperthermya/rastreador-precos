// Pesquisa de mercado: busca cada item em Mercado Livre e Buscapé (frete
// grátis onde a fonte suporta), comparando marcas — inclusive pros itens que
// JÁ têm marca decidida no products.json, pra você revisar se a escolha
// ainda se sustenta ou se apareceu opção melhor.
//
// Pra isso, remove só as PALAVRAS DE MARCA conhecidas (lista `MARCAS` abaixo)
// dos termos de busca, mantendo as specs (aro, mm, "u-lock" etc) — zerar tudo
// deixa vazar lixo (já vimos isso com raio errado e sensor de moto).
//
// AliExpress fica de fora desta rodada: está bloqueado por anti-bot no
// momento (confirmado — a página redireciona pra tela de "punição"), rodar
// mesmo assim só desperdiça ~45s de timeout por item à toa.
//
// A Amazon entra separada, só como REFERÊNCIA DE TETO DE PREÇO (Prime) — no
// histórico de busca ela é sempre a mais cara, não entra no ranking de
// custo-benefício.
//
// Uso: node pesquisa-marcas.mjs                          (só os itens ainda sem marca)
//      node pesquisa-marcas.mjs --all                     (todos os itens de e-bike)
//      node pesquisa-marcas.mjs --ids=id1,id2 --merge=arquivo.xlsx
//        (pesquisa só os ids informados e MESCLA no arquivo existente — soma
//        linhas novas às abas Resumo/Ofertas sem tocar no resto da planilha,
//        útil depois de decisões pontuais sem refazer tudo)
import { buscar as buscarML } from "./sources/mercadolivre.js";
import { buscar as buscarBuscape } from "./sources/buscape.js";
import { buscarPorTermo as buscarAmazon, fecharBrowser as fecharBrowserAmazon } from "./sources/amazon.js";
import { normalizar } from "./lib.js";
import ExcelJS from "exceljs";
import fs from "node:fs";

const { products } = JSON.parse(fs.readFileSync("../products.json", "utf8"));
const LIMITE_POR_FONTE = 15;
const RODAR_TUDO = process.argv.includes("--all");
const argIds = process.argv.find((a) => a.startsWith("--ids="));
const argMerge = process.argv.find((a) => a.startsWith("--merge="));
const idsExplicitos = argIds ? argIds.slice("--ids=".length).split(",") : null;
const arquivoMerge = argMerge ? argMerge.slice("--merge=".length) : null;
const ARQUIVO_SAIDA = arquivoMerge ?? (RODAR_TUDO ? "pesquisa-marcas-completa.xlsx" : "pesquisa-marcas.xlsx");

// Marcas já usadas/decididas em algum item do catálogo — removidas da busca
// genérica pra comparar entre fabricantes, não só confirmar a marca atual.
const MARCAS = [
  "absolute", "shimano", "kmc", "vzan", "tongsheng", "toseven", "sunshine",
  "kenda", "pirelli", "scorpion", "bremstec", "gvs", "zefal", "rockbros",
  "onipax", "zte", "huawei", "elektroid", "jbd", "daly", "geonav", "basike",
  "inova", "pauher", "kryptonite", "elleven", "high one", "deko", "cmz",
  "gta", "realme", "motorola", "sapim", "schwalbe", "selle royal",
  "sr suntour", "neco", "simera", "eve", "brutus", "nero",
];

function versaoGenerica(produto) {
  const ehMarca = (s) => MARCAS.some((m) => normalizar(s).includes(m));
  const palavrasChave = produto.palavrasChave
    .split(" ")
    .filter((w) => !ehMarca(w))
    .join(" ");
  const termosObrigatorios = (produto.termosObrigatorios ?? [])
    .map((t) => (Array.isArray(t) ? t.filter((alt) => !ehMarca(alt)) : ehMarca(t) ? null : t))
    .filter((t) => t !== null && (!Array.isArray(t) || t.length > 0));
  return { ...produto, palavrasChave, termosObrigatorios };
}

function marcaAtual(produto) {
  const t = normalizar(`${produto.nome} ${produto.palavrasChave}`);
  const achadas = MARCAS.filter((m) => t.includes(m));
  return achadas.length > 0 ? achadas.join(", ") : "(sem marca fixada)";
}

// IDs de itens ainda sem marca fechada — usado no modo padrão (sem --all).
const idsAbertos = [
  "ebike-rotores-203mm",
  "ebike-raios-inox-niples-latao",
  "celula-lifepo4-eve-c33-33140",
  "celula-lifepo4-eve-c40-40135",
  "ebike-bms-16s-lifepo4",
  "ebike-capacete-ciclismo-viseira",
  "ebike-trava-u-lock",
  "ebike-sensores-e-brake",
  "ebike-powerbank-20000mah",
  "ebike-bolsa-alforge-estanque",
];

function media(valores) {
  return valores.reduce((a, b) => a + b, 0) / valores.length;
}

async function pesquisarItem(produtoOriginal) {
  const produto = versaoGenerica(produtoOriginal);
  const marca = marcaAtual(produtoOriginal);
  console.log(`\n=== ${produtoOriginal.nome} === [marca atual: ${marca}]`);

  const [ml, buscape, amazon] = await Promise.allSettled([
    buscarML(produto, { freteGratis: true, limite: LIMITE_POR_FONTE }),
    buscarBuscape(produto, { limite: LIMITE_POR_FONTE }),
    buscarAmazon(produto, { apenasPrime: true, limite: LIMITE_POR_FONTE }),
  ]);

  const ofertas = [];
  const registrar = (fonte, resultado) => {
    if (resultado.status === "fulfilled" && !resultado.value.erro) {
      for (const o of resultado.value.ofertas) ofertas.push({ ...o, fonte });
    } else {
      const msg = resultado.status === "fulfilled" ? resultado.value.erro : resultado.reason.message;
      console.log(`  ${fonte} ERRO: ${msg}`);
    }
  };
  registrar("ML", ml);
  registrar("Buscapé", buscape);

  let resumo = { item: produtoOriginal.nome, marca, ofertas: ofertas.length, media: null, min: null, max: null, melhor: null };

  if (ofertas.length > 0) {
    ofertas.sort((a, b) => a.preco - b.preco);
    for (const o of ofertas) {
      const loja = o.loja && o.loja !== o.fonte ? ` (${o.loja})` : "";
      console.log(`  [${o.fonte.padEnd(10)}] R$ ${o.preco.toFixed(2).padStart(9)}${loja}  ${o.titulo}`);
    }
    const precos = ofertas.map((o) => o.preco);
    resumo.media = media(precos);
    resumo.min = Math.min(...precos);
    resumo.max = Math.max(...precos);
    resumo.melhor = `[${ofertas[0].fonte}] R$ ${ofertas[0].preco.toFixed(2)} — ${ofertas[0].titulo}`;
    console.log(
      `  -> ${ofertas.length} ofertas | média R$ ${resumo.media.toFixed(2)} | ` +
        `mín R$ ${resumo.min.toFixed(2)} | máx R$ ${resumo.max.toFixed(2)}`
    );
    console.log(`  Melhor custo-benefício: ${resumo.melhor}`);
  } else {
    console.log("  (nenhuma oferta em ML/Buscapé)");
  }

  let amazonRef = null;
  if (amazon.status === "fulfilled" && !amazon.value.erro && amazon.value.ofertas.length > 0) {
    amazonRef = [...amazon.value.ofertas].sort((a, b) => a.preco - b.preco)[0];
    console.log(`  [Amazon - referência/teto] R$ ${amazonRef.preco.toFixed(2)}  ${amazonRef.titulo}`);
    ofertas.push({ ...amazonRef, fonte: "Amazon (referência/teto)" });
  } else if (amazon.status === "fulfilled" && amazon.value.erro) {
    console.log(`  Amazon ERRO: ${amazon.value.erro}`);
  } else if (amazon.status === "rejected") {
    console.log(`  Amazon ERRO: ${amazon.reason.message}`);
  }

  return { produto: produtoOriginal, marca, ofertas, resumo };
}

const alvo = idsExplicitos
  ? idsExplicitos.map((id) => products.find((p) => p.id === id)).filter(Boolean)
  : RODAR_TUDO
    ? products.filter((p) => p.id.startsWith("ebike") || p.id.startsWith("celula") || p.id.includes("bicicleta"))
    : idsAbertos.map((id) => products.find((p) => p.id === id)).filter(Boolean);

console.log(`Rodando pesquisa de mercado para ${alvo.length} itens (${RODAR_TUDO ? "todos" : "só os abertos"})...`);

const resultados = [];
for (const produto of alvo) {
  resultados.push(await pesquisarItem(produto));
  await new Promise((r) => setTimeout(r, 1200));
}

await fecharBrowserAmazon();

// ==== Monta (ou mescla n)o .xlsx ====
const colunasResumo = [
  { header: "Item", key: "item", width: 45 },
  { header: "Marca Atual", key: "marca", width: 20 },
  { header: "Ofertas", key: "ofertas", width: 10 },
  { header: "Média (R$)", key: "media", width: 12 },
  { header: "Mín (R$)", key: "min", width: 12 },
  { header: "Máx (R$)", key: "max", width: 12 },
  { header: "Melhor custo-benefício", key: "melhor", width: 70 },
];
const colunasOfertas = [
  { header: "Item", key: "item", width: 45 },
  { header: "Marca Atual do Item", key: "marcaAtual", width: 20 },
  { header: "Fonte", key: "fonte", width: 22 },
  { header: "Loja", key: "loja", width: 18 },
  { header: "Preço (R$)", key: "preco", width: 12 },
  { header: "É a marca já decidida?", key: "ehMarcaAtual", width: 20 },
  { header: "Título", key: "titulo", width: 70 },
  { header: "URL", key: "url", width: 50 },
];

const wb = new ExcelJS.Workbook();
let wsResumo, wsOfertas;

if (arquivoMerge && fs.existsSync(arquivoMerge)) {
  await wb.xlsx.readFile(arquivoMerge);
  wsResumo = wb.getWorksheet("Resumo");
  wsOfertas = wb.getWorksheet("Ofertas");
  // ExcelJS não preserva o mapeamento de colunas por `key` ao reabrir um
  // arquivo existente — sem isso, addRow(objeto) não escreve nas células certas.
  wsResumo.columns = colunasResumo;
  wsOfertas.columns = colunasOfertas;
  // remove linhas antigas dos itens que estamos re-pesquisando (evita duplicar
  // caso o item já existisse na planilha antes da mudança de spec/marca)
  const nomesAlvo = new Set(resultados.map((r) => r.produto.nome));
  for (let i = wsResumo.rowCount; i >= 2; i--) {
    if (nomesAlvo.has(wsResumo.getRow(i).getCell(1).value)) wsResumo.spliceRows(i, 1);
  }
  for (let i = wsOfertas.rowCount; i >= 2; i--) {
    if (nomesAlvo.has(wsOfertas.getRow(i).getCell(1).value)) wsOfertas.spliceRows(i, 1);
  }
  console.log(`\nMesclando ${resultados.length} item(ns) em ${arquivoMerge}...`);
} else {
  wsResumo = wb.addWorksheet("Resumo");
  wsResumo.columns = colunasResumo;
  wsResumo.getRow(1).font = { bold: true };
  wsOfertas = wb.addWorksheet("Ofertas");
  wsOfertas.columns = colunasOfertas;
  wsOfertas.getRow(1).font = { bold: true };
}

for (const { resumo } of resultados) {
  wsResumo.addRow({
    item: resumo.item,
    marca: resumo.marca,
    ofertas: resumo.ofertas,
    media: resumo.media ? Number(resumo.media.toFixed(2)) : null,
    min: resumo.min ? Number(resumo.min.toFixed(2)) : null,
    max: resumo.max ? Number(resumo.max.toFixed(2)) : null,
    melhor: resumo.melhor ?? "(sem ofertas)",
  });
}

for (const { produto, marca, ofertas } of resultados) {
  for (const o of ofertas) {
    const tituloNorm = normalizar(o.titulo);
    const ehAtual = marca !== "(sem marca fixada)" && marca.split(", ").some((m) => tituloNorm.includes(m));
    wsOfertas.addRow({
      item: produto.nome,
      marcaAtual: marca,
      fonte: o.fonte,
      loja: o.loja ?? "",
      preco: Number(o.preco.toFixed(2)),
      ehMarcaAtual: ehAtual ? "sim" : "",
      titulo: o.titulo,
      url: o.url,
    });
  }
}

await wb.xlsx.writeFile(ARQUIVO_SAIDA);
console.log(`\nPlanilha gerada: ${ARQUIVO_SAIDA}`);
