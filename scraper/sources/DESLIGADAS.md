# Fontes desligadas

Desligadas da coleta (fora de `index.js`, `.github/workflows/` e do runner). Os arquivos foram removidos deste branch; para religar, use o commit indicado.

Motivo comum: bloqueio anti-bot, sem caminho estável para coleta direta.

- **mercadolivre.js** — sem oferta nova desde 24/09 (dado em `docs/data/latest.json`). Substituir pela API oficial (plano B): arquivo novo, não reaproveitar o scraper antigo.
- **aliexpress.js** — execuções na `main` falhando desde 21/12. Último commit do parser: `b30ddfc` (2026-12-21), no branch `origin/fix/v11-teto-cabecalhos`. Em 22/12 uma execução manual nesse branch concluiu com sucesso (run 51063397249). Reaproveitar o parser na API de afiliados ou no mtop.
- **pelando.js, promobit.js** — HTTP 403 relatado em análises anteriores (não reverificado nesta alteração). Cuponomia cobre cupom.
