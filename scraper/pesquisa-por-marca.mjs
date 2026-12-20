// Pesquisa de preços POR MARCA: pra cada componente, busca as marcas mais
// conceituadas separadamente (10 itens por marca), monta uma planilha com
// preço médio por marca e por componente. Complementa o pesquisa-marcas.mjs
// (que compara marcas misturadas) — aqui cada marca fica isolada e completa.
//
// Fontes: Mercado Livre (frete grátis) + Amazon (Prime, só referência de teto,
// fora da média). AliExpress tentado mas normalmente bloqueado por anti-bot —
// erros são logados, não interrompem a rodada.
import { buscar as buscarML } from "./sources/mercadolivre.js";
import { buscarPorTermo as buscarAmazon, fecharBrowser as fecharBrowserAmazon } from "./sources/amazon.js";
import { buscar as buscarAli, fecharBrowser as fecharBrowserAli } from "./sources/aliexpress.js";
import ExcelJS from "exceljs";
import fs from "node:fs";

const ITENS_POR_MARCA = 10;
const ARQUIVO_SAIDA = "pesquisa-por-marca.xlsx";

// Componentes com paisagem de marca clara pra comparar, e as marcas mais
// conceituadas de cada categoria (mistura marcas já usadas no projeto +
// concorrentes reconhecidos no mercado brasileiro de peças de bike).
const COMPONENTES = [
  {
    categoria: "Trava U-Lock",
    palavraBase: "trava u-lock bicicleta",
    termoCategoria: ["u-lock", "cadeado", "tranca"],
    precoMin: 20,
    precoMax: 400,
    marcas: ["Elleven", "Pauher", "Kryptonite", "GTA", "Absolute"],
  },
  {
    categoria: "Capacete de Ciclismo",
    palavraBase: "capacete ciclismo bike",
    termoCategoria: ["capacete"],
    precoMin: 30,
    precoMax: 500,
    marcas: ["Deko", "High One", "GTA", "CMZ", "Absolute"],
  },
  {
    categoria: "Pneu Aro 26",
    palavraBase: "pneu bicicleta aro 26",
    termoCategoria: ["pneu"],
    precoMin: 30,
    precoMax: 400,
    marcas: ["Kenda", "Pirelli", "Continental", "Maxxis", "Schwalbe"],
  },
  {
    categoria: "Corrente 8v",
    palavraBase: "corrente bicicleta 8v",
    termoCategoria: ["corrente"],
    precoMin: 20,
    precoMax: 250,
    marcas: ["KMC", "Shimano", "Sunrace"],
  },
  {
    categoria: "Cassete 8v",
    palavraBase: "cassete bicicleta 8v",
    termoCategoria: ["cassete"],
    precoMin: 30,
    precoMax: 300,
    marcas: ["Sunshine", "Shimano", "Sunrace"],
  },
  {
    categoria: "Rotor de Freio 203mm",
    palavraBase: "rotor disco freio bicicleta 203mm",
    termoCategoria: ["rotor", "disco"],
    precoMin: 20,
    precoMax: 250,
    marcas: ["Absolute", "High One", "Shimano"],
  },
  {
    categoria: "Selim",
    palavraBase: "selim bicicleta gel",
    termoCategoria: ["selim"],
    precoMin: 20,
    precoMax: 400,
    marcas: ["Absolute", "Selle Royal", "Fizik", "Prologo"],
  },
  {
    categoria: "Aros Aro 26",
    palavraBase: "aro bicicleta 26 parede dupla",
    termoCategoria: ["aro"],
    precoMin: 40,
    precoMax: 400,
    marcas: ["VZAN", "Absolute", "TSW"],
  },
  {
    categoria: "Pastilhas de Freio",
    palavraBase: "pastilha freio bicicleta sinterizada",
    termoCategoria: ["pastilha"],
    precoMin: 15,
    precoMax: 200,
    marcas: ["Absolute", "Bremstec", "Shimano"],
  },
  {
    categoria: "Suspensão Dianteira Aro 26",
    palavraBase: "garfo suspensao bicicleta aro 26 100mm",
    termoCategoria: ["garfo", "suspensao", "suspensão"],
    precoMin: 100,
    precoMax: 800,
    marcas: ["Absolute", "SR Suntour", "Zoom"],
  },
];

function media(valores) {
  return valores.reduce((a, b) => a + b, 0) / valores.length;
}

async function buscarMarca(categoria, marca, produtoBase) {
  const produto = {
    ...produtoBase,
    palavrasChave: `${marca} ${produtoBase.palavraBase}`,
    termosObrigatorios: [
      normalizarBusca(marca),
      produtoBase.termoCategoria.map(normalizarBusca),
    ],
  };

  const [ml, amazon, ali] = await Promise.allSettled([
    buscarML(produto, { freteGratis: true, limite: ITENS_POR_MARCA }),
    buscarAmazon(produto, { apenasPrime: true, limite: 5 }),
    buscarAli(produto, { freteGratis: true, limite: 5 }),
  ]);

  const ofertasML = ml.status === "fulfilled" && !ml.value.erro ? ml.value.ofertas : [];
  const erroML = ml.status === "fulfilled" ? ml.value.erro : ml.reason?.message;
  const ofertasAmazon = amazon.status === "fulfilled" && !amazon.value.erro ? amazon.value.ofertas : [];
  const erroAmazon = amazon.status === "fulfilled" ? amazon.value.erro : amazon.reason?.message;
  const ofertasAli = ali.status === "fulfilled" && !ali.value.erro ? ali.value.ofertas : [];
  const erroAli = ali.status === "fulfilled" ? ali.value.erro : ali.reason?.message;

  return { categoria, marca, ofertasML, erroML, ofertasAmazon, erroAmazon, ofertasAli, erroAli };
}

function normalizarBusca(s) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

async function main() {
  const resultados = [];
  for (const comp of COMPONENTES) {
    console.log(`\n### ${comp.categoria} ###`);
    for (const marca of comp.marcas) {
      console.log(`  -> ${marca}...`);
      const r = await buscarMarca(comp.categoria, marca, comp);
      const precosML = r.ofertasML.map((o) => o.preco);
      if (precosML.length > 0) {
        console.log(
          `     ML: ${precosML.length} ofertas | média R$ ${media(precosML).toFixed(2)} | ` +
            `mín R$ ${Math.min(...precosML).toFixed(2)}`
        );
      } else {
        console.log(`     ML: 0 ofertas (${r.erroML ?? "sem resultado"})`);
      }
      if (r.ofertasAmazon.length > 0) {
        console.log(`     Amazon (Prime): ${r.ofertasAmazon.length} ofertas | mín R$ ${Math.min(...r.ofertasAmazon.map((o) => o.preco)).toFixed(2)}`);
      } else if (r.erroAmazon) {
        console.log(`     Amazon: ${r.erroAmazon}`);
      }
      if (r.ofertasAli.length > 0) {
        console.log(`     AliExpress: ${r.ofertasAli.length} ofertas`);
      } else if (r.erroAli) {
        console.log(`     AliExpress: ${r.erroAli}`);
      }
      resultados.push(r);
      await new Promise((res) => setTimeout(res, 1200));
    }
  }

  await fecharBrowserAli();
  await fecharBrowserAmazon();

  // ==== Monta o .xlsx ====
  const wb = new ExcelJS.Workbook();

  const wsResumo = wb.addWorksheet("Resumo por Marca");
  wsResumo.columns = [
    { header: "Categoria", key: "categoria", width: 30 },
    { header: "Marca", key: "marca", width: 18 },
    { header: "Itens (ML)", key: "qtdML", width: 10 },
    { header: "Preço Médio ML (R$)", key: "mediaML", width: 18 },
    { header: "Preço Mín ML (R$)", key: "minML", width: 16 },
    { header: "Preço Máx ML (R$)", key: "maxML", width: 16 },
    { header: "Ref. Amazon Prime (R$)", key: "amazonRef", width: 20 },
    { header: "Itens AliExpress", key: "qtdAli", width: 14 },
  ];
  wsResumo.getRow(1).font = { bold: true };

  for (const r of resultados) {
    const precosML = r.ofertasML.map((o) => o.preco);
    const precosAmazon = r.ofertasAmazon.map((o) => o.preco);
    wsResumo.addRow({
      categoria: r.categoria,
      marca: r.marca,
      qtdML: precosML.length,
      mediaML: precosML.length ? Number(media(precosML).toFixed(2)) : null,
      minML: precosML.length ? Number(Math.min(...precosML).toFixed(2)) : null,
      maxML: precosML.length ? Number(Math.max(...precosML).toFixed(2)) : null,
      amazonRef: precosAmazon.length ? Number(Math.min(...precosAmazon).toFixed(2)) : null,
      qtdAli: r.ofertasAli.length,
    });
  }

  // Média geral por categoria (todas as marcas juntas)
  const wsCategoria = wb.addWorksheet("Média por Categoria");
  wsCategoria.columns = [
    { header: "Categoria", key: "categoria", width: 30 },
    { header: "Marcas Pesquisadas", key: "marcas", width: 40 },
    { header: "Total Itens (ML)", key: "totalItens", width: 15 },
    { header: "Preço Médio Geral (R$)", key: "mediaGeral", width: 20 },
    { header: "Menor Preço Encontrado (R$)", key: "menorPreco", width: 22 },
  ];
  wsCategoria.getRow(1).font = { bold: true };
  const categorias = [...new Set(resultados.map((r) => r.categoria))];
  for (const cat of categorias) {
    const doCategoria = resultados.filter((r) => r.categoria === cat);
    const todosPrecos = doCategoria.flatMap((r) => r.ofertasML.map((o) => o.preco));
    wsCategoria.addRow({
      categoria: cat,
      marcas: doCategoria.map((r) => r.marca).join(", "),
      totalItens: todosPrecos.length,
      mediaGeral: todosPrecos.length ? Number(media(todosPrecos).toFixed(2)) : null,
      menorPreco: todosPrecos.length ? Number(Math.min(...todosPrecos).toFixed(2)) : null,
    });
  }

  const wsOfertas = wb.addWorksheet("Ofertas Detalhadas");
  wsOfertas.columns = [
    { header: "Categoria", key: "categoria", width: 30 },
    { header: "Marca", key: "marca", width: 18 },
    { header: "Fonte", key: "fonte", width: 22 },
    { header: "Loja", key: "loja", width: 18 },
    { header: "Preço (R$)", key: "preco", width: 12 },
    { header: "Título", key: "titulo", width: 70 },
    { header: "URL", key: "url", width: 50 },
  ];
  wsOfertas.getRow(1).font = { bold: true };
  for (const r of resultados) {
    for (const o of r.ofertasML) {
      wsOfertas.addRow({ categoria: r.categoria, marca: r.marca, fonte: "ML", loja: o.loja ?? "", preco: Number(o.preco.toFixed(2)), titulo: o.titulo, url: o.url });
    }
    for (const o of r.ofertasAmazon) {
      wsOfertas.addRow({ categoria: r.categoria, marca: r.marca, fonte: "Amazon (Prime)", loja: o.loja ?? "", preco: Number(o.preco.toFixed(2)), titulo: o.titulo, url: o.url });
    }
    for (const o of r.ofertasAli) {
      wsOfertas.addRow({ categoria: r.categoria, marca: r.marca, fonte: "AliExpress", loja: o.loja ?? "", preco: Number(o.preco.toFixed(2)), titulo: o.titulo, url: o.url });
    }
  }

  await wb.xlsx.writeFile(ARQUIVO_SAIDA);
  console.log(`\nPlanilha gerada: ${ARQUIVO_SAIDA}`);
}

main().catch((e) => {
  console.error("Falha:", e);
  process.exitCode = 1;
});
