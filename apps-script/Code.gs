/**
 * TimeBreak — API (Web App).
 *
 * POST { action, token | (email + testSecret), chatUrl? }
 *   action: status | login | logout | nac | cancelar_nac | break | voltar
 * Resposta: { ok, erro?, status }
 */
var VERSAO = '0.1.0';
var ACOES = ['status', 'login', 'logout', 'nac', 'cancelar_nac', 'break', 'voltar'];

function doGet() {
  return json_({ ok: true, servico: 'TimeBreak', versao: VERSAO });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, erro: 'Requisição inválida.' });
  }
  if (ACOES.indexOf(body.action) < 0) return json_({ ok: false, erro: 'Ação inválida.' });

  var lock = LockService.getScriptLock();
  try {
    var cfg = lerConfig_();
    var email = autenticar_(body, cfg);
    var usuario = buscarUsuario_(email);
    if (!lock.tryLock(20000)) falha_('Sistema ocupado, tente de novo em alguns segundos.');
    return json_(processar_(usuario, body.action, new Date(), cfg, { chatUrl: body.chatUrl }));
  } catch (err) {
    if (!err.negocio) console.error(err && err.stack ? err.stack : err);
    return json_({ ok: false, erro: err.negocio ? err.message : 'Erro interno. Avise o suporte.' });
  } finally {
    lock.releaseLock();
  }
}

/** Núcleo: estado atual -> regras -> planilha -> Telegram -> estado salvo. */
function processar_(usuario, acao, agora, cfg, dados) {
  var reg = lerEstado_(usuario.email, cfg);
  dados.turno = usuario.turno;
  var r = Regras.executar(reg.estado, acao, agora, cfg, dados);
  if (r.efeitos.length) {
    aplicarEfeitos_(usuario, r.estado, r.efeitos, cfg);
    notificarTelegram_(usuario, r.estado, r.efeitos, cfg);
    salvarEstado_(reg.linha, r.estado, usuario);
  }
  var status = Regras.resumo(r.estado, agora, cfg);
  status.email = usuario.email;
  status.nome = usuario.nome;
  status.funcao = usuario.funcao;
  status.papel = usuario.papel;
  return { ok: !r.erro, erro: r.erro || undefined, status: status };
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
