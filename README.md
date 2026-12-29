# TimeBreak

Registro interno de **login/logout, NAC e Break** dos agentes, com extensão para Chrome, Google Sheets e avisos no Telegram.

> Status: **fase 2**: backend (planilha + Apps Script) e extensão do Chrome.
> Arquitetura completa em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Estrutura

```
extension/     extensão do Chrome (Manifest V3)
  popup.*        tela do agente: login, NAC, break, voltar, cronômetros
  options.*      URL da API, modo de login, dados para o Google Cloud
  background.js  chamadas à API, alarmes, avisos e selo do ícone
  lib/           api, login Google, estado (funções puras testadas)
apps-script/   backend (Google Apps Script)
  regras.gs      regras de negócio puras (testáveis com Node)
  planilha.gs    leitura/escrita nas abas
  auth.gs        login com conta Google @20bet.com
  telegram.gs    mensagens no grupo
  gatilhos.gs    NAC automático e logout automático (a cada 5 min)
  setup.gs       cria e protege as abas
  Code.gs        API (doPost)
tests/         testes (node --test)
```

## Rodar os testes

```bash
npm test
```

## Instalação (fase 1)

### 1. Planilha e script
1. Com a conta **@20bet.com** que será a dona do sistema, crie uma planilha chamada `TimeBreak`.
2. **Extensões → Apps Script**.
3. Em **Configurações do projeto**, marque *"Mostrar arquivo de manifesto appsscript.json"*.
4. Crie um arquivo para cada `.gs` de `apps-script/` e cole o conteúdo. Substitua também o `appsscript.json`.
   (Alternativa: [`clasp`](https://github.com/google/clasp) → `clasp clone <scriptId> --rootDir apps-script` e `clasp push`.)
5. Selecione a função **`setup`** e clique em **Executar**. Autorize as permissões.
   As abas são criadas, formatadas e protegidas.

### 2. Cadastro
- Aba **Usuarios**: um agente por linha (e-mail, nome, função, turno, papel, ativo = SIM).
- Aba **Config**: regras (break, NAC, janelas). Já vem preenchida com os valores combinados.
- Compartilhe a planilha com os **chefes como editores**. As abas `Eventos`, `Pausas`, `NACs`, `Sessoes` e `Painel` ficam protegidas: só o script escreve nelas.

### 3. Propriedades do script
**Configurações do projeto → Propriedades do script**:

| Propriedade | Para quê |
|---|---|
| `TEST_SECRET` | Senha temporária para testar sem a extensão. **Apague antes de ir para produção.** |
| `TELEGRAM_TOKEN` | Token do bot (do @BotFather) |
| `TELEGRAM_CHAT_ID` | ID do grupo (ex.: `-1001234567890`) |
| `TELEGRAM_THREAD_ID` | Opcional: ID do tópico, se o grupo usar Tópicos |
| `OAUTH_CLIENT_ID` | Fase 2: Client ID da extensão |

`SPREADSHEET_ID` é preenchido sozinho pelo `setup()`.

**Como achar o `TELEGRAM_CHAT_ID`:** adicione o bot ao grupo, mande uma mensagem qualquer no grupo e abra
`https://api.telegram.org/bot<TOKEN>/getUpdates` no navegador. O número em `"chat":{"id": ...}` é o ID.
Depois rode a função **`testarTelegram`**.

### 4. Gatilho automático
Rode **`instalarGatilhos`** uma vez. Ele liga a rotina que, a cada 5 min, transforma NAC esgotado em break e faz logout automático após o turno.

### 5. Publicar a API
**Implantar → Nova implantação → App da Web**
- Executar como: **Eu**
- Quem pode acessar: **Qualquer pessoa** (a segurança é feita pelo token Google + domínio + cadastro)

Copie a URL que termina em `/exec`.

> Se o Workspace bloquear "Qualquer pessoa", fale com o admin do Google Workspace.

### 6. Testar com curl
```bash
URL="https://script.google.com/macros/s/SEU_ID/exec"
B='"email":"agente@20bet.com","testSecret":"SUA_SENHA"'

curl -sL "$URL" -H 'Content-Type: text/plain' -d "{\"action\":\"login\",$B}"
curl -sL "$URL" -H 'Content-Type: text/plain' -d "{\"action\":\"nac\",$B,\"chatUrl\":\"https://my.livechatinc.com/chats/ABC/DEF\"}"
curl -sL "$URL" -H 'Content-Type: text/plain' -d "{\"action\":\"break\",$B}"
curl -sL "$URL" -H 'Content-Type: text/plain' -d "{\"action\":\"voltar\",$B}"
curl -sL "$URL" -H 'Content-Type: text/plain' -d "{\"action\":\"status\",$B}"
```
Use `-d` sem `-X POST`: o Apps Script responde com um redirecionamento que precisa ser seguido como GET.

Lembre que NAC e break só funcionam **dentro da janela** (09:00–18:30 dia / 21:00–06:30 noite).

## API

`POST` com corpo JSON `{ action, token, chatUrl? }`

| action | O que faz |
|---|---|
| `status` | Estado atual (aplica NAC/logout automáticos se for o caso) |
| `login` / `logout` | Abre/fecha a sessão |
| `nac` | Inicia NAC (até 15 min), guarda o link do chat |
| `cancelar_nac` | Volta a atender; não gasta break; duração fica registrada |
| `break` | Inicia o break de 30 min (direto ou a partir do NAC) |
| `voltar` | Encerra o break e calcula atraso/adiantamento |

Resposta: `{ ok, erro?, status: { estado, breaksUsados, inicioNac, nacFimPrevisto, inicioBreak, breakFimPrevisto, podeNac, podeBreak, motivoBloqueio, ... } }`

## Extensão do Chrome

### Instalar (desenvolvimento)
1. Baixe o repositório e abra `chrome://extensions`.
2. Ative o **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e escolha a pasta `extension/`.
4. A página de **Opções** abre sozinha. Preencha a **URL da API** (a do App da Web, termina em `/exec`).
5. Fixe o ícone do TimeBreak na barra (ícone de quebra-cabeça → alfinete).

O ID da extensão é sempre `fchkcoomaondaenomhlgkohifceboacn` (fixado pela chave pública no `manifest.json`).

### Modos de login
- **Modo teste:** e-mail cadastrado na aba Usuarios + `TEST_SECRET`. Serve para testar antes do login Google.
- **Conta Google:** precisa de um cliente OAuth no Google Cloud (abaixo) e do `CLIENT_ID` em `extension/lib/config.js`.

### Login Google: configurar o cliente OAuth
1. No [Google Cloud Console](https://console.cloud.google.com/), crie um projeto (ex.: `TimeBreak`).
2. **Google Auth Platform → Primeiros passos:** nome do app `TimeBreak`, e-mail de suporte, público **Interno** (Workspace) ou **Externo** (conta pessoal, para teste).
3. Se for Externo em modo de teste: **Público → Usuários de teste** → adicione os e-mails que vão testar.
4. **Clientes → Criar cliente → Aplicativo da Web**, com o URI de redirecionamento autorizado:
   `https://fchkcoomaondaenomhlgkohifceboacn.chromiumapp.org/`
5. Copie o **ID do cliente** para `CLIENT_ID` em `extension/lib/config.js` e para a propriedade `OAUTH_CLIENT_ID` do Apps Script.
6. Na aba **Config** da planilha, `dominio` aceita mais de um domínio separado por vírgula (ex.: `20bet.com, gmail.com` durante os testes).

### O que a extensão faz
- Botão único de login/logout e cronômetro do tempo logado.
- **NAC** (até 15 min, com contagem regressiva) e **Cancelar NAC**; o link da aba do LiveChat é preenchido sozinho.
- **Break** (30 min); **Voltar** antes do tempo pede confirmação (adiantamento); depois do tempo o relógio fica vermelho (atraso).
- Avisos: faltam 3 min de NAC, NAC esgotado (break começou), faltam 5 min de break, hora de voltar.
- Selo no ícone: `ON` logado, minutos restantes no NAC (laranja) e no break (azul), `+N` em atraso (vermelho).
