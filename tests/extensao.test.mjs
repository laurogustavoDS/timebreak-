// Testes das funções puras da extensão (extension/lib/estado.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatar, relogio, badge, planoAlarmes, escolherLinkChat, linkValido } from '../extension/lib/estado.js';

const T = (iso) => Date.parse(iso + '-03:00');
const ISO = (iso) => new Date(T(iso)).toISOString();

test('formatar', () => {
  assert.equal(formatar(0), '00:00');
  assert.equal(formatar(65 * 1000), '01:05');
  assert.equal(formatar(15 * 60 * 1000), '15:00');
  assert.equal(formatar((3 * 3600 + 42 * 60 + 10) * 1000), '3:42:10');
  assert.equal(formatar(-90 * 1000), '01:30');
});

test('relógio logado conta para cima', () => {
  const st = { estado: 'LOGADO', inicioSessao: ISO('2026-12-29T08:00:00') };
  const r = relogio(st, T('2026-12-29T11:42:10'));
  assert.equal(formatar(r.ms), '3:42:10');
  assert.equal(r.sobe, true);
});

test('relógio do NAC desce e avisa nos 3 últimos minutos', () => {
  const st = { estado: 'NAC', nacFimPrevisto: ISO('2026-12-29T10:15:00') };
  assert.equal(formatar(relogio(st, T('2026-12-29T10:03:20')).ms), '11:40');
  assert.equal(relogio(st, T('2026-12-29T10:03:20')).alerta, false);
  assert.equal(relogio(st, T('2026-12-29T10:12:30')).alerta, true);
  assert.equal(relogio(st, T('2026-12-29T10:20:00')).ms, 0);
});

test('relógio do break vira atraso depois dos 30 min', () => {
  const st = { estado: 'BREAK', numBreak: 2, breakFimPrevisto: ISO('2026-12-29T10:30:00') };
  const antes = relogio(st, T('2026-12-29T10:10:00'));
  assert.equal(formatar(antes.ms), '20:00');
  assert.equal(antes.atrasado, false);
  const depois = relogio(st, T('2026-12-29T10:36:30'));
  assert.equal(depois.atrasado, true);
  assert.equal(formatar(depois.ms), '06:30');
  assert.match(depois.rotulo, /Break 2: atraso/);
});

test('relógio usa a hora do servidor (offset)', () => {
  // PC 2 min adiantado: offset = -2 min
  const st = { estado: 'NAC', nacFimPrevisto: ISO('2026-12-29T10:15:00'), offsetMs: -120000 };
  assert.equal(formatar(relogio(st, T('2026-12-29T10:07:00')).ms), '10:00');
});

test('selo do ícone', () => {
  assert.deepEqual(badge(null), { texto: '', cor: '#6b7280' });
  assert.equal(badge({ estado: 'LOGADO', inicioSessao: ISO('2026-12-29T08:00:00') }).texto, 'ON');
  assert.equal(badge({ estado: 'NAC', nacFimPrevisto: ISO('2026-12-29T10:15:00') }, T('2026-12-29T10:03:20')).texto, '12');
  const brk = { estado: 'BREAK', numBreak: 1, breakFimPrevisto: ISO('2026-12-29T10:30:00') };
  assert.equal(badge(brk, T('2026-12-29T10:10:00')).texto, '20');
  assert.deepEqual(badge(brk, T('2026-12-29T10:37:00')), { texto: '+7', cor: '#dc2626' });
});

test('alarmes agendados', () => {
  const nac = planoAlarmes({ estado: 'NAC', nacFimPrevisto: ISO('2026-12-29T10:15:00') });
  assert.deepEqual(nac.map((a) => a.nome), ['nac-aviso', 'nac-fim']);
  assert.equal(nac[0].quando, T('2026-12-29T10:12:00'));
  const brk = planoAlarmes({ estado: 'BREAK', breakFimPrevisto: ISO('2026-12-29T10:30:00'), offsetMs: 60000 });
  assert.equal(brk[1].quando, T('2026-12-29T10:29:00')); // PC 1 min atrasado: alarme 1 min antes no relógio do PC
  assert.deepEqual(planoAlarmes({ estado: 'LOGADO' }), []);
});

test('escolhe o link do chat certo', () => {
  const abas = [
    { url: 'https://my.livechatinc.com/archives', active: true, lastAccessed: 5 },
    { url: 'https://my.livechatinc.com/chats/AAA/111', active: false, lastAccessed: 3 },
    { url: 'https://my.livechatinc.com/chats/BBB/222', active: false, lastAccessed: 9 },
  ];
  assert.equal(escolherLinkChat(abas), 'https://my.livechatinc.com/chats/BBB/222');
  abas[1].active = true;
  assert.equal(escolherLinkChat(abas), 'https://my.livechatinc.com/chats/AAA/111');
  assert.equal(escolherLinkChat([{ url: 'https://google.com' }]), '');
  assert.equal(escolherLinkChat([]), '');
});

test('valida link do LiveChat', () => {
  assert.equal(linkValido('https://my.livechatinc.com/chats/TQ1SXGU4HC/TQ1SYJ798K?shared=true'), true);
  assert.equal(linkValido('https://my.livechatinc.com/archives'), false);
  assert.equal(linkValido('https://evil.com/chats/x'), false);
});
