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
