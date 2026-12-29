// Funções puras: relógios, badge, alarmes e escolha do link do chat.
// Sem chrome.*, para poderem ser testadas com Node.

const MIN = 60 * 1000;

/** "mm:ss" ou "h:mm:ss" para um tempo em ms (sempre positivo). */
export function formatar(ms) {
  const total = Math.max(0, Math.floor(Math.abs(ms) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const dois = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${dois(m)}:${dois(s)}` : `${dois(m)}:${dois(s)}`;
}

/** Hora do servidor agora, corrigindo a diferença de relógio do PC. */
export function agoraServidor(status, agoraLocal = Date.now()) {
  return agoraLocal + ((status && status.offsetMs) || 0);
}

/**
 * O que o cronômetro principal mostra.
 * LOGADO: tempo logado (sobe). NAC: tempo restante (desce).
 * BREAK: tempo restante; depois de zerar, conta o atraso (vermelho).
 */
export function relogio(status, agoraLocal = Date.now()) {
  if (!status || status.estado === 'DESLOGADO') return null;
  const agora = agoraServidor(status, agoraLocal);
  if (status.estado === 'LOGADO') {
    return { rotulo: 'Tempo logado', ms: agora - Date.parse(status.inicioSessao), sobe: true, atrasado: false };
  }
  if (status.estado === 'NAC') {
    const resta = Date.parse(status.nacFimPrevisto) - agora;
    return { rotulo: 'NAC: tempo restante', ms: Math.max(0, resta), sobe: false, atrasado: false, alerta: resta <= 3 * MIN };
  }
  if (status.estado === 'BREAK') {
    const resta = Date.parse(status.breakFimPrevisto) - agora;
    return resta >= 0
      ? { rotulo: `Break ${status.numBreak}: tempo restante`, ms: resta, sobe: false, atrasado: false, alerta: resta <= 5 * MIN }
      : { rotulo: `Break ${status.numBreak}: atraso`, ms: -resta, sobe: true, atrasado: true };
  }
  return null;
}

/** Texto e cor do selo no ícone da extensão. */
export function badge(status, agoraLocal = Date.now()) {
  if (!status || status.estado === 'DESLOGADO') return { texto: '', cor: '#6b7280' };
  if (status.estado === 'LOGADO') return { texto: 'ON', cor: '#16a34a' };
  const r = relogio(status, agoraLocal);
  const min = Math.ceil(r.ms / MIN);
  if (status.estado === 'NAC') return { texto: String(min), cor: '#d97706' };
  return r.atrasado ? { texto: '+' + Math.floor(r.ms / MIN), cor: '#dc2626' } : { texto: String(min), cor: '#2563eb' };
}

/**
 * Alarmes a agendar para o estado atual (horários em relógio do PC).
 * nac-aviso: faltam 3 min; nac-fim: atualiza (o servidor inicia o break sozinho);
 * break-aviso: faltam 5 min; break-fim: hora de voltar.
 */
export function planoAlarmes(status) {
  if (!status) return [];
  const off = status.offsetMs || 0;
  const local = (iso, menosMin = 0) => Date.parse(iso) - off - menosMin * MIN;
  if (status.estado === 'NAC') {
    return [
      { nome: 'nac-aviso', quando: local(status.nacFimPrevisto, 3) },
      { nome: 'nac-fim', quando: local(status.nacFimPrevisto) + 2000 }
    ];
  }
  if (status.estado === 'BREAK') {
    return [
      { nome: 'break-aviso', quando: local(status.breakFimPrevisto, 5) },
      { nome: 'break-fim', quando: local(status.breakFimPrevisto) }
    ];
  }
  return [];
}

const PADRAO_CHAT = /^https:\/\/my\.livechatinc\.com\/chats\/[^/?#]+/;

/** Escolhe o link do chat entre as abas do LiveChat: a ativa primeiro, depois a mais recente. */
export function escolherLinkChat(abas) {
  const chats = (abas || []).filter((t) => PADRAO_CHAT.test(t.url || ''));
  if (!chats.length) return '';
  chats.sort((a, b) => (b.active - a.active) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)));
  return chats[0].url;
}

export function linkValido(url) {
  return PADRAO_CHAT.test(String(url || '').trim());
}
