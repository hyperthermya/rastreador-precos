// Orquestrador separado do `index.js`: roda só a fonte AliExpress (headless,
// mais pesada e lenta) para os produtos marcados com `aliexpress: true` em
// products.json, e grava em docs/data/aliexpress.json — não mistura com o
// pipeline de 3h (index.js) nem com o sistema de alertas.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buscar, fecharBrowser } from "./sources/aliexpress.js";
import { erroDeExcecao, decidirResultadoAliexpress, deveDesistirDoNavegador, LIMITE_FALHAS_NAVEGADOR } from "./aliexpress-decisao.js";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.join(raiz, "docs", "data");

async function main() {
  const agora = new Date().toISOString();
  const { products } = JSON.parse(fs.readFileSync(path.join(raiz, "products.json"), "utf8"));
  const alvos = products.filter((p) => p.aliexpress === true);

  if (alvos.length === 0) {
    console.log("Nenhum produto com \"aliexpress\": true em products.json — nada a fazer.");
    return;
  }

  const resultado = { geradoEm: agora, produtos: {} };
  // coleta anterior: se esta rodada vier vazia/com erro (ex.: o runner do GitHub é bloqueado ou vê
  // outro catálogo), mantém os anúncios da última coleta boa marcados como desatualizados
  let anterior = {};
  try { anterior = JSON.parse(fs.readFileSync(path.join(dataDir, "aliexpress.json"), "utf8")).produtos ?? {}; } catch {}
  let falhasSeguidasNavegador = 0;
  let naoTentados = 0;
  for (const produto of alvos) {
    console.log(`Coletando (AliExpress): ${produto.nome}`);
    let r;
    if (deveDesistirDoNavegador(falhasSeguidasNavegador)) {
      // disjuntor (D-17): navegador quebrado em várias seguidas; não gasta mais lançamentos nesta rodada
      r = { erro: `navegador indisponível: ${LIMITE_FALHAS_NAVEGADOR} falhas seguidas, produto não tentado` };
      naoTentados++;
    } else {
      // exceção fora do try de buscar() (ex.: o navegador não abre) não pode derrubar a rodada inteira
      r = await buscar(produto).catch((e) => ({ erro: erroDeExcecao(e), excecao: true }));
      falhasSeguidasNavegador = r.excecao ? falhasSeguidasNavegador + 1 : 0;
    }
    const antigas = (anterior[produto.id]?.ofertas ?? []).map((o) => ({ ...o, desatualizado: true }));
    const d = decidirResultadoAliexpress(r, antigas, anterior[produto.id]?.em, agora);
    if (!d.ok) {
      console.error(`  falhou: ${d.erro}`);
    } else if (d.mantidas) {
      console.log(`  0 oferta(s) agora; mantendo ${d.mantidas} da coleta anterior (desatualizadas)`);
    } else {
      console.log(`  ${d.ofertas.length} oferta(s) relevante(s)`);
    }
    resultado.produtos[produto.id] = d.ok === false ? d : { ok: d.ok, em: d.em, ofertas: d.ofertas };
  }

  if (naoTentados > 0) {
    console.error(`Disjuntor do navegador: ${naoTentados} produto(s) não tentado(s) após ${LIMITE_FALHAS_NAVEGADOR} falhas seguidas de navegador.`);
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, "aliexpress.json"), JSON.stringify(resultado, null, 1));
  console.log("Rodada AliExpress concluída.");
}

main()
  .catch((e) => {
    console.error("Falha fatal na rodada AliExpress:", e);
    process.exitCode = 1;
  })
  .finally(() => fecharBrowser());
