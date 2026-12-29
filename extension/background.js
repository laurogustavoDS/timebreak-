// TimeBreak — service worker.
// Faz todas as chamadas à API (o popup fecha sozinho e não pode esperar um login),
// guarda o último status, agenda alarmes e mantém o selo do ícone atualizado.
import { chamar, ping } from './lib/api.js';
import { trocarConta } from './lib/auth.js';
import { badge, planoAlarmes, escolherLinkChat, linkValido } from './lib/estado.js';

const ALARMES_ESTADO = ['nac-aviso', 'nac-fim', 'break-aviso', 'break-fim'];

// ------------------------------------------------------------------ mensagens do popup / opções

chrome.runtime.onMessage.addListener((msg, _remetente, responder) => {
  tratar(msg).then(responder, (e) => responder({ ok: false, erro: e.message }));
  return true; // resposta assíncrona
});

async function tratar(msg) {
  switch (msg.tipo) {
    case 'status':
      return executar('status');
    case 'link':
      return { ok: true, link: await linkDoChat() };
    case 'acao': {
      const extra = {};
      if (msg.action === 'nac') {
        const informado = (msg.chatUrl || '').trim();
        extra.chatUrl = linkValido(informado) ? informado : await linkDoChat();
      }
      return executar(msg.action, extra, { interactive: msg.action === 'login' });
    }
    case 'trocar-conta':
      await trocarConta();
      await guardar(null);
      return { ok: true };
    case 'ping':
      return { ok: true, resposta: await ping() };
    default:
      return { ok: false, erro: 'Mensagem desconhecida.' };
  }
}

async function executar(action, extra = {}, opcoes = {}) {
  try {
    const r = await chamar(action, extra, opcoes);
    if (r.status) await guardar(r.status);
    return r;
  } catch (e) {
    const { ultimoStatus } = await chrome.storage.local.get('ultimoStatus');
    return { ok: false, erro: e.message, status: ultimoStatus || null };
  }
}

// ------------------------------------------------------------------ estado, selo e alarmes

async function guardar(status) {
  const anterior = (await chrome.storage.local.get('ultimoStatus')).ultimoStatus;
  await chrome.storage.local.set({ ultimoStatus: status });
  await atualizarSelo(status);
  await agendar(status);
  avisarMudanca(anterior, status);
}

async function atualizarSelo(status) {
  const b = badge(status);
  await chrome.action.setBadgeText({ text: b.texto });
  await chrome.action.setBadgeBackgroundColor({ color: b.cor });
  const titulo = status && status.estado !== 'DESLOGADO'
    ? `TimeBreak: ${status.nome || ''} (${status.estado})` : 'TimeBreak: deslogado';
  await chrome.action.setTitle({ title: titulo });
}

async function agendar(status) {
  for (const nome of ALARMES_ESTADO) await chrome.alarms.clear(nome);
  const agora = Date.now();
  for (const a of planoAlarmes(status)) {
    if (a.quando > agora) await chrome.alarms.create(a.nome, { when: a.quando });
  }
  // Relógio do selo e sincronização com o servidor enquanto logado.
  if (status && status.estado !== 'DESLOGADO') {
    if (!(await chrome.alarms.get('tick'))) chrome.alarms.create('tick', { periodInMinutes: 0.5 });
    if (!(await chrome.alarms.get('sincronizar'))) chrome.alarms.create('sincronizar', { periodInMinutes: 5 });
  } else {
    await chrome.alarms.clear('tick');
    await chrome.alarms.clear('sincronizar');
  }
}

/** Avisa quando o servidor mudou o estado sozinho (ex.: NAC virou break). */
function avisarMudanca(anterior, atual) {
  if (!anterior || !atual) return;
  if (anterior.estado === 'NAC' && atual.estado === 'BREAK') {
    notificar('nac-virou-break', 'NAC encerrado', `Os 15 min de NAC acabaram. Break ${atual.numBreak} começou.`, true);
  }
  if (anterior.estado !== 'DESLOGADO' && atual.estado === 'DESLOGADO' && anterior.estado !== atual.estado) {
    chrome.notifications.clear('break-fim');
  }
}

function notificar(id, titulo, mensagem, fixa = false) {
  chrome.notifications.create(id, {
    type: 'basic', iconUrl: 'icons/icon128.png', title: titulo, message: mensagem,
    priority: 2, requireInteraction: fixa
  });
}

chrome.alarms.onAlarm.addListener(async (alarme) => {
  const { ultimoStatus } = await chrome.storage.local.get('ultimoStatus');
  switch (alarme.name) {
    case 'tick':
      await atualizarSelo(ultimoStatus);
      break;
    case 'sincronizar':
      await executar('status');
      break;
    case 'nac-aviso':
      notificar('nac-aviso', 'NAC: faltam 3 minutos', 'Finalize o atendimento. Depois disso o break começa sozinho.');
      break;
    case 'nac-fim':
      await executar('status'); // o servidor inicia o break; avisarMudanca notifica
      break;
    case 'break-aviso':
      notificar('break-aviso', 'Break: faltam 5 minutos', 'Prepare-se para voltar.');
      break;
    case 'break-fim':
      notificar('break-fim', 'Hora de voltar!', 'Seu break de 30 minutos terminou. Clique em Voltar na extensão.', true);
      break;
  }
});

chrome.notifications.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  if (chrome.action.openPopup) chrome.action.openPopup().catch(() => {});
});

// ------------------------------------------------------------------ link do chat (LiveChat)

async function linkDoChat() {
  const abas = await chrome.tabs.query({ url: 'https://my.livechatinc.com/*' });
  return escolherLinkChat(abas);
}

// ------------------------------------------------------------------ início

chrome.runtime.onStartup.addListener(() => executar('status'));
chrome.runtime.onInstalled.addListener((info) => {
  if (info.reason === 'install') chrome.runtime.openOptionsPage();
  executar('status');
});
