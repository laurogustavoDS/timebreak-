// Login com a conta Google (OAuth implícito via chrome.identity.launchWebAuthFlow).
// Funciona mesmo se o Chrome não estiver logado na conta da empresa, e deixa escolher a conta.

const MARGEM_MS = 2 * 60 * 1000; // renova o token 2 min antes de expirar

export async function obterToken(cfg, { interactive = false } = {}) {
  if (!cfg.clientId) throw new Error('Login Google ainda não configurado (CLIENT_ID vazio). Use o modo teste nas Opções.');
  const { auth } = await chrome.storage.local.get('auth');
  if (auth && auth.token && auth.expira - MARGEM_MS > Date.now()) return auth.token;

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('response_type', 'token');
  url.searchParams.set('redirect_uri', chrome.identity.getRedirectURL());
  url.searchParams.set('scope', 'openid email');
  if (auth && auth.email) url.searchParams.set('login_hint', auth.email);
  url.searchParams.set('prompt', interactive && !(auth && auth.email) ? 'select_account' : 'none');

  let retorno;
  try {
    retorno = await chrome.identity.launchWebAuthFlow({ url: url.href, interactive });
  } catch (e) {
    throw new Error(interactive ? 'Login cancelado ou bloqueado.' : 'Faça login novamente.');
  }
  const params = new URLSearchParams(new URL(retorno).hash.slice(1));
  if (params.get('error')) throw new Error('Login Google: ' + params.get('error'));
  const token = params.get('access_token');
  const expira = Date.now() + Number(params.get('expires_in') || 3600) * 1000;
  await chrome.storage.local.set({ auth: { ...(auth || {}), token, expira } });
  return token;
}

export async function lembrarEmail(email) {
  const { auth } = await chrome.storage.local.get('auth');
  if (auth && email && auth.email !== email) await chrome.storage.local.set({ auth: { ...auth, email } });
}

export async function esquecerToken() {
  const { auth } = await chrome.storage.local.get('auth');
  if (auth) await chrome.storage.local.set({ auth: { email: auth.email } });
}

export async function trocarConta() {
  await chrome.storage.local.remove('auth');
}
