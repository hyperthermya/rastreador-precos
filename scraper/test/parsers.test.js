import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAmazon, parseAmazonBusca } from "../sources/amazon.js";
import { parseMercadoLivre, valorDeNivelUm } from "../sources/mercadolivre.js";
import { parsePelando } from "../sources/pelando.js";
import { parsePromobit } from "../sources/promobit.js";
import { parseComparador } from "../sources/comparador.js";
import { parseAliExpress } from "../sources/aliexpress.js";
import { parsePrecoBR, normalizar, tituloRelevante } from "../lib.js";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const fixture = (nome) => fs.readFileSync(path.join(aqui, "fixtures", nome), "utf8");

test("lib: parsePrecoBR", () => {
  assert.equal(parsePrecoBR("1.999,90"), 1999.9);
  assert.equal(parsePrecoBR("R$ 1.799"), 1799);
  assert.equal(parsePrecoBR("53"), 53);
  assert.equal(parsePrecoBR(""), null);
});

test("lib: normalizar remove acentos e caixa", () => {
  assert.equal(normalizar("Eletrônicos e Áudio"), "eletronicos e audio");
});

test("lib: tituloRelevante exige todos os termos", () => {
  const produto = { termosObrigatorios: ["lenovo", "128"] };
  assert.equal(tituloRelevante("Tablet Lenovo Ideatab 4gb 128gb Wifi", produto), true);
  assert.equal(tituloRelevante("Capa para Tablet Lenovo", produto), false);
});

test("lib: tituloRelevante filtra termos proibidos", () => {
  const produto = { termosObrigatorios: ["tablet"], termosProibidos: ["capinha", "película"] };
  assert.equal(tituloRelevante("Tablet Lenovo", produto), true);
  assert.equal(tituloRelevante("Capinha Tablet Lenovo", produto), false);
  assert.equal(tituloRelevante("Película para Tablet", produto), false);
});

test("amazon: extrai título e preço do fixture real", () => {
  const r = parseAmazon(fixture("amazon.html"));
  assert.equal(r.erro, undefined);
  assert.match(r.titulo, /Lenovo Idea Tab/i);
  assert.equal(r.preco, 1799);
});

test("amazon: busca por termo extrai título/preço/prime do fixture real", () => {
  const r = parseAmazonBusca(fixture("amazon-busca.html"));
  assert.equal(r.erro, undefined);
  assert.ok(r.anuncios.length >= 30, `esperava >=30 anúncios, veio ${r.anuncios.length}`);
  const comPrime = r.anuncios.filter((a) => a.prime);
  assert.equal(comPrime.length, 11, "página real tem 11 cards com badge Prime");
  for (const a of r.anuncios) assert.ok(a.preco > 0 && a.preco < 1000000);
});

test("mercadolivre: extrai anúncios com preço atual (não o riscado)", () => {
  const r = parseMercadoLivre(fixture("ml.html"));
  assert.equal(r.erro, undefined);
  assert.ok(r.anuncios.length >= 10, `esperava >=10 anúncios, veio ${r.anuncios.length}`);
  const exato = r.anuncios.find((a) => /ideatab 4gb 128gb/i.test(a.titulo));
  assert.ok(exato, "produto exato do exemplo deveria estar na busca");
  // preço atual ("Agora: 1709 reais" no Pix), não o riscado de R$ 1.999,90
  assert.equal(exato.preco, 1709);
  assert.match(exato.url, /^https:\/\/(www|produto|click1)\.mercadolivre\.com/);
  for (const a of r.anuncios) assert.ok(a.preco > 0 && a.preco < 1000000);
});

test("aliexpress: layout antigo em BRL é descartado (o scraper só aceita USD desde fb40906)", () => {
  const r = parseAliExpress(fixture("aliexpress.html"));
  assert.match(r.erro, /^moeda não USD/);
});

test("aliexpress: página bloqueada (sem _dida_config_) vira erro, não dados", () => {
  const r = parseAliExpress("<html><body>bloqueado</body></html>");
  assert.match(r.erro, /bloqueada/);
});

test("pelando: extrai deals do feed-schema", () => {
  const r = parsePelando(fixture("pelando.html"));
  assert.equal(r.erro, undefined);
  assert.ok(r.deals.length >= 10, `esperava >=10 deals, veio ${r.deals.length}`);
  for (const d of r.deals) {
    assert.ok(d.titulo);
    assert.match(d.url, /pelando\.com\.br\/d\//);
  }
});

test("promobit: extrai ofertas com preço e cupom do __NEXT_DATA__", () => {
  const r = parsePromobit(fixture("promobit.html"));
  assert.equal(r.erro, undefined);
  assert.ok(r.ofertas.length >= 10, `esperava >=10 ofertas, veio ${r.ofertas.length}`);
  const comPreco = r.ofertas.filter((o) => o.preco != null);
  assert.ok(comPreco.length >= 5, "a maioria das ofertas deveria ter preço");
  for (const o of r.ofertas) {
    assert.ok(o.titulo);
    if (o.url) assert.match(o.url, /^https:\/\//);
  }
});

for (const [nome, base] of [
  ["zoom", "https://www.zoom.com.br"],
  ["buscape", "https://www.buscape.com.br"],
]) {
  test(`${nome}: extrai ofertas com loja, preço e link do __NEXT_DATA__`, () => {
    const r = parseComparador(fixture(`${nome}.html`), base);
    assert.equal(r.erro, undefined);
    assert.ok(r.ofertas.length >= 10, `esperava >=10 ofertas, veio ${r.ofertas.length}`);
    // o comparador agrega várias lojas (Casas Bahia, Ponto, Magalu, Amazon...)
    const lojas = new Set(r.ofertas.map((o) => o.loja));
    assert.ok(lojas.size >= 3, `esperava >=3 lojas distintas, veio ${[...lojas].join(",")}`);
    for (const o of r.ofertas) {
      assert.ok(o.titulo && o.preco > 0);
      assert.match(o.url, new RegExp(`^${base.replace(/\./g, "\\.")}/`));
    }
  });
}

test("comparador: __NEXT_DATA__ ausente vira erro, não dados", () => {
  assert.ok(parseComparador("<html><body>bloqueado</body></html>", "https://x").erro);
});

test("detecção de bloqueio: páginas de verificação não viram dados", () => {
  assert.ok(parseMercadoLivre('<html data-assets-prefix="https://x/suspicious-traffic-frontend/">').erro);
  assert.ok(parseMercadoLivre("<h1>❌ This page requires JavaScript to work.</h1>").erro);
});

test("mercadolivre: layout Nordic (JSON embutido)", () => {
  const r = parseMercadoLivre(fixture("ml-nordic.html"));
  assert.equal(r.anuncios.length, 3);
  assert.ok(r.anuncios.every((a) => a.preco > 0 && a.titulo && a.url.startsWith("https://www.mercadolivre.com.br/")));
});

test("aliexpress: layout em inglês (USD): título e preço ficam a até ~700 caracteres do productId", () => {
  const r = parseAliExpress(fixture("aliexpress-en-usd.html"));
  assert.equal(r.erro, undefined);
  assert.equal(r.anuncios.length, 2);
  assert.equal(r.anuncios[0].preco, 3.25);
  assert.match(r.anuncios[0].titulo, /MCP23017/);
  assert.match(r.anuncios[0].url, /^https:\/\/www\.aliexpress\.com\/item\/1005008172580010\.html$/);
});

test("aliexpress: anúncio cuja moeda não é USD é descartado (não converter BRL como se fosse US$)", () => {
  const txt = fixture("aliexpress-en-usd.html");
  const r = parseAliExpress(txt.replace(/"currencyCode":"USD"/g, '"currencyCode":"BRL"'));
  assert.match(r.erro, /^moeda não USD: 2 anúncios descartados/);
});

test("aliexpress: página sem productId diz 'layout não reconhecido' (não 'nenhum produto')", () => {
  const r = parseAliExpress('<html>_dida_config_ {"outra":1}</html>');
  assert.match(r.erro, /^layout não reconhecido/);
});

test("aliexpress: campo currencyCode ausente vira erro de layout, não 'moeda não USD'", () => {
  const txt = fixture("aliexpress-en-usd.html").replace(/"currencyCode":"USD",?/g, "");
  const r = parseAliExpress(txt);
  assert.match(r.erro, /^layout com campos ausentes/);
});

test("aliexpress: anúncios sem título/preço e sem moeda viram 'layout com campos ausentes', não 'nenhum produto'", () => {
  const r = parseAliExpress('<html>_dida_config_ {"productId":"1","x":1} "productId":"2","y":2}</html>');
  assert.match(r.erro, /^layout com campos ausentes: sem título\/preço: 2; sem currencyCode: 0/);
});

test("aliexpress: campo longo (> 1500 caracteres) no meio da página não corta o anúncio", () => {
  const longo = "x".repeat(1800);
  const html = `<html>_dida_config_ "productId":"1005000000000001","image":"${longo}","title":{"displayTitle":"Item A"},"prices":{"salePrice":{"currencyCode":"USD","minPrice":4.5}} "productId":"1005000000000002","title":{"displayTitle":"Item B"},"prices":{"salePrice":{"currencyCode":"USD","minPrice":5}}</html>`;
  const r = parseAliExpress(html);
  assert.equal(r.anuncios.length, 2);
  assert.equal(r.anuncios[0].titulo, "Item A");
});

test("aliexpress: página em BRL com UM card sem título continua rotulada 'moeda não USD' (contador dominante)", () => {
  const txt = fixture("aliexpress-en-usd.html")
    .replace(/"currencyCode":"USD"/g, '"currencyCode":"BRL"')
    .replace('"displayTitle":"', '"displayTituloQuebrado":"');
  const r = parseAliExpress(txt);
  assert.match(r.erro, /^moeda não USD: 1 anúncio descartado/);
  assert.match(r.erro, /sem título\/preço: 1/);
});

test("aliexpress: título com aspas escapadas (polegada) não é truncado", () => {
  const html = '<html>_dida_config_ "productId":"1005000000000009","title":{"displayTitle":"MTB Tube 26\\" 27.5\\" 29\\" Alumínio"},"prices":{"salePrice":{"currencyCode":"USD","minPrice":3.5}}</html>';
  const r = parseAliExpress(html);
  assert.equal(r.anuncios[0].titulo, 'MTB Tube 26" 27.5" 29" Alumínio');
});

test("ML: valorDeNivelUm lê valor string e valor numérico/literal (id 123 não vira undefined)", () => {
  assert.equal(valorDeNivelUm('{"id":"MLB1","url":"https://x"}', "id"), "MLB1");
  assert.equal(valorDeNivelUm('{"id":123,"url":"https://x"}', "id"), "123");
  assert.equal(valorDeNivelUm('{"id":123,"url":"https://x"}', "url"), "https://x");
  assert.equal(valorDeNivelUm('{"a":{"id":"no-aninhado"},"ok":true}', "ok"), "true");
  assert.equal(valorDeNivelUm('{"a":{"id":"no-aninhado"}}', "id"), undefined);
});

test("ML: valorDeNivelUm tolera espaço antes e depois dos dois-pontos", () => {
  assert.equal(valorDeNivelUm('{"id" : "MLB9", "url": 1}', "id"), "MLB9");
  assert.equal(valorDeNivelUm('{"id": "MLB9"}', "id"), "MLB9");
  assert.equal(valorDeNivelUm('{"id":\t"MLB9"}', "id"), "MLB9");
  assert.equal(valorDeNivelUm('{"id": 7}', "id"), "7");
  assert.equal(valorDeNivelUm('{"id": , "url":"x"}', "id"), undefined);
  assert.equal(valorDeNivelUm('{"id":', "id"), undefined);
  assert.equal(valorDeNivelUm('{"id":   ', "id"), undefined);
});

test("ML: valor string igual ao nome da chave (tipo:id, tipo:url) não confunde a leitura", () => {
  assert.equal(valorDeNivelUm('{"tipo":"id","id":"MLB1"}', "id"), "MLB1");
  assert.equal(valorDeNivelUm('{"tipo":"url","url":"https://x"}', "url"), "https://x");
  assert.equal(valorDeNivelUm('{"tipo":"id"}', "id"), undefined);
});

test("ML: valorDeNivelUm ignora chave de nível 2 (aninhada) antes e depois da chave do topo", () => {
  assert.equal(valorDeNivelUm('{"tipo":"id","meta":{"id":"errado"},"id":"MLB1"}', "id"), "MLB1");
  assert.equal(valorDeNivelUm('{"meta":{"id":"errado"},"id":"MLB1"}', "id"), "MLB1");
  assert.equal(valorDeNivelUm('{"id":"MLB1","meta":{"id":"errado"}}', "id"), "MLB1");
  assert.equal(valorDeNivelUm('{"meta":{"id":"errado"}}', "id"), undefined);
  assert.equal(valorDeNivelUm('{"a":"x \\"id\\":1","id":"MLB1"}', "id"), "MLB1");
  assert.equal(valorDeNivelUm('{"a":"x \\"id\\":1"}', "id"), undefined);
  assert.equal(valorDeNivelUm('{"a":"}","id":"MLB1"}', "id"), "MLB1");
  assert.equal(valorDeNivelUm('{"a":"x\\"id":1,"id":"MLB1"}', "id"), "MLB1");
  assert.equal(valorDeNivelUm('{"a":"x\\"id":1}', "id"), undefined);
  assert.equal(valorDeNivelUm('{"a":"\\\\","id":"MLB1"}', "id"), "MLB1");
});

test("ML: valorDeNivelUm: null literal vira undefined; chave com nome dentro de outra não casa", () => {
  assert.equal(valorDeNivelUm('{"url": null}', "url"), undefined);
  assert.equal(valorDeNivelUm('{"xid":"errado","id":"certo"}', "id"), "certo");
});

test("aliexpress: productId numérico também separa os anúncios", () => {
  const html = '<html>_dida_config_ "productId":1005000000000009,"displayTitle":"Tubo 26 Alumínio","minPrice":1.25,"currencyCode":"USD" "productId":"1005000000000010","displayTitle":"Outro","minPrice":2.5,"currencyCode":"USD"</html>';
  const r = parseAliExpress(html);
  assert.equal(r.anuncios.length, 2);
  assert.match(r.anuncios[0].url, /1005000000000009/);
  assert.match(r.anuncios[1].url, /1005000000000010/);
});
