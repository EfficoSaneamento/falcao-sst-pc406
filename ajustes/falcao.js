/* Ajustes de comportamento do Falcão SST, por cima do widget falcao-operacional (sem fonte aqui).
   - Atalhos de período (Este mês / 3 meses / 12 meses / Ano) acima dos filtros
   - "Sem avaliação" explica quais bases faltam
   - Nota técnica dos componentes vira um "ⓘ" com o texto no passar do mouse
   Tudo é idempotente: roda de novo a cada mudança da tela (MutationObserver). */
(function () {
  'use strict';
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
    if (!ctx) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C(); }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  // sirene: 3 toques (cada um sobe e desce o tom, ~0,9 s) e para (~3 s no total)
  function tocarAlarme() {
    var a = audio();
    if (!a || a.state !== 'running') return false;
    var t = a.currentTime + 0.05, DUR = 0.9, PAUSA = 0.15;
    for (var i = 0; i < 3; i++) {
      var o = a.createOscillator(), g = a.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(650, t);
      o.frequency.linearRampToValueAtTime(1350, t + DUR / 2);
      o.frequency.linearRampToValueAtTime(650, t + DUR);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.05);
      g.gain.setValueAtTime(0.25, t + DUR - 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + DUR);
      o.connect(g); g.connect(a.destination);
      o.start(t); o.stop(t + DUR + 0.02);
      t += DUR + PAUSA;
    }
    return true;
  }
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
      var txt = pronto ? '🔔 Alarme ligado' : somLigado ? '🔔 Toque para liberar o som' : '🔕 Ativar alarme sonoro';
      if (btn.textContent !== txt) btn.textContent = txt;
      btn.setAttribute('aria-pressed', String(!!pronto));
      btn.title = pronto ? 'Toca uma sirene quando chegar acidente, fatalidade ou paralisação. Clique para desligar.' : 'Clique para ligar o alarme (o navegador exige um clique para liberar o som).';
      btn.classList.toggle('fx-som-pendente', !!somLigado && !pronto);
    }
    rotulo();
    if (!estadoMonitor) return;
    var alerta = mon.classList.contains('fo-monitor-alert') && !mon.classList.contains('fo-monitor-resolved');
    var antes = estadoMonitor.get(mon);
    estadoMonitor.set(mon, alerta);
    if (alerta && !antes && somLigado) {
      if (!tocarAlarme() && btn) btn.classList.add('fx-som-pendente');
    }
  }
  // qualquer clique na página já libera o áudio se o alarme estiver ligado
  document.addEventListener('pointerdown', function () { if (somLigado) audio(); }, true);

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
      } catch (e) { if (window.console) console.warn('falcao ajustes', e); }
    });
  }
  new MutationObserver(function () {
    if (!agendado) { agendado = true; requestAnimationFrame(rodar); }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['value', 'style', 'class', 'hidden'] });
  document.addEventListener('change', function () { requestAnimationFrame(rodar); }, true);
})();
