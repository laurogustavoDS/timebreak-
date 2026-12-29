// Configuração da extensão.
//
// CLIENT_ID: cliente OAuth "Aplicativo da Web" do Google Cloud, com o URI de
// redirecionamento https://<id-da-extensao>.chromiumapp.org/ (veja a página de Opções).
// Não é segredo: pode ficar no código.
export const CLIENT_ID = '831655396330-4i36vvvo0ol1roff2mmj9sh7a6vb1o6o.apps.googleusercontent.com';

const PADRAO = {
  apiUrl: '',           // URL do App da Web do Apps Script (termina em /exec)
  modo: 'google',       // 'google' (conta da empresa) ou 'teste' (e-mail + senha de teste)
  testeEmail: '',
  testeSecret: ''
};

export async function lerConfig() {
  const { config } = await chrome.storage.local.get('config');
  return { ...PADRAO, clientId: CLIENT_ID, ...(config || {}) };
}

export async function salvarConfig(novo) {
  const { config } = await chrome.storage.local.get('config');
  await chrome.storage.local.set({ config: { ...(config || {}), ...novo } });
}
