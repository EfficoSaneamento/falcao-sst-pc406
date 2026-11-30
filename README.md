# Falcão SST · PC 406

Site do Falcão SST (Experience Builder), publicado pelo GitHub Pages em
https://efficosaneamento.github.io/falcao-sst-pc406/

## Segurança
- **Este repositório não contém dados.** Tem só o código do site (HTML/JS gerados pelo Experience Builder).
- Os dados ficam em itens privados do ArcGIS Online (efficoutilities). Sem login, as páginas abrem vazias.
- O login usa o aplicativo OAuth **"EWA 360 (GitHub Pages)"** (clientId `lNYt5AOFsvNkreve`, só aceita
  redirecionamento para `efficosaneamento.github.io`).
- Não coloque aqui planilhas, exportações, tokens ou senhas.

## Como atualizar
1. Baixe o app novamente do Experience Builder e substitua `index.html` e `cdn/`.
2. Em `cdn/<N>/config.json`, troque `"clientId": ""` por `"clientId": "lNYt5AOFsvNkreve"` e apague `web.config`.
3. `git add -A && git commit -m "Atualização" && git push`.
