import { relogio, formatar, agoraServidor, linkValido } from './lib/estado.js';
import { lerConfig } from './lib/config.js';

const $ = (id) => document.getElementById(id);
let status = null;
let ocupado = false;
let pediuAtualizacao = false;

const hora = (iso) => iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';

function enviar(msg) {
  return new Promise((ok) => chrome.runtime.sendMessage(msg, (r) => ok(r || { ok: false, erro: 'Sem resposta da extensão.' })));
}

function mostrar(vista) {
  for (const v of document.querySelectorAll('.vista')) v.hidden = v.id !== vista;
}

function erro(texto) {
  $('erro').hidden = !texto;
  $('erro').textContent = texto || '';
}

// ------------------------------------------------------------------ desenho

function desenhar() {
  $('confirmar').hidden = true;
  if (!status || status.estado === 'DESLOGADO') {
    mostrar('v-deslogado');
    $('quem').textContent = status && status.nome ? status.nome : '';
    $('b-logout').hidden = true;
    return;
  }
  mostrar('v-ativo');
  $('quem').innerHTML = '';
  $('quem').append(status.nome || '', document.createElement('br'), `Turno ${status.turno || ''}`);
  $('b-logout').hidden = status.estado !== 'LOGADO';

  // breaks usados
  const pontos = $('pontos');
  pontos.innerHTML = '';
  for (let i = 0; i < (status.breaksPorTurno || 4); i++) {
    const p = document.createElement('span');
    p.className = 'ponto' + (i < status.breaksUsados ? ' usado' : '');
    pontos.append(p);
  }

  // aviso de bloqueio (fora da janela, breaks esgotados)
  $('bloqueio').hidden = !(status.estado === 'LOGADO' && status.motivoBloqueio);
  $('bloqueio').textContent = status.motivoBloqueio || '';

  // link do chat
  const campo = $('campo-link');
  campo.hidden = !(status.estado === 'NAC' || (status.estado === 'LOGADO' && status.podeNac));
  $('link').readOnly = status.estado === 'NAC';
  if (status.estado === 'NAC') {
    $('link').value = status.linkNac || '';
    $('link-dica').textContent = status.linkNac ? 'Link registrado.' : 'Nenhum link registrado.';
  }

  // botões
  const b = $('botoes');
  b.innerHTML = '';
  const botao = (texto, classe, action, habilitado = true) => {
    const el = document.createElement('button');
    el.className = 'btn ' + classe;
    el.textContent = texto;
    el.disabled = !habilitado || ocupado;
    el.addEventListener('click', () => clicar(action));
    b.append(el);
  };
  if (status.estado === 'LOGADO') {
    botao('NAC', 'nac', 'nac', status.podeNac);
    botao('Break', 'break', 'break', status.podeBreak);
  } else if (status.estado === 'NAC') {
    botao('Cancelar NAC', '', 'cancelar_nac');
    botao('Break', 'break', 'break');
  } else if (status.estado === 'BREAK') {
    botao('Voltar', 'voltar', 'voltar');
  }
  tique();
}

function tique() {
  if (!status || status.estado === 'DESLOGADO') return;
  const r = relogio(status);
  const cartao = $('cartao');
  cartao.className = 'cartao ' + (r.atrasado ? 'atrasado' : status.estado.toLowerCase()) + (r.alerta ? ' alerta' : '');
  $('rotulo').textContent = r.rotulo;
  $('relogio').textContent = (r.atrasado ? '+' : '') + formatar(r.ms);
  $('sub').textContent =
    status.estado === 'LOGADO' ? `Desde ${hora(status.inicioSessao)}` :
    status.estado === 'NAC' ? `Iniciado às ${hora(status.inicioNac)} · máximo até ${hora(status.nacFimPrevisto)}` :
    `Início ${hora(status.inicioBreak)} · volta prevista ${hora(status.breakFimPrevisto)}`;

  // Passou o fim do NAC: o servidor já iniciou o break; busca o estado novo uma vez.
  if (status.estado === 'NAC' && r.ms === 0 && !pediuAtualizacao) {
    pediuAtualizacao = true;
    atualizar();
  }
}

// ------------------------------------------------------------------ ações

async function clicar(action) {
  if (action === 'voltar') {
    const restante = Date.parse(status.breakFimPrevisto) - agoraServidor(status);
    if (restante > 30 * 1000) {
      const min = Math.ceil(restante / 60000);
      $('confirmar-texto').textContent = `Ainda faltam ${formatar(restante)} de break. Se voltar agora, será registrado adiantamento de cerca de ${min} min.`;
      $('confirmar').hidden = false;
      return;
    }
  }
  await executar(action);
}

async function executar(action) {
  if (ocupado) return;
  ocupado = true;
  erro('');
  desenhar();
  const msg = { tipo: 'acao', action };
  if (action === 'nac') msg.chatUrl = $('link').value.trim();
  const r = await enviar(msg);
  ocupado = false;
  if (r.status) status = r.status;
  pediuAtualizacao = false;
  desenhar();
  if (!r.ok) erro(r.erro);
}

async function atualizar() {
  const r = await enviar({ tipo: 'status' });
  if (r.status) status = r.status;
  if (!r.ok && r.erro) erro(r.erro);
  desenhar();
}

async function preencherLink() {
  if (!status || status.estado !== 'LOGADO') return; // no NAC o link já está registrado
  const r = await enviar({ tipo: 'link' });
  const input = $('link');
  if (!input.value && r.link) input.value = r.link;
  $('link-dica').textContent = r.link
    ? 'Detectado na aba do LiveChat. Confira antes de apertar NAC.'
    : 'Nenhuma aba de chat aberta. Cole o link, se houver.';
}

// ------------------------------------------------------------------ início

$('b-login').addEventListener('click', () => {
  $('dica-login').textContent = 'Abrindo o login do Google…';
  executar('login');
});
$('b-logout').addEventListener('click', () => executar('logout'));
$('b-ficar').addEventListener('click', () => { $('confirmar').hidden = true; });
$('b-voltar-mesmo').addEventListener('click', () => executar('voltar'));
$('link').addEventListener('input', () => {
  const v = $('link').value.trim();
  $('link-dica').textContent = !v || linkValido(v) ? '' : 'Isso não parece um link de chat do LiveChat.';
});
for (const el of document.querySelectorAll('[data-abrir-opcoes]')) {
  el.addEventListener('click', () => chrome.runtime.openOptionsPage());
}

(async function iniciar() {
  const cfg = await lerConfig();
  $('selo-teste').hidden = cfg.modo !== 'teste';
  if (!cfg.apiUrl) { mostrar('v-sem-config'); return; }
  if (cfg.modo !== 'teste' && !cfg.clientId) {
    $('dica-login').textContent = 'Login Google ainda não configurado. Use o modo teste nas Opções.';
  }
  const { ultimoStatus } = await chrome.storage.local.get('ultimoStatus');
  status = ultimoStatus || null;
  desenhar();
  await atualizar();
  preencherLink();
  setInterval(tique, 1000);
})();
