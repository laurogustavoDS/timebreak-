// Teste de ponta a ponta: API -> regras -> planilha -> Telegram, com o Google simulado em memória.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function criarGoogleFalso() {
  const abas = {};
  const props = {};
  const cache = {};
  const telegram = [];
  let proximoMsgId = 100;

  function aba(nome) {
    const linhas = [];
    const celula = (r, c) => (linhas[r - 1] || [])[c - 1] ?? '';
    const sh = {
      appendRow(v) { linhas.push([...v]); },
      getLastRow() { return linhas.length; },
      getDataRange() {
        const vals = () => linhas.map((l) => [...l]);
        return { getValues: vals, getDisplayValues: () => vals().map((l) => l.map((x) => (x instanceof Date ? x.toISOString() : String(x)))) };
      },
      getRange(r, c, nr = 1, nc = 1) {
        return {
          setNumberFormat() { return this; },
          setValue(v) { (linhas[r - 1] ||= [])[c - 1] = v; return this; },
          // Como o Sheets: um apóstrofo no início marca texto e não fica no valor.
          setValues(m) { m.forEach((l, i) => l.forEach((v, j) => { (linhas[r - 1 + i] ||= [])[c - 1 + j] = typeof v === 'string' && v[0] === "'" ? v.slice(1) : v; })); return this; },
          getValues() { return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => celula(r + i, c + j))); },
        };
      },
      linhas,
    };
    return sh;
  }

  const ss = { getSheetByName: (n) => abas[n] };
  ['Usuarios', 'Config', 'Eventos', 'Pausas', 'NACs', 'Sessoes', 'Estado'].forEach((n) => { abas[n] = aba(n); abas[n].appendRow(['cabecalho']); });

  const ctx = {
    Intl, Date, Math, Object, Number, String, JSON, Array,
    console: { warn() {}, error(e) { throw e; }, log() {} },
    SpreadsheetApp: { openById: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => ({ texto: t }) }) },
    Utilities: {
      formatDate(d, fuso, fmt) {
        const p = ctx.Regras.partes(d, fuso);
        const z = (n) => String(n).padStart(2, '0');
        return fmt === 'HH:mm' ? `${z(p.h)}:${z(p.mi)}` : `${p.a}-${z(p.m)}-${z(p.d)}`;
      },
    },
    UrlFetchApp: {
      fetch(url, opts) {
        const payload = JSON.parse(opts.payload);
        const metodo = url.split('/').pop();
        telegram.push({ metodo, ...payload });
        return { getContentText: () => JSON.stringify({ ok: true, result: { message_id: metodo === 'sendMessage' ? proximoMsgId++ : payload.message_id } }) };
      },
    },
  };
  vm.createContext(ctx);
  const dir = path.join(__dirname, '..', 'apps-script');
  for (const f of ['regras.gs', 'planilha.gs', 'auth.gs', 'telegram.gs', 'Code.gs', 'gatilhos.gs']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  ctx.Regras = vm.runInContext('Regras', ctx);

  props.SPREADSHEET_ID = 'x';
  props.TEST_SECRET = 'segredo';
  props.TELEGRAM_TOKEN = 't';
  props.TELEGRAM_CHAT_ID = '-100';
  abas.Usuarios.appendRow(['ernesto@20bet.com', 'Ernesto', 'Chat', 'Noite', 'agente', 'SIM']);

  return { ctx, abas, telegram, props };
}

const t = (iso) => new Date(iso + '-03:00');
const LINK = 'https://my.livechatinc.com/chats/TQ1SXGU4HC/TQ1SYJ798K?shared=true';

test('fluxo completo grava planilha e Telegram no formato do grupo', () => {
  const { ctx, abas, telegram } = criarGoogleFalso();
  const usuario = ctx.buscarUsuario_('ernesto@20bet.com');
  const cfg = ctx.lerConfig_();
  const rodar = (acao, quando, dados = {}) => ctx.processar_(usuario, acao, t(quando), cfg, dados);

  assert.equal(rodar('login', '2026-12-28T19:55:00').ok, true);
  assert.equal(rodar('nac', '2026-12-29T02:10:00', { chatUrl: LINK }).ok, true);
  assert.equal(rodar('break', '2026-12-29T02:21:00').ok, true);
  const volta = rodar('voltar', '2026-12-29T02:57:00');
  assert.equal(volta.ok, true);
  assert.equal(volta.status.estado, 'LOGADO');
  assert.equal(volta.status.breaksUsados, 1);

  // Telegram: uma mensagem, editada até ficar igual ao formato do grupo
  assert.equal(telegram.filter((m) => m.metodo === 'sendMessage').length, 1);
  assert.equal(telegram.at(-1).text, `02:10 nac\n${LINK}\n02:21 break 1\n02:57 back Ernesto (+6 min atraso)`);

  // Planilha
  const pausa = abas.Pausas.linhas[1];
  assert.equal(pausa[4], '1/4');
  assert.equal(pausa[6], LINK);
  assert.equal(pausa[9], 11);   // tempo NAC
  assert.equal(pausa[10], 36);  // tempo break
  assert.equal(pausa[11], 6);   // atraso
  assert.equal(pausa[12], 0);   // adiantamento
  const nac = abas.NACs.linhas[1];
  assert.equal(nac[8], 'BREAK');
  assert.equal(nac[6], 11);
  const sessao = abas.Sessoes.linhas[1];
  assert.equal(sessao[7], 11); // tempo total NAC
  assert.equal(sessao[10], 6); // total atraso
  assert.deepEqual(abas.Eventos.linhas.slice(1).map((l) => l[5]), ['LOGIN', 'NAC', 'BREAK', 'VOLTA']);
});

test('NAC cancelado fica na aba NACs e edita a mensagem do grupo', () => {
  const { ctx, abas, telegram } = criarGoogleFalso();
  const usuario = ctx.buscarUsuario_('ernesto@20bet.com');
  const cfg = ctx.lerConfig_();
  ctx.processar_(usuario, 'login', t('2026-12-28T20:00:00'), cfg, {});
  ctx.processar_(usuario, 'nac', t('2026-12-29T04:02:00'), cfg, { chatUrl: LINK });
  const r = ctx.processar_(usuario, 'cancelar_nac', t('2026-12-29T04:07:00'), cfg, {});
  assert.equal(r.status.estado, 'LOGADO');
  assert.equal(r.status.breaksUsados, 0);
  const nac = abas.NACs.linhas[1];
  assert.equal(nac[8], 'CANCELADO');
  assert.equal(nac[6], 5);
  assert.equal(abas.Pausas.linhas.length, 1); // nenhuma pausa criada
  const sessao = abas.Sessoes.linhas[1];
  assert.deepEqual([sessao[7], sessao[8], sessao[9]], [5, 1, 5]);
  assert.equal(telegram.at(-1).metodo, 'editMessageText');
  assert.equal(telegram.at(-1).text, '04:02 nac — cancelado 04:07 (5 min) Ernesto');
});

test('rotina automática transforma NAC esgotado em break', () => {
  const { ctx, abas, telegram } = criarGoogleFalso();
  const usuario = ctx.buscarUsuario_('ernesto@20bet.com');
  const cfg = ctx.lerConfig_();
  ctx.processar_(usuario, 'login', t('2026-12-28T20:00:00'), cfg, {});
  ctx.processar_(usuario, 'nac', t('2026-12-29T03:00:00'), cfg, {});
  const r = ctx.processar_(usuario, 'status', t('2026-12-29T03:20:00'), cfg, {});
  assert.equal(r.status.estado, 'BREAK');
  assert.equal(abas.NACs.linhas[1][8], 'BREAK_AUTO');
  assert.equal(abas.Pausas.linhas[1][13], 'SIM');
  assert.equal(telegram.at(-1).text, '03:00 nac\n03:15 break 1 (NAC de 15 min esgotado)');
});

test('texto que parece fórmula, data ou número é gravado como texto', () => {
  const { ctx } = criarGoogleFalso();
  assert.equal(ctx.valorSeguro_('+6 min atraso'), "'+6 min atraso");
  assert.equal(ctx.valorSeguro_('=HACK()'), "'=HACK()");
  assert.equal(ctx.valorSeguro_('1/4'), "'1/4");
  assert.equal(ctx.valorSeguro_('10:35'), "'10:35");
  assert.equal(ctx.valorSeguro_('NAC de 4 min'), 'NAC de 4 min');
  assert.equal(ctx.valorSeguro_('https://my.livechatinc.com/chats/A/B'), 'https://my.livechatinc.com/chats/A/B');
  assert.equal(ctx.valorSeguro_(12), 12);
});

test('autenticação: domínio errado e usuário não cadastrado são recusados', () => {
  const { ctx } = criarGoogleFalso();
  const cfg = ctx.lerConfig_();
  assert.throws(() => ctx.autenticar_({ email: 'x@gmail.com', testSecret: 'segredo' }, cfg), /@20bet\.com/);
  assert.throws(() => ctx.buscarUsuario_('fulano@20bet.com'), /não está cadastrado/);
  assert.throws(() => ctx.autenticar_({}, cfg), /Faça login/);
});

test('aceita mais de um domínio na Config', () => {
  const { ctx } = criarGoogleFalso();
  const cfg = { ...ctx.lerConfig_(), dominio: '20bet.com, gmail.com' };
  assert.equal(ctx.validarDominio_('Lauro@Gmail.com', cfg), 'lauro@gmail.com');
  assert.equal(ctx.validarDominio_('a@20bet.com', cfg), 'a@20bet.com');
  assert.throws(() => ctx.validarDominio_('a@hotmail.com', cfg), /@20bet\.com/);
  assert.throws(() => ctx.validarDominio_('a@fake20bet.com', cfg), /@20bet\.com/);
});
