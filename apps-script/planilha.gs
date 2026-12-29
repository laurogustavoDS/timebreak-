/**
 * TimeBreak — leitura e escrita na planilha.
 * Só este arquivo conhece abas e colunas.
 */

var CABECALHOS = {
  Usuarios: ['Email', 'Nome', 'Funcao', 'Turno', 'Papel', 'Ativo'],
  Config: ['Chave', 'Valor', 'Descricao'],
  Eventos: ['Data/hora', 'Email', 'Nome', 'Turno', 'Data turno', 'Tipo', 'Nº break', 'Link chat', 'Origem', 'Detalhe'],
  Pausas: ['Data turno', 'Turno', 'Nome', 'Email', 'Break', 'Início NAC', 'Link chat', 'Início break', 'Volta',
    'Tempo NAC (min)', 'Tempo break (min)', 'Atraso (min)', 'Adiantamento (min)', 'NAC auto'],
  NACs: ['Data turno', 'Turno', 'Nome', 'Email', 'Início NAC', 'Fim NAC', 'Duração (min)', 'Link chat', 'Resultado', 'Nº break'],
  Sessoes: ['Data turno', 'Turno', 'Nome', 'Email', 'Login', 'Logout', 'Tempo logado (min)', 'Tempo total NAC (min)',
    'NACs cancelados', 'Tempo NAC cancelado (min)', 'Total atraso (min)', 'Total adiantamento (min)', 'Logout automático'],
  Estado: ['Email', 'Nome', 'Estado', 'Data turno', 'Turno', 'Breaks usados', 'Início sessão', 'Início NAC', 'Link NAC',
    'Início break', 'Nº break', 'NAC auto', 'Linha sessão', 'Linha NAC', 'Linha pausa', 'TG msg id', 'TG texto', 'Atualizado em']
};

/** Colunas (1-based) usadas em atualizações pontuais. */
var COL = {
  PAUSAS: { VOLTA: 9, TEMPO_BREAK: 11, ATRASO: 12, ADIANT: 13 },
  NACS: { FIM: 6, DURACAO: 7, RESULTADO: 9, NUM_BREAK: 10 },
  SESSOES: { LOGOUT: 6, TEMPO: 7, NAC_TOTAL: 8, NAC_CANC: 9, NAC_CANC_TEMPO: 10, ATRASO: 11, ADIANT: 12, AUTO: 13 }
};

function planilha_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('SPREADSHEET_ID não configurado. Rode setup() primeiro.');
  return SpreadsheetApp.openById(id);
}

function aba_(nome) {
  var sh = planilha_().getSheetByName(nome);
  if (!sh) throw new Error('Aba "' + nome + '" não encontrada. Rode setup() novamente.');
  return sh;
}

function falha_(msg) {
  var e = new Error(msg);
  e.negocio = true;
  throw e;
}

// ------------------------------------------------------------------ cadastro

function lerConfig_() {
  var cache = CacheService.getScriptCache();
  var guardado = cache.get('config');
  if (guardado) return JSON.parse(guardado);
  var linhas = aba_('Config').getDataRange().getDisplayValues().slice(1);
  var bruto = {};
  linhas.forEach(function (l) { if (l[0]) bruto[String(l[0]).trim()] = l[1]; });
  var cfg = Regras.completarConfig(bruto);
  cache.put('config', JSON.stringify(cfg), 60);
  return cfg;
}

/** Busca o agente na aba Usuarios. Lança erro se não existe ou está inativo. */
function buscarUsuario_(email, permitirInativo) {
  email = String(email).trim().toLowerCase();
  var linhas = aba_('Usuarios').getDataRange().getDisplayValues().slice(1);
  for (var i = 0; i < linhas.length; i++) {
    var l = linhas[i];
    if (String(l[0]).trim().toLowerCase() !== email) continue;
    var ativo = String(l[5]).trim().toUpperCase() === 'SIM';
    if (!ativo && !permitirInativo) falha_('Seu usuário está inativo. Fale com o supervisor.');
    return {
      email: email, nome: String(l[1]).trim() || email, funcao: String(l[2]).trim(),
      turno: String(l[3]).trim(), papel: String(l[4]).trim().toLowerCase() || 'agente', ativo: ativo
    };
  }
  if (permitirInativo) return null;
  falha_('Usuário ' + email + ' não está cadastrado no TimeBreak. Fale com o supervisor.');
}

// ------------------------------------------------------------------ estado atual

function paraData_(v) { return v instanceof Date ? v : (v ? new Date(v) : null); }
function paraTexto_(v, cfg) {
  if (v instanceof Date) return Utilities.formatDate(v, cfg.fuso, 'yyyy-MM-dd');
  return v ? String(v) : '';
}

function estadoDaLinha_(l, cfg) {
  return {
    email: String(l[0]).toLowerCase(),
    estado: String(l[2] || 'DESLOGADO'),
    dataTurno: paraTexto_(l[3], cfg),
    turno: String(l[4] || ''),
    breaksUsados: Number(l[5]) || 0,
    inicioSessao: paraData_(l[6]),
    inicioNac: paraData_(l[7]),
    linkNac: String(l[8] || ''),
    inicioBreak: paraData_(l[9]),
    numBreak: Number(l[10]) || 0,
    nacAuto: l[11] === 'SIM',
    linhaSessao: Number(l[12]) || null,
    linhaNac: Number(l[13]) || null,
    linhaPausa: Number(l[14]) || null,
    tgMsgId: l[15] ? String(l[15]) : '',
    tgTexto: String(l[16] || '')
  };
}

function lerEstado_(email, cfg) {
  var dados = aba_('Estado').getDataRange().getValues();
  for (var i = 1; i < dados.length; i++) {
    if (String(dados[i][0]).toLowerCase() === email) return { linha: i + 1, estado: estadoDaLinha_(dados[i], cfg) };
  }
  return { linha: null, estado: Regras.estadoVazio(email) };
}

function todosEstados_(cfg) {
  var dados = aba_('Estado').getDataRange().getValues();
  var r = [];
  for (var i = 1; i < dados.length; i++) {
    if (dados[i][0]) r.push({ linha: i + 1, nome: String(dados[i][1]), estado: estadoDaLinha_(dados[i], cfg) });
  }
  return r;
}

function salvarEstado_(linha, est, usuario) {
  var sh = aba_('Estado');
  var valores = [[
    est.email, usuario.nome, est.estado, est.dataTurno, est.turno, est.breaksUsados,
    est.inicioSessao || '', est.inicioNac || '', est.linkNac || '', est.inicioBreak || '',
    est.numBreak || '', est.nacAuto ? 'SIM' : 'NÃO',
    est.linhaSessao || '', est.linhaNac || '', est.linhaPausa || '',
    est.tgMsgId || '', est.tgTexto || '', new Date()
  ]];
  if (!linha) linha = sh.getLastRow() + 1;
  sh.getRange(linha, 4).setNumberFormat('@'); // data do turno como texto
  sh.getRange(linha, 1, 1, valores[0].length).setValues([valores[0].map(valorSeguro_)]);
  return linha;
}

// ------------------------------------------------------------------ efeitos

function dataTurnoComoData_(txt, cfg) {
  if (!txt) return '';
  var x = String(txt).split('-').map(Number);
  return Regras.dataLocal(x[0], x[1], x[2], 12, 0, cfg.fuso); // meio-dia evita virar o dia por fuso
}

/**
 * Texto que o Sheets interpretaria como fórmula, número ou data ("+6 min",
 * "=...", "1/4", "10:35") ganha um apóstrofo e fica gravado como texto.
 */
function valorSeguro_(v) {
  if (typeof v !== 'string') return v;
  return /^[=+\-@]/.test(v) || /^[\d\s\/:.,]+$/.test(v) ? "'" + v : v;
}

/**
 * Acrescenta uma linha no fim da aba. Usa setValues (e não appendRow) para
 * respeitar o formato de cada coluna (data, hora) definido no setup.
 */
function anexar_(nomeAba, linha) {
  var sh = aba_(nomeAba);
  var n = sh.getLastRow() + 1;
  sh.getRange(n, 1, 1, linha.length).setValues([linha.map(valorSeguro_)]);
  return n;
}

function somarNaSessao_(linha, valores) {
  if (!linha) return;
  var sh = aba_('Sessoes');
  var faixa = sh.getRange(linha, COL.SESSOES.NAC_TOTAL, 1, 5);
  var atual = faixa.getValues()[0].map(function (v) { return Number(v) || 0; });
  var mapa = ['nacTotal', 'nacCancelados', 'nacCanceladoTempo', 'atraso', 'adiantamento'];
  var novo = atual.map(function (v, i) {
    var soma = v + (Number(valores[mapa[i]]) || 0);
    return Math.round(soma * 10) / 10;
  });
  faixa.setValues([novo]);
}

/** Grava na planilha cada efeito produzido pelas regras, na ordem. */
function aplicarEfeitos_(usuario, est, efeitos, cfg) {
  efeitos.forEach(function (ef) {
    var dt = dataTurnoComoData_(ef.dataTurno, cfg);
    var base = [dt, ef.turno, usuario.nome, usuario.email];
    switch (ef.tipo) {
      case 'EVENTO':
        anexar_('Eventos', [ef.ts, usuario.email, usuario.nome, ef.turno, dt, ef.evento, ef.numBreak, ef.link, ef.origem, ef.detalhe]);
        break;
      case 'SESSAO_ABRIR':
        est.linhaSessao = anexar_('Sessoes', base.concat([ef.ts, '', '', 0, 0, 0, 0, 0, '']));
        break;
      case 'SESSAO_SOMAR':
        somarNaSessao_(est.linhaSessao, ef.valores);
        break;
      case 'SESSAO_FECHAR':
        if (est.linhaSessao) {
          var s = aba_('Sessoes');
          s.getRange(est.linhaSessao, COL.SESSOES.LOGOUT, 1, 2).setValues([[ef.ts, ef.tempoMin]]);
          s.getRange(est.linhaSessao, COL.SESSOES.AUTO).setValue(ef.auto ? 'SIM' : 'NÃO');
        }
        est.linhaSessao = null;
        break;
      case 'NAC_ABRIR':
        est.linhaNac = anexar_('NACs', base.concat([ef.ts, '', '', ef.link, 'EM ANDAMENTO', '']));
        break;
      case 'NAC_FECHAR':
        if (est.linhaNac) {
          var n = aba_('NACs');
          n.getRange(est.linhaNac, COL.NACS.FIM, 1, 2).setValues([[ef.ts, ef.duracaoMin]]);
          n.getRange(est.linhaNac, COL.NACS.RESULTADO, 1, 2).setValues([[ef.resultado, ef.numBreak]]);
        }
        est.linhaNac = null;
        break;
      case 'PAUSA_ABRIR':
        est.linhaPausa = anexar_('Pausas', base.concat([
          ef.numBreak + '/' + ef.totalBreaks, ef.inicioNac || '', ef.link, ef.ts, '',
          ef.tempoNacMin === null ? '' : ef.tempoNacMin, '', '', '', ef.nacAuto ? 'SIM' : 'NÃO'
        ]));
        break;
      case 'PAUSA_FECHAR':
        if (est.linhaPausa) {
          var p = aba_('Pausas');
          p.getRange(est.linhaPausa, COL.PAUSAS.VOLTA).setValue(ef.ts);
          p.getRange(est.linhaPausa, COL.PAUSAS.TEMPO_BREAK, 1, 3).setValues([[ef.tempoBreakMin, ef.atrasoMin, ef.adiantamentoMin]]);
        }
        est.linhaPausa = null;
        break;
    }
  });
}
