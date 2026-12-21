import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buscarComDisjuntor, coletarProduto, LIMITE_BLOQUEIOS, STALE_MS } from "../index.js";

const produto = {
  id: "p-disjuntor",
  nome: "Produto disjuntor",
  precoAlvo: 2000,
  precoMin: 1000,
  precoMax: 5000,
  palavrasChave: ["tablet lenovo"],
  termosObrigatorios: ["lenovo"],
};
const agora = "2026-01-01T00:00:00.000Z";
const sempreBloqueado = () => ({
  buscar: async () => {
    throw new Error("HTTP 403 bloqueado");
  },
});

test("disjuntor: após o limite, a fonte volta como pulada em vez de lançar", async () => {
  const mod = { buscar: async () => ({ erro: "HTTP 403 bloqueado" }) };
  for (let i = 0; i < LIMITE_BLOQUEIOS; i++) {
    const r = await buscarComDisjuntor("fake-1", mod, produto);
    assert.equal(r.erro, "HTTP 403 bloqueado");
  }
  assert.deepEqual(await buscarComDisjuntor("fake-1", mod, produto), { pulada: true });
  assert.deepEqual(await buscarComDisjuntor("fake-1", mod, produto), { pulada: true });
});

test("fonte pulada entra como pulada no painel, sem erro e sem 'pulada' no console", async () => {
  const fontes = { fake2: sempreBloqueado() };
  const erros = [];
  const original = console.error;
  console.error = (...args) => erros.push(args.join(" "));
  try {
    let ultimo;
    for (let i = 0; i < LIMITE_BLOQUEIOS + 1; i++) {
      ultimo = await coletarProduto(produto, null, agora, fontes);
    }
    assert.equal(ultimo.fontes.fake2.pulada, true);
    assert.equal(ultimo.fontes.fake2.em, agora);
    assert.equal("erro" in ultimo.fontes.fake2, false, "fonte pulada não deve carregar erro");
    assert.equal(erros.length, LIMITE_BLOQUEIOS);
    assert.ok(!erros.some((l) => l.includes("pulada")));
  } finally {
    console.error = original;
  }
});

const ofertaFake = (fonte) => ({ fonte, titulo: "Tablet Lenovo Ideatab 4gb 128gb Wifi", preco: 1500, loja: "Loja", url: "u" });

test("falha real continua marcando erro e mantendo ultimoOkEm do último sucesso", async () => {
  const mod = { buscar: async () => { throw new Error("timeout de rede"); } };
  const anteriorFake3 = {
    fontes: { fake3: { ok: true, em: agora, ultimoOkEm: agora } },
    ofertas: [ofertaFake("fake3")],
    promocoes: [],
  };
  const r = await coletarProduto(produto, anteriorFake3, agora, { fake3: mod });
  assert.equal(r.fontes.fake3.erro, "timeout de rede");
  assert.equal(r.fontes.fake3.ok, true);
  assert.equal(r.fontes.fake3.ultimoOkEm, agora);
  assert.equal(r.ofertas.length, 1);
  assert.equal(r.ofertas[0].desatualizado, false);
});

test("fonte pulada preserva ofertas e promoções antigas marcadas como desatualizado", async () => {
  const fontes = { fake4: sempreBloqueado() };
  const velho = new Date(Date.parse(agora) - STALE_MS - 60_000).toISOString();
  const anteriorFake4 = {
    fontes: { fake4: { ok: true, em: velho, ultimoOkEm: velho } },
    ofertas: [ofertaFake("fake4")],
    promocoes: [{ fonte: "fake4", titulo: "Cupom 15%", loja: "Loja", url: "p" }],
  };
  let r;
  for (let i = 0; i < LIMITE_BLOQUEIOS + 1; i++) r = await coletarProduto(produto, anteriorFake4, agora, fontes);
  assert.equal(r.fontes.fake4.pulada, true);
  assert.equal(r.ofertas.length, 1);
  assert.equal(r.ofertas[0].desatualizado, true);
  assert.equal(r.promocoes.length, 1);
  assert.equal(r.promocoes[0].desatualizado, true);
});

test("fonte pulada com dado recente não ganha selo de desatualizado", async () => {
  const fontes = { fake5: sempreBloqueado() };
  const anteriorFake5 = {
    fontes: { fake5: { ok: true, em: agora, ultimoOkEm: agora } },
    ofertas: [ofertaFake("fake5")],
    promocoes: [{ fonte: "fake5", titulo: "Cupom 10%", loja: "Loja", url: "p" }],
  };
  let r;
  for (let i = 0; i < LIMITE_BLOQUEIOS + 1; i++) r = await coletarProduto(produto, anteriorFake5, agora, fontes);
  assert.equal(r.fontes.fake5.pulada, true);
  assert.equal(r.ofertas.length, 1);
  assert.equal(r.ofertas[0].desatualizado, false);
  assert.equal(r.promocoes[0].desatualizado, false);
});

test("puladas encadeadas preservam ultimoOkEm e não viram desatualizado", async () => {
  const fontes = { fake6: sempreBloqueado() };
  let r = {
    fontes: { fake6: { ok: true, em: agora, ultimoOkEm: agora } },
    ofertas: [ofertaFake("fake6")],
    promocoes: [],
  };
  for (let i = 0; i < LIMITE_BLOQUEIOS + 2; i++) r = await coletarProduto(produto, r, agora, fontes);
  assert.equal(r.fontes.fake6.pulada, true);
  assert.equal(r.fontes.fake6.ultimoOkEm, agora);
  assert.equal(r.ofertas[0].desatualizado, false);
});

// regra 7: importar index.js precisa ser inerte (sem main, sem escrita em docs/data)
test("importar index.js não roda main e não escreve em docs/data", () => {
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const dataDir = path.join(raiz, "docs", "data");
  const foto = () =>
    existsSync(dataDir)
      ? readdirSync(dataDir).sort().map((f) => `${f}:${statSync(path.join(dataDir, f)).mtimeMs}`).join("|")
      : "AUSENTE";
  const antes = foto();
  const r = spawnSync(process.execPath, ["-e", "import('./index.js').then(() => console.log('IMPORT_OK'))"], {
    cwd: path.join(raiz, "scraper"),
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /IMPORT_OK/);
  assert.equal(/Rodada/.test(r.stdout), false, "main não pode rodar no import");
  assert.equal(foto(), antes, "import não pode escrever em docs/data");
});

test("falha real numa fonte não duplica nem descarta ofertas de outra fonte", async () => {
  const fontes = {
    fake7: { buscar: async () => { throw new Error("timeout de rede"); } },
    fake8: { buscar: async () => ({ ofertas: [{ ...ofertaFake("fake8"), titulo: "Tablet Lenovo Ideatab 8gb 256gb", preco: 1700, loja: "Outra" }] }) },
  };
  const anteriorFake78 = {
    fontes: {
      fake7: { ok: true, em: agora, ultimoOkEm: agora },
      fake8: { ok: true, em: agora, ultimoOkEm: agora },
    },
    ofertas: [ofertaFake("fake7"), ofertaFake("fake8")],
    promocoes: [],
  };
  const r = await coletarProduto(produto, anteriorFake78, agora, fontes);
  assert.equal(r.ofertas.filter((o) => o.fonte === "fake7").length, 1);
  assert.equal(r.ofertas.filter((o) => o.fonte === "fake8").length, 1);
  assert.equal(r.fontes.fake7.erro, "timeout de rede");
  assert.equal("pulada" in r.fontes.fake8, false);
});

test("pulada e falha concordam no selo; ok diverge por decisão (pulada não é erro)", async (t) => {
  const casos = [
    ["fresco", agora, false],
    ["limite exato", new Date(Date.parse(agora) - STALE_MS).toISOString(), true],
    ["um ms alem do limite", new Date(Date.parse(agora) - STALE_MS - 1).toISOString(), true],
    ["ultimoOkEm invalido", "nao-e-data", true],
    ["sem ultimoOkEm", null, true],
  ];
  for (const [rotulo, ultimoOkEm, esperado] of casos) {
    await t.test(rotulo, async () => {
      const fonte = `fake11-${rotulo.replace(/\s+/g, "-")}`;
      const anterior = {
        fontes: { [fonte]: { ok: true, em: agora, ...(ultimoOkEm ? { ultimoOkEm } : {}) } },
        ofertas: [ofertaFake(fonte)],
        promocoes: [],
      };
      // a falha é medida ANTES do loop de bloqueios: depois, a fonte já está com o disjuntor aberto
      const falha = await coletarProduto(produto, anterior, agora, { [fonte]: { buscar: async () => { throw new Error("timeout de rede"); } } });
      const fontes = { [fonte]: sempreBloqueado() };
      const resultados = [];
      for (let i = 0; i < LIMITE_BLOQUEIOS + 1; i++) resultados.push(await coletarProduto(produto, anterior, agora, fontes));
      const pulada = resultados[LIMITE_BLOQUEIOS];
      assert.equal(pulada.fontes[fonte].pulada, true);
      assert.equal(falha.ofertas[0]?.desatualizado, esperado, "selo da falha");
      assert.equal(pulada.ofertas[0]?.desatualizado, esperado, "selo da pulada");
      // ok: a pulada é "não é erro" (ok true) mesmo com dado velho; a falha segue o frescor
      assert.equal(pulada.fontes[fonte].ok, true, "pulada sempre ok:true");
      assert.equal(falha.fontes[fonte].ok, !esperado, "falha: ok segue o frescor");
    });
  }
});

test("disjuntor: textos reais de bloqueio, layout quebrado e moeda contam como bloqueio; lista vazia não", async () => {
  const { ehBloqueio } = await import("../index.js");
  for (const m of [
    "página bloqueada (anti-bot) ou fora do padrão esperado",
    "cards sem anúncios válidos na página",
    "firefox: cards sem anúncios válidos na página",
    "layout não reconhecido: nenhum productId no JSON embutido",
    "moeda não USD: 2 anúncios descartados",
  ]) assert.ok(ehBloqueio(m), m);
  // lista vazia continua fora: uma busca sem resultado é normal e não deve desligar a fonte
  assert.ok(!ehBloqueio("nenhum card de resultado na página"));
  assert.ok(!ehBloqueio("nenhum produto encontrado no JSON embutido da página"));
});

test("disjuntor: 'layout com campos ausentes' conta como bloqueio", async () => {
  const { ehBloqueio } = await import("../index.js");
  assert.ok(ehBloqueio("layout com campos ausentes: sem título/preço: 0; sem currencyCode: 2; outra moeda: 0"));
});
