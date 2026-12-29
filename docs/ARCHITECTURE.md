# TimeBreak — Arquitetura

Sistema interno para registrar **login/logout, NAC e Break** dos agentes da oficina, substituindo o registro manual no grupo do Telegram.

- **Uso:** interno, apenas contas `@20bet.com` (Google Workspace)
- **Navegador:** Google Chrome
- **Armazenamento:** Google Sheets
- **Backend:** Google Apps Script (Web App)
- **Avisos:** bot do Telegram no grupo já existente

---

## 1. Regras de negócio

| Regra | Turno dia | Turno noite |
|---|---|---|
| Horário do turno | 08:00 → 20:00 | 20:00 → 08:00 |
| Janela de pausa (início) | a partir de 09:00 | a partir de 21:00 |
| Último início de pausa (NAC ou break direto) | 18:30 | 06:30 |
| Limite para terminar o break | 19:15 | 07:15 |

| Regra | Valor |
|---|---|
| Breaks por turno | 4 |
| Duração do break | 30 min (voltar antes = **adiantamento**, voltar depois = **atraso**, ambos registrados) |
| NAC | opcional, no máximo 15 min, sempre antes de um break |
| NAC passou de 15 min | o break começa sozinho e aparece um alerta |
| Cancelar NAC | permitido: o agente volta a atender e **não gasta** um break |
| NAC conta como break? | não, é um tempo à parte |
| Data do turno | o turno noite pertence ao dia em que começou (noite de 28/12 = 28/12 20:00 → 29/12 08:00) |

> Por que "data do turno" e não data do calendário? Se fosse pelo calendário, à meia-noite a contagem de breaks do turno noite zeraria e o agente ganharia mais 4 breaks.

---

## 2. Máquina de estados do agente

```
[DESLOGADO] --login--> [LOGADO] --nac--> [NAC ≤15min] --break / 15min--> [BREAK 30min] --voltar--> [LOGADO]
                          |                                                  ▲
                          |      ▲                                           ▲
                          |      +----cancelar NAC----[NAC]                  |
                          +-------------------break (sem NAC)----------------+
[LOGADO] --logout--> [DESLOGADO]
```

| Ação | De | Para | Condições |
|---|---|---|---|
| `login` | DESLOGADO | LOGADO | e-mail @20bet.com, cadastrado e ativo |
| `logout` | LOGADO | DESLOGADO | não pode estar em NAC/BREAK |
| `nac` | LOGADO | NAC | dentro da janela, antes do último início, breaks usados < 4 |
| `cancelar_nac` | NAC | LOGADO | antes dos 15 min; não consome break |
| `break` | LOGADO ou NAC | BREAK | mesmas condições do NAC (se vier de NAC, já foram checadas) |
| *(automático)* | NAC | BREAK | 15 min após o início do NAC → break começa em `inicio_nac + 15min` |
| `voltar` | BREAK | LOGADO | a qualquer momento; antes de 30 min pede confirmação. Diferença = `volta − (início_break + 30min)`: positiva = **atraso**, negativa = **adiantamento** |

Decisões:
- **O NAC pode ser cancelado.** O agente volta para LOGADO, o break continua disponível e o cancelamento fica registrado em `Eventos` (tipo `NAC_CANCELADO`) e na aba `NACs` com início, fim e duração, porque o tempo sem receber chats conta na métrica. Se não for cancelado nem virar break pelo botão, vira break automaticamente aos 15 min.
- A transição automática acontece **no servidor** de forma "preguiçosa". Em qualquer chamada, se existir um NAC com mais de 15 min, o servidor registra o break com horário `inicio_nac + 15min`. Assim o registro fica correto mesmo se o PC desligar.
- Sem logout no fim do turno: um gatilho do Apps Script fecha a sessão às 20:30 / 08:30 e marca `logout_automatico = SIM`.

---

## 3. Componentes

```
┌──────────── Extensão Chrome (Manifest V3) ────────────┐
│ popup/       botões, cronômetros, contador 0/4         │
│ background/  estado, chrome.alarms, notificações       │
└──────────────┬─────────────────────────────────────────┘
               │ HTTPS POST { action, token, chatUrl? }
┌──────────────▼──────── Apps Script Web App ───────────┐
│ auth.gs      valida token Google + domínio + cadastro  │
│ regras.gs    máquina de estados e janelas              │
│ planilha.gs  leitura/escrita com LockService           │
│ telegram.gs  envio/edição de mensagens                 │
│ gatilhos.gs  logout automático, arquivo mensal         │
└───────┬───────────────────────────────┬───────────────┘
        ▼                               ▼
  Google Sheets                  Bot Telegram → grupo
```

### 3.1 Extensão

- **Permissões:** `identity`, `storage`, `alarms`, `notifications`, `tabs`
- **host_permissions:** `https://my.livechatinc.com/*`, `https://script.google.com/*`
- **Cronômetros:** calculados como `agora − início_do_servidor`. Não dependem de `setInterval` (o service worker do MV3 dorme).
- **Alarmes:** NAC em 12 min (aviso) e 15 min (break automático + alerta); Break em 25 min (aviso) e 30 min (alerta "hora de voltar"; a partir daí o cronômetro fica vermelho e conta o atraso). Se o agente apertar Voltar antes dos 30 min, aparece a confirmação: *"Voltar agora? Será registrado adiantamento de X min."*
- **Captura do link (NAC):** `chrome.tabs.query({ url: "https://my.livechatinc.com/chats/*" })`, dando preferência à aba ativa. É registrada a URL normal do chat. Se nenhuma for encontrada, aparece um campo para colar o link manualmente (opcional).

Popup (agente logado, dentro da janela):

```
⏱ Logado há 03:42:10          Breaks: 2/4
[   NAC   ]   [  BREAK  ]
                       [ Logout ]
```

Durante o NAC, o botão NAC vira **Cancelar NAC** e o Break continua ao lado:

```
⏳ NAC 11:42 restantes        Breaks: 2/4
[ Cancelar NAC ]   [  BREAK  ]
```

### 3.2 Autenticação

1. A extensão chama `chrome.identity.getAuthToken` (scopes `openid email`) com um OAuth Client ID do tipo *Chrome Extension*. O ID da extensão fica fixo via `key` no manifest.
2. Envia o token ao Apps Script.
3. O Apps Script valida em `https://oauth2.googleapis.com/tokeninfo`:
   - o `azp`/`aud` é igual ao Client ID do projeto
   - o e-mail termina em `@20bet.com` e está verificado
   - o e-mail existe na aba `Usuarios` com `ativo = SIM`
4. O resultado fica em cache (`CacheService`, 5 min) para não consultar o Google a cada clique.

Web App publicado como **Executar como: eu (dono)**. Os agentes **não têm acesso** à planilha.

### 3.3 API (Apps Script `doPost`)

| `action` | Corpo extra | Resposta |
|---|---|---|
| `status` | — | estado atual, horários de início, breaks usados, se pode NAC/Break |
| `login` / `logout` | — | novo estado |
| `nac` | `chatUrl` (opcional) | novo estado + `inicio_nac` |
| `cancelar_nac` | — | volta para LOGADO |
| `break` | — | novo estado + `inicio_break` + nº do break |
| `voltar` | — | novo estado + `diferenca_min` (+ atraso / − adiantamento) |

Todas as respostas seguem `{ ok, estado, erro? }`. Os erros vêm com mensagem pronta para mostrar ao agente, por exemplo: `"Fora da janela de pausa (09:00–18:30)"`.

---

## 4. Planilha

Um arquivo por mês: `TimeBreak - AAAA-MM` (criado pelo gatilho mensal). As abas `Usuarios` e `Config` ficam num arquivo fixo `TimeBreak - Cadastro`.

### `Eventos` (log bruto, só o script escreve)
| Data/hora | E-mail | Nome | Turno | Data turno | Tipo | Nº break | Link chat | Origem |
|---|---|---|---|---|---|---|---|---|
| 29/12 02:10 | ernesto@20bet.com | Ernesto | Noite | 28/12 | NAC | 3 | https://my.livechatinc.com/chats/… | botão |
| 29/12 02:21 | ernesto@20bet.com | Ernesto | Noite | 28/12 | BREAK | 3 | | botão |
| 29/12 02:51 | ernesto@20bet.com | Ernesto | Noite | 28/12 | VOLTA | 3 | | botão |

`Tipo`: LOGIN, LOGOUT, NAC, NAC_CANCELADO, BREAK, VOLTA, AJUSTE · `Origem`: botão, automático, admin

### `Pausas` (uma linha por break)
| Data turno | Turno | Nome | Break | Início NAC | Link | Início break | Volta | Tempo NAC | Tempo break | Atraso | Adiantamento | NAC auto |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 28/12 | Noite | Ernesto | 3/4 | 02:10 | link | 02:21 | 02:51 | 11 min | 30 min | 0 | 0 | NÃO |
| 28/12 | Noite | Ernesto | 4/4 | — | — | 05:00 | 05:36 | — | 36 min | 6 min | 0 | NÃO |
| 28/12 | Dia | Ana | 1/4 | — | — | 10:00 | 10:27 | — | 27 min | 0 | 3 min | NÃO |

Atraso e adiantamento ficam em colunas separadas (sempre positivas) para facilitar somas e filtros. O mesmo break nunca tem os dois preenchidos.

Quando o break foi direto, sem NAC, as colunas de NAC ficam vazias.

### `NACs` (uma linha por NAC, inclusive os cancelados)
O NAC é tempo em que o agente **não recebe chats** e por isso conta na métrica, mesmo quando não termina em break.

| Data turno | Turno | Nome | Início NAC | Fim NAC | Duração | Link chat | Resultado | Nº break |
|---|---|---|---|---|---|---|---|---|
| 28/12 | Noite | Ernesto | 02:10 | 02:21 | 11 min | link | BREAK | 3 |
| 28/12 | Noite | Ernesto | 04:02 | 04:07 | 5 min | link | CANCELADO | — |
| 28/12 | Noite | Ernesto | 05:30 | 05:45 | 15 min | link | BREAK_AUTO | 4 |

`Resultado`: BREAK (apertou Break), BREAK_AUTO (passou de 15 min), CANCELADO (voltou a atender).

### `Sessoes`
| Data turno | Turno | Nome | Login | Logout | Tempo logado | Tempo total em NAC | NACs cancelados | Tempo em NAC cancelado | Total atraso | Total adiantamento | Logout automático |

### `Usuarios` (chefes editam)
| E-mail | Nome | Função (Chat/Ticket/QA) | Turno (Dia/Noite) | Papel (agente/admin) | Ativo |

### `Config` (chefes editam)
`break_min=30` · `nac_max_min=15` · `breaks_por_turno=4` · janelas por turno · `fuso=America/Sao_Paulo`

### Permissões
- **Dono:** conta que publica o script
- **Chefes:** editores de `Usuarios` e `Config`, leitores do resto
- **Agentes:** sem acesso
- `Eventos`, `Pausas`, `NACs` e `Sessoes` ficam protegidas. Correções entram como evento `AJUSTE` com motivo (nada é apagado).

---

## 5. Telegram

O token e o `chat_id` ficam nas **Propriedades do Script**, nunca no código nem no GitHub.

Uma mensagem por pausa, **editada** a cada etapa (`editMessageText`, `message_id` salvo na aba `Pausas`):

```
02:10 nac
https://my.livechatinc.com/chats/TQ1SXGU4HC/TQ1SYJ798K
02:21 break 3
02:51 back Ernesto
```

Sem NAC: `14:00 break 1` → `14:30 back Ernesto`. NAC cancelado: a mesma mensagem é editada para `04:02 nac — cancelado 04:07 (5 min) Ernesto`. Com atraso, a última linha mostra `05:36 back Ernesto (+6 min atraso)`; com adiantamento, `10:27 back Ana (−3 min adiantado)`.

Se o Telegram falhar, o registro na planilha continua valendo. O Telegram é só o alto-falante.

---

## 6. Concorrência e limites

- `LockService.getScriptLock()` em toda escrita, para que cliques simultâneos na troca de turno virem uma fila.
- Escrita em lote (`appendRow` por evento + atualização pontual em `Pausas`).
- Quota do Workspace: UrlFetch de 100 mil/dia, folgado para o volume esperado.

---

## 7. Distribuição

Chrome Web Store, **publicação privada para o domínio 20bet.com**. Pelo Google Admin, dá para **forçar a instalação** nos PCs da oficina. Durante os testes, usar "Carregar sem compactação".

---

## 8. Estrutura do repositório

```
timebreak/
├── extension/
│   ├── manifest.json
│   ├── popup/        (popup.html, popup.css, popup.js)
│   ├── background/   (service-worker.js)
│   └── lib/          (api.js, timer.js)
├── apps-script/
│   ├── appsscript.json
│   ├── Code.gs  auth.gs  regras.gs  planilha.gs  telegram.gs  gatilhos.gs
│   └── .clasp.json   (fora do git)
├── docs/ARCHITECTURE.md
└── .github/workflows/
    ├── extension-zip.yml   (gera o .zip para a Web Store)
    └── apps-script.yml     (clasp push + deploy)
```

---

## 9. Fases

1. **Planilha + Apps Script:** abas, regras, API, testes com `curl`
2. **Extensão:** login, botões, cronômetros, alarmes, captura do link
3. **Telegram:** envio e edição de mensagens
4. **Admin:** visão de todos no popup, ajuste com motivo, gatilhos automáticos
5. **Distribuição:** publicação privada e instalação forçada
