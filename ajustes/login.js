/* Portão de login: o app do Falcão SST só aparece depois do login na conta ArcGIS da organização.
   Carregado no <head> (antes do app) pelo index.html; o atualizar-site.ps1 reinsere a cada novo download.
   Usa o próprio login do Experience Builder (SessionManager.signIn, janela do ArcGIS + jimu-core/oauth-callback.html),
   então a sessão fica a mesma que o app usa para ler os dados. */
(function () {
  'use strict';
  var PORTAL_PADRAO = 'https://efficoutilities.maps.arcgis.com';
  var ESPERA_SESSAO_MS = 6000; // tempo para o ExB restaurar um login já salvo neste navegador

  // 1) esconde o app já, antes de ele desenhar (visibility mantém o tamanho para mapas e gráficos)
  var raiz = document.documentElement;
  raiz.classList.add('fx-trava');
  var estilo = document.createElement('style');
  estilo.textContent =
    'html.fx-trava body > :not(#fx-login){visibility:hidden !important}' +
    '#fx-login{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;' +
    'background:linear-gradient(135deg,#1f3b4d 0%,#16303f 100%);font-family:"Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;color:#1f3b4d}' +
    '#fx-login .fx-cx{background:#fff;border-radius:14px;padding:34px 38px 28px;width:min(420px,calc(100% - 32px));text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.35)}' +
    '#fx-login h1{margin:0 0 4px;font-size:22px;letter-spacing:.3px}#fx-login h1 span{color:#687b58}' +
    '#fx-login p{margin:8px 0 0;font-size:14px;color:#5d6e74;line-height:1.5}' +
    '#fx-login button{margin-top:22px;width:100%;padding:12px 16px;border:0;border-radius:8px;background:#687b58;color:#fff;font-weight:600;font-size:15px;font-family:inherit;cursor:pointer}' +
    '#fx-login button:hover{background:#57684a}#fx-login button[disabled]{opacity:.6;cursor:wait}' +
    '#fx-login .fx-erro{color:#b52832}#fx-login small{display:block;margin-top:16px;font-size:12px;color:#8b9a9e}' +
    '#fx-login .fx-giro{width:26px;height:26px;margin:18px auto 0;border:3px solid #dfe6e2;border-top-color:#687b58;border-radius:50%;animation:fx-giro 1s linear infinite}' +
    '@keyframes fx-giro{to{transform:rotate(360deg)}}';
  (document.head || raiz).appendChild(estilo);

  var caixa, msg, botao, giro;
  function montar() {
    if (document.getElementById('fx-login')) return;
    var g = document.createElement('div');
    g.id = 'fx-login';
    g.setAttribute('role', 'dialog');
    g.setAttribute('aria-modal', 'true');
    g.setAttribute('aria-labelledby', 'fx-login-t');
    g.innerHTML = '<div class="fx-cx"><h1 id="fx-login-t">FALCÃO SST <span>| PC 406</span></h1>' +
      '<p class="fx-msg">Verificando acesso…</p><div class="fx-giro" aria-hidden="true"></div>' +
      '<button type="button" hidden>Entrar com a conta ArcGIS</button>' +
      '<small>Acesso restrito a usuários da organização Effico no ArcGIS Online.</small></div>';
    document.body.appendChild(g);
    caixa = g; msg = g.querySelector('.fx-msg'); botao = g.querySelector('button'); giro = g.querySelector('.fx-giro');
    botao.addEventListener('click', entrar);
  }
  function pedirLogin(texto, erro) {
    montar();
    msg.textContent = texto;
    msg.classList.toggle('fx-erro', !!erro);
    giro.hidden = true;
    botao.hidden = false;
    botao.disabled = false;
    botao.focus();
  }
  function liberar() {
    raiz.classList.remove('fx-trava');
    if (caixa && caixa.parentNode) caixa.parentNode.removeChild(caixa);
    // mapas e gráficos recalculam o tamanho ao aparecer
    try { window.dispatchEvent(new Event('resize')); } catch (e) {}
  }

  // 2) espera o Experience Builder carregar e restaurar a sessão
  function gerente() {
    if (!window.System || !System.import) return Promise.reject(new Error('aguardando'));
    return System.import('jimu-core').then(function (jc) { return jc.SessionManager.getInstance(); });
  }
  function portal(sm) {
    var p = null;
    try { p = sm.getMainPortal && sm.getMainPortal(); } catch (e) {}
    return (p && p.portalUrl) || PORTAL_PADRAO;
  }
  function sessaoAtual(sm) {
    var s = null;
    try { s = sm.getMainSession && sm.getMainSession(); } catch (e) {}
    if (!s) { try { s = sm.getSessionByUrl && sm.getSessionByUrl(portal(sm)); } catch (e) {} }
    return s;
  }
  var inicio = Date.now();
  function verificar() {
    gerente().then(function (sm) {
      if (sessaoAtual(sm)) return liberar();
      if (Date.now() - inicio < ESPERA_SESSAO_MS) return setTimeout(verificar, 300);
      pedirLogin('Para abrir o painel, entre com a sua conta ArcGIS.');
    }).catch(function () {
      // ExB ainda carregando (SystemJS/jimu-core): tenta de novo; se demorar demais, oferece o login
      if (Date.now() - inicio < ESPERA_SESSAO_MS * 3) return setTimeout(verificar, 300);
      pedirLogin('Não foi possível carregar o login. Verifique a conexão e tente de novo.', true);
    });
  }

  // 3) botão: abre a janela de login do ArcGIS (o mesmo fluxo do app); libera ao voltar
  function entrar() {
    botao.disabled = true;
    msg.classList.remove('fx-erro');
    msg.textContent = 'Conclua o login na janela do ArcGIS…';
    gerente().then(function (sm) {
      return sm.signIn({ popup: true, desUrl: portal(sm) }).then(function () {
        if (sessaoAtual(sm)) liberar();
        else pedirLogin('O login não foi concluído. Tente de novo.', true);
      });
    }).catch(function (e) {
      var bloqueado = e && /popup|blocked|window/i.test(String(e.message || e));
      pedirLogin(bloqueado
        ? 'O navegador bloqueou a janela de login. Permita pop-ups para este site e tente de novo.'
        : 'O login não foi concluído. Tente de novo.', true);
    });
  }

  function comecar() { montar(); verificar(); }
  if (document.body) comecar();
  else document.addEventListener('DOMContentLoaded', comecar);
})();
