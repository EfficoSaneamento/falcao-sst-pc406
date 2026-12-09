/* Aviso sonoro da central de Monitoramento do Falcão SST (por cima do widget, sem mexer no visual dele).
   - Botão "Ativar aviso sonoro" na faixa de situação do Monitoramento
   - Sino (ajustes/sons/alerta-sino.mp3) quando chega acidente, fatalidade ou paralisação; "plim" quando é resolvido
   - Cartão de aviso com o tipo, a hora e a descrição do caso
   Carregado pelo index.html; o atualizar-site.ps1 reinsere a cada novo download. */
(function () {
  'use strict';
  // pasta deste script (ajustes/), para achar o som; a página usa <base href="./cdn/N/">
  var PASTA = (document.currentScript && document.currentScript.src) || '';
  if (!PASTA) { try { PASTA = new URL('../../ajustes/falcao.js', document.baseURI).href; } catch (e) { PASTA = ''; } }
  function noAjuste(caminho) { try { return new URL(caminho, PASTA).href; } catch (e) { return '../../ajustes/' + caminho; } }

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

  /* ---------- Aba "Olhos do Falcão" ----------
     7º botão na barra de páginas do widget. Ao clicar, a área do painel dá lugar à página falcao/olhos/
     (revisão das fotos das inspeções), aberta dentro do app; qualquer outro botão volta ao painel.
     O DOM do widget não é alterado: só um botão e um painel são acrescentados, e a troca é feita por CSS
     (atributo data-fx-olhos no <html>). A página recebe o login do app para não pedir de novo. */
  var OLHOS_URL = noAjuste('../olhos/?embutido=1');
  var PORTAL_REST = 'https://efficoutilities.maps.arcgis.com/sharing/rest';
  function navFalcao(app) { return app.querySelector('.fo-header nav'); }
  function passarSessao() {
    return sessao().then(function (s) {
      return Promise.resolve(s.getToken ? s.getToken(PORTAL_REST) : s.token).then(function (token) {
        if (!token) return;
        var fim = s.tokenExpires || s.expires;
        var expira = fim ? new Date(fim).getTime() : Date.now() + 30 * 60000;
        sessionStorage.setItem('olhos-falcao-sessao', JSON.stringify({ token: token, usuario: s.username || '', expira: expira }));
      });
    }).catch(function () { /* sem sessão do app: a página pede o login dela */ });
  }
  function abrirOlhos(app) {
    var conteudo = app.querySelector('.fo-content');
    var painel = app.querySelector('.fx-olhos-painel');
    if (!painel) {
      painel = document.createElement('div');
      painel.className = 'fx-olhos-painel';
      if (conteudo && conteudo.parentNode) conteudo.parentNode.insertBefore(painel, conteudo.nextSibling);
      else app.appendChild(painel);
    }
    document.documentElement.setAttribute('data-fx-olhos', '');
    var b = app.querySelector('.fx-olhos'); if (b) b.setAttribute('aria-pressed', 'true');
    passarSessao().then(function () {
      if (!painel.querySelector('iframe')) {
        var f = document.createElement('iframe');
        f.src = OLHOS_URL;
        f.title = 'Olhos do Falcão: revisão das fotos das inspeções';
        painel.appendChild(f);
      }
      ajustarAltura(painel);
    });
  }
  function ajustarAltura(painel) {
    var topo = painel.getBoundingClientRect().top;
    painel.style.height = Math.max(560, window.innerHeight - Math.max(0, topo) - 12) + 'px';
  }
  function fecharOlhos() {
    document.documentElement.removeAttribute('data-fx-olhos');
    document.querySelectorAll('.fx-olhos').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
  }
  function botaoOlhos(app) {
    var nav = navFalcao(app);
    if (!nav || nav.querySelector('.fx-olhos')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'fx-olhos';
    b.setAttribute('aria-pressed', document.documentElement.hasAttribute('data-fx-olhos') ? 'true' : 'false');
    var ic = document.createElement('span'); ic.setAttribute('aria-hidden', 'true'); ic.textContent = '◉';
    b.appendChild(ic); b.appendChild(document.createTextNode('Olhos do Falcão'));
    b.addEventListener('click', function () { abrirOlhos(app); });
    nav.appendChild(b);
    if (!nav.dataset.fxOlhos) {
      nav.dataset.fxOlhos = '1';
      // botões do próprio widget: voltam ao painel (o widget troca a página normalmente)
      nav.addEventListener('click', function (ev) {
        var bt = ev.target.closest && ev.target.closest('button');
        if (bt && !bt.classList.contains('fx-olhos')) fecharOlhos();
      }, true);
    }
  }
  window.addEventListener('resize', function () {
    if (!document.documentElement.hasAttribute('data-fx-olhos')) return;
    document.querySelectorAll('.fx-olhos-painel').forEach(ajustarAltura);
  });

  var agendado = false;
  function rodar() {
    agendado = false;
    document.querySelectorAll('.fo-monitor').forEach(function (mon) {
      try { monitorSom(mon); } catch (e) { if (window.console) console.warn('falcao som', e); }
    });
    document.querySelectorAll('.fo-app').forEach(function (app) {
      try { botaoOlhos(app); } catch (e) { if (window.console) console.warn('falcao olhos', e); }
    });
  }
  new MutationObserver(function () {
    if (!agendado) { agendado = true; requestAnimationFrame(rodar); }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
})();
