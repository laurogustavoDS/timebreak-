// Chamadas à API do Apps Script.
import { lerConfig } from './config.js';
import { obterToken, esquecerToken, lembrarEmail } from './auth.js';

export async function chamar(action, extra = {}, { interactive = false, tentativa = 1 } = {}) {
  const cfg = await lerConfig();
  if (!cfg.apiUrl) throw new Error('Configure a URL da API nas Opções da extensão.');

  const corpo = { action, ...extra };
  if (cfg.modo === 'teste') {
    corpo.email = cfg.testeEmail;
    corpo.testSecret = cfg.testeSecret;
  } else {
    corpo.token = await obterToken(cfg, { interactive });
  }

  const inicio = Date.now();
  let resp;
  try {
    // text/plain evita a pré-verificação de CORS; o Apps Script lê o corpo cru.
    resp = await fetch(cfg.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(corpo) });
  } catch (e) {
    throw new Error('Sem conexão com o servidor. Verifique a internet.');
  }
  const fim = Date.now();
  let json;
  try {
    json = await resp.json();
  } catch (e) {
    throw new Error('Resposta inesperada do servidor. Confira a URL e se a API está publicada para "Qualquer pessoa".');
  }

  if (!json.ok && cfg.modo !== 'teste' && /Sessão expirada|Faça login/i.test(json.erro || '') && tentativa === 1) {
    await esquecerToken();
    return chamar(action, extra, { interactive, tentativa: 2 });
  }
  if (json.status) {
    // Diferença entre o relógio do servidor e o do PC (o servidor é a referência).
    json.status.offsetMs = Date.parse(json.status.agora) - (inicio + fim) / 2;
    if (json.status.email && cfg.modo !== 'teste') await lembrarEmail(json.status.email);
  }
  return json;
}

export async function ping() {
  const cfg = await lerConfig();
  if (!cfg.apiUrl) throw new Error('URL da API vazia.');
  const resp = await fetch(cfg.apiUrl);
  return resp.json();
}
