// Testes das regras de negócio. Rodar: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const codigo = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'regras.gs'), 'utf8');
const Regras = vm.runInNewContext(codigo + '\nRegras;', { Intl, Date, Math, Object, Number, String });

const cfg = Regras.completarConfig({});
const t = (iso) => new Date(iso + '-03:00'); // horário de São Paulo

/** Executa uma sequência de ações e devolve o estado final + todos os efeitos. */
function rodar(passos, turno = 'Dia') {
  let est = Regras.estadoVazio('ernesto@20bet.com');
  const efeitos = [];
  const erros = [];
  for (const [acao, quando, dados] of passos) {
    const r = Regras.executar(est, acao, t(quando), cfg, { turno, ...(dados || {}) });
    est = r.estado;
    efeitos.push(...r.efeitos);
    erros.push(r.erro);
  }
  return { est, efeitos, erros };
}
const de = (efeitos, tipo) => efeitos.filter((e) => e.tipo === tipo);
const LINK = 'https://my.livechatinc.com/chats/TQ1SXGU4HC/TQ1SYJ798K';

test('turno noite pertence ao dia em que começou', () => {
  assert.equal(Regras.calcularDataTurno(t('2026-12-29T02:10:00'), 'Noite', cfg), '2026-12-28');
  assert.equal(Regras.calcularDataTurno(t('2026-12-28T20:05:00'), 'Noite', cfg), '2026-12-28');
  assert.equal(Regras.calcularDataTurno(t('2026-12-29T07:55:00'), 'Dia', cfg), '2026-12-29');
});

test('fluxo completo do exemplo: NAC 02:10, break 02:21, back 02:51', () => {
  const { est, efeitos, erros } = rodar([
    ['login', '2026-12-28T19:55:00'],
    ['nac', '2026-12-29T02:10:00', { chatUrl: LINK + '?shared=true' }],
    ['break', '2026-12-29T02:21:00'],
    ['voltar', '2026-12-29T02:51:00'],
  ], 'Noite');
  assert.deepEqual(erros, [null, null, null, null]);
  assert.equal(est.estado, 'LOGADO');
  assert.equal(est.dataTurno, '2026-12-28');
  const nacFechado = de(efeitos, 'NAC_FECHAR')[0];
  assert.equal(nacFechado.resultado, 'BREAK');
  assert.equal(nacFechado.duracaoMin, 11);
  const pausa = de(efeitos, 'PAUSA_ABRIR')[0];
  assert.equal(pausa.numBreak, 1);
  assert.equal(pausa.link, LINK + '?shared=true');
  const fechou = de(efeitos, 'PAUSA_FECHAR')[0];
  assert.equal(fechou.atrasoMin, 0);
  assert.equal(fechou.adiantamentoMin, 0);
});

test('NAC e break bloqueados fora da janela (dia)', () => {
  const r = rodar([['login', '2026-12-29T08:00:00'], ['nac', '2026-12-29T08:30:00'], ['break', '2026-12-29T18:31:00']]);
  assert.match(r.erros[1], /Fora da janela/);
  assert.match(r.erros[2], /Fora da janela/);
});

test('janela da noite: 06:30 pode, 06:31 não', () => {
  const ok = rodar([['login', '2026-12-28T20:00:00'], ['nac', '2026-12-29T06:30:00']], 'Noite');
  assert.equal(ok.erros[1], null);
  const nao = rodar([['login', '2026-12-28T20:00:00'], ['break', '2026-12-29T06:31:00']], 'Noite');
  assert.match(nao.erros[1], /Fora da janela/);
  const cedo = rodar([['login', '2026-12-28T20:00:00'], ['nac', '2026-12-28T20:59:00']], 'Noite');
  assert.match(cedo.erros[1], /Fora da janela/);
});

test('NAC passa de 15 min: break começa sozinho em inicio+15', () => {
  const { est, efeitos } = rodar([
    ['login', '2026-12-29T08:00:00'],
    ['nac', '2026-12-29T18:30:00'],
    ['status', '2026-12-29T18:52:00'],
  ]);
  assert.equal(est.estado, 'BREAK');
  assert.equal(est.inicioBreak.toISOString(), t('2026-12-29T18:45:00').toISOString());
  assert.equal(de(efeitos, 'NAC_FECHAR')[0].resultado, 'BREAK_AUTO');
  assert.equal(de(efeitos, 'PAUSA_ABRIR')[0].nacAuto, true);
});

test('último break pode terminar às 19:15', () => {
  const { erros, efeitos } = rodar([
    ['login', '2026-12-29T08:00:00'],
    ['nac', '2026-12-29T18:30:00'],
    ['break', '2026-12-29T18:45:00'],
    ['voltar', '2026-12-29T19:15:00'],
  ]);
  assert.deepEqual(erros, [null, null, null, null]);
  assert.equal(de(efeitos, 'PAUSA_FECHAR')[0].atrasoMin, 0);
});

test('cancelar NAC não gasta break e registra a duração', () => {
  const { est, efeitos, erros } = rodar([
    ['login', '2026-12-29T08:00:00'],
    ['nac', '2026-12-29T12:00:00', { chatUrl: LINK }],
    ['cancelar_nac', '2026-12-29T12:05:00'],
  ]);
  assert.deepEqual(erros, [null, null, null]);
  assert.equal(est.estado, 'LOGADO');
  assert.equal(est.breaksUsados, 0);
  const f = de(efeitos, 'NAC_FECHAR')[0];
  assert.equal(f.resultado, 'CANCELADO');
  assert.equal(f.duracaoMin, 5);
  const soma = de(efeitos, 'SESSAO_SOMAR')[0].valores;
  assert.deepEqual({ ...soma }, { nacTotal: 5, nacCancelados: 1, nacCanceladoTempo: 5 });
});

test('cancelar NAC depois dos 15 min avisa que o break já começou', () => {
  const { est, erros } = rodar([
    ['login', '2026-12-29T08:00:00'],
    ['nac', '2026-12-29T12:00:00'],
    ['cancelar_nac', '2026-12-29T12:16:00'],
  ]);
  assert.equal(est.estado, 'BREAK');
  assert.match(erros[2], /break já começou/);
});

test('break direto sem NAC', () => {
  const { efeitos, erros } = rodar([['login', '2026-12-29T08:00:00'], ['break', '2026-12-29T14:00:00']]);
  assert.deepEqual(erros, [null, null]);
  assert.equal(de(efeitos, 'NAC_FECHAR').length, 0);
  assert.equal(de(efeitos, 'PAUSA_ABRIR')[0].inicioNac, null);
});

test('atraso e adiantamento', () => {
  const atrasado = rodar([['login', '2026-12-29T08:00:00'], ['break', '2026-12-29T10:00:00'], ['voltar', '2026-12-29T10:36:00']]);
  assert.equal(de(atrasado.efeitos, 'PAUSA_FECHAR')[0].atrasoMin, 6);
  assert.equal(de(atrasado.efeitos, 'PAUSA_FECHAR')[0].adiantamentoMin, 0);
  const adiantado = rodar([['login', '2026-12-29T08:00:00'], ['break', '2026-12-29T10:00:00'], ['voltar', '2026-12-29T10:27:00']]);
  assert.equal(de(adiantado.efeitos, 'PAUSA_FECHAR')[0].adiantamentoMin, 3);
  assert.equal(de(adiantado.efeitos, 'PAUSA_FECHAR')[0].atrasoMin, 0);
});

test('máximo de 4 breaks por turno', () => {
  const passos = [['login', '2026-12-29T08:00:00']];
  ['10', '12', '14', '16'].forEach((h) => {
    passos.push(['break', `2026-12-29T${h}:00:00`], ['voltar', `2026-12-29T${h}:30:00`]);
  });
  passos.push(['nac', '2026-12-29T17:00:00']);
  const { est, erros } = rodar(passos);
  assert.equal(est.breaksUsados, 4);
  assert.match(erros.at(-1), /4 breaks/);
});

test('breaks zeram no turno seguinte', () => {
  const { est } = rodar([
    ['login', '2026-12-29T08:00:00'], ['break', '2026-12-29T10:00:00'], ['voltar', '2026-12-29T10:30:00'],
    ['logout', '2026-12-29T20:00:00'], ['login', '2026-12-30T08:00:00'],
  ]);
  assert.equal(est.breaksUsados, 0);
  assert.equal(est.dataTurno, '2026-12-30');
});

test('logout bloqueado durante NAC e break', () => {
  const r = rodar([['login', '2026-12-29T08:00:00'], ['nac', '2026-12-29T10:00:00'], ['logout', '2026-12-29T10:01:00']]);
  assert.match(r.erros[2], /Termine/);
});

test('logout automático após o fim do turno, fechando break pendente', () => {
  const { est, efeitos } = rodar([
    ['login', '2026-12-29T08:00:00'],
    ['break', '2026-12-29T18:30:00'],
    ['status', '2026-12-29T20:31:00'],
  ]);
  assert.equal(est.estado, 'DESLOGADO');
  const volta = de(efeitos, 'PAUSA_FECHAR')[0];
  assert.equal(volta.ts.toISOString(), t('2026-12-29T19:00:00').toISOString());
  const sessao = de(efeitos, 'SESSAO_FECHAR')[0];
  assert.equal(sessao.auto, true);
  assert.equal(sessao.ts.toISOString(), t('2026-12-29T20:00:00').toISOString());
});

test('link que não é do LiveChat é descartado', () => {
  const { efeitos } = rodar([['login', '2026-12-29T08:00:00'], ['nac', '2026-12-29T10:00:00', { chatUrl: 'https://evil.com/x' }]]);
  assert.equal(de(efeitos, 'NAC_ABRIR')[0].link, '');
});

test('resumo informa se pode pausar', () => {
  const { est } = rodar([['login', '2026-12-29T08:00:00']]);
  const cedo = Regras.resumo(est, t('2026-12-29T08:10:00'), cfg);
  assert.equal(cedo.podeNac, false);
  assert.match(cedo.motivoBloqueio, /janela/);
  const ok = Regras.resumo(est, t('2026-12-29T10:00:00'), cfg);
  assert.equal(ok.podeNac, true);
});
