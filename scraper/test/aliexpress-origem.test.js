import { test } from "node:test";
import assert from "node:assert/strict";
import { ehDoBrasil, limiteEnvioBrasilUSD, combinarPorLimite, paraBRL } from "../sources/aliexpress.js";

const anuncio = (preco, url) => ({ fonte: "aliexpress", preco, url });

test("aliexpress: grupo Bike é só Brasil por padrão; demais grupos aceitam importados", () => {
  assert.equal(ehDoBrasil({ grupo: "Bike" }), true);
  assert.equal(ehDoBrasil({ grupo: "Estufa" }), false);
  assert.equal(ehDoBrasil({ grupo: "Bike", aliexpressDoBrasil: false }), false);
  assert.equal(ehDoBrasil({ grupo: "Estufa", aliexpressDoBrasil: true }), true);
});

test("aliexpress: limite padrão é US$ 45, sem depender de câmbio", () => {
  assert.equal(limiteEnvioBrasilUSD({ grupo: "Estufa" }), 45);
});

test("aliexpress: limite em US$ pode ser alterado no produto", () => {
  assert.equal(limiteEnvioBrasilUSD({ aliexpressLocalAcimaUSD: 30 }), 30);
});

test("aliexpress: abaixo de US$ 45 entra o que a geral trouxe; acima só o enviado do Brasil", () => {
  const geral = [anuncio(30, "importado-barato"), anuncio(60, "importado-caro")];
  const brasil = [anuncio(70, "br-caro")];
  assert.deepEqual(combinarPorLimite(geral, brasil, 45).map((o) => o.url), ["importado-barato", "br-caro"]);
});

test("aliexpress: item nacional abaixo do limite não some quando a geral não o trouxe", () => {
  const r = combinarPorLimite([anuncio(60, "importado-caro")], [anuncio(20, "br-barato")], 45);
  assert.deepEqual(r.map((o) => o.url), ["br-barato"]);
});

test("aliexpress: o mesmo anúncio nas duas buscas aparece uma vez", () => {
  const r = combinarPorLimite([anuncio(30, "mesmo")], [anuncio(30, "mesmo")], 45);
  assert.deepEqual(r.map((o) => o.url), ["mesmo"]);
});

test("aliexpress: preço igual ao limite não entra pela geral (vale a busca só-Brasil)", () => {
  const r = combinarPorLimite([anuncio(45, "geral-no-limite")], [anuncio(45, "br-no-limite")], 45);
  assert.deepEqual(r.map((o) => o.url), ["br-no-limite"]);
});

test("aliexpress: saída em R$ pelo câmbio do dia, com o valor em US$ preservado", () => {
  const [o] = paraBRL([anuncio(10, "x")], 5.5);
  assert.equal(o.preco, 55);
  assert.equal(o.precoUSD, 10);
});

test("aliexpress: oferta sem URL não colapsa com outras sem URL", () => {
  const r = combinarPorLimite([{ preco: 10 }, { preco: 11 }], [], 45);
  assert.equal(r.length, 2);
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

test("combinarPorLimite: url null não deduplica (duas ofertas sem URL continuam)", () => {
  const a = { fonte: "aliexpress", preco: 1, url: null, titulo: "A" };
  const b = { fonte: "aliexpress", preco: 2, url: null, titulo: "B" };
  assert.equal(combinarPorLimite([a, b], [], 45).length, 2);
});
