/**
 * TimeBreak — teste de ponta a ponta (só para ambiente de teste).
 *
 * Simula um turno do usuário teste@20bet.com com horários de hoje
 * (09:05 a 13:06), passando por planilha e Telegram de verdade.
 * Rode testeFluxoCompleto() pelo editor e veja o Registro de execução.
 * Apague este arquivo antes de ir para produção.
 */
function testeFluxoCompleto() {
  var cfg = lerConfig_();
  var u = buscarUsuario_('teste@20bet.com');
  var p = Regras.partes(new Date(), cfg.fuso);
  function h(hh, mm) { return Regras.dataLocal(p.a, p.m, p.d, hh, mm, cfg.fuso); }
  var L1 = 'https://my.livechatinc.com/chats/TESTE01/AAA111';
  var L2 = 'https://my.livechatinc.com/chats/TESTE02/BBB222';

  // [ação, hora, minuto, dados, o que esperar]
  var passos = [
    ['status', 9, 5, null, 'DESLOGADO'],
    ['login', 9, 10, null, 'LOGADO'],
    ['nac', 9, 15, { chatUrl: L1 }, 'NAC'],
    ['cancelar_nac', 9, 19, null, 'LOGADO (NAC cancelado, 4 min)'],
    ['nac', 10, 0, { chatUrl: L2 }, 'NAC'],
    ['break', 10, 8, null, 'BREAK 1 (NAC de 8 min)'],
    ['logout', 10, 10, null, 'ERRO esperado: não pode sair no break'],
    ['voltar', 10, 35, null, 'LOGADO (3 min adiantado)'],
    ['break', 11, 0, null, 'BREAK 2 (sem NAC)'],
    ['voltar', 11, 36, null, 'LOGADO (6 min atraso)'],
    ['nac', 12, 0, null, 'NAC'],
    ['status', 12, 20, null, 'BREAK 3 automático às 12:15'],
    ['voltar', 12, 45, null, 'LOGADO (sem atraso)'],
    ['nac', 13, 0, null, 'NAC'],
    ['cancelar_nac', 13, 3, null, 'LOGADO (NAC cancelado, 3 min)'],
    ['logout', 13, 5, null, 'DESLOGADO'],
    ['status', 13, 6, null, 'DESLOGADO, breaksUsados = 3']
  ];

  var falhas = 0;
  passos.forEach(function (s, i) {
    var r = processar_(u, s[0], h(s[1], s[2]), cfg, s[3] || {});
    var st = r.status;
    var linha = (i + 1) + '. ' + ('0' + s[1]).slice(-2) + ':' + ('0' + s[2]).slice(-2) + ' ' + s[0] +
      ' → ' + (r.ok ? 'ok' : 'ERRO: ' + r.erro) + ' | estado ' + st.estado +
      ' | breaks ' + st.breaksUsados + '/' + st.breaksPorTurno + ' | esperado: ' + s[4];
    var esperaErro = s[4].indexOf('ERRO') === 0;
    if (r.ok === esperaErro) falhas++;
    console.log(linha);
  });
  console.log(falhas ? '❌ ' + falhas + ' passo(s) fora do esperado' : '✅ Todos os passos como esperado');
}

/** Apaga o estado do usuário de teste, para rodar testeFluxoCompleto de novo do zero. */
function testeZerarEstado() {
  var sh = aba_('Estado');
  var dados = sh.getDataRange().getValues();
  for (var i = dados.length - 1; i >= 1; i--) {
    if (String(dados[i][0]).toLowerCase() === 'teste@20bet.com') sh.deleteRow(i + 1);
  }
  console.log('Estado do teste@20bet.com apagado.');
}
