/**
 * TimeBreak — regras de negócio.
 *
 * Funções puras: não acessam planilha, rede nem relógio.
 * Recebem o estado atual + ação + horário e devolvem:
 *   { estado: <novo estado>, efeitos: [<o que gravar>], erro: <mensagem|null> }
 *
 * Isso permite testar todas as regras com Node (ver tests/).
 */
var Regras = (function () {
  'use strict';

  var MIN = 60 * 1000;

  var CONFIG_PADRAO = {
    dominio: '20bet.com',
    fuso: 'America/Sao_Paulo',
    turno_horas: 12,
    break_min: 30,
    nac_max_min: 15,
    breaks_por_turno: 4,
    dia_inicio: '08:00',
    dia_janela_inicio: '09:00',
    dia_ultimo_inicio: '18:30',
    noite_inicio: '20:00',
    noite_janela_inicio: '21:00',
    noite_ultimo_inicio: '06:30',
    auto_logout_apos_min: 30
  };

  var CAMPOS_NUMERICOS = ['turno_horas', 'break_min', 'nac_max_min', 'breaks_por_turno', 'auto_logout_apos_min'];

  function completarConfig(cfg) {
    var r = {};
    Object.keys(CONFIG_PADRAO).forEach(function (k) {
      var v = cfg && cfg[k] !== undefined && cfg[k] !== '' ? cfg[k] : CONFIG_PADRAO[k];
      r[k] = CAMPOS_NUMERICOS.indexOf(k) >= 0 ? Number(v) : String(v).trim();
    });
    return r;
  }

  // ---------------------------------------------------------------- tempo

  var formatadores = {};

  /** Partes da data no fuso da oficina (independe do fuso do servidor). */
  function partes(data, fuso) {
    var f = formatadores[fuso];
    if (!f) {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      });
      formatadores[fuso] = f;
    }
    var p = {};
    f.formatToParts(data).forEach(function (x) { p[x.type] = x.value; });
    var h = Number(p.hour);
    if (h === 24) h = 0;
    return { a: Number(p.year), m: Number(p.month), d: Number(p.day), h: h, mi: Number(p.minute), s: Number(p.second) };
  }

  /** Cria um Date a partir de data/hora "de parede" no fuso informado. */
  function dataLocal(a, m, d, h, mi, fuso) {
    var alvo = Date.UTC(a, m - 1, d, h, mi, 0);
    var palpite = alvo;
    for (var i = 0; i < 3; i++) {
      var p = partes(new Date(palpite), fuso);
      var visto = Date.UTC(p.a, p.m - 1, p.d, p.h, p.mi, p.s);
      if (visto === alvo) break;
      palpite += alvo - visto;
    }
    return new Date(palpite);
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function textoData(a, m, d) { return a + '-' + pad(m) + '-' + pad(d); }
  function lerData(txt) { var x = String(txt).split('-').map(Number); return { a: x[0], m: x[1], d: x[2] }; }
  function somarDias(txt, n) {
    var x = lerData(txt);
    var u = new Date(Date.UTC(x.a, x.m - 1, x.d + n));
    return textoData(u.getUTCFullYear(), u.getUTCMonth() + 1, u.getUTCDate());
  }
  function lerHora(txt) { var x = String(txt).split(':').map(Number); return { h: x[0], mi: x[1] || 0 }; }

  /** Minutos com 1 casa decimal (pode ser negativo). */
  function minutos(ms) { return Math.round(ms / 6000) / 10; }

  /**
   * Data do turno (AAAA-MM-DD). O turno noite pertence ao dia em que começou:
   * 29/12 02:10 no turno noite => "2026-12-28".
   */
  function calcularDataTurno(agora, turno, cfg) {
    var p = partes(agora, cfg.fuso);
    var hoje = textoData(p.a, p.m, p.d);
    if (turno === 'Noite' && p.h < 12) return somarDias(hoje, -1);
    return hoje;
  }

  /** Horários-chave de um turno. Horas menores que o início do turno caem no dia seguinte. */
  function horarios(dataTurno, turno, cfg) {
    var pref = turno === 'Noite' ? 'noite_' : 'dia_';
    var ini = lerHora(cfg[pref + 'inicio']);
    function momento(txtHora) {
      var t = lerHora(txtHora);
      var dia = (t.h * 60 + t.mi) < (ini.h * 60 + ini.mi) ? somarDias(dataTurno, 1) : dataTurno;
      var x = lerData(dia);
      return dataLocal(x.a, x.m, x.d, t.h, t.mi, cfg.fuso);
    }
    var inicioTurno = momento(cfg[pref + 'inicio']);
    return {
      inicioTurno: inicioTurno,
      fimTurno: new Date(inicioTurno.getTime() + cfg.turno_horas * 60 * MIN),
      janelaInicio: momento(cfg[pref + 'janela_inicio']),
      ultimoInicio: momento(cfg[pref + 'ultimo_inicio']),
      textoJanela: cfg[pref + 'janela_inicio'] + ' às ' + cfg[pref + 'ultimo_inicio']
    };
  }

  // ---------------------------------------------------------------- estado

  function estadoVazio(email) {
    return {
      email: email, estado: 'DESLOGADO', dataTurno: '', turno: '', breaksUsados: 0,
      inicioSessao: null, inicioNac: null, linkNac: '', inicioBreak: null, numBreak: 0, nacAuto: false
    };
  }

  /** Registra um efeito já "carimbado" com o turno atual do agente. */
  function efeito(ef, est, obj) {
    obj.dataTurno = est.dataTurno;
    obj.turno = est.turno;
    ef.push(obj);
  }

  function evento(ef, est, ts, tipo, numBreak, link, origem, detalhe) {
    efeito(ef, est, {
      tipo: 'EVENTO', ts: ts, evento: tipo, numBreak: numBreak || '', link: link || '',
      origem: origem || 'botao', detalhe: detalhe || ''
    });
  }

  function limparLink(url) {
    url = String(url || '').trim();
    if (url.indexOf('https://my.livechatinc.com/') !== 0) return '';
    return url.slice(0, 500);
  }

  function formatarMin(n) {
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
  }

  /** null = pode iniciar pausa; texto = motivo do bloqueio. */
  function verificarPausa(est, agora, cfg) {
    if (est.estado !== 'LOGADO') return 'Você precisa estar logado e atendendo.';
    if (est.breaksUsados >= cfg.breaks_por_turno) {
      return 'Você já tirou os ' + cfg.breaks_por_turno + ' breaks deste turno.';
    }
    var h = horarios(est.dataTurno, est.turno, cfg);
    if (agora < h.janelaInicio || agora > h.ultimoInicio) {
      return 'Fora da janela de pausa (' + h.textoJanela + ').';
    }
    return null;
  }

  // ---------------------------------------------------------------- transições

  function login(est, agora, cfg, ef, dados) {
    if (est.estado !== 'DESLOGADO') return 'Você já está logado.';
    var turno = dados.turno;
    if (turno !== 'Dia' && turno !== 'Noite') return 'Turno inválido no cadastro (use Dia ou Noite).';
    var dt = calcularDataTurno(agora, turno, cfg);
    if (est.dataTurno !== dt || est.turno !== turno) est.breaksUsados = 0;
    est.dataTurno = dt;
    est.turno = turno;
    est.estado = 'LOGADO';
    est.inicioSessao = agora;
    efeito(ef, est, { tipo: 'SESSAO_ABRIR', ts: agora });
    evento(ef, est, agora, 'LOGIN');
    return null;
  }

  function logout(est, ts, cfg, ef, origem) {
    if (est.estado === 'DESLOGADO') return 'Você não está logado.';
    if (origem !== 'automatico' && est.estado !== 'LOGADO') return 'Termine o NAC ou o break antes de sair.';
    var auto = origem === 'automatico';
    efeito(ef, est, {
      tipo: 'SESSAO_FECHAR', ts: ts, auto: auto,
      tempoMin: est.inicioSessao ? minutos(ts - est.inicioSessao) : ''
    });
    evento(ef, est, ts, 'LOGOUT', '', '', origem, auto ? 'Logout automático (fim do turno)' : '');
    est.estado = 'DESLOGADO';
    est.inicioSessao = null;
    return null;
  }

  function nac(est, agora, cfg, ef, dados) {
    var bloqueio = verificarPausa(est, agora, cfg);
    if (bloqueio) return bloqueio;
    var link = limparLink(dados.chatUrl);
    est.estado = 'NAC';
    est.inicioNac = agora;
    est.linkNac = link;
    efeito(ef, est, { tipo: 'NAC_ABRIR', ts: agora, link: link, numBreak: est.breaksUsados + 1 });
    evento(ef, est, agora, 'NAC', est.breaksUsados + 1, link);
    return null;
  }

  function cancelarNac(est, agora, cfg, ef, breakAutoAgora) {
    if (est.estado === 'BREAK' && breakAutoAgora) {
      return 'Os ' + cfg.nac_max_min + ' min de NAC acabaram e o break já começou.';
    }
    if (est.estado !== 'NAC') return 'Você não está em NAC.';
    var dur = minutos(agora - est.inicioNac);
    efeito(ef, est, { tipo: 'NAC_FECHAR', ts: agora, inicioNac: est.inicioNac, resultado: 'CANCELADO', duracaoMin: dur, numBreak: '' });
    efeito(ef, est, { tipo: 'SESSAO_SOMAR', valores: { nacTotal: dur, nacCancelados: 1, nacCanceladoTempo: dur } });
    evento(ef, est, agora, 'NAC_CANCELADO', '', est.linkNac, 'botao', 'NAC de ' + formatarMin(dur) + ' min');
    est.estado = 'LOGADO';
    est.inicioNac = null;
    est.linkNac = '';
    return null;
  }

  function iniciarBreak(est, ts, origem, cfg, ef) {
    var veioDeNac = est.estado === 'NAC';
    var auto = origem === 'automatico';
    est.breaksUsados += 1;
    est.numBreak = est.breaksUsados;
    var tempoNac = null;
    if (veioDeNac) {
      tempoNac = minutos(ts - est.inicioNac);
      efeito(ef, est, {
        tipo: 'NAC_FECHAR', ts: ts, inicioNac: est.inicioNac,
        resultado: auto ? 'BREAK_AUTO' : 'BREAK', duracaoMin: tempoNac, numBreak: est.numBreak
      });
      efeito(ef, est, { tipo: 'SESSAO_SOMAR', valores: { nacTotal: tempoNac } });
    }
    efeito(ef, est, {
      tipo: 'PAUSA_ABRIR', ts: ts, numBreak: est.numBreak, totalBreaks: cfg.breaks_por_turno,
      inicioNac: veioDeNac ? est.inicioNac : null, link: veioDeNac ? est.linkNac : '',
      tempoNacMin: tempoNac, nacAuto: auto
    });
    evento(ef, est, ts, 'BREAK', est.numBreak, '', origem, auto ? 'NAC de ' + cfg.nac_max_min + ' min esgotado' : '');
    est.estado = 'BREAK';
    est.inicioBreak = ts;
    est.nacAuto = auto;
    est.inicioNac = null;
    est.linkNac = '';
  }

  function acaoBreak(est, agora, cfg, ef, breakAutoAgora) {
    // O NAC esgotou nesta mesma chamada: o break já começou, não é erro.
    if (est.estado === 'BREAK' && breakAutoAgora) return null;
    if (est.estado !== 'NAC') {
      var bloqueio = verificarPausa(est, agora, cfg);
      if (bloqueio) return bloqueio;
    }
    iniciarBreak(est, agora, 'botao', cfg, ef);
    return null;
  }

  function voltar(est, ts, cfg, ef, origem, detalhe) {
    if (est.estado !== 'BREAK') return 'Você não está em break.';
    var previsto = est.inicioBreak.getTime() + cfg.break_min * MIN;
    var dif = minutos(ts - previsto);
    var atraso = dif > 0 ? dif : 0;
    var adiant = dif < 0 ? -dif : 0;
    efeito(ef, est, {
      tipo: 'PAUSA_FECHAR', ts: ts, numBreak: est.numBreak,
      tempoBreakMin: minutos(ts - est.inicioBreak), atrasoMin: atraso, adiantamentoMin: adiant
    });
    efeito(ef, est, { tipo: 'SESSAO_SOMAR', valores: { atraso: atraso, adiantamento: adiant } });
    var txt = atraso ? '+' + formatarMin(atraso) + ' min atraso' : adiant ? formatarMin(adiant) + ' min adiantado' : '';
    evento(ef, est, ts, 'VOLTA', est.numBreak, '', origem || 'botao', detalhe || txt);
    est.estado = 'LOGADO';
    est.inicioBreak = null;
    est.nacAuto = false;
    return null;
  }

  /** Transições automáticas, aplicadas antes de qualquer ação ("preguiçosas"). */
  function normalizar(est, agora, cfg, ef) {
    var breakAuto = false;
    if (est.estado === 'NAC' && est.inicioNac) {
      var limiteNac = new Date(est.inicioNac.getTime() + cfg.nac_max_min * MIN);
      if (agora >= limiteNac) {
        iniciarBreak(est, limiteNac, 'automatico', cfg, ef);
        breakAuto = true;
      }
    }
    if (est.estado !== 'DESLOGADO' && est.dataTurno) {
      var h = horarios(est.dataTurno, est.turno, cfg);
      var corte = new Date(h.fimTurno.getTime() + cfg.auto_logout_apos_min * MIN);
      if (agora >= corte) {
        var fim = h.fimTurno;
        if (est.estado === 'BREAK') {
          var voltaPrevista = new Date(est.inicioBreak.getTime() + cfg.break_min * MIN);
          voltar(est, voltaPrevista, cfg, ef, 'automatico', 'Volta não registrada pelo agente');
          if (voltaPrevista > fim) fim = voltaPrevista;
        }
        logout(est, fim, cfg, ef, 'automatico');
      }
    }
    return { breakAuto: breakAuto };
  }

  function executar(estadoAtual, acao, agora, cfg, dados) {
    cfg = completarConfig(cfg);
    dados = dados || {};
    var est = Object.assign({}, estadoAtual);
    var ef = [];
    var norm = normalizar(est, agora, cfg, ef);
    var erro = null;
    switch (acao) {
      case 'status': break;
      case 'login': erro = login(est, agora, cfg, ef, dados); break;
      case 'logout': erro = logout(est, agora, cfg, ef, 'botao'); break;
      case 'nac': erro = nac(est, agora, cfg, ef, dados); break;
      case 'cancelar_nac': erro = cancelarNac(est, agora, cfg, ef, norm.breakAuto); break;
      case 'break': erro = acaoBreak(est, agora, cfg, ef, norm.breakAuto); break;
      case 'voltar': erro = voltar(est, agora, cfg, ef, 'botao'); break;
      default: erro = 'Ação desconhecida: ' + acao;
    }
    return { estado: est, efeitos: ef, erro: erro };
  }

  /** Resumo enviado para a extensão desenhar a tela. */
  function resumo(est, agora, cfg) {
    cfg = completarConfig(cfg);
    function iso(d) { return d ? new Date(d).toISOString() : null; }
    function mais(d, min) { return d ? new Date(new Date(d).getTime() + min * MIN).toISOString() : null; }
    var r = {
      estado: est.estado, dataTurno: est.dataTurno || null, turno: est.turno || null,
      breaksUsados: est.breaksUsados || 0, breaksPorTurno: cfg.breaks_por_turno, numBreak: est.numBreak || 0,
      agora: iso(agora), inicioSessao: iso(est.inicioSessao),
      inicioNac: iso(est.inicioNac), nacFimPrevisto: mais(est.inicioNac, cfg.nac_max_min), linkNac: est.linkNac || '',
      inicioBreak: iso(est.inicioBreak), breakFimPrevisto: mais(est.inicioBreak, cfg.break_min),
      podeNac: false, podeBreak: false, motivoBloqueio: null, janela: null
    };
    if (est.estado !== 'DESLOGADO' && est.dataTurno) {
      var h = horarios(est.dataTurno, est.turno, cfg);
      r.janela = { inicio: iso(h.janelaInicio), ultimoInicio: iso(h.ultimoInicio), fimTurno: iso(h.fimTurno) };
    }
    if (est.estado === 'LOGADO') {
      var m = verificarPausa(est, agora, cfg);
      r.podeNac = !m;
      r.podeBreak = !m;
      r.motivoBloqueio = m;
    } else if (est.estado === 'NAC') {
      r.podeBreak = true;
    }
    return r;
  }

  return {
    CONFIG_PADRAO: CONFIG_PADRAO,
    completarConfig: completarConfig,
    partes: partes,
    dataLocal: dataLocal,
    calcularDataTurno: calcularDataTurno,
    horarios: horarios,
    minutos: minutos,
    formatarMin: formatarMin,
    estadoVazio: estadoVazio,
    executar: executar,
    resumo: resumo
  };
})();
