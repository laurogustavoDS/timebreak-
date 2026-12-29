/**
 * TimeBreak — avisos no grupo do Telegram.
 *
 * Propriedades do script:
 *   TELEGRAM_TOKEN      token do @BotFather (nunca no código / GitHub)
 *   TELEGRAM_CHAT_ID    id do grupo (ex.: -1001234567890)
 *   TELEGRAM_THREAD_ID  opcional: id do tópico "Pausas", se o grupo usa Tópicos
 *
 * Uma mensagem por pausa, editada a cada etapa:
 *   02:10 nac
 *   https://my.livechatinc.com/chats/...
 *   02:21 break 3
 *   02:51 back Ernesto
 *
 * Falhas aqui nunca impedem o registro na planilha.
 */
function tgChamar_(metodo, payload) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('TELEGRAM_TOKEN');
  var chatId = props.getProperty('TELEGRAM_CHAT_ID');
  if (!token || !chatId) return null;
  payload.chat_id = chatId;
  try {
    var resp = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + metodo, {
      method: 'post', contentType: 'application/json',
      payload: JSON.stringify(payload), muteHttpExceptions: true
    });
    var json = JSON.parse(resp.getContentText());
    if (!json.ok) console.warn('Telegram ' + metodo + ': ' + json.description);
    return json.ok ? json.result : null;
  } catch (e) {
    console.warn('Telegram indisponível: ' + e);
    return null;
  }
}

function tgEnviar_(texto) {
  var payload = { text: texto, disable_web_page_preview: true };
  var thread = PropertiesService.getScriptProperties().getProperty('TELEGRAM_THREAD_ID');
  if (thread) payload.message_thread_id = Number(thread);
  var r = tgChamar_('sendMessage', payload);
  return r ? String(r.message_id) : '';
}

function tgEditar_(id, texto) {
  tgChamar_('editMessageText', { message_id: Number(id), text: texto, disable_web_page_preview: true });
}

function tgHora_(d, cfg) { return Utilities.formatDate(new Date(d), cfg.fuso, 'HH:mm'); }

/** Acrescenta uma linha à mensagem da pausa atual (ou cria uma nova). */
function tgAcrescentar_(est, linha) {
  if (est.tgMsgId) {
    est.tgTexto = est.tgTexto + '\n' + linha;
    tgEditar_(est.tgMsgId, est.tgTexto);
  } else {
    est.tgTexto = linha;
    est.tgMsgId = tgEnviar_(linha);
  }
}

function notificarTelegram_(usuario, est, efeitos, cfg) {
  efeitos.forEach(function (ef) {
    switch (ef.tipo) {
      case 'NAC_ABRIR':
        est.tgTexto = tgHora_(ef.ts, cfg) + ' nac' + (ef.link ? '\n' + ef.link : '');
        est.tgMsgId = tgEnviar_(est.tgTexto);
        break;
      case 'NAC_FECHAR':
        if (ef.resultado === 'CANCELADO') {
          var txt = tgHora_(ef.inicioNac, cfg) + ' nac — cancelado ' + tgHora_(ef.ts, cfg) +
            ' (' + Regras.formatarMin(ef.duracaoMin) + ' min) ' + usuario.nome;
          if (est.tgMsgId) tgEditar_(est.tgMsgId, txt); else tgEnviar_(txt);
          est.tgMsgId = '';
          est.tgTexto = '';
        }
        break;
      case 'PAUSA_ABRIR':
        tgAcrescentar_(est, tgHora_(ef.ts, cfg) + ' break ' + ef.numBreak +
          (ef.nacAuto ? ' (NAC de ' + cfg.nac_max_min + ' min esgotado)' : ''));
        break;
      case 'PAUSA_FECHAR':
        var dif = ef.atrasoMin ? ' (+' + Regras.formatarMin(ef.atrasoMin) + ' min atraso)'
          : ef.adiantamentoMin ? ' (−' + Regras.formatarMin(ef.adiantamentoMin) + ' min adiantado)' : '';
        tgAcrescentar_(est, tgHora_(ef.ts, cfg) + ' back ' + usuario.nome + dif);
        est.tgMsgId = '';
        est.tgTexto = '';
        break;
    }
  });
}

/** Rode manualmente para testar o bot: envia uma mensagem de teste ao grupo. */
function testarTelegram() {
  var id = tgEnviar_('TimeBreak conectado ✅');
  Logger.log(id ? 'Mensagem enviada (id ' + id + ')' : 'Falhou: confira TELEGRAM_TOKEN e TELEGRAM_CHAT_ID');
}
