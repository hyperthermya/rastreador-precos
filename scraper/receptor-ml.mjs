// Recebe os anúncios lidos pelo userscript no navegador (userscript/ml-coletor.user.js)
// e guarda a última leitura de cada página de busca em docs/data/mercadolivre-local.json.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ARQUIVO = fileURLToPath(new URL("../docs/data/mercadolivre-local.json", import.meta.url));

createServer((req, res) => {
  if (req.method !== "POST" || req.url !== "/coletar") {
    res.writeHead(404).end();
    return;
  }
  let corpo = "";
  req.on("data", (c) => (corpo += c));
  req.on("end", () => {
    try {
      const { pagina, ofertas } = JSON.parse(corpo);
      if (typeof pagina !== "string" || !Array.isArray(ofertas)) throw new Error("formato");
      const dados = existsSync(ARQUIVO) ? JSON.parse(readFileSync(ARQUIVO, "utf8")) : { paginas: {} };
      dados.paginas[pagina] = { coletadoEm: new Date().toISOString(), ofertas };
      writeFileSync(ARQUIVO, JSON.stringify(dados, null, 2));
      console.log(`${ofertas.length} ofertas de ${pagina}`);
      res.writeHead(200).end("ok");
    } catch {
      res.writeHead(400).end("json inválido");
    }
  });
}).listen(3456, "127.0.0.1", () => console.log("receptor em http://127.0.0.1:3456/coletar"));
