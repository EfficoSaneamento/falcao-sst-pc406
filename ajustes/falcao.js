/* Ajustes de comportamento do Falcão SST, por cima do widget falcao-operacional (sem fonte aqui).
   - Atalhos de período (Este mês / 3 meses / 12 meses / Ano) acima dos filtros
   - "Sem avaliação" explica quais bases faltam
   - Nota técnica dos componentes vira um "ⓘ" com o texto no passar do mouse
   - Acabamento: datas num formato só, ícones desenhados, tabelas, "de 300", painéis técnicos recolhidos
   Tudo é idempotente: roda de novo a cada mudança da tela (MutationObserver). */
(function () {
  'use strict';
  // pasta deste script (ajustes/), para achar os sons; a página usa <base href="./cdn/1/">
  var PASTA = (document.currentScript && document.currentScript.src) || '';
  if (!PASTA) { try { PASTA = new URL('../../ajustes/falcao.js', document.baseURI).href; } catch (e) { PASTA = ''; } }
  function noAjuste(caminho) { try { return new URL(caminho, PASTA).href; } catch (e) { return '../../ajustes/' + caminho; } }
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };

  // define o valor de um input controlado pelo React e avisa o React
  function setValor(input, valor) {
    var set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(input, valor);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  var PERIODOS = [
    ['Este mês', function (h) { return [new Date(h.getFullYear(), h.getMonth(), 1), new Date(h.getFullYear(), h.getMonth() + 1, 0)]; }],
    ['3 meses', function (h) { return [new Date(h.getFullYear(), h.getMonth() - 2, 1), new Date(h.getFullYear(), h.getMonth() + 1, 0)]; }],
    ['12 meses', function (h) { return [new Date(h.getFullYear(), h.getMonth() - 11, 1), new Date(h.getFullYear(), h.getMonth() + 1, 0)]; }],
    ['Ano', function (h) { return [new Date(h.getFullYear(), 0, 1), new Date(h.getFullYear(), 11, 31)]; }]
  ];

  function atalhosPeriodo(filtros) {
    var datas = filtros.querySelectorAll('input[type=date]');
    var barra = filtros.previousElementSibling;
    if (barra && !barra.classList.contains('fx-periodo')) barra = null;
    // só onde os filtros estão na tela (o Monitoramento tem filtros ocultos)
    var visivel = datas.length >= 2 && filtros.getClientRects().length > 0 && !filtros.closest('.fo-monitor');
    if (!visivel) { if (barra) barra.remove(); return; }
    if (!barra) {
      if (filtros.parentNode.querySelector('.fo-quick')) return; // a página já tem atalhos próprios
      barra = document.createElement('div');
      barra.className = 'fx-periodo';
      barra.setAttribute('role', 'group');
      barra.setAttribute('aria-label', 'Atalhos de período');
      PERIODOS.forEach(function (p) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = p[0];
        b.addEventListener('click', function () {
          var ds = filtros.querySelectorAll('input[type=date]');
          var r = p[1](new Date());
          setValor(ds[0], iso(r[0]));
          setValor(ds[1], iso(r[1]));
        });
        barra.appendChild(b);
      });
      filtros.parentNode.insertBefore(barra, filtros);
    }
    // marca o atalho que corresponde às datas atuais
    var de = datas[0].value, ate = datas[1].value, hoje = new Date();
    Array.prototype.forEach.call(barra.children, function (b, i) {
      var r = PERIODOS[i][1](hoje);
      var ativo = iso(r[0]) === de && iso(r[1]) === ate;
      if (b.getAttribute('aria-pressed') !== String(ativo)) b.setAttribute('aria-pressed', String(ativo));
    });
  }

  function vazio(t) { return /^[\s—–-]*$/.test(t || ''); }

  function explicarNota(app) {
    var hero = app.querySelector('.fo-score-hero');
    var comp = app.querySelector('.fo-components');
    if (!hero || !comp) return;
    var sem = /sem avalia/i.test(hero.textContent);
    var falta = hero.querySelector('.fx-falta');
    if (!sem) { if (falta) falta.remove(); return; }
    var nomes = [];
    comp.querySelectorAll('.fo-kpi').forEach(function (k) {
      var s = k.querySelector('strong'), n = k.querySelector('small');
      if (n && (!s || vazio(s.textContent))) nomes.push(n.textContent.trim());
    });
    var texto = nomes.length
      ? 'Faltam dados no período para: <b>' + nomes.join(', ') + '</b>. A nota só é calculada com todas as bases.'
      : 'Ainda não há registros suficientes no período para calcular a nota.';
    if (!falta) { falta = document.createElement('p'); falta.className = 'fx-falta'; hero.appendChild(falta); }
    if (falta.innerHTML !== texto) falta.innerHTML = texto;
  }

  function notaTecnica(app) {
    app.querySelectorAll('.fo-components > p:not(.fx-info)').forEach(function (p) {
      var t = p.textContent.trim();
      if (!t) return;
      p.classList.add('fx-info');
      p.title = t;
      p.textContent = 'Como os componentes são calculados';
    });
  }

  /* ---------- Alarme sonoro do Monitoramento ----------
     O widget marca a central com .fo-monitor-alert quando chega situação crítica nova ou reaberta
     (acidente, fatalidade ou paralisação ainda não atendida). Na conclusão ele também usa essa classe,
     mas junto com .fo-monitor-resolved — essa não toca. O navegador só libera áudio depois de um clique,
     por isso o botão "Ativar som" (a escolha fica guardada neste navegador). */
  var CHAVE_SOM = 'falcao-som-alerta';
  var somLigado = (function () { try { return localStorage.getItem(CHAVE_SOM) === '1'; } catch (e) { return false; } })();
  var ctx = null;
  function audio() {
    if (!ctx) {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C();
      try { carregarSino(ctx); } catch (e) {} // já deixa o sino pronto para o primeiro alerta
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  // aviso de novo crítico: sino curto (ajustes/sons/alerta-sino.mp3, "bell-44846" do Freesound/Pixabay, ~1,7 s)
  // tocado uma vez com volume moderado; se o arquivo não carregar, toca o carrilhão sintetizado abaixo
  var SINO = { url: noAjuste('sons/alerta-sino.mp3'), volume: 0.6, buf: null, carga: null };
  function carregarSino(a) {
    if (SINO.buf) return Promise.resolve(SINO.buf);
    if (!SINO.carga) {
      if (typeof fetch !== 'function' || !a.decodeAudioData) return Promise.resolve(null);
      SINO.carga = fetch(SINO.url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
        .then(function (ab) { return new Promise(function (ok, erro) { a.decodeAudioData(ab, ok, erro); }); })
        .then(function (b) { SINO.buf = b; return b; })
        .catch(function (e) { if (window.console) console.warn('falcao sino', e && e.message); return null; });
    }
    return SINO.carga;
  }
  function tocarSino(a, buf) {
    var src = a.createBufferSource(), g = a.createGain();
    src.buffer = buf; g.gain.value = SINO.volume;
    src.connect(g); g.connect(a.destination);
    src.start(a.currentTime + 0.02);
  }
  function tocarAlarme() {
    var a = audio();
    if (!a || a.state !== 'running') return false;
    if (SINO.buf) { tocarSino(a, SINO.buf); return true; }
    carregarSino(a).then(function (b) { try { if (b) tocarSino(a, b); else tocarCarrilhao(a); } catch (e) { tocarCarrilhao(a); } });
    return true;
  }
  // reserva: carrilhão de 3 notas descendentes ("dim-dim-dom"), ~1,5 s, volume baixo
  function tocarCarrilhao(a) {
    var t = a.currentTime + 0.05, master = a.createGain();
    master.gain.value = 0.16;
    master.connect(a.destination);
    // Lá5, Fá#5, Ré5 (acorde de Ré maior descendo): soa como sino, sem tom de urgência
    [880, 740, 587.3].forEach(function (f, i) {
      var ini = t + i * 0.34, fim = ini + (i === 2 ? 1.4 : 0.9);
      // fundamental + harmônico leve = timbre de sino
      [[1, 1], [2, 0.18], [3, 0.06]].forEach(function (p) {
        var o = a.createOscillator(), g = a.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(f * p[0], ini);
        g.gain.setValueAtTime(0.0001, ini);
        g.gain.exponentialRampToValueAtTime(p[1], ini + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, fim);
        o.connect(g); g.connect(master);
        o.start(ini); o.stop(fim + 0.02);
      });
    });
    return true;
  }
  // "plim" de mensagem: dois toques suaves subindo (resolução de um caso crítico)
  function tocarPlim() {
    var a = audio();
    if (!a || a.state !== 'running') return false;
    var t = a.currentTime + 0.03;
    [[1318.5, 0], [1760, 0.13]].forEach(function (n) {
      var o = a.createOscillator(), g = a.createGain(), ini = t + n[1];
      o.type = 'sine'; o.frequency.setValueAtTime(n[0], ini);
      g.gain.setValueAtTime(0.0001, ini);
      g.gain.exponentialRampToValueAtTime(0.3, ini + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ini + 0.45);
      o.connect(g); g.connect(a.destination);
      o.start(ini); o.stop(ini + 0.47);
    });
    return true;
  }
  // evita tocar duas vezes o mesmo tipo de som em poucos segundos (widget + consulta própria)
  var ultimoSom = { sirene: 0, plim: 0 };
  function som(tipo) {
    if (!somLigado) return;
    var agora = Date.now();
    if (agora - ultimoSom[tipo] < 8000) return;
    ultimoSom[tipo] = agora;
    var ok = false;
    // se o navegador não tiver algum recurso de áudio, o aviso na tela continua aparecendo
    try { ok = tipo === 'sirene' ? tocarAlarme() : tocarPlim(); } catch (e) { if (window.console) console.warn('falcao som', e.message); }
    if (!ok) document.querySelectorAll('.fx-som').forEach(function (b) { b.classList.add('fx-som-pendente'); });
  }

  /* Consulta própria ao ArcGIS (a cada 30 s, só com a central de Monitoramento aberta).
     O widget só alerta o que está PENDENTE; aqui vale qualquer acidente/fatalidade/paralisação nova,
     mesmo lançada já como concluída, e a conclusão de cada uma toca o "plim". */
  var vigia = { base: null, conhecidos: null, rodando: false, proxima: 0 };
  function sessao() {
    if (!window.System || !System.import) return Promise.reject(new Error('sem SystemJS'));
    return System.import('jimu-core').then(function (jc) {
      var s = jc.SessionManager.getInstance().getMainSession();
      if (!s) throw new Error('sem login');
      return s;
    });
  }
  function rest(url, params, s) {
    var tk = s.getToken ? s.getToken(url) : Promise.resolve(s.token);
    return Promise.resolve(tk).then(function (token) {
      var corpo = new URLSearchParams(Object.assign({ f: 'json', token: token }, params));
      return fetch(url, { method: 'POST', body: corpo }).then(function (r) { return r.json(); });
    }).then(function (j) { if (j.error) throw new Error(j.error.message); return j; });
  }
  // configuração do widget do Falcão no app (falcao-operacional, falcao-pc406...), lida uma vez
  var cfgWidget = null;
  function configFalcao() {
    if (!cfgWidget) {
      if (typeof fetch !== 'function') return Promise.reject(new Error('sem fetch'));
      cfgWidget = fetch('config.json').then(function (r) { return r.json(); }).then(function (cfg) {
        var w = Object.values(cfg.widgets || {}).find(function (x) { return /widgets\/falcao-[^/]+\//.test(x.uri || '') && x.config && x.config.contract; });
        if (!w) throw new Error('widget do Falcão não encontrado na configuração');
        return w.config;
      });
      cfgWidget.catch(function () { cfgWidget = null; });
    }
    return cfgWidget;
  }
  function prepararBase(s) {
    if (vigia.base) return Promise.resolve(vigia.base);
    return configFalcao().then(function (c) {
      var portal = (c.portalUrl || 'https://www.arcgis.com').replace(/\/$/, '');
      return rest(portal + '/sharing/rest/content/items/' + c.sourceReferenceItemId, {}, s).then(function (it) {
        var url = it.url.replace(/\/$/, '');
        return rest(url, {}, s).then(function (svc) {
          var camadas = (svc.layers || []).concat(svc.tables || []);
          var nome = function (n) { var l = camadas.find(function (x) { return x.name.toLowerCase() === n; }); return l ? url + '/' + l.id : null; };
          var pcId = String(c.contract.sourceId || c.contract.pc);
          var insp = nome('sst_inspecoes'), ocor = nome('piramide_bird');
          if (!insp || !ocor) throw new Error('camadas de inspeções/ocorrências não encontradas');
          return rest(url + '/0/query', { where: 'id_pc=' + Number(pcId), outFields: 'globalid' }, s).then(function (q) {
            if (!q.features || !q.features.length) throw new Error('contrato ' + pcId + ' não encontrado');
            vigia.base = { insp: insp, ocor: ocor, pai: q.features[0].attributes.globalid, pc: c.contract.pc };
            return vigia.base;
          });
        });
      });
    });
  }
  function fmtData(ms) {
    try { return new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }
  function consultar() {
    if (vigia.rodando) return;
    vigia.rodando = true;
    var s;
    sessao().then(function (x) { s = x; return prepararBase(s); }).then(function (b) {
      // janela de 7 dias pela data de criação: pega o que acabou de chegar sem varrer o histórico
      return rest(b.insp + '/query', { where: "parentglobalid = '" + b.pai + "' AND CreationDate >= CURRENT_TIMESTAMP - 7", outFields: 'objectid,globalid,sst_houve_paralisacao,sst_inspecao_em,sst_inspecao_frente,sst_atividade_executada', returnGeometry: false }, s).then(function (qi) {
        var insp = (qi.features || []).map(function (f) { return f.attributes; });
        if (!insp.length) return { insp: [], ocor: [] };
        var ids = insp.map(function (a) { return "'" + a.globalid + "'"; }).join(',');
        return rest(b.ocor + '/query', { where: 'parentglobalid IN (' + ids + ')', outFields: 'objectid,parentglobalid,tipo_ocorrencia,sst_status,data_ocorreica,obs_sst,sst_exposicao_descricao,status_acidente', returnGeometry: false }, s)
          .then(function (qo) { return { insp: insp, ocor: (qo.features || []).map(function (f) { return f.attributes; }) }; });
      });
    }).then(function (d) {
      var atual = {}, novos = [], resolvidos = [];
      var porInsp = {};
      d.ocor.forEach(function (o) { var k = String(o.parentglobalid).toLowerCase(); (porInsp[k] = porInsp[k] || []).push(o); });
      var feito = function (o) { return String(o.sst_status || '').toLowerCase() === 'concluido'; };
      d.insp.forEach(function (i) {
        if (String(i.sst_houve_paralisacao).toLowerCase() !== 'sim') return;
        var os = porInsp[String(i.globalid).toLowerCase()] || [];
        atual['I' + i.objectid] = { tipo: 'Paralisação', quando: i.sst_inspecao_em, ok: os.length > 0 && os.every(feito),
          desc: i.sst_atividade_executada || os.map(function (o) { return o.obs_sst || o.sst_exposicao_descricao; }).filter(Boolean)[0] };
      });
      d.ocor.forEach(function (o) {
        var t = String(o.tipo_ocorrencia || '').toLowerCase();
        if (t !== 'acidente' && t !== 'fatalidade') return;
        atual['O' + o.objectid] = { tipo: t === 'fatalidade' ? 'Fatalidade' : o.status_acidente === 'afastamento' ? 'Acidente com afastamento' : 'Acidente', quando: o.data_ocorreica, ok: feito(o),
          desc: o.sst_exposicao_descricao || o.obs_sst };
      });
      if (vigia.conhecidos) {
        Object.keys(atual).forEach(function (k) {
          var antes = vigia.conhecidos[k], c = atual[k];
          if (!antes) novos.push(c);
          else if (!antes.ok && c.ok) resolvidos.push(c);
        });
      }
      vigia.conhecidos = atual;
      if (novos.length) {
        som('sirene');
        avisar('alerta', '⚠ ' + (novos.length > 1 ? novos.length + ' novos registros críticos' : 'Novo registro crítico'),
          novos.map(linhaAviso));
      } else if (resolvidos.length) {
        som('plim');
        avisar('ok', '✓ ' + (resolvidos.length > 1 ? resolvidos.length + ' casos resolvidos' : 'Caso resolvido'),
          resolvidos.map(linhaAviso));
      }
    }).catch(function (e) { if (window.console) console.warn('falcao alarme', e.message); })
      .then(function () { vigia.rodando = false; vigia.proxima = Date.now() + 30000; });
  }
  function linhaAviso(c) {
    var d = String(c.desc || '').trim();
    if (d.length > 140) d = d.slice(0, 137) + '…';
    return { t: c.tipo + ' · ' + fmtData(c.quando), d: d };
  }
  function avisar(tipo, titulo, linhas) {
    document.querySelectorAll('.fo-monitor').forEach(function (mon) {
      var v = mon.querySelector('.fx-aviso');
      if (v) v.remove();
      v = document.createElement('div');
      v.className = 'fx-aviso fx-aviso-' + tipo;
      v.setAttribute('role', 'alert');
      var h = document.createElement('b'); h.textContent = titulo; v.appendChild(h);
      linhas.slice(0, 4).forEach(function (l) {
        var p = document.createElement('span'); p.textContent = l.t; v.appendChild(p);
        if (l.d) { var q = document.createElement('em'); q.textContent = '“' + l.d + '”'; v.appendChild(q); }
      });
      var x = document.createElement('small'); x.textContent = 'toque para fechar'; v.appendChild(x);
      v.addEventListener('click', function () { v.remove(); });
      mon.appendChild(v);
      setTimeout(function () { if (v.parentNode) v.remove(); }, tipo === 'alerta' ? 30000 : 12000);
    });
  }
  setInterval(function () {
    if (document.querySelector('.fo-monitor') && Date.now() >= vigia.proxima) consultar();
  }, 2000);

  function salvarSom(v) { somLigado = v; try { localStorage.setItem(CHAVE_SOM, v ? '1' : '0'); } catch (e) {} }

  var estadoMonitor = typeof WeakMap === 'function' ? new WeakMap() : null;
  function monitorSom(mon) {
    // fica na faixa de situação (abaixo do cabeçalho); o cabeçalho é cheio e corta o que passa da borda
    var head = mon.querySelector('.fo-monitor-status') || mon.querySelector(':scope > footer') || mon.querySelector(':scope > header');
    var btn = mon.querySelector('.fx-som');
    if (btn && head && btn.parentNode !== head) { head.appendChild(btn); }
    if (!btn && head) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fx-som';
      btn.addEventListener('click', function () {
        if (!somLigado || !ctx || ctx.state !== 'running') { salvarSom(true); audio(); setTimeout(tocarAlarme, 80); }
        else salvarSom(false);
        rotulo();
      });
      head.appendChild(btn);
    }
    function rotulo() {
      if (!btn) return;
      var pronto = somLigado && ctx && ctx.state === 'running';
      var txt = pronto ? '🔔 Aviso sonoro ligado' : somLigado ? '🔔 Toque para liberar o som' : '🔕 Ativar aviso sonoro';
      if (btn.textContent !== txt) btn.textContent = txt;
      btn.setAttribute('aria-pressed', String(!!pronto));
      btn.title = pronto ? 'Toca um aviso discreto quando chegar acidente, fatalidade ou paralisação. Clique para desligar.' : 'Clique para ligar o aviso sonoro (o navegador exige um clique para liberar o som).';
      btn.classList.toggle('fx-som-pendente', !!somLigado && !pronto);
    }
    rotulo();
    if (!estadoMonitor) return;
    // eventos do próprio widget: alerta novo/reaberto → sirene; inspeção 100% atendida → plim
    var cl = mon.classList;
    var estado = cl.contains('fo-monitor-resolved') ? 'ok' : cl.contains('fo-monitor-alert') ? 'alerta' : '';
    var antes = estadoMonitor.get(mon) || '';
    estadoMonitor.set(mon, estado);
    if (estado && estado !== antes) som(estado === 'alerta' ? 'sirene' : 'plim');
  }
  // qualquer clique na página já libera o áudio se o alarme estiver ligado
  document.addEventListener('pointerdown', function () { if (somLigado) audio(); }, true);

  /* ---------- Acabamento visual (ver falcao.css) ---------- */
  function attr(el, nome, valor) {
    if (valor == null) { if (el.hasAttribute(nome)) el.removeAttribute(nome); }
    else if (el.getAttribute(nome) !== valor) el.setAttribute(nome, valor);
  }

  // rótulos que confundiam (os contadores do Monitoramento só contam o que está pendente)
  var ROTULOS = {
    'Acidentes / paralisações / fatalidades': 'Pendentes: acidentes / paralisações / fatalidades',
    'Críticas / a verificar': 'Críticas pendentes / a verificar'
  };
  // códigos provisórios das listas do Survey123 (frente_a, tecnico_sst_b...) em forma legível
  var CODIGOS = { frente: 'Frente', tecnico_sst: 'Técnico SST', tecnico: 'Técnico', encarregado: 'Encarregado', gestor: 'Gestor', diretor: 'Diretor' };
  var RX_CODIGO = /^(frente|tecnico_sst|tecnico|encarregado|gestor|diretor)_([a-z0-9]{1,3})$/i;
  var MESES = 'jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez';
  var RX_MES = new RegExp('\\b(' + MESES + ')\\/(\\d{2})\\b', 'g');
  var RX_GLIFO = /^([●◆†■✓])\s+/;

  function marcaDe(resto, glifo) {
    var t = resto.toLowerCase();
    if (/^sem ocorr/.test(t)) return 'sem';
    if (/^desvio/.test(t)) return 'desvio';
    if (/^incidente/.test(t)) return 'incidente';
    if (/^acidente/.test(t)) return 'acidente';
    if (/^fatalidade/.test(t)) return 'fatal';
    if (/^paralisa/.test(t)) return 'paral';
    return { '✓': 'ok', '†': 'fatal', '■': 'paral', '◆': 'acidente' }[glifo] || 'sem';
  }

  // datas num formato só (01/12/2026 11:08 · nov/2026), ícones de texto viram marcadores, códigos legíveis
  function textos(app) {
    var w = document.createTreeWalker(app, NodeFilter.SHOW_TEXT), n, lista = [];
    while ((n = w.nextNode())) lista.push(n);
    lista.forEach(function (n) {
      var p = n.parentNode;
      if (!p || p.closest('.fx-aviso, script, style, textarea, .fo-map-symbol')) return;
      var v = n.nodeValue, nv = v;
      if (!nv || !/\S/.test(nv)) return;
      nv = nv.replace(/\b(\d{2})\/(\d{2})\/(\d{2}) às (\d{2}):(\d{2})\b/g, '$1/$2/20$3 $4:$5')
        .replace(/\b(\d{2})\/(\d{2})\/(\d{2})\b(?![\/\d])/g, '$1/$2/20$3')
        .replace(RX_MES, '$1/20$2');
      var limpo = nv.trim();
      if (ROTULOS[limpo]) nv = ROTULOS[limpo];
      var m = RX_CODIGO.exec(limpo);
      if (m) nv = CODIGOS[m[1].toLowerCase()] + ' ' + m[2].toUpperCase();
      var g = RX_GLIFO.exec(nv);
      if (g && p.firstChild === n && !p.closest('.fo-tv-confirmation')) {
        nv = nv.slice(g[0].length);
        if (p.tagName !== 'OPTION') attr(p, 'data-fx-tag', marcaDe(nv, g[1]));
      }
      if (nv !== v) n.nodeValue = nv;
    });
  }

  // símbolos do mapa (✓ ■ † ! •) → ícones desenhados pelo CSS
  var ICONES = { '✓': 'ok', '■': 'paral', '†': 'fatal', '!': 'alerta', '•': 'ponto' };
  function icones(app) {
    app.querySelectorAll('.fo-map-symbol').forEach(function (b) {
      attr(b, 'data-fx-ic', ICONES[b.textContent.trim()] || null);
    });
  }

  // tabelas: colunas numéricas à direita; situação com ponto colorido
  var RX_NUM = /^[−-]?\d[\d.]*(,\d+)?\s*%?$/;
  function situacao(t) {
    t = t.trim().toLowerCase();
    if (/^(conclu[ií]d[oa]|atendid[oa]|no prazo|resolvid[oa]|100% atendida)$/.test(t)) return 'ok';
    if (/^(pendente|em andamento|abert[oa]|a verificar|atendimento a verificar)$/.test(t)) return 'pend';
    if (/^(vencid[oa]|atrasad[oa]|fora do prazo)$/.test(t)) return 'venc';
    return null;
  }
  function tabelas(app) {
    app.querySelectorAll('table').forEach(function (tb) {
      var linhas = Array.prototype.slice.call(tb.querySelectorAll('tbody tr'));
      var cab = tb.querySelector('thead tr') || tb.querySelector('tr');
      var ths = cab ? cab.querySelectorAll('th') : [];
      var nCol = Math.max(ths.length, linhas.reduce(function (a, r) { return Math.max(a, r.cells.length); }, 0));
      for (var i = 0; i < nCol; i++) {
        var cel = linhas.map(function (r) { return r.cells[i]; }).filter(Boolean);
        var cheias = cel.filter(function (c) { return !vazio(c.textContent); });
        var num = cheias.length > 0 && cheias.every(function (c) { return RX_NUM.test(c.textContent.trim()); });
        cel.forEach(function (c) { attr(c, 'data-fx-num', num ? '' : null); });
        if (ths[i]) attr(ths[i], 'data-fx-num', num ? '' : null);
      }
    });
    app.querySelectorAll('td, .fo-fields dd').forEach(function (c) {
      var so = c.children.length === 0;
      attr(c, 'data-fx-st', so ? situacao(c.textContent) : null);
    });
  }

  // nota consolidada "de N": usa scoring.maximum da configuração (metodologia nova = 2300);
  // sem máximo configurado vale a regra antiga (soma de 3 bases de 0 a 100 = 300). Cartões sem dado explicam.
  var notaMax = null;
  function lerNotaMax() {
    if (notaMax !== null) return;
    notaMax = '';
    configFalcao().then(function (c) {
      var m = c.scoring && c.scoring.maximum;
      notaMax = typeof m === 'number' && m > 0 ? m.toLocaleString('pt-BR') : '300';
      agendar();
    }).catch(function () { notaMax = null; });
  }
  function cartoes(app) {
    lerNotaMax();
    app.querySelectorAll('.fo-score-hero > strong').forEach(function (s) {
      attr(s, 'data-fx-max', notaMax && RX_NUM.test(s.textContent.trim()) ? notaMax : null);
    });
    app.querySelectorAll('.fo-kpi > strong').forEach(function (s) {
      var v = vazio(s.textContent);
      attr(s, 'data-fx-vazio', v ? '' : null);
      if (v) s.title = 'Sem dados no período'; else if (s.title === 'Sem dados no período') s.removeAttribute('title');
    });
  }

  // Indicadores: fundamentação estatística e auditoria ficam recolhidas ("detalhes técnicos")
  var RX_TECNICO = /fundamenta[çc][ãa]o estat|auditoria hist/i;
  var abertos = {};
  function tecnicos(app) {
    app.querySelectorAll('.fo-panel > h2').forEach(function (h) {
      var titulo = h.textContent.trim();
      if (!RX_TECNICO.test(titulo)) return;
      var painel = h.parentNode;
      if (!painel.classList.contains('fx-recolhivel')) {
        painel.classList.add('fx-recolhivel');
        painel.classList.toggle('fx-fechado', !abertos[titulo]);
      }
      if (!h.dataset.fxRec) {
        h.dataset.fxRec = '1';
        h.setAttribute('role', 'button');
        h.tabIndex = 0;
        var alternar = function () {
          var fechado = painel.classList.toggle('fx-fechado');
          abertos[titulo] = !fechado;
          h.setAttribute('aria-expanded', String(!fechado));
          h.title = fechado ? 'Detalhes técnicos — clique para abrir' : 'Clique para recolher';
        };
        h.addEventListener('click', alternar);
        h.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alternar(); } });
      }
      var fechado = painel.classList.contains('fx-fechado');
      h.setAttribute('aria-expanded', String(!fechado));
      h.title = fechado ? 'Detalhes técnicos — clique para abrir' : 'Clique para recolher';
    });
  }

  var agendado = false;
  function rodar() {
    agendado = false;
    document.querySelectorAll('.fo-app').forEach(function (app) {
      try {
        app.querySelectorAll('.fo-filters').forEach(atalhosPeriodo);
        // barra que perdeu o filtro ao lado (a tela foi redesenhada)
        app.querySelectorAll('.fx-periodo').forEach(function (b) {
          var f = b.nextElementSibling;
          if (!f || !f.classList.contains('fo-filters')) b.remove();
        });
        app.querySelectorAll('.fo-monitor').forEach(monitorSom);
        explicarNota(app);
        notaTecnica(app);
        textos(app);
        icones(app);
        tabelas(app);
        cartoes(app);
        tecnicos(app);
      } catch (e) { if (window.console) console.warn('falcao ajustes', e); }
    });
  }
  function agendar() { if (!agendado) { agendado = true; requestAnimationFrame(rodar); } }
  new MutationObserver(agendar).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['value', 'style', 'class', 'hidden'] });
  document.addEventListener('change', function () { requestAnimationFrame(rodar); }, true);
})();
