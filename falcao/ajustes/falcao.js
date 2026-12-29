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
      vigia.ultimaOk = Date.now();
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

  var OLHOS_URL = noAjuste('../olhos/?embutido=1&v=op06-12');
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

  /* ---------- Refinamentos visuais ----------
     Só marcam classes/atributos e inserem avisos próprios (.fx-*); o widget continua dono dos dados e dos cliques.
     Cuidado: o observador abaixo reage a mudança de classe, então só altera o DOM quando o estado muda de fato. */

  function marcar(el, cls, ligado) {
    if (el.classList.contains(cls) !== !!ligado) el.classList.toggle(cls, !!ligado);
  }
  function texto(el, t) { if (el.textContent !== t) el.textContent = t; }
  function atributo(el, nome, v) { if (el.getAttribute(nome) !== v) el.setAttribute(nome, v); }
  function isoLocal(d) { return d.toLocaleDateString('en-CA'); }
  function rotuloDe(campo) {
    var lb = campo.closest('label'); if (!lb) return '';
    var t = lb.firstChild && lb.firstChild.nodeType === 3 ? lb.firstChild.nodeValue : lb.textContent;
    return String(t || '').trim();
  }

  // 1) Aviso de filtro ativo: os filtros ficam guardados por aba e é fácil esquecer um ligado
  function filtrosAtivos(app) {
    var hoje = isoLocal(new Date()), n = new Date(), inicioMes = isoLocal(new Date(n.getFullYear(), n.getMonth(), 1, 12));
    var ativos = [];
    app.querySelectorAll('.fo-content .fo-filters select, .fo-content .fo-filters input').forEach(function (c) {
      var nome = rotuloDe(c), ativo = false;
      if (c.tagName === 'SELECT') ativo = !/compet/i.test(nome) && c.value !== '' && c.value !== 'all';
      else if (c.type === 'date') ativo = !!c.value && ((/^de$/i.test(nome) && c.value !== inicioMes) || (/^até$/i.test(nome) && c.value !== hoje));
      else if (c.type === 'number') ativo = c.value !== '';
      var lb = c.closest('label'); if (lb) marcar(lb, 'fx-filtro-ativo', ativo);
      if (ativo) {
        var nomeCurto = /^(de|até)$/i.test(nome) ? 'Período' : nome;
        if (ativos.indexOf(nomeCurto) < 0) ativos.push(nomeCurto);
      }
    });
    return ativos;
  }
  function botaoLimparDoWidget(app) {
    return [].filter.call(app.querySelectorAll('.fo-content button'), function (b) { return !b.closest('.fx-filtros') && /^Limpar filtros/i.test(b.textContent.trim()); })[0];
  }
  function avisoFiltros(app) {
    var cont = app.querySelector('.fo-content'); if (!cont) return;
    var lista = filtrosAtivos(app);
    var bar = cont.querySelector(':scope > .fx-filtros');
    if (!lista.length) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'fx-filtros'; bar.setAttribute('role', 'status');
      var ic = document.createElement('span'); ic.className = 'fx-filtros-ic'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = '⚲';
      var t = document.createElement('span'); t.className = 'fx-filtros-txt';
      var ver = document.createElement('button'); ver.type = 'button'; ver.className = 'fx-filtros-ver'; ver.textContent = 'Ver filtros';
      ver.addEventListener('click', function () {
        var f = app.querySelector('.fo-content .fo-filters .fx-filtro-ativo') || app.querySelector('.fo-content .fo-filters');
        if (f) f.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      var limpar = document.createElement('button'); limpar.type = 'button'; limpar.className = 'fx-filtros-limpar'; limpar.textContent = 'Limpar filtros';
      limpar.addEventListener('click', function () { var b = botaoLimparDoWidget(app); if (b) b.click(); });
      bar.appendChild(ic); bar.appendChild(t); bar.appendChild(ver); bar.appendChild(limpar);
      cont.insertBefore(bar, cont.firstChild);
    }
    var txt = (lista.length === 1 ? 'Filtro aplicado: ' : lista.length + ' filtros aplicados: ') + lista.join(' · ') + '. Os números abaixo mostram só o que passa nesses filtros.';
    texto(bar.querySelector('.fx-filtros-txt'), txt);
    var lim = bar.querySelector('.fx-filtros-limpar'), temLimpar = !!botaoLimparDoWidget(app);
    if (lim.hidden === temLimpar) lim.hidden = !temLimpar;
  }

  // 2) Indicadores: cor só no que pede ação e está acima de zero; "sem avaliação"/"sem dados" no lugar do traço
  var KPI_ACAO = /pendente|vencid|cr[ií]tic|atrasad|paralisa|acidente|fatalidade|afastamento/i;
  function indicadores(app) {
    app.querySelectorAll('.fo-kpi').forEach(function (k) {
      var rot = k.querySelector('small'), num = k.querySelector('strong'); if (!rot || !num) return;
      var r = rot.textContent, t = num.textContent.trim();
      var vazio = t === '' || t === '—';
      var v = parseFloat(t.replace(/\./g, '').replace(',', '.'));
      marcar(k, 'fx-kpi-alerta', !vazio && !k.classList.contains('accent') && KPI_ACAO.test(r) && !/^\s*conclu|sem\s/i.test(r) && v > 0);
      marcar(k, 'fx-kpi-vazio', vazio);
      if (vazio) atributo(num, 'data-fx-vazio', /nota|[ií]ndice|pontua|avalia/i.test(r) ? 'sem avaliação' : 'sem dados');
    });
  }

  // 3) Barra do mapa: botões de navegação viram ícones agrupados (o nome continua na dica e no leitor de tela)
  var ICONES_MAPA = { 'Ampliar': '+', 'Reduzir': '−', 'Extensão de referência': '⌂', 'Enquadrar registros': '⊡', 'Mapa / satélite': '◐', 'Tela cheia': '⤢', 'Limpar seleção': '✕' };
  function barraMapa(app) {
    app.querySelectorAll('.fo-map-tools > button').forEach(function (b) {
      var t = b.textContent.trim(), ic = ICONES_MAPA[t];
      if (ic) { atributo(b, 'data-fx-icone', ic); atributo(b, 'title', t); atributo(b, 'aria-label', t); }
      else if (/pulsos/i.test(t)) marcar(b, 'fx-pulsos', true);
    });
  }

  // 4) Monitoramento/TV: há quanto tempo os dados foram conferidos no ArcGIS (consulta do aviso sonoro, a cada 30 s)
  function frescor(mon) {
    var head = mon.querySelector('.fo-monitor-status') || mon.querySelector(':scope > footer') || mon.querySelector(':scope > header');
    if (!head) return;
    var chip = mon.querySelector('.fx-frescor');
    if (!chip) { chip = document.createElement('span'); chip.className = 'fx-frescor'; chip.setAttribute('aria-live', 'off'); }
    if (chip.parentNode !== head) head.appendChild(chip);
    var t, velho = false;
    if (!vigia.ultimaOk) t = 'Conferindo dados…';
    else {
      var s = Math.max(0, Math.round((Date.now() - vigia.ultimaOk) / 1000));
      t = s < 60 ? 'Dados conferidos há ' + (s < 10 ? 'instantes' : s + ' s') : 'Dados conferidos há ' + Math.floor(s / 60) + ' min';
      velho = s > 120;
    }
    texto(chip, '● ' + t);
    marcar(chip, 'fx-frescor-velho', velho);
  }
  setInterval(function () { document.querySelectorAll('.fo-monitor').forEach(function (m) { try { frescor(m); } catch (e) {} }); }, 5000);

  /* ---------- Tema geral: marcações para o CSS (o texto do widget nunca é trocado) ---------- */
  function semAcento(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }

  // datas "2026-12-04" nos gráficos de barras viram "04/12 qui" (só na tela, via atributo + CSS)
  function datasLegiveis(app) {
    app.querySelectorAll('.fo-bars > div > span').forEach(function (s) {
      var t = s.textContent.trim(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
      marcar(s, 'fx-data', !!m);
      if (!m) return;
      var d = new Date(+m[1], +m[2] - 1, +m[3], 12);
      var dia = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
      atributo(s, 'data-fx-data', m[3] + '/' + m[2] + ' ' + dia);
      atributo(s, 'title', d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }));
    });
  }

  // indicadores: o rótulo fica em até 2 linhas; o nome completo vai para a dica do mouse
  function dicasIndicadores(app) {
    app.querySelectorAll('.fo-kpi > small').forEach(function (s) { atributo(s, 'title', s.textContent.trim()); });
    // Falcão Predict sem probabilidade calculada ("—"): o CSS troca o traço gigante por um texto claro
    app.querySelectorAll('.fp-card').forEach(function (c) {
      var v = c.querySelector('.fp-value'), t = v ? v.textContent.trim() : '';
      marcar(c, 'fx-fp-vazio', !!v && (t === '' || t === '—' || t === '-'));
    });
  }

  // aviso legal longo no rodapé de painel vira "ⓘ Sobre estes números" (clique abre/fecha)
  function notasLegais(app) {
    app.querySelectorAll('.fo-panel .fo-body > small').forEach(function (s) {
      var t = s.textContent.trim();
      if (t.length < 50) return;
      marcar(s, 'fx-nota', true);
      atributo(s, 'title', t);
      if (!s.dataset.fxNota) {
        s.dataset.fxNota = '1'; s.tabIndex = 0;
        s.addEventListener('click', function () { s.classList.toggle('fx-aberto'); });
        s.addEventListener('keydown', function (e) { if (e.key === 'Enter') s.classList.toggle('fx-aberto'); });
      }
    });
  }

  // tabelas: cor no status e no prazo; linha inteira abre a ficha
  function estadoStatus(t) { t = semAcento(t); return /conclu/.test(t) ? 'concluido' : /trat/.test(t) ? 'tratamento' : /pend/.test(t) ? 'pendente' : ''; }
  function estadoPrazo(t) {
    t = semAcento(t);
    return /^em atraso/.test(t) ? 'atraso' : /^restam/.test(t) ? 'restam' : /^concluida no prazo/.test(t) ? 'no-prazo'
      : /^concluida apos/.test(t) ? 'concluida-atraso' : t && t !== '—' ? 'sem' : '';
  }
  function tabelas(app) {
    app.querySelectorAll('td.fo-col-status').forEach(function (td) {
      var e = estadoStatus(td.textContent); if (e) atributo(td, 'data-fx-estado', e); else if (td.hasAttribute('data-fx-estado')) td.removeAttribute('data-fx-estado');
    });
    app.querySelectorAll('td.fo-col-due').forEach(function (td) {
      var e = estadoPrazo(td.textContent); if (e) atributo(td, 'data-fx-prazo', e); else if (td.hasAttribute('data-fx-prazo')) td.removeAttribute('data-fx-prazo');
    });
    app.querySelectorAll('tbody tr').forEach(function (tr) { marcar(tr, 'fx-linha', !!tr.querySelector('td:last-child button')); });
  }
  document.addEventListener('click', function (ev) {
    var tr = ev.target.closest && ev.target.closest('.fo-app tbody tr.fx-linha');
    if (!tr || ev.target.closest('button, a, input, select, textarea, label')) return;
    var b = tr.querySelector('td:last-child button'); if (b) b.click();
  });

  // fotos: clique abre um visor na própria página (setas/teclado para navegar; link para abrir o original)
  var visor = null;
  function abrirVisor(lista, i) {
    if (!visor) {
      visor = document.createElement('div'); visor.className = 'fx-visor'; visor.setAttribute('role', 'dialog'); visor.setAttribute('aria-label', 'Foto ampliada');
      var img = document.createElement('img'); img.alt = '';
      var fechar = document.createElement('button'); fechar.type = 'button'; fechar.className = 'fx-visor-fechar'; fechar.setAttribute('aria-label', 'Fechar'); fechar.textContent = '✕';
      var ant = document.createElement('button'); ant.type = 'button'; ant.className = 'fx-visor-ant'; ant.setAttribute('aria-label', 'Foto anterior'); ant.textContent = '‹';
      var prox = document.createElement('button'); prox.type = 'button'; prox.className = 'fx-visor-prox'; prox.setAttribute('aria-label', 'Próxima foto'); prox.textContent = '›';
      var info = document.createElement('div'); info.className = 'fx-visor-info';
      visor.appendChild(img); visor.appendChild(fechar); visor.appendChild(ant); visor.appendChild(prox); visor.appendChild(info);
      fechar.addEventListener('click', fecharVisor);
      ant.addEventListener('click', function () { mostrar(visor.fxI - 1); });
      prox.addEventListener('click', function () { mostrar(visor.fxI + 1); });
      visor.addEventListener('click', function (e) { if (e.target === visor) fecharVisor(); });
      document.addEventListener('keydown', function (e) {
        if (!visor || !visor.parentNode) return;
        if (e.key === 'Escape') fecharVisor(); else if (e.key === 'ArrowLeft') mostrar(visor.fxI - 1); else if (e.key === 'ArrowRight') mostrar(visor.fxI + 1);
      });
    }
    function mostrar(n) {
      var tot = visor.fxLista.length; n = (n + tot) % tot; visor.fxI = n;
      var a = visor.fxLista[n], im = a.querySelector('img');
      visor.querySelector('img').src = im.src; visor.querySelector('img').alt = im.alt || '';
      var info = visor.querySelector('.fx-visor-info'); info.textContent = (n + 1) + ' de ' + tot + (im.alt ? ' · ' + im.alt : '');
      var abrir = document.createElement('a'); abrir.href = a.href; abrir.target = '_blank'; abrir.rel = 'noopener noreferrer'; abrir.textContent = 'abrir original';
      info.appendChild(abrir);
      var varias = tot > 1; visor.querySelector('.fx-visor-ant').hidden = !varias; visor.querySelector('.fx-visor-prox').hidden = !varias;
    }
    visor.fxLista = lista;
    document.body.appendChild(visor);
    mostrar(i);
    visor.querySelector('.fx-visor-fechar').focus();
  }
  function fecharVisor() { if (visor && visor.parentNode) visor.parentNode.removeChild(visor); }
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('.fo-app .fo-photos a');
    if (!a || !a.querySelector('img') || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    ev.preventDefault();
    var lista = [].filter.call(a.parentNode.querySelectorAll('a'), function (x) { return x.querySelector('img'); });
    abrirVisor(lista, lista.indexOf(a));
  }, true);

  var agendado = false;
  function agendar() { if (!agendado) { agendado = true; requestAnimationFrame(rodar); } }
  function rodar() {
    agendado = false;
    document.querySelectorAll('.fo-monitor').forEach(function (mon) {
      try { monitorSom(mon); frescor(mon); } catch (e) { if (window.console) console.warn('falcao som', e); }
    });
    document.querySelectorAll('.fo-app').forEach(function (app) {
      try { botaoOlhos(app); } catch (e) { if (window.console) console.warn('falcao olhos', e); }
      try { avisoFiltros(app); indicadores(app); barraMapa(app); } catch (e) { if (window.console) console.warn('falcao visual', e); }
      try { datasLegiveis(app); dicasIndicadores(app); notasLegais(app); tabelas(app); } catch (e) { if (window.console) console.warn('falcao tema', e); }
    });
  }
  new MutationObserver(agendar)
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  // trocar um filtro muda só o valor do campo (sem mudança no DOM até o widget redesenhar)
  document.addEventListener('change', agendar, true);
  document.addEventListener('input', agendar, true);

  // usado pela Visão Executiva (ajustes/executivo.js): mesma sessão, mesmas consultas
  
  window.FalcaoAjustes = { sessao: sessao, rest: rest, prepararBase: prepararBase, configFalcao: configFalcao, passarSessao: passarSessao, noAjuste: noAjuste,
    // aviso sonoro compartilhado (mesma escolha do botão do Monitoramento, guardada no navegador)
    som: som, somLigado: function () { return somLigado; },
    ligarSom: function (v) { salvarSom(!!v); if (v) { audio(); setTimeout(tocarAlarme, 80); } } };
})();
