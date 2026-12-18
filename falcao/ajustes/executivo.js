/* Visão Executiva do Falcão SST: tela única (modo TV) com o resumo de todas as páginas.
   - Abre pelo botão "Visão Executiva" na barra de páginas ou direto pelo link .../falcao/#executiva
   - Nota oficial: lida do cabeçalho do próprio widget (mesmo número do painel, sem recalcular)
   - Demais números: consultados no ArcGIS com o login do app (via window.FalcaoAjustes do falcao.js)
   - Nomes de frentes, grupos, tipos e pessoas: listas do formulário Survey123 (olhos-dados.js), nunca no código
   Monta o DOM só com textContent (sem HTML vindo dos dados). */
(function () {
  'use strict';
  var DIA = 86400000;
  var ATUALIZAR_MS = 60000, RODIZIO_MS = 9000;
  var GRAV = { fatalidade: 4, acidente: 3, incidente: 2, desvio: 1 };
  var est = { aberta: false, dados: null, form: null, carregando: false, ordem: 'antigas', rodizio: false, iRod: -1, mapa: null, timer: null, foco: null };
  var raiz = null;

  function FA() { return window.FalcaoAjustes; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined && txt !== null) e.textContent = String(txt); return e; }
  function n(v) { return Number(v || 0).toLocaleString('pt-BR'); }
  function pct(v) { return v === null || !isFinite(v) ? '—' : (Math.round(v * 10) / 10).toLocaleString('pt-BR') + '%'; }
  function dataBR(ms, ano) { return ms ? new Date(ms).toLocaleDateString('pt-BR', ano ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { day: '2-digit', month: '2-digit' }) : '—'; }
  function hora(ms) { return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function bonito(code) { return String(code || '').replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function aspas(v) { return "'" + String(v).replace(/'/g, "''") + "'"; }

  // rótulo pelo formulário; sem formulário, o código em formato legível
  function rot(campo, code) {
    if (code === null || code === undefined || code === '') return '';
    var f = est.form;
    if (f && campo === 'sst_tipo') { var d = (f.desvios || []).find(function (x) { return x.name === code; }); if (d) return d.label; }
    var l = f && f.listas && f.listas[campo];
    var it = l && l.find(function (x) { return x.v === String(code); });
    return it ? it.t : bonito(code);
  }

  /* ---------- dados ---------- */
  function consultar(url, params, s) {
    // pagina de 1000 em 1000 (limite do serviço)
    var tudo = [];
    function pagina(off) {
      return FA().rest(url + '/query', Object.assign({ outFields: '*', resultOffset: off, resultRecordCount: 1000, orderByFields: 'objectid' }, params), s).then(function (q) {
        tudo = tudo.concat(q.features || []);
        return q.exceededTransferLimit ? pagina(off + 1000) : tudo;
      });
    }
    return pagina(0);
  }
  function carregarFormulario() {
    if (est.form) return Promise.resolve(est.form);
    function pronto() {
      return FA().passarSessao().then(function () { return window.OlhosDados.carregarFormulario(); })
        .then(function (f) { est.form = f; return f; }).catch(function () { return null; });
    }
    if (window.OlhosDados) return pronto();
    return new Promise(function (ok) {
      var s = document.createElement('script'); s.src = FA().noAjuste('../olhos/olhos-dados.js?v=3');
      s.onload = function () { pronto().then(ok); }; s.onerror = function () { ok(null); };
      document.head.appendChild(s);
    });
  }
  function carregar() {
    var s, base;
    return FA().sessao().then(function (x) { s = x; est.s = x; return FA().prepararBase(s); }).then(function (b) {
      base = b; est.base = b;
      var svc = b.insp.replace(/\/\d+$/, '');
      var geo = { returnGeometry: true, outSR: 4326 };
      return Promise.all([
        consultar(b.insp, Object.assign({ where: 'parentglobalid = ' + aspas(b.pai) }, geo), s),
        consultar(svc + '/3', { where: 'parentglobalid = ' + aspas(b.pai), returnGeometry: false }, s).catch(function () { return []; }),
        consultar(svc + '/4', { where: 'parentglobalid = ' + aspas(b.pai), returnGeometry: false }, s).catch(function () { return []; }),
        carregarFormulario()
      ]).then(function (r) {
        var ins = r[0], gids = ins.map(function (f) { return f.attributes.globalid; }), lotes = [];
        for (var i = 0; i < gids.length; i += 100) lotes.push(consultar(b.ocor, Object.assign({ where: 'parentglobalid IN (' + gids.slice(i, i + 100).map(aspas).join(',') + ')' }, geo), s));
        return Promise.all(lotes).then(function (oc) {
          return { ins: ins, ocs: [].concat.apply([], oc), docs: r[1], evts: r[2], em: Date.now(), pc: base.pc };
        });
      });
    });
  }

  /* ---------- cálculos ---------- */
  function prazo(o) {
    var ini = o.data_ocorreica || o.data_registro, d = Number(o.sst_prazo_dias);
    return ini && isFinite(d) && o.sst_prazo_dias !== null ? ini + d * DIA : null;
  }
  function calcular(D) {
    var agora = Date.now(), d0 = new Date(), mes = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime(), sete = agora - 7 * DIA;
    var ins = D.ins.map(function (f) { return Object.assign({ _g: f.geometry }, f.attributes); });
    var todas = D.ocs.map(function (f) { return Object.assign({ _g: f.geometry }, f.attributes); });
    var ocs = todas.filter(function (o) { return o.tipo_ocorrencia; });
    var incompletas = todas.length - ocs.length;
    var feita = function (o) { return String(o.sst_status || '').toLowerCase() === 'concluido'; };
    var abertas = ocs.filter(function (o) { return !feita(o); });
    abertas.forEach(function (o) {
      o._ini = o.data_ocorreica || o.data_registro || o.CreationDate;
      o._dias = o._ini ? Math.max(0, Math.floor((agora - o._ini) / DIA)) : null;
      o._lim = prazo(o);
      o._atraso = o._lim !== null && agora > o._lim ? Math.max(1, Math.floor((agora - o._lim) / DIA)) : 0;
    });
    var vencidas = abertas.filter(function (o) { return o._atraso > 0; });
    var concl = ocs.filter(feita);
    var tempos = concl.map(function (o) { var i = o.data_ocorreica || o.data_registro; return i && o.sst_correcao_em ? (o.sst_correcao_em - i) / DIA : null; }).filter(function (x) { return x !== null && x >= 0; });
    var acid = ocs.filter(function (o) { return /^(acidente|fatalidade)$/.test(String(o.tipo_ocorrencia).toLowerCase()); })
      .sort(function (a, b) { return (b.data_ocorreica || 0) - (a.data_ocorreica || 0); });
    var ultimoAcid = acid.length ? acid[0].data_ocorreica : null;
    var primeiraInsp = ins.reduce(function (m, i) { return i.sst_inspecao_em && (!m || i.sst_inspecao_em < m) ? i.sst_inspecao_em : m; }, null);
    var insMes = ins.filter(function (i) { return i.sst_inspecao_em >= mes; });
    var porDia = {};
    ins.forEach(function (i) { if (i.sst_inspecao_em >= agora - 30 * DIA) { var k = new Date(i.sst_inspecao_em).toDateString(); porDia[k] = (porDia[k] || 0) + 1; } });
    var porGid = {};
    ins.forEach(function (i) { porGid[String(i.globalid).toLowerCase()] = i; });
    todas.forEach(function (o) { o._insp = porGid[String(o.parentglobalid).toLowerCase()] || null; });
    var frentes = {};
    abertas.forEach(function (o) {
      var pai = o._insp;
      var f = pai ? rot('sst_inspecao_frente', pai.sst_inspecao_frente) || 'Sem frente' : 'Sem frente';
      frentes[f] = (frentes[f] || 0) + 1;
    });
    var bird = { fatalidade: 0, acidente: 0, incidente: 0, desvio: 0 };
    ocs.forEach(function (o) { var t = String(o.tipo_ocorrencia).toLowerCase(); if (t in bird) bird[t]++; });
    var docsMes = D.docs.map(function (f) { return f.attributes; });
    var evts = D.evts.map(function (f) { return f.attributes; });
    var notaDoc = docsMes.map(function (x) { return x.nota_analise_documental; }).filter(function (x) { return x !== null && x !== undefined; });
    var partic = evts.map(function (x) { return x.sst_evento_part_pct; }).filter(function (x) { return x !== null && x !== undefined; });
    return {
      ins: ins, ocs: ocs, abertas: abertas, vencidas: vencidas, concl: concl, incompletas: incompletas,
      insMes: insMes.length, ins7: ins.filter(function (i) { return i.sst_inspecao_em >= sete; }).length,
      insComOc: ins.filter(function (i) { return String(i.sst_houve_ocorrencia).toLowerCase() === 'sim'; }).length,
      paralis: ins.filter(function (i) { return String(i.sst_houve_paralisacao).toLowerCase() === 'sim'; }).length,
      resolucao: ocs.length ? concl.length / ocs.length * 100 : null,
      tempoMedio: tempos.length ? tempos.reduce(function (a, b) { return a + b; }, 0) / tempos.length : null,
      acid: acid, diasSemAcid: ultimoAcid ? Math.floor((agora - ultimoAcid) / DIA) : (primeiraInsp ? Math.floor((agora - primeiraInsp) / DIA) : null),
      semAcidHistorico: !ultimoAcid, afast: acid.filter(function (a) { return a.status_acidente === 'afastamento'; }).length,
      diasAfast: acid.reduce(function (s, a) { return s + (Number(a.dias_afastado) || 0); }, 0),
      porDia: porDia, frentes: frentes, bird: bird,
      docs: docsMes.length, notaDoc: notaDoc.length ? notaDoc.reduce(function (a, b) { return a + b; }, 0) / notaDoc.length : null,
      evts: evts.length, partic: partic.length ? partic.reduce(function (a, b) { return a + b; }, 0) / partic.length : null,
      ultimaInsp: ins.reduce(function (m, i) { return i.sst_inspecao_em > (m ? m.sst_inspecao_em : 0) ? i : m; }, null)
    };
  }
  // nota oficial: a mesma do cabeçalho do widget
  function notaWidget() {
    var h = document.querySelector('.fo-app .fo-header-score');
    if (!h) return null;
    var s = h.querySelector('strong'), sm = h.querySelector('small'), m = /traffic-(\w+)/.exec(h.className);
    return { valor: s ? s.textContent.trim() : '—', farol: m ? m[1] : '', comp: sm ? sm.textContent.replace(/^.*·\s*/, '').trim() : '' };
  }

  /* ---------- tela ---------- */
  function montar() {
    raiz = el('div', 'fx-exec'); raiz.setAttribute('role', 'dialog'); raiz.setAttribute('aria-label', 'Visão Executiva do Falcão SST');
    var cab = el('header', 'fx-exec-cab');
    var marca = el('div', 'fx-exec-marca');
    var logo = document.querySelector('.fo-app .fo-brand > img');
    if (logo) { var lg = el('img'); lg.src = logo.src; lg.alt = 'EfficoGIS'; marca.appendChild(lg); }
    var tt = el('div'); var h1 = el('h1'); h1.appendChild(document.createTextNode('Visão Executiva · ')); h1.appendChild(el('em', null, 'Falcão SST'));
    var sub = document.querySelector('.fo-app .fo-brand small');
    tt.appendChild(h1); tt.appendChild(el('p', 'fx-exec-sub', 'PC 406' + (sub && sub.textContent.trim() ? ' · ' + sub.textContent.trim() : '') + ' · Segurança e Saúde do Trabalho'));
    marca.appendChild(tt);
    var acoes = el('div', 'fx-exec-acoes');
    acoes.appendChild(el('span', 'fx-exec-atual', 'Carregando…'));
    var bRod = botao('⟳ Rodízio', 'fx-exec-rod', alternarRodizio); bRod.setAttribute('aria-pressed', 'false'); bRod.title = 'Passa pelas ocorrências em aberto no mapa, uma a uma';
    acoes.appendChild(botao('↻ Atualizar', '', function () { atualizar(true); }));
    acoes.appendChild(bRod);
    var bSom = botao('', 'fx-exec-som', function () { FA().ligarSom(!FA().somLigado()); rotuloSom(); }); acoes.appendChild(bSom);
    acoes.appendChild(botao('⛶ Tela cheia', 'fx-exec-tela', telaCheia));
    acoes.appendChild(botao('✕ Voltar ao painel', 'fx-exec-sair', fechar));
    var rel = el('div', 'fx-exec-relogio'); var hh = el('b'); hh.appendChild(document.createTextNode('')); var dd = el('small'); dd.appendChild(document.createTextNode(''));
    rel.appendChild(hh); rel.appendChild(dd);
    cab.appendChild(marca); cab.appendChild(acoes); cab.appendChild(rel);
    raiz.appendChild(cab);
    raiz.appendChild(el('section', 'fx-exec-kpis'));
    var meio = el('div', 'fx-exec-meio');
    var pm = el('section', 'fx-exec-painel fx-exec-mapa'); var mp = el('div', 'fx-exec-mapa-view'); pm.appendChild(mp);
    var leg = el('div', 'fx-exec-legenda');
    [['ab', 'Ocorrência aberta'], ['venc', 'Vencida'], ['ok', 'Ocorrência concluída'], ['insp', 'Inspeção']].forEach(function (x) { var s = el('span'); s.appendChild(el('i', 'fx-p-' + x[0])); s.appendChild(document.createTextNode(x[1])); leg.appendChild(s); });
    pm.appendChild(leg);
    meio.appendChild(pm);
    var lado = el('div', 'fx-exec-lado');
    var pl = el('section', 'fx-exec-painel fx-exec-lista');
    var hl = el('div', 'fx-exec-tit'); hl.appendChild(el('h2', null, 'Ocorrências em aberto')); hl.appendChild(el('span', 'fx-exec-cont'));
    pl.appendChild(hl);
    var ord = el('div', 'fx-exec-ordem');
    [['antigas', 'Mais tempo aberto'], ['vencidas', 'Vencidas'], ['graves', 'Mais graves']].forEach(function (x) {
      var b = botao(x[1], '', function () { est.ordem = x[0]; desenharLista(); }); b.dataset.ordem = x[0]; ord.appendChild(b);
    });
    pl.appendChild(ord); pl.appendChild(el('div', 'fx-exec-itens'));
    lado.appendChild(pl);
    var pb = el('section', 'fx-exec-painel fx-exec-bird'); pb.appendChild(el('h2', null, 'Pirâmide de Bird · contrato')); pb.appendChild(el('div', 'fx-exec-piramide'));
    lado.appendChild(pb);
    meio.appendChild(lado);
    raiz.appendChild(meio);
    var rod = el('footer', 'fx-exec-resumo'); rod.appendChild(el('b', null, 'Resumo')); var tk = el('div', 'fx-exec-ticker'); tk.appendChild(el('span')); rod.appendChild(tk);
    raiz.appendChild(rod);
    document.body.appendChild(raiz);
    relogio(); setInterval(relogio, 1000);
    document.addEventListener('keydown', function (e) { if (est.aberta && e.key === 'Escape' && !document.fullscreenElement) fechar(); });
  }
  function rotuloSom() {
    var b = raiz && raiz.querySelector('.fx-exec-som'); if (!b) return; if (!FA().somLigado) { b.hidden = true; return; }
    var on = FA().somLigado(); b.textContent = on ? '🔔 Som ligado' : '🔕 Ativar som'; b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.title = 'Toca um aviso quando chega uma ocorrência nova e quando uma é resolvida';
  }
  // aviso na tela + som quando chega ocorrência nova ou uma aberta é concluída (compara com a consulta anterior)
  function avisarMudancas(C) {
    var atual = {};
    C.ocs.forEach(function (o) { atual[o.objectid] = { aberta: String(o.sst_status || '').toLowerCase() !== 'concluido', o: o }; });
    var antes = est.conhecidas; est.conhecidas = atual;
    if (!antes) return;
    var novas = [], resolvidas = [];
    Object.keys(atual).forEach(function (k) {
      if (!antes[k]) novas.push(atual[k].o);
      else if (antes[k].aberta && !atual[k].aberta) resolvidas.push(atual[k].o);
    });
    if (novas.length) { if (FA().som) FA().som('sirene'); aviso('alerta', novas.length > 1 ? novas.length + ' novas ocorrências' : 'Nova ocorrência', novas); }
    else if (resolvidas.length) { if (FA().som) FA().som('plim'); aviso('ok', resolvidas.length > 1 ? resolvidas.length + ' ocorrências resolvidas' : 'Ocorrência resolvida', resolvidas); }
  }
  function aviso(tipo, titulo, lista) {
    var v = el('div', 'fx-exec-aviso fx-exec-aviso-' + tipo); v.setAttribute('role', 'alert');
    v.appendChild(el('b', null, (tipo === 'ok' ? '✓ ' : '⚠ ') + titulo));
    lista.slice(0, 3).forEach(function (o) { v.appendChild(el('span', null, 'OC-' + o.objectid + ' · ' + rot('tipo_ocorrencia', o.tipo_ocorrencia) + (o.sst_grupo ? ' · ' + rot('sst_grupo', o.sst_grupo) : ''))); });
    v.appendChild(el('small', null, 'toque para fechar'));
    v.addEventListener('click', function () { v.remove(); });
    raiz.appendChild(v); setTimeout(function () { if (v.parentNode) v.remove(); }, 30000);
  }

  /* ---------- fotos (anexos) no balão do mapa ---------- */
  function fotos(camada, oid) {
    var s = est.s;
    return FA().rest(camada + '/queryAttachments', { objectIds: String(oid), returnUrl: true }, s).then(function (r) {
      var g = (r.attachmentGroups || [])[0], lista = g ? g.attachmentInfos : [];
      return Promise.resolve(s.getToken ? s.getToken(camada) : s.token).then(function (tk) {
        return lista.filter(function (a) { return /^image\//.test(a.contentType); }).map(function (a) {
          var u = a.url || (camada + '/' + oid + '/attachments/' + a.id);
          return { nome: a.name, url: u + (u.indexOf('?') < 0 ? '?' : '&') + 'token=' + encodeURIComponent(tk), correcao: /correcao/i.test(a.keywords || '') };
        });
      });
    });
  }
  function linhaInfo(dl, rotulo, valor) { if (!valor) return; var d = el('div'); d.appendChild(el('dt', null, rotulo)); d.appendChild(el('dd', null, valor)); dl.appendChild(d); }
  function balao(tipo, x) {
    var box = el('div', 'fx-pop'), dl = el('dl');
    if (tipo === 'oc') {
      var lim = prazo(x), aberta = String(x.sst_status || '').toLowerCase() !== 'concluido';
      linhaInfo(dl, 'Data', dataBR(x.data_ocorreica || x.data_registro, true));
      linhaInfo(dl, 'Status', rot('sst_status', x.sst_status) || 'Sem status');
      linhaInfo(dl, 'Prazo', lim === null ? 'Sem prazo definido' : dataBR(lim, true) + (aberta && Date.now() > lim ? ' · vencida' : ''));
      linhaInfo(dl, 'Grupo', rot('sst_grupo', x.sst_grupo));
      linhaInfo(dl, 'Tipo', rot('sst_tipo', x.sst_tipo));
      linhaInfo(dl, 'Frente', x._insp ? rot('sst_inspecao_frente', x._insp.sst_inspecao_frente) : '');
      linhaInfo(dl, 'Responsável', rot('sst_correcao_responsavel', x.sst_correcao_responsavel));
      if (x.dias_afastado) linhaInfo(dl, 'Afastamento', n(x.dias_afastado) + ' dias');
      box.appendChild(dl);
      if (x.obs_sst || x.sst_exposicao_descricao) box.appendChild(el('p', 'fx-pop-desc', x.obs_sst || x.sst_exposicao_descricao));
      if (x.sst_correcao_descricao) box.appendChild(el('p', 'fx-pop-corr', 'Correção: ' + x.sst_correcao_descricao));
    } else {
      linhaInfo(dl, 'Data', dataBR(x.sst_inspecao_em, true));
      linhaInfo(dl, 'Frente', rot('sst_inspecao_frente', x.sst_inspecao_frente));
      linhaInfo(dl, 'Técnico', rot('sst_inspecao_tecnico', x.sst_inspecao_tecnico));
      linhaInfo(dl, 'Ocorrência', String(x.sst_houve_ocorrencia).toLowerCase() === 'sim' ? 'Sim' : 'Não');
      linhaInfo(dl, 'Paralisação', String(x.sst_houve_paralisacao).toLowerCase() === 'sim' ? 'Sim' : '');
      box.appendChild(dl);
      if (x.sst_atividade_executada) box.appendChild(el('p', 'fx-pop-desc', x.sst_atividade_executada));
    }
    var gal = el('div', 'fx-pop-fotos'); gal.appendChild(el('small', null, 'Carregando fotos…')); box.appendChild(gal);
    fotos(tipo === 'oc' ? est.base.ocor : est.base.insp, x.objectid).then(function (lista) {
      gal.textContent = '';
      if (!lista.length) { gal.appendChild(el('small', null, 'Sem fotos anexadas.')); return; }
      lista.forEach(function (f, i) {
        var b = el('button', 'fx-pop-foto'); b.type = 'button'; b.title = f.nome + (f.correcao ? ' (correção)' : '');
        var im = el('img'); im.src = f.url; im.alt = f.nome; im.loading = 'lazy'; b.appendChild(im);
        if (f.correcao) b.appendChild(el('span', null, 'Correção'));
        b.addEventListener('click', function () { visorFotos(lista, i); });
        gal.appendChild(b);
      });
    }).catch(function () { gal.textContent = ''; gal.appendChild(el('small', null, 'Não foi possível carregar as fotos.')); });
    return box;
  }
  function visorFotos(lista, i) {
    var v = raiz.querySelector('.fx-exec-visor');
    function mostrar(k) {
      var t = v.fxL.length; k = (k + t) % t; v.fxI = k; v.querySelector('img').src = v.fxL[k].url;
      v.querySelector('.fx-exec-visor-info').textContent = (k + 1) + ' de ' + t + ' · ' + v.fxL[k].nome + (v.fxL[k].correcao ? ' · foto da correção' : '');
      v.querySelector('.fx-v-ant').hidden = v.querySelector('.fx-v-prox').hidden = t < 2;
    }
    if (!v) {
      v = el('div', 'fx-exec-visor'); v.appendChild(el('img')); 
      v.appendChild(botao('✕', 'fx-v-fechar', function () { v.hidden = true; }));
      v.appendChild(botao('‹', 'fx-v-ant', function () { v.fxMostrar(v.fxI - 1); }));
      v.appendChild(botao('›', 'fx-v-prox', function () { v.fxMostrar(v.fxI + 1); }));
      v.appendChild(el('div', 'fx-exec-visor-info'));
      v.addEventListener('click', function (e) { if (e.target === v) v.hidden = true; });
      document.addEventListener('keydown', function (e) {
        if (v.hidden) return;
        if (e.key === 'Escape') { e.stopPropagation(); v.hidden = true; } else if (e.key === 'ArrowLeft') v.fxMostrar(v.fxI - 1); else if (e.key === 'ArrowRight') v.fxMostrar(v.fxI + 1);
      }, true);
      raiz.appendChild(v);
    }
    v.fxMostrar = mostrar; v.fxL = lista; v.hidden = false; mostrar(i);
  }
  function botao(txt, cls, fn) { var b = el('button', cls, txt); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function relogio() {
    if (!raiz || !est.aberta) return;
    var r = raiz.querySelector('.fx-exec-relogio'), d = new Date();
    // troca só o valor do nó de texto: não dispara o observador de DOM do falcao.js a cada segundo
    r.querySelector('b').firstChild.nodeValue = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    var dt = d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }); dt = dt.charAt(0).toUpperCase() + dt.slice(1);
    if (r.querySelector('small').firstChild.nodeValue !== dt) r.querySelector('small').firstChild.nodeValue = dt;
  }

  function kpi(cls, rotulo, valor, unidade, linhas, acao) {
    var c = el('article', 'fx-k ' + (cls || ''));
    c.appendChild(el('h3', null, rotulo));
    var v = el('div', 'fx-k-valor'); v.appendChild(el('strong', null, valor)); if (unidade) v.appendChild(el('span', null, unidade));
    c.appendChild(v);
    (linhas || []).forEach(function (l) { if (!l) return; var p = el('p'); if (Array.isArray(l)) { p.appendChild(el('b', l[1] || '', l[0])); p.appendChild(document.createTextNode(' ' + l[2])); } else p.textContent = l; c.appendChild(p); });
    if (acao) { c.tabIndex = 0; c.setAttribute('role', 'button'); c.addEventListener('click', acao); c.addEventListener('keydown', function (e) { if (e.key === 'Enter') acao(); }); }
    return c;
  }
  function desenharKpis(C) {
    var box = raiz.querySelector('.fx-exec-kpis'); box.textContent = '';
    var nota = notaWidget(), cfg = est.cfg || {};
    var max = cfg.scoring && cfg.scoring.maximum;
    var cor = nota && nota.farol === 'vermelho' ? 'fx-k-verm' : nota && nota.farol === 'amarelo' ? 'fx-k-amar' : 'fx-k-verde';
    box.appendChild(kpi(cor, 'Nota da competência' + (nota && nota.comp ? ' · ' + nota.comp : ''), nota ? nota.valor : '—', max ? 'de ' + n(max) : '',
      [nota && nota.farol ? ['Farol ' + nota.farol, cor + '-t', '· mesma nota do painel'] : 'Abra o painel para calcular a nota']));
    box.appendChild(kpi('fx-k-azul', 'Inspeções realizadas', n(C.ins.length), '',
      [['+' + C.ins7, 'fx-k-verde-t', 'nos últimos 7 dias · ' + n(C.insMes) + ' no mês'], C.ins.length ? n(C.insComOc) + ' com ocorrência (' + pct(C.insComOc / C.ins.length * 100) + ')' : '']));
    box.appendChild(kpi(C.vencidas.length ? 'fx-k-verm fx-k-alerta' : C.abertas.length ? 'fx-k-amar' : 'fx-k-verde', 'Ocorrências em aberto', n(C.abertas.length), '',
      [C.vencidas.length ? [n(C.vencidas.length) + ' vencida' + (C.vencidas.length > 1 ? 's' : ''), 'fx-k-verm-t', '· clique para ver no mapa'] : 'Nenhuma vencida',
        n(C.ocs.length) + ' registradas no contrato'], function () { est.ordem = 'vencidas'; desenharLista(); focarPrimeira(); }));
    box.appendChild(kpi(C.semAcidHistorico ? 'fx-k-verde' : C.diasSemAcid < 30 ? 'fx-k-verm' : 'fx-k-verde', 'Dias sem acidente', C.diasSemAcid === null ? '—' : n(C.diasSemAcid), 'dias',
      [C.acid.length ? [n(C.acid.length) + ' acidente' + (C.acid.length > 1 ? 's' : ''), 'fx-k-verm-t', '· ' + n(C.afast) + ' com afastamento · ' + n(C.diasAfast) + ' dias afastados'] : 'Nenhum acidente registrado',
        C.acid.length ? 'Último em ' + dataBR(C.acid[0].data_ocorreica, true) : 'Desde a 1ª inspeção registrada']));
    box.appendChild(kpi(C.resolucao === null ? 'fx-k-azul' : C.resolucao >= 80 ? 'fx-k-verde' : C.resolucao >= 50 ? 'fx-k-amar' : 'fx-k-verm', 'Tratativas concluídas', pct(C.resolucao), '',
      [n(C.concl.length) + ' de ' + n(C.ocs.length) + ' ocorrências corrigidas', C.tempoMedio !== null ? 'Tempo médio de correção: ' + (Math.round(C.tempoMedio * 10) / 10).toLocaleString('pt-BR') + ' dias' : 'Tempo médio de correção: sem dados']));
    box.appendChild(kpi('fx-k-azul', 'Gestão e treinamentos', n(C.docs + C.evts), C.docs + C.evts === 1 ? 'registro' : 'registros',
      [n(C.docs) + ' análise' + (C.docs === 1 ? '' : 's') + ' documental' + (C.docs === 1 ? '' : 'is') + (C.notaDoc !== null ? ' · nota média ' + (Math.round(C.notaDoc * 10) / 10).toLocaleString('pt-BR') : ''),
        n(C.evts) + ' evento' + (C.evts === 1 ? '' : 's') + ' (DDS, campanhas)' + (C.partic !== null ? ' · participação ' + pct(C.partic) : '')]));
  }

  function ordenar(lista) {
    var l = lista.slice();
    if (est.ordem === 'vencidas') l = l.filter(function (o) { return o._atraso > 0; }).sort(function (a, b) { return b._atraso - a._atraso; });
    else if (est.ordem === 'graves') l.sort(function (a, b) { return (GRAV[String(b.tipo_ocorrencia).toLowerCase()] || 0) - (GRAV[String(a.tipo_ocorrencia).toLowerCase()] || 0) || (b._dias || 0) - (a._dias || 0); });
    else l.sort(function (a, b) { return (b._dias || 0) - (a._dias || 0); });
    return l;
  }
  function desenharLista() {
    if (!est.calc) return;
    var C = est.calc, box = raiz.querySelector('.fx-exec-itens'); box.textContent = '';
    raiz.querySelector('.fx-exec-cont').textContent = n(C.abertas.length) + (C.vencidas.length ? ' · ' + n(C.vencidas.length) + ' vencida' + (C.vencidas.length > 1 ? 's' : '') : '');
    raiz.querySelectorAll('.fx-exec-ordem button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.ordem === est.ordem ? 'true' : 'false'); });
    var l = ordenar(C.abertas); est.lista = l;
    if (!l.length) { box.appendChild(el('p', 'fx-exec-vazio', est.ordem === 'vencidas' ? 'Nenhuma ocorrência vencida.' : 'Nenhuma ocorrência em aberto.')); return; }
    l.forEach(function (o, i) {
      var t = String(o.tipo_ocorrencia).toLowerCase();
      var it = el('button', 'fx-exec-item fx-g-' + t + (o._atraso ? ' fx-venc' : '')); it.type = 'button';
      var topo = el('div', 'fx-i-topo'); topo.appendChild(el('b', null, 'OC-' + o.objectid + ' · ' + rot('tipo_ocorrencia', o.tipo_ocorrencia)));
      topo.appendChild(el('small', null, dataBR(o._ini, true))); it.appendChild(topo);
      var g = [rot('sst_grupo', o.sst_grupo), rot('sst_tipo', o.sst_tipo)].filter(Boolean).join(' — ');
      if (g) it.appendChild(el('p', 'fx-i-desc', g));
      var quem = [o._insp ? rot('sst_inspecao_frente', o._insp.sst_inspecao_frente) : '', o.sst_correcao_responsavel ? 'resp. ' + rot('sst_correcao_responsavel', o.sst_correcao_responsavel) : ''].filter(Boolean).join(' · ');
      if (quem) it.appendChild(el('p', 'fx-i-quem', quem));
      var pz = el('p', 'fx-i-prazo');
      pz.appendChild(el('b', null, (o._dias === null ? '—' : n(o._dias)) + ' dias em aberto'));
      pz.appendChild(el('span', o._atraso ? 'fx-i-venc' : '', o._lim === null ? 'sem prazo definido' : o._atraso ? 'vencida há ' + n(o._atraso) + ' dia' + (o._atraso > 1 ? 's' : '') : 'prazo ' + dataBR(o._lim)));
      pz.appendChild(el('span', 'fx-i-status', rot('sst_status', o.sst_status) || 'Sem status'));
      it.appendChild(pz);
      it.addEventListener('click', function () { focar(o, i); });
      box.appendChild(it);
    });
  }
  function desenharBird(C) {
    var box = raiz.querySelector('.fx-exec-piramide'); box.textContent = '';
    var niveis = [['fatalidade', 'Fatalidades'], ['acidente', 'Acidentes'], ['incidente', 'Incidentes'], ['desvio', 'Desvios']];
    niveis.forEach(function (x, i) {
      var d = el('div', 'fx-pir-nivel fx-g-' + x[0] + (C.bird[x[0]] ? '' : ' fx-pir-zero'));
      d.style.setProperty('--fx-larg', (34 + i * 22) + '%');
      d.appendChild(el('b', null, n(C.bird[x[0]])));
      d.appendChild(el('span', null, x[1]));
      d.title = x[1] + ': ' + n(C.bird[x[0]]);
      box.appendChild(d);
    });
    box.appendChild(el('p', 'fx-b-nota', C.paralis ? n(C.paralis) + ' paralisaç' + (C.paralis > 1 ? 'ões' : 'ão') + ' de atividade registrada' + (C.paralis > 1 ? 's' : '') : 'Nenhuma paralisação de atividade registrada'));
  }
  function desenharResumo(C) {
    var nota = notaWidget(), partes = [];
    if (nota) partes.push('Nota da competência ' + nota.valor + (nota.farol ? ' (' + nota.farol + ')' : ''));
    partes.push(n(C.insMes) + ' inspeções no mês');
    if (C.ultimaInsp) partes.push('última em ' + dataBR(C.ultimaInsp.sst_inspecao_em) + (C.ultimaInsp.sst_inspecao_frente ? ' · ' + rot('sst_inspecao_frente', C.ultimaInsp.sst_inspecao_frente) : ''));
    partes.push(n(C.abertas.length) + ' ocorrências em aberto' + (C.vencidas.length ? ', ' + n(C.vencidas.length) + ' vencidas' : ''));
    var fr = Object.keys(C.frentes).sort(function (a, b) { return C.frentes[b] - C.frentes[a]; });
    if (fr.length) partes.push('pendências por frente: ' + fr.map(function (f) { return f + ' ' + C.frentes[f]; }).join(', '));
    partes.push(pct(C.resolucao) + ' das tratativas concluídas');
    if (C.incompletas) partes.push(n(C.incompletas) + ' registro' + (C.incompletas > 1 ? 's' : '') + ' de ocorrência incompleto' + (C.incompletas > 1 ? 's' : '') + ' (sem tipo) fora da contagem');
    var sp = raiz.querySelector('.fx-exec-ticker span'); sp.textContent = partes.join('   ·   ');
    var tk = raiz.querySelector('.fx-exec-ticker'); tk.classList.toggle('fx-rola', sp.scrollWidth > tk.clientWidth);
  }

  /* ---------- mapa ---------- */
  function desenharMapa(C) {
    var alvo = raiz.querySelector('.fx-exec-mapa-view');
    var pronto = est.mapa ? Promise.resolve(est.mapa) : System.import('jimu-arcgis').then(function (ja) {
      return ja.loadArcGISJSAPIModules(['esri/Map', 'esri/views/MapView', 'esri/layers/GraphicsLayer', 'esri/Graphic']);
    }).then(function (m) {
      var camada = new m[2]();
      var view = new m[1]({ container: alvo, map: new m[0]({ basemap: 'dark-gray-vector', layers: [camada] }), center: [-46.63, -23.55], zoom: 10, ui: { components: ['zoom'] }, popup: { dockEnabled: false } });
      est.mapa = { view: view, camada: camada, Graphic: m[3], porOid: {} };
      return est.mapa;
    });
    return pronto.then(function (M) {
      M.camada.removeAll(); M.porOid = {};
      var pts = [];
      function ponto(g) { return g && isFinite(g.x) && isFinite(g.y) && !(g.x === 0 && g.y === 0) ? { type: 'point', longitude: g.x, latitude: g.y } : null; }
      C.ins.forEach(function (i) {
        var p = ponto(i._g); if (!p) return; pts.push(p);
        M.camada.add(new M.Graphic({ geometry: p, symbol: { type: 'simple-marker', size: 7, color: [92, 170, 230, .85], outline: { color: [10, 25, 32], width: .8 } },
          popupTemplate: { title: 'Inspeção · ' + dataBR(i.sst_inspecao_em, true), content: function () { return balao('ins', i); } } }));
      });
      C.ocs.forEach(function (o) {
        var p = ponto(o._g) || (o._insp && ponto(o._insp._g)); if (!p) return; pts.push(p);
        var aberta = String(o.sst_status || '').toLowerCase() !== 'concluido', venc = aberta && o._atraso > 0;
        var t = String(o.tipo_ocorrencia).toLowerCase(), grande = GRAV[t] >= 3;
        var cor = !aberta ? [111, 190, 110] : venc ? [232, 72, 85] : [240, 170, 60];
        var g = new M.Graphic({ geometry: p, symbol: { type: 'simple-marker', style: grande ? 'diamond' : 'circle', size: grande ? 17 : aberta ? 13 : 10, color: cor, outline: { color: [255, 255, 255], width: aberta ? 1.6 : 1 } },
          popupTemplate: { title: 'OC-' + o.objectid + ' · ' + rot('tipo_ocorrencia', o.tipo_ocorrencia), content: function () { return balao('oc', o); } } });
        M.camada.add(g); M.porOid[o.objectid] = g;
      });
      if (pts.length && !est.mapaEnquadrado) {
        est.mapaEnquadrado = true;
        M.view.when(function () { M.view.goTo(M.camada.graphics.toArray(), { duration: 600 }).catch(function () {}); });
      }
    }).catch(function (e) {
      if (!alvo.querySelector('.fx-exec-sem-mapa')) alvo.appendChild(el('p', 'fx-exec-sem-mapa', 'Mapa indisponível: ' + (e && e.message || 'erro')));
    });
  }
  function focar(o, i) {
    est.iRod = i;
    raiz.querySelectorAll('.fx-exec-item').forEach(function (b, k) { b.classList.toggle('fx-ativo', k === i); if (k === i) b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
    var M = est.mapa, g = M && M.porOid[o.objectid];
    if (g) M.view.goTo({ target: g, zoom: 17 }, { duration: 900 }).then(function () { M.view.openPopup ? M.view.openPopup({ features: [g], location: g.geometry }) : M.view.popup.open({ features: [g], location: g.geometry }); }).catch(function () {});
  }
  function focarPrimeira() { if (est.lista && est.lista.length) focar(est.lista[0], 0); }
  function alternarRodizio() {
    est.rodizio = !est.rodizio;
    var b = raiz.querySelector('.fx-exec-rod'); b.setAttribute('aria-pressed', est.rodizio ? 'true' : 'false'); b.textContent = est.rodizio ? '⟳ Rodízio ligado' : '⟳ Rodízio';
    clearInterval(est.tRod);
    if (est.rodizio) {
      var passo = function () { if (!est.lista || !est.lista.length) return; focar(est.lista[(est.iRod + 1) % est.lista.length], (est.iRod + 1) % est.lista.length); };
      passo(); est.tRod = setInterval(passo, RODIZIO_MS);
    }
  }
  function telaCheia() {
    if (document.fullscreenElement) document.exitFullscreen(); else if (raiz.requestFullscreen) raiz.requestFullscreen();
  }
  document.addEventListener('fullscreenchange', function () {
    var b = raiz && raiz.querySelector('.fx-exec-tela'); if (b) b.textContent = document.fullscreenElement ? '⛶ Sair da tela cheia' : '⛶ Tela cheia';
  });

  /* ---------- ciclo ---------- */
  function atualizar(forcar) {
    if (!est.aberta || est.carregando || (!forcar && document.hidden)) return;
    est.carregando = true;
    var at = raiz.querySelector('.fx-exec-atual'); at.classList.add('fx-carr'); if (!est.dados) at.textContent = 'Carregando…';
    Promise.all([carregar(), FA().configFalcao().catch(function () { return {}; })]).then(function (r) {
      est.dados = r[0]; est.cfg = r[1];
      var C = calcular(r[0]); est.calc = C;
      desenharKpis(C); desenharLista(); desenharBird(C); desenharResumo(C); desenharMapa(C); avisarMudancas(C); rotuloSom();
      at.textContent = 'Atualizado às ' + hora(r[0].em); at.classList.remove('fx-erro');
    }).catch(function (e) {
      at.textContent = 'Não foi possível atualizar: ' + (e && e.message || 'erro'); at.classList.add('fx-erro');
    }).then(function () { est.carregando = false; at.classList.remove('fx-carr'); });
  }
  function abrir() {
    if (!FA()) return;
    if (!raiz) montar();
    est.aberta = true; document.documentElement.setAttribute('data-fx-exec', '');
    raiz.hidden = false; relogio(); rotuloSom();
    if (location.hash !== '#executiva') history.replaceState(null, '', location.pathname + location.search + '#executiva');
    atualizar(true);
    clearInterval(est.timer); est.timer = setInterval(function () { atualizar(false); }, ATUALIZAR_MS);
  }
  function fechar() {
    est.aberta = false; est.fechadaEm = Date.now(); document.documentElement.removeAttribute('data-fx-exec');
    if (raiz) raiz.hidden = true;
    if (est.rodizio) alternarRodizio();
    clearInterval(est.timer);
    if (document.fullscreenElement) document.exitFullscreen();
    if (location.hash === '#executiva') history.replaceState(null, '', location.pathname + location.search);
    // se o widget estava no Monitoramento, volta para a Visão Geral (senão a tela reabriria)
    if (document.querySelector('.fo-app .fo-monitor')) {
      var geral = document.querySelector('.fo-app .fo-header nav > button:not(.fx-oculto):not(.fx-olhos):not(.fx-exec-btn)');
      if (geral) geral.click();
    }
  }
  // botão na barra de páginas (ao lado do Olhos do Falcão) e abertura pelo link #executiva
  function botaoBarra() {
    document.querySelectorAll('.fo-app .fo-header nav').forEach(function (nav) {
      if (nav.querySelector('.fx-exec-btn')) return;
      var b = document.createElement('button'); b.type = 'button'; b.className = 'fx-exec-btn';
      var ic = document.createElement('span'); ic.setAttribute('aria-hidden', 'true'); ic.textContent = '▣';
      b.appendChild(ic); b.appendChild(document.createTextNode('Visão Executiva'));
      b.addEventListener('click', abrir);
      nav.appendChild(b);
    });
    // a página Monitoramento do widget sai da barra: a Visão Executiva ocupa o lugar dela
    document.querySelectorAll('.fo-app .fo-header nav > button:not(.fx-olhos):not(.fx-exec-btn)').forEach(function (b) {
      var mon = /monitoramento\s*$/i.test(b.textContent.trim());
      if (mon !== b.classList.contains('fx-oculto')) b.classList.toggle('fx-oculto', mon);
    });
    if (!est.aberta && !est.auto && location.hash === '#executiva' && document.querySelector('.fo-app .fo-header') && FA()) { est.auto = true; abrir(); }
    // quem cair no Monitoramento (link da TV, página do app) vai direto para a Visão Executiva
    if (!est.aberta && FA() && document.querySelector('.fo-app .fo-monitor') && Date.now() - (est.fechadaEm || 0) > 3000) abrir();
  }
  var pend = false;
  new MutationObserver(function () { if (!pend) { pend = true; requestAnimationFrame(function () { pend = false; botaoBarra(); }); } })
    .observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('hashchange', function () { if (location.hash === '#executiva') abrir(); });
  // a nota do cabeçalho muda quando o widget termina de calcular: reflete sem nova consulta
  setInterval(function () { if (est.aberta && est.calc) { desenharKpis(est.calc); } }, 15000);
  window.FalcaoExecutivo = { abrir: abrir, fechar: fechar, _calcular: calcular, _balao: function (t, x) { return balao(t, x); } };
})();
