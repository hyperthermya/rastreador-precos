// Pesquisa completa do catálogo de e-bike: pra cada componente, coleta até
// 10 preços (Mercado Livre, frete grátis — fonte mais estável das 3 que
// temos), calcula média bruta, remove outliers estatísticos (método IQR) e
// recalcula a média "limpa". Monta planilha final: componente, marca
// recomendada, preço médio, pontos de preço coletados.
//
// Por que só ML aqui: Amazon e AliExpress exigem navegador com "aquecimento"
// de sessão e sofrem bloqueio intermitente mesmo assim (documentado em
// sources/amazon.js e sources/aliexpress.js) — pra 67 itens em sequência,
// isso seria muitas horas com alta taxa de falha. ML sozinho já cobre bem
// os 10 pontos de preço por item com uma fonte confiável.
import { buscar as buscarML } from "./sources/mercadolivre.js";
import { normalizar } from "./lib.js";
import ExcelJS from "exceljs";
import fs from "node:fs";

const { products } = JSON.parse(fs.readFileSync("../products.json", "utf8"));
const PONTOS_POR_ITEM = 10;
const ARQUIVO_SAIDA = "pesquisa-completa-90-componentes.xlsx";

const MARCAS_CONHECIDAS = [
  "absolute", "shimano", "kmc", "vzan", "tongsheng", "toseven", "sunshine",
  "kenda", "pirelli", "scorpion", "bremstec", "gvs", "zefal", "rockbros",
  "onipax", "zte", "huawei", "elektroid", "jbd", "daly", "elleven",
  "high one", "deko", "cmz", "gta", "realme", "motorola", "sapim",
  "schwalbe", "selle royal", "sr suntour", "neco", "simera", "eve", "brutus",
  "nero", "sunrace", "continental", "maxxis", "fizik", "prologo", "tsw",
  "zoom",
];

function marcaRecomendada(produto) {
  const t = normalizar(`${produto.nome} ${produto.palavrasChave}`);
  const achadas = MARCAS_CONHECIDAS.filter((m) => t.includes(m));
  return achadas.length > 0 ? achadas.join(", ") : "(sem marca fixada)";
}

function media(valores) {
  return valores.reduce((a, b) => a + b, 0) / valores.length;
}

function desvioPadrao(valores) {
  if (valores.length < 2) return 0;
  const m = media(valores);
  const variancia = valores.reduce((soma, v) => soma + (v - m) ** 2, 0) / (valores.length - 1);
  return Math.sqrt(variancia);
}

// Remove outliers pelo método IQR (1.5x o intervalo interquartil) — mais
// robusto que z-score pra amostras pequenas (~10 pontos) e não assume
// distribuição normal dos preços.
function removerOutliersIQR(valores) {
  if (valores.length < 4) return { limpos: [...valores], outliers: [] };
  const ordenados = [...valores].sort((a, b) => a - b);
  const q1 = percentil(ordenados, 25);
  const q3 = percentil(ordenados, 75);
  const iqr = q3 - q1;
  const limiteInferior = q1 - 1.5 * iqr;
  const limiteSuperior = q3 + 1.5 * iqr;
  const limpos = [];
  const outliers = [];
  for (const v of valores) {
    if (v < limiteInferior || v > limiteSuperior) outliers.push(v);
    else limpos.push(v);
  }
  return { limpos, outliers };
}

function percentil(ordenados, p) {
  const idx = (p / 100) * (ordenados.length - 1);
  const baixo = Math.floor(idx);
  const alto = Math.ceil(idx);
  if (baixo === alto) return ordenados[baixo];
  return ordenados[baixo] + (ordenados[alto] - ordenados[baixo]) * (idx - baixo);
}

async function pesquisarComponente(produto) {
  const marca = marcaRecomendada(produto);
  const r = await buscarML(produto, { freteGratis: true, limite: PONTOS_POR_ITEM });
  if (r.erro || r.ofertas.length === 0) {
    return { produto, marca, precos: [], limpos: [], outliers: [], erro: r.erro ?? "sem ofertas" };
  }
  const precos = r.ofertas.map((o) => o.preco);
  const { limpos, outliers } = removerOutliersIQR(precos);
  return { produto, marca, precos, limpos, outliers, ofertas: r.ofertas };
}

const alvo = products.filter(
  (p) => p.id.startsWith("ebike") || p.id.startsWith("celula") || p.id.includes("bicicleta")
);

console.log(`Pesquisando ${alvo.length} componentes (${PONTOS_POR_ITEM} preços cada, Mercado Livre)...`);

const resultados = [];
let i = 0;
for (const produto of alvo) {
  i++;
  process.stdout.write(`[${i}/${alvo.length}] ${produto.nome.slice(0, 60)}... `);
  const r = await pesquisarComponente(produto);
  if (r.erro) {
    console.log(`ERRO: ${r.erro}`);
  } else {
    const outlierTxt = r.outliers.length > 0 ? `, ${r.outliers.length} outlier(s) removido(s)` : "";
    console.log(
      `${r.precos.length} preços, média limpa R$ ${media(r.limpos).toFixed(2)}${outlierTxt}`
    );
  }
  resultados.push(r);
  await new Promise((res) => setTimeout(res, 1000));
}

// ==== Monta o .xlsx ====
const wb = new ExcelJS.Workbook();

const wsResumo = wb.addWorksheet("Resumo por Componente");
wsResumo.columns = [
  { header: "Componente", key: "componente", width: 50 },
  { header: "Marca Recomendada", key: "marca", width: 22 },
  { header: "Pontos de Preço Coletados", key: "qtd", width: 14 },
  { header: "Preço Médio Bruto (R$)", key: "mediaBruta", width: 18 },
  { header: "Desvio Padrão Bruto", key: "desvioBruto", width: 16 },
  { header: "Outliers Removidos", key: "qtdOutliers", width: 14 },
  { header: "Preço Médio Limpo (R$)", key: "mediaLimpa", width: 18 },
  { header: "Preço Mín (limpo)", key: "min", width: 14 },
  { header: "Preço Máx (limpo)", key: "max", width: 14 },
  { header: "Todos os Preços Coletados", key: "listaPrecos", width: 60 },
];
wsResumo.getRow(1).font = { bold: true };

for (const r of resultados) {
  wsResumo.addRow({
    componente: r.produto.nome,
    marca: r.marca,
    qtd: r.precos.length,
    mediaBruta: r.precos.length ? Number(media(r.precos).toFixed(2)) : null,
    desvioBruto: r.precos.length >= 2 ? Number(desvioPadrao(r.precos).toFixed(2)) : null,
    qtdOutliers: r.outliers.length,
    mediaLimpa: r.limpos.length ? Number(media(r.limpos).toFixed(2)) : null,
    min: r.limpos.length ? Number(Math.min(...r.limpos).toFixed(2)) : null,
    max: r.limpos.length ? Number(Math.max(...r.limpos).toFixed(2)) : null,
    listaPrecos: r.precos.map((p) => `R$${p.toFixed(2)}`).join(", ") || r.erro,
  });
}

const wsOfertas = wb.addWorksheet("Ofertas Detalhadas");
wsOfertas.columns = [
  { header: "Componente", key: "componente", width: 50 },
  { header: "Preço (R$)", key: "preco", width: 12 },
  { header: "É Outlier?", key: "outlier", width: 12 },
  { header: "Título do Anúncio", key: "titulo", width: 70 },
  { header: "URL", key: "url", width: 50 },
];
wsOfertas.getRow(1).font = { bold: true };
for (const r of resultados) {
  if (!r.ofertas) continue;
  for (const o of r.ofertas) {
    wsOfertas.addRow({
      componente: r.produto.nome,
      preco: Number(o.preco.toFixed(2)),
      outlier: r.outliers.includes(o.preco) ? "sim" : "não",
      titulo: o.titulo,
      url: o.url,
    });
  }
}

const wsStats = wb.addWorksheet("Estatísticas Gerais");
wsStats.columns = [
  { header: "Métrica", key: "metrica", width: 40 },
  { header: "Valor", key: "valor", width: 20 },
];
wsStats.getRow(1).font = { bold: true };
const totalPontos = resultados.reduce((s, r) => s + r.precos.length, 0);
const totalOutliers = resultados.reduce((s, r) => s + r.outliers.length, 0);
const componentesSemDados = resultados.filter((r) => r.precos.length === 0).length;
wsStats.addRow({ metrica: "Total de componentes pesquisados", valor: resultados.length });
wsStats.addRow({ metrica: "Total de pontos de preço coletados", valor: totalPontos });
wsStats.addRow({ metrica: "Total de outliers removidos (IQR)", valor: totalOutliers });
wsStats.addRow({ metrica: "% outliers sobre total coletado", valor: `${((totalOutliers / totalPontos) * 100).toFixed(1)}%` });
wsStats.addRow({ metrica: "Componentes sem nenhuma oferta encontrada", valor: componentesSemDados });
wsStats.addRow({ metrica: "Método de exclusão de outliers", valor: "IQR (1.5x intervalo interquartil)" });
wsStats.addRow({ metrica: "Fonte de preços", valor: "Mercado Livre (frete grátis)" });

await wb.xlsx.writeFile(ARQUIVO_SAIDA);
console.log(`\nPlanilha gerada: ${ARQUIVO_SAIDA}`);
console.log(`Total: ${resultados.length} componentes, ${totalPontos} pontos de preço, ${totalOutliers} outliers removidos.`);
