# TimeBreak

Registro interno de **login/logout, NAC e Break** dos agentes, com extensão para Chrome, Google Sheets e avisos no Telegram.

> Status: **fase 1** — planilha + Apps Script (backend). A extensão vem na fase 2.
> Arquitetura completa em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Estrutura

```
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
