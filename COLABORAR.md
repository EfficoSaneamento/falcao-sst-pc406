# Como colaborar

## Primeira vez
1. Aceite o convite do repositório (chega por e-mail ou em github.com/notifications).
2. Baixe o projeto e entre no branch de trabalho:
   ```
   git clone https://github.com/EfficoSaneamento/falcao-sst-pc406.git
   cd falcao-sst-pc406
   git checkout desenvolvimento
   ```

## Rotina
- **Antes de começar:** `git pull` (traz o que o outro fez).
- **Ao terminar:**
  ```
  git add <arquivos>
  git commit -m "o que mudou"
  git push
  ```
- Trabalhe sempre no branch **`desenvolvimento`**. O `main` é o que está publicado: tudo que entra nele vai para o site em cerca de 1 minuto.
- **Para publicar:** abra um *Pull Request* de `desenvolvimento` para `main` no GitHub, e o outro confere antes de juntar.
- **Conflito:** se o Git avisar, os dois mexeram no mesmo trecho. Abra o arquivo no VS Code, escolha o que fica (*Accept Current / Incoming / Both*), salve, e faça `git add` + `git commit`.

## Onde mexer
| Pasta | O que é |
|---|---|
| `index.html`, `hub/` | Portal do PC 406 (página inicial) |
| `falcao/ajustes/` | Ajustes por cima do painel do Falcão (visual, aba Olhos do Falcão, aviso sonoro) |
| `falcao/olhos/` | Página Olhos do Falcão (revisão das fotos das inspeções) |
| `falcao/cdn/`, `falcao/index.html` | App gerado pelo Experience Builder: **não editar à mão**, é substituído a cada novo download |

Depois de mudar `falcao/ajustes/falcao.css` ou `falcao.js`, troque o número `?v=` desses dois arquivos em `falcao/index.html`, para o navegador não usar a versão antiga.

## Testar
- **Visual (sem login):** abra os arquivos no navegador ou use a extensão *Live Server* do VS Code.
- **Com dados:** entre no site publicado com o **seu próprio** usuário do ArcGIS.

## Nunca subir para o repositório
O repositório é **público**. Não envie:
- senhas, tokens ou chaves;
- planilhas, exportações ou fotos;
- dados de funcionários.

Anotações internas ficam fora do Git.
