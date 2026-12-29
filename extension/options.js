import { lerConfig, salvarConfig } from './lib/config.js';

const $ = (id) => document.getElementById(id);
const modoAtual = () => document.querySelector('input[name="modo"]:checked').value;

function enviar(msg) {
  return new Promise((ok) => chrome.runtime.sendMessage(msg, (r) => ok(r || { ok: false, erro: 'Sem resposta.' })));
}

function resultado(texto, sucesso) {
  $('resultado').textContent = texto;
  $('resultado').className = sucesso ? 'ok' : 'falha';
}

function alternarCampos(cfg) {
  const teste = modoAtual() === 'teste';
  $('campos-teste').hidden = !teste;
  $('aviso-google').hidden = teste || !!cfg.clientId;
  $('aviso-google').textContent = 'O login com Google ainda não foi configurado nesta versão (CLIENT_ID vazio). Use o modo teste por enquanto.';
}

(async function iniciar() {
  const cfg = await lerConfig();
  $('apiUrl').value = cfg.apiUrl;
  $('testeEmail').value = cfg.testeEmail;
  $('testeSecret').value = cfg.testeSecret;
  document.querySelector(`input[name="modo"][value="${cfg.modo}"]`).checked = true;
  $('extId').textContent = chrome.runtime.id;
  $('redirect').textContent = chrome.identity.getRedirectURL();
  alternarCampos(cfg);
  for (const r of document.querySelectorAll('input[name="modo"]')) r.addEventListener('change', () => alternarCampos(cfg));

  $('salvar').addEventListener('click', async () => {
    const apiUrl = $('apiUrl').value.trim();
    if (apiUrl && !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(apiUrl)) {
      return resultado('A URL deve começar com https://script.google.com/macros/s/ e terminar em /exec.', false);
    }
    await salvarConfig({
      apiUrl, modo: modoAtual(),
      testeEmail: $('testeEmail').value.trim().toLowerCase(),
      testeSecret: $('testeSecret').value
    });
    resultado('Salvo.', true);
  });

  $('testar').addEventListener('click', async () => {
    resultado('Testando…', true);
    const r = await enviar({ tipo: 'ping' });
    if (r.ok && r.resposta && r.resposta.servico === 'TimeBreak') resultado(`Conectado ao TimeBreak ${r.resposta.versao}.`, true);
    else resultado(r.erro || 'A URL não respondeu como TimeBreak.', false);
  });

  $('trocar').addEventListener('click', async () => {
    await enviar({ tipo: 'trocar-conta' });
    resultado('Pronto. No próximo login você escolhe a conta.', true);
  });
})();
