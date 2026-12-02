# Falcão SST · PC 406

Site do Falcão SST (Experience Builder), publicado pelo GitHub Pages em
https://efficosaneamento.github.io/falcao-sst-pc406/

## Estrutura
- **Raiz = hub do PC 406** (`index.html` + `hub/`): página institucional EfficoGIS com os módulos do contrato.
  O card **Falcão SST** leva a `falcao/`. Para liberar outro módulo, troque o selo "Em desenvolvimento"
  por "Disponível" e adicione o botão "Acessar módulo" com o link (igual ao card do Falcão).
- **`falcao/`** = app do Experience Builder (index.html, cdn/, service-worker.js) + `falcao/ajustes/`.
- Link direto do Falcão: https://efficosaneamento.github.io/falcao-sst-pc406/falcao/

## Segurança
- **Este repositório não contém dados.** Tem só o código do site (HTML/JS gerados pelo Experience Builder).
- Os dados ficam em itens privados do ArcGIS Online (efficoutilities). Sem login, as páginas abrem vazias.
- O login usa o aplicativo OAuth **"EWA 360 (GitHub Pages)"** (clientId `lNYt5AOFsvNkreve`, só aceita
  redirecionamento para `efficosaneamento.github.io`).
- **Login obrigatório:** `falcao/ajustes/login.js` (no <head> do index.html) esconde o app até haver login ArcGIS;
  usa o próprio login do Experience Builder. O `atualizar-site.ps1` reinsere a cada novo download.
- Não coloque aqui planilhas, exportações, tokens ou senhas.

## Como atualizar
1. Baixe o app novamente do Experience Builder (.zip).
2. `powershell -ExecutionPolicy Bypass -File .\atualizar-site.ps1 -Zip "<caminho do zip>"`
   (troca falcao/index.html e falcao/cdn/ sem mexer no hub, coloca o clientId do login, apaga web.config e mantém a versão anterior).
3. `git add -A && git commit -m "Atualização" && git push`.

## Som do Monitoramento
`falcao/ajustes/sons/alerta-sino.mp3` = "bell-44846" (freesound_community, Pixabay; licença Pixabay, uso livre sem atribuição).
Para trocar o som, substitua esse arquivo por outro MP3 curto com o mesmo nome.
