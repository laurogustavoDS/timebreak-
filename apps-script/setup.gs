/**
 * TimeBreak — montagem da planilha.
 * Rode setup() uma vez, a partir de Extensões > Apps Script da planilha.
 * Pode rodar de novo sem perder dados (só completa o que falta).
 */
var DESCRICOES_CONFIG = {
  dominio: 'Domínio do Google Workspace aceito no login',
  fuso: 'Fuso horário da oficina',
  turno_horas: 'Duração do turno (horas)',
  break_min: 'Duração do break (min)',
  nac_max_min: 'Tempo máximo de NAC (min); depois disso o break começa sozinho',
  breaks_por_turno: 'Quantidade de breaks por turno',
  dia_inicio: 'Início do turno dia',
  dia_janela_inicio: 'Turno dia: primeiro horário para NAC/break',
  dia_ultimo_inicio: 'Turno dia: último horário para iniciar NAC/break',
  noite_inicio: 'Início do turno noite',
  noite_janela_inicio: 'Turno noite: primeiro horário para NAC/break',
  noite_ultimo_inicio: 'Turno noite: último horário para iniciar NAC/break',
  auto_logout_apos_min: 'Logout automático X min após o fim do turno'
};

var ABAS_PROTEGIDAS = ['Eventos', 'Pausas', 'NACs', 'Sessoes', 'Estado', 'Painel'];

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Abra o Apps Script pela planilha (Extensões > Apps Script) e rode setup() de lá.');
  ss.setSpreadsheetTimeZone(Regras.CONFIG_PADRAO.fuso);
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());

  Object.keys(CABECALHOS).forEach(function (nome) { prepararAba_(ss, nome, CABECALHOS[nome]); });
  prepararAba_(ss, 'Painel', null);

  preencherConfig_(ss.getSheetByName('Config'));
  prepararUsuarios_(ss.getSheetByName('Usuarios'));
  aplicarFormatos_(ss);
  montarPainel_(ss.getSheetByName('Painel'));
  proteger_(ss);
  ss.getSheetByName('Estado').hideSheet();
  removerAbaPadrao_(ss);
  CacheService.getScriptCache().remove('config');
  Logger.log('Planilha pronta: ' + ss.getUrl());
}

function prepararAba_(ss, nome, cabecalho) {
  var sh = ss.getSheetByName(nome) || ss.insertSheet(nome);
  if (cabecalho && sh.getRange(1, 1).getValue() === '') {
    sh.getRange(1, 1, 1, cabecalho.length).setValues([cabecalho])
      .setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

function preencherConfig_(sh) {
  sh.getRange('B:B').setNumberFormat('@'); // horários como texto ("09:00")
  var existentes = sh.getDataRange().getValues().slice(1).map(function (l) { return String(l[0]); });
  var novas = Object.keys(Regras.CONFIG_PADRAO)
    .filter(function (k) { return existentes.indexOf(k) < 0; })
    .map(function (k) { return [k, String(Regras.CONFIG_PADRAO[k]), DESCRICOES_CONFIG[k] || '']; });
  if (novas.length) sh.getRange(sh.getLastRow() + 1, 1, novas.length, 3).setValues(novas);
  sh.autoResizeColumns(1, 3);
}

function prepararUsuarios_(sh) {
  if (sh.getLastRow() < 2) {
    sh.getRange(2, 1, 1, 6).setValues([['nome.sobrenome@20bet.com', 'Exemplo', 'Chat', 'Dia', 'agente', 'NÃO']]);
  }
  function lista(col, valores) {
    var regra = SpreadsheetApp.newDataValidation().requireValueInList(valores, true).setAllowInvalid(false).build();
    sh.getRange(2, col, sh.getMaxRows() - 1, 1).setDataValidation(regra);
  }
  lista(3, ['Chat', 'Ticket', 'QA']);
  lista(4, ['Dia', 'Noite']);
  lista(5, ['agente', 'admin']);
  lista(6, ['SIM', 'NÃO']);
}

function aplicarFormatos_(ss) {
  var DATA = 'dd/MM/yyyy', HORA = 'HH:mm', DATA_HORA = 'dd/MM/yyyy HH:mm:ss';
  var formatos = {
    Eventos: { A: DATA_HORA, E: DATA },
    Pausas: { A: DATA, F: HORA, H: HORA, I: HORA },
    NACs: { A: DATA, E: HORA, F: HORA },
    Sessoes: { A: DATA, E: 'dd/MM HH:mm', F: 'dd/MM HH:mm' },
    Estado: { D: '@', G: DATA_HORA, H: DATA_HORA, J: DATA_HORA, R: DATA_HORA }
  };
  Object.keys(formatos).forEach(function (nome) {
    var sh = ss.getSheetByName(nome);
    Object.keys(formatos[nome]).forEach(function (col) {
      sh.getRange(col + '2:' + col).setNumberFormat(formatos[nome][col]);
    });
  });
}

/**
 * Separador de argumentos das fórmulas. Em planilhas com vírgula decimal
 * (pt_BR, es, fr, de...) o Sheets usa ";" no lugar de ",".
 */
function separadorFormula_(ss) {
  var locale = String(ss.getSpreadsheetLocale() || 'en_US');
  return /^(en|ja|zh|ko|th|he|iw|hi)/.test(locale) ? ',' : ';';
}

function montarPainel_(sh) {
  if (sh.getRange('B1').getFormula()) return; // já montado: não mexe
  var s = separadorFormula_(sh.getParent());
  sh.clear();
  sh.getRange('A1:B3').setValues([['Logados agora', ''], ['Em NAC', ''], ['Em break', '']]);
  sh.getRange('B1').setFormula('=COUNTIFS(Estado!C2:C' + s + '"<>DESLOGADO"' + s + 'Estado!C2:C' + s + '"<>")');
  sh.getRange('B2').setFormula('=COUNTIF(Estado!C2:C' + s + '"NAC")');
  sh.getRange('B3').setFormula('=COUNTIF(Estado!C2:C' + s + '"BREAK")');
  sh.getRange('A1:A3').setFontWeight('bold');
  sh.getRange('A5').setValue('Em pausa agora').setFontWeight('bold');
  sh.getRange('A6').setFormula(
    '=IFERROR(QUERY(Estado!A2:R' + s + '"select B, C, E, F, H, J where C = \'NAC\' or C = \'BREAK\' order by C ' +
    'label B \'Nome\', C \'Estado\', E \'Turno\', F \'Breaks usados\', H \'Início NAC\', J \'Início break\' ' +
    'format H \'HH:mm\', J \'HH:mm\'"' + s + '0)' + s + '"Ninguém em pausa")');
}

function proteger_(ss) {
  var eu = Session.getEffectiveUser();
  ABAS_PROTEGIDAS.forEach(function (nome) {
    var sh = ss.getSheetByName(nome);
    sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
    var p = sh.protect().setDescription('TimeBreak: somente o script escreve aqui');
    p.addEditor(eu);
    var outros = p.getEditors().filter(function (u) { return u.getEmail() !== eu.getEmail(); });
    if (outros.length) p.removeEditors(outros);
    if (p.canDomainEdit()) p.setDomainEdit(false);
  });
}

function removerAbaPadrao_(ss) {
  ['Página1', 'Sheet1', 'Planilha1'].forEach(function (nome) {
    var sh = ss.getSheetByName(nome);
    if (sh && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });
}
