/**
 * TimeBreak — rotinas automáticas.
 *
 * verificarEstados (a cada 5 min):
 *  - NAC com mais de 15 min vira break, mesmo com o PC do agente desligado
 *  - fim do turno + 30 min: fecha break pendente e faz logout automático
 */
function verificarEstados() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    var cfg = lerConfig_();
    var agora = new Date();
    todosEstados_(cfg).forEach(function (item) {
      if (item.estado.estado === 'DESLOGADO') return;
      var usuario = buscarUsuario_(item.estado.email, true) ||
        { email: item.estado.email, nome: item.nome, turno: item.estado.turno, papel: 'agente' };
      var r = Regras.executar(item.estado, 'status', agora, cfg, {});
      if (!r.efeitos.length) return;
      aplicarEfeitos_(usuario, r.estado, r.efeitos, cfg);
      notificarTelegram_(usuario, r.estado, r.efeitos, cfg);
      salvarEstado_(item.linha, r.estado, usuario);
    });
  } finally {
    lock.releaseLock();
  }
}

/** Rode uma vez (manualmente) para ligar a rotina de 5 em 5 minutos. */
function instalarGatilhos() {
  ScriptApp.getProjectTriggers().forEach(function (g) {
    if (g.getHandlerFunction() === 'verificarEstados') ScriptApp.deleteTrigger(g);
  });
  ScriptApp.newTrigger('verificarEstados').timeBased().everyMinutes(5).create();
  Logger.log('Gatilho instalado: verificarEstados a cada 5 minutos.');
}
