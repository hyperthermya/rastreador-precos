import { test } from "node:test";
import assert from "node:assert/strict";
import { ehDoBrasil, paraBRL, escolherBusca, parseAliExpress } from "../sources/aliexpress.js";

const anuncio = (preco, url) => ({ fonte: "aliexpress", preco, url });

test("aliexpress: grupo Bike é só Brasil por padrão; demais grupos aceitam importados", () => {
  assert.equal(ehDoBrasil({ grupo: "Bike" }), true);
  assert.equal(ehDoBrasil({ grupo: "Estufa" }), false);
  assert.equal(ehDoBrasil({ grupo: "Bike", aliexpressDoBrasil: false }), false);
  assert.equal(ehDoBrasil({ grupo: "Estufa", aliexpressDoBrasil: true }), true);
});

test("aliexpress: saída em R$ pelo câmbio do dia, com o valor em US$ preservado", () => {
  const [o] = paraBRL([anuncio(10, "x")], 5.5);
  assert.equal(o.preco, 55);
  assert.equal(o.precoUSD, 10);
});

test("aliexpress: taxa de câmbio é função pura de conversão (preço em US$ x taxa)", () => {
  const [o] = paraBRL([{ preco: 2, url: "u" }], 5.6);
  assert.equal(o.preco, 11.2);
});

import { decidirTaxa } from "../sources/aliexpress.js";
const H = 3600000;

test("câmbio: taxa válida vira a taxa nova e zera a falha", () => {
  const d = decidirTaxa({ resultado: { taxa: 5.6 }, ultima: null, agora: 1000 });
  assert.equal(d.valor, 5.6);
  assert.deepEqual(d.nova, { valor: 5.6, em: 1000 });
  assert.equal(d.falhou, false);
});

test("câmbio: NaN com taxa anterior válida usa a anterior e marca falha", () => {
  const d = decidirTaxa({ resultado: { taxa: NaN }, ultima: { valor: 5.5, em: 0 }, agora: 2 * H });
  assert.equal(d.valor, 5.5);
  assert.equal(d.falhou, true);
  assert.match(d.aviso, /taxa inválida/);
});

test("câmbio: NaN sem taxa anterior é erro", () => {
  const d = decidirTaxa({ resultado: { taxa: NaN }, ultima: null, agora: 1000 });
  assert.match(d.erro, /câmbio indisponível \(taxa inválida/);
});

test("câmbio: anterior com 11 h ainda vale", () => {
  const d = decidirTaxa({ resultado: { erro: "HTTP 500" }, ultima: { valor: 5.5, em: 0 }, agora: 11 * H });
  assert.equal(d.valor, 5.5);
});

test("câmbio: anterior com 13 h não vale mais: erro", () => {
  const d = decidirTaxa({ resultado: { erro: "HTTP 500" }, ultima: { valor: 5.5, em: 0 }, agora: 13 * H });
  assert.match(d.erro, /preço do AliExpress não convertido/);
});

test("câmbio: em cooldown não é 'falha da API' e usa a anterior sem nova falha", () => {
  const d = decidirTaxa({ resultado: { emCooldown: true }, ultima: { valor: 5.5, em: 0 }, agora: 1000 });
  assert.equal(d.valor, 5.5);
  assert.match(d.aviso, /falha recente/);
});

import { proximoEstadoCambio } from "../sources/aliexpress.js";

test("câmbio: sucesso zera a falha e guarda a taxa", () => {
  const d = { valor: 5.6, nova: { valor: 5.6, em: 9 }, falhou: false };
  assert.deepEqual(proximoEstadoCambio({ d, emCooldown: false, falhaEm: 5, motivo: "x", agora: 9 }),
    { ultima: { valor: 5.6, em: 9 }, falhaEm: 0, motivo: null });
});

test("câmbio: falha real marca o instante e o motivo", () => {
  const d = { valor: 5.5, nova: null, falhou: true };
  const s = proximoEstadoCambio({ d, emCooldown: false, falhaEm: 0, motivo: "HTTP 500", agora: 100 });
  assert.equal(s.falhaEm, 100);
  assert.equal(s.motivo, "HTTP 500");
});

test("câmbio: durante o cooldown NÃO remarca o instante (senão a API nunca mais é tentada)", () => {
  const d = { valor: 5.5, nova: null, falhou: true };
  const s = proximoEstadoCambio({ d, emCooldown: true, falhaEm: 100, motivo: "HTTP 500", agora: 200 });
  assert.equal(s.falhaEm, 100);
});

test("câmbio: taxa undefined é 'taxa inválida', não 'undefined'", () => {
  const d = decidirTaxa({ resultado: { taxa: undefined }, ultima: null, agora: 1000 });
  assert.match(d.erro, /taxa inválida \(undefined\)/);
});

test("câmbio: falha real não apaga a última taxa válida (ultima null = não altera)", () => {
  const d = { valor: 5.5, nova: null, falhou: true };
  const s = proximoEstadoCambio({ d, emCooldown: false, falhaEm: 0, motivo: "HTTP 500", agora: 100 });
  assert.equal(s.ultima, null);
});

// escolherBusca: leitores falsos; filtrar é identidade. Cada teste diz o que o código faz.
const identidade = (lista) => lista;
const ok = (anuncios) => ({ anuncios });
const comErro = (erro) => ({ erro });

test("escolherBusca: grupo Bike lê só a busca só-Brasil e não toca na geral", async () => {
  let geralChamada = false;
  const r = await escolherBusca({
    soBrasil: true,
    lerLocal: async () => ok([anuncio(20, "br")]),
    lerGeral: async () => { geralChamada = true; return ok([anuncio(10, "x")]); },
    filtrar: identidade,
  });
  assert.equal(geralChamada, false);
  assert.deepEqual(r.candidatos.map((o) => o.url), ["br"]);
});

test("escolherBusca: erro da busca só-Brasil do Bike vira erro do produto (sem cair para a geral)", async () => {
  let geralChamada = false;
  const r = await escolherBusca({
    soBrasil: true,
    lerLocal: async () => comErro("HTTP 403"),
    lerGeral: async () => { geralChamada = true; return ok([]); },
    filtrar: identidade,
  });
  assert.equal(r.erro, "HTTP 403");
  assert.equal(geralChamada, false);
});

test("escolherBusca: grupo fora do Bike lê só a geral e não toca na só-Brasil", async () => {
  let localChamada = false;
  const r = await escolherBusca({
    soBrasil: false,
    lerLocal: async () => { localChamada = true; return ok([]); },
    lerGeral: async () => ok([anuncio(30, "geral")]),
    filtrar: identidade,
  });
  assert.equal(localChamada, false);
  assert.deepEqual(r.candidatos.map((o) => o.url), ["geral"]);
});

test("escolherBusca: erro da busca geral tenta de novo uma vez (D-8) e só então derruba o produto", async () => {
  let chamadas = 0;
  const r = await escolherBusca({
    soBrasil: false,
    lerLocal: async () => ok([]),
    lerGeral: async () => { chamadas++; return comErro("timeout"); },
    filtrar: identidade,
  });
  assert.equal(chamadas, 2);
  assert.equal(r.erro, "timeout");
});

test("escolherBusca: falha que passa na segunda tentativa não derruba o produto (D-8)", async () => {
  let chamadas = 0;
  const r = await escolherBusca({
    soBrasil: false,
    lerLocal: async () => ok([]),
    lerGeral: async () => (++chamadas === 1 ? comErro("timeout") : ok([anuncio(30, "geral")])),
    filtrar: identidade,
  });
  assert.equal(chamadas, 2);
  assert.deepEqual(r.candidatos.map((o) => o.url), ["geral"]);
});

test("parseAliExpress: página válida sem produto devolve lista vazia, não erro (D-1)", () => {
  const r = parseAliExpress('<script>window._dida_config_={}; "productId":"abc"</script>');
  assert.deepEqual(r, { anuncios: [] });
});
