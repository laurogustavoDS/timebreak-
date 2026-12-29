/**
 * TimeBreak — autenticação.
 *
 * Produção: a extensão envia o access token do Google (chrome.identity).
 * O script confere no Google de quem é o token, se é do nosso app e do domínio da empresa.
 *
 * Teste (fase 1, sem extensão): se a propriedade TEST_SECRET existir,
 * o corpo { email, testSecret } é aceito. APAGUE TEST_SECRET antes de ir para produção.
 */
function autenticar_(body, cfg) {
  var props = PropertiesService.getScriptProperties();

  var segredoTeste = props.getProperty('TEST_SECRET');
  if (segredoTeste && body.testSecret && body.testSecret === segredoTeste && body.email) {
    return validarDominio_(String(body.email), cfg);
  }

  var token = body.token;
  if (!token) falha_('Faça login com sua conta Google da empresa.');

  var cache = CacheService.getScriptCache();
  var chave = 'tok_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  var emCache = cache.get(chave);
  if (emCache) return emCache;

  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token),
    { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) falha_('Sessão expirada. Faça login novamente.');
  var info = JSON.parse(resp.getContentText());

  var clientId = props.getProperty('OAUTH_CLIENT_ID');
  if (clientId && info.azp !== clientId && info.aud !== clientId) falha_('Token não pertence ao TimeBreak.');
  if (String(info.email_verified) !== 'true') falha_('E-mail do Google não verificado.');

  var email = validarDominio_(String(info.email || ''), cfg);
  var ttl = Math.max(30, Math.min(300, Number(info.expires_in) || 300));
  cache.put(chave, email, ttl);
  return email;
}

/** Config "dominio" aceita um ou mais domínios separados por vírgula: "20bet.com, gmail.com". */
function validarDominio_(email, cfg) {
  email = email.trim().toLowerCase();
  var dominios = String(cfg.dominio).split(',').map(function (d) { return d.trim().toLowerCase(); })
    .filter(function (d) { return d; });
  var ok = dominios.some(function (d) { return email.slice(-(d.length + 1)) === '@' + d; });
  if (!email || !ok) falha_('Use sua conta @' + dominios[0] + '.');
  return email;
}
