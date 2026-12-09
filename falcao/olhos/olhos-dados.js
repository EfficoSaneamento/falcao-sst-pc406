/* Olhos do Falcão: camada de dados (login ArcGIS, formulário Survey123, inspeções, fotos e gravação de ocorrências).
   Nada de dados fica no código: listas e catálogo são lidos do formulário depois do login. */
(function (global) {
  'use strict';

  var CFG = {
    portal: 'https://efficoutilities.maps.arcgis.com',
    clientId: 'lNYt5AOFsvNkreve',
    servicoItem: '70a2372886b7401ea9aac2ed34452615', // serviço do Falcão (camadas 0 contratos, 1 inspeções, 2 ocorrências)
    formItem: 'a6ffa144d7334e7b81098a95b7ce2b26',    // formulário Survey123 do PC 406 (listas e catálogo de desvios)
    idPc: 10406,
    // Tabela de sugestões da IA e decisões do técnico (URL .../FeatureServer/N). Vazio = análise automática desligada.
    tabelaSugestoes: ''
  };

  var CHAVE_SESSAO = 'olhos-falcao-sessao';
  var CHAVE_PKCE = 'olhos-falcao-pkce';

  // ---------- login (OAuth 2.0 com PKCE, janela do ArcGIS) ----------
  function urlRetorno() { return location.origin + location.pathname; }
  function b64url(bytes) {
    var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function aleatorio(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a); }
  async function desafio(verificador) {
    var h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verificador));
    return b64url(new Uint8Array(h));
  }
  function sessao() {
    try {
      var s = JSON.parse(sessionStorage.getItem(CHAVE_SESSAO) || 'null');
      if (s && s.expira > Date.now() + 60000) return s;
    } catch (e) {}
    return null;
  }
  function sair() { sessionStorage.removeItem(CHAVE_SESSAO); }

  // Esta mesma página é o retorno do login: na janela do ArcGIS, devolve o código para a página que abriu e fecha.
  function tratarRetorno() {
    var q = new URLSearchParams(location.search);
    if (!q.get('code') && !q.get('error')) return false;
    var msg = { tipo: 'olhos-login', code: q.get('code'), state: q.get('state'), erro: q.get('error_description') || q.get('error') };
    if (global.opener && !global.opener.closed) {
      try { global.opener.postMessage(msg, location.origin); } catch (e) {}
      global.close();
      return true;
    }
    // sem janela de origem (pop-up bloqueado e login na mesma aba): troca o código aqui
    history.replaceState(null, '', urlRetorno());
    global.__olhosRetorno = msg;
    return false;
  }

  async function trocarCodigo(code, state) {
    var p = JSON.parse(sessionStorage.getItem(CHAVE_PKCE) || 'null');
    if (!p || p.state !== state) throw new Error('Login expirado. Tente de novo.');
    var corpo = new URLSearchParams({ client_id: CFG.clientId, grant_type: 'authorization_code', code: code, redirect_uri: urlRetorno(), code_verifier: p.verificador, f: 'json' });
    var r = await fetch(CFG.portal + '/sharing/rest/oauth2/token', { method: 'POST', body: corpo });
    var j = await r.json();
    if (!j.access_token) throw new Error((j.error && (j.error.message || j.error_description)) || 'O ArcGIS não aceitou o login.');
    sessionStorage.removeItem(CHAVE_PKCE);
    var s = { token: j.access_token, usuario: j.username, expira: Date.now() + (j.expires_in || 1800) * 1000 };
    sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(s));
    return s;
  }

  async function entrar() {
    var verificador = aleatorio(48), state = aleatorio(16);
    sessionStorage.setItem(CHAVE_PKCE, JSON.stringify({ verificador: verificador, state: state }));
    var url = CFG.portal + '/sharing/rest/oauth2/authorize?' + new URLSearchParams({
      client_id: CFG.clientId, response_type: 'code', redirect_uri: urlRetorno(), state: state,
      code_challenge: await desafio(verificador), code_challenge_method: 'S256', expiration: '480'
    });
    var janela = global.open(url, 'olhos-login', 'width=520,height=680');
    if (!janela) { location.href = url; return new Promise(function () {}); } // pop-up bloqueado: login na própria aba
    return new Promise(function (ok, falha) {
      function ouvir(ev) {
        if (ev.origin !== location.origin || !ev.data || ev.data.tipo !== 'olhos-login') return;
        global.removeEventListener('message', ouvir);
        clearInterval(vigia);
        if (ev.data.erro || !ev.data.code) return falha(new Error(ev.data.erro || 'Login cancelado.'));
        trocarCodigo(ev.data.code, ev.data.state).then(ok, falha);
      }
      global.addEventListener('message', ouvir);
      var vigia = setInterval(function () {
        if (janela.closed) { clearInterval(vigia); setTimeout(function () { global.removeEventListener('message', ouvir); falha(new Error('A janela de login foi fechada.')); }, 800); }
      }, 500);
    });
  }

  async function concluirRetornoNaAba() {
    var m = global.__olhosRetorno; global.__olhosRetorno = null;
    if (!m) return null;
    if (m.erro || !m.code) throw new Error(m.erro || 'Login cancelado.');
    return trocarCodigo(m.code, m.state);
  }

  // ---------- REST ----------
  function token() { var s = sessao(); if (!s) { var e = new Error('Sessão expirada. Entre de novo.'); e.sessao = true; throw e; } return s.token; }
  async function pedir(url, params, metodo) {
    var corpo = new URLSearchParams(Object.assign({ f: 'json', token: token() }, params || {}));
    var r = metodo === 'GET' ? await fetch(url + '?' + corpo) : await fetch(url, { method: 'POST', body: corpo });
    var j = await r.json();
    if (j.error) {
      var e = new Error(j.error.message || 'Erro do ArcGIS');
      if (j.error.code === 498 || j.error.code === 499) e.sessao = true;
      throw e;
    }
    return j;
  }

  var servico = null;
  async function urlServico() {
    if (servico) return servico;
    var it = await pedir(CFG.portal + '/sharing/rest/content/items/' + CFG.servicoItem, null, 'GET');
    servico = String(it.url || '').replace(/\/+$/, '');
    if (!servico) throw new Error('Serviço do Falcão não encontrado.');
    return servico;
  }

  // ---------- formulário Survey123 (pacote .zip: XForm + CSV do catálogo) ----------
  async function lerZip(buf) {
    var dv = new DataView(buf), fim = -1;
    for (var i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; } }
    if (fim < 0) throw new Error('Pacote do formulário inválido.');
    var n = dv.getUint16(fim + 10, true), p = dv.getUint32(fim + 16, true), arquivos = {}, dec = new TextDecoder();
    for (var k = 0; k < n; k++) {
      var metodo = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true), ln = dv.getUint16(p + 28, true), lx = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      arquivos[dec.decode(new Uint8Array(buf, p + 46, ln))] = { metodo: metodo, tam: tam, off: off };
      p += 46 + ln + lx + lc;
    }
    return async function texto(final) {
      var nome = Object.keys(arquivos).find(function (f) { return f.toLowerCase().endsWith(final.toLowerCase()); });
      if (!nome) return null;
      var a = arquivos[nome], ln2 = dv.getUint16(a.off + 26, true), lx2 = dv.getUint16(a.off + 28, true);
      var dados = new Uint8Array(buf, a.off + 30 + ln2 + lx2, a.tam);
      if (a.metodo === 0) return dec.decode(dados);
      if (a.metodo !== 8) throw new Error('Compressão não suportada no pacote do formulário.');
      return new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    };
  }
  function lerCsv(txt) {
    var linhas = [], campo = '', linha = [], aspas = false;
    txt = txt.replace(/^﻿/, '');
    for (var i = 0; i < txt.length; i++) {
      var c = txt[i];
      if (aspas) { if (c === '"') { if (txt[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += c; }
      else if (c === '"') aspas = true;
      else if (c === ',') { linha.push(campo); campo = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; linha.push(campo); campo = ''; if (linha.some(function (v) { return v !== ''; })) linhas.push(linha); linha = []; }
      else campo += c;
    }
    linha.push(campo); if (linha.some(function (v) { return v !== ''; })) linhas.push(linha);
    var cab = linhas.shift() || [];
    return linhas.map(function (l) { var o = {}; cab.forEach(function (h, j) { o[h.trim()] = (l[j] || '').trim(); }); return o; });
  }
  function listasDoXform(xml) {
    var doc = new DOMParser().parseFromString(xml, 'text/xml'), listas = {};
    doc.querySelectorAll('select1, select').forEach(function (s) {
      var ref = s.getAttribute('ref') || '', campo = ref.split('/').pop(), itens = [];
      s.querySelectorAll(':scope > item').forEach(function (it) {
        var v = it.querySelector('value'), l = it.querySelector('label');
        if (v) itens.push({ v: v.textContent.trim(), t: (l ? l.textContent : v.textContent).trim() });
      });
      if (campo && itens.length) listas[campo] = itens;
    });
    return listas;
  }
  async function carregarFormulario() {
    var r = await fetch(CFG.portal + '/sharing/rest/content/items/' + CFG.formItem + '/data?token=' + encodeURIComponent(token()));
    if (!r.ok) throw new Error('Não foi possível abrir o formulário do Survey123 (' + r.status + ').');
    var texto = await lerZip(await r.arrayBuffer());
    var xml = await texto('.xml');
    if (!xml) throw new Error('Formulário sem XForm.');
    return {
      listas: listasDoXform(xml),
      desvios: lerCsv((await texto('sst_desvios.csv')) || ''),
      prazos: lerCsv((await texto('sst_prazos.csv')) || '')
    };
  }

  // ---------- leitura ----------
  async function contrato() {
    var s = await urlServico();
    var q = await pedir(s + '/0/query', { where: 'id_pc = ' + Number(CFG.idPc), outFields: 'globalid,id_pc,projeto', returnGeometry: false });
    if (!q.features.length) throw new Error('Contrato PC ' + CFG.idPc + ' não encontrado ou sem permissão.');
    return q.features[0].attributes;
  }
  function aspas(v) { return "'" + String(v).replace(/'/g, "''") + "'"; }
  async function inspecoes(paiGid) {
    var s = await urlServico();
    var q = await pedir(s + '/1/query', { where: 'parentglobalid = ' + aspas(paiGid), outFields: '*', orderByFields: 'sst_inspecao_em DESC', returnGeometry: false });
    var ins = q.features.map(function (f) { return f.attributes; });
    if (!ins.length) return { inspecoes: [], ocorrencias: [] };
    var fotos = await anexos(1, ins.map(function (a) { return a.objectid; }));
    ins.forEach(function (a) { a._fotos = (fotos[a.objectid] || []).filter(function (x) { return /^image\//.test(x.contentType); }); });
    var gids = ins.map(function (a) { return aspas(a.globalid); }).join(',');
    var oc = await pedir(s + '/2/query', { where: 'parentglobalid IN (' + gids + ')', outFields: '*', orderByFields: 'objectid DESC', returnGeometry: false });
    var ocs = oc.features.map(function (f) { return f.attributes; });
    if (ocs.length) {
      var fo = await anexos(2, ocs.map(function (a) { return a.objectid; }));
      ocs.forEach(function (a) { a._fotos = fo[a.objectid] || []; });
    }
    return { inspecoes: ins, ocorrencias: ocs };
  }
  async function anexos(camada, ids) {
    var s = await urlServico(), mapa = {};
    for (var i = 0; i < ids.length; i += 100) {
      var r = await pedir(s + '/' + camada + '/queryAttachments', { objectIds: ids.slice(i, i + 100).join(','), returnUrl: false });
      (r.attachmentGroups || []).forEach(function (g) { mapa[g.parentObjectId] = g.attachmentInfos; });
    }
    return mapa;
  }
  async function foto(camada, oid, anexoId) {
    var s = await urlServico();
    var r = await fetch(s + '/' + camada + '/' + oid + '/attachments/' + anexoId + '?token=' + encodeURIComponent(token()));
    if (!r.ok) throw new Error('Foto indisponível (' + r.status + ').');
    return r.blob();
  }

  // ---------- gravação ----------
  async function aplicar(url, adds, updates) {
    var p = {};
    if (adds) p.adds = JSON.stringify(adds);
    if (updates) p.updates = JSON.stringify(updates);
    var r = await pedir(url + '/applyEdits', p);
    var res = (r.addResults || []).concat(r.updateResults || []);
    var erro = res.find(function (x) { return !x.success; });
    if (erro) throw new Error((erro.error && erro.error.description) || 'O ArcGIS recusou a gravação.');
    return r;
  }
  async function anexar(camada, oid, arquivo, nome, palavra) {
    var s = await urlServico(), fd = new FormData();
    fd.append('attachment', arquivo, nome);
    fd.append('keywords', palavra);
    fd.append('f', 'json');
    fd.append('token', token());
    var r = await fetch(s + '/' + camada + '/' + oid + '/addAttachment', { method: 'POST', body: fd });
    var j = await r.json();
    if (!j.addAttachmentResult || !j.addAttachmentResult.success) throw new Error('A foto não foi anexada: ' + ((j.error && j.error.message) || (j.addAttachmentResult && j.addAttachmentResult.error && j.addAttachmentResult.error.description) || 'erro'));
    return j.addAttachmentResult;
  }
  // Grava a ocorrência ligada à inspeção (mesmos campos do Survey123), anexa as fotos e marca a inspeção com "houve ocorrência".
  async function registrarOcorrencia(insp, atributos, fotos, evidencias) {
    var s = await urlServico();
    var attrs = Object.assign({}, atributos, { parentglobalid: insp.globalid, data_registro: Date.now() });
    var r = await aplicar(s + '/2', [{ attributes: attrs }]);
    var novo = r.addResults[0];
    var avisos = [];
    for (var f of fotos || []) {
      try { await anexar(2, novo.objectId, f.blob, f.nome, 'sst_foto_ocorrencia'); } catch (e) { avisos.push(e.message); }
    }
    for (var ev of evidencias || []) {
      try { await anexar(2, novo.objectId, ev.blob, ev.nome, 'sst_correcao_foto'); } catch (e) { avisos.push(e.message); }
    }
    if (insp.sst_houve_ocorrencia !== 'sim') {
      try { await aplicar(s + '/1', null, [{ attributes: { objectid: insp.objectid, sst_houve_ocorrencia: 'sim' } }]); insp.sst_houve_ocorrencia = 'sim'; } catch (e) { avisos.push('Inspeção não marcada como "houve ocorrência": ' + e.message); }
    }
    return { objectId: novo.objectId, globalId: novo.globalId, avisos: avisos };
  }

  // ---------- sugestões da IA e decisões (tabela opcional) ----------
  async function sugestoes(gidsInspecoes) {
    if (!CFG.tabelaSugestoes || !gidsInspecoes.length) return null;
    var lista = [];
    for (var i = 0; i < gidsInspecoes.length; i += 100) {
      var q = await pedir(CFG.tabelaSugestoes + '/query', { where: 'inspecao_gid IN (' + gidsInspecoes.slice(i, i + 100).map(aspas).join(',') + ')', outFields: '*', orderByFields: 'objectid' });
      lista = lista.concat(q.features.map(function (f) { return f.attributes; }));
    }
    return lista;
  }
  async function decidir(sug, status, extra) {
    if (!CFG.tabelaSugestoes) return;
    var s = sessao();
    var attrs = Object.assign({ objectid: sug.objectid, status: status, decidido_por: s && s.usuario, decidido_em: Date.now() }, extra || {});
    await aplicar(CFG.tabelaSugestoes, null, [{ attributes: attrs }]);
    Object.assign(sug, attrs);
  }
  // Registro do técnico na tabela (foto sem desvio, ou ocorrência criada sem sugestão da IA)
  async function registrarDecisaoTecnico(insp, anexo, status, extra) {
    if (!CFG.tabelaSugestoes) return null;
    var s = sessao();
    var attrs = Object.assign({ inspecao_gid: insp.globalid, anexo_id: anexo.id, anexo_nome: anexo.name, origem: 'tecnico', status: status, decidido_por: s && s.usuario, decidido_em: Date.now(), criado_em: Date.now() }, extra || {});
    var r = await aplicar(CFG.tabelaSugestoes, [{ attributes: attrs }]);
    attrs.objectid = r.addResults[0].objectId;
    return attrs;
  }

  global.OlhosDados = {
    CFG: CFG, sessao: sessao, sair: sair, entrar: entrar, tratarRetorno: tratarRetorno, concluirRetornoNaAba: concluirRetornoNaAba,
    carregarFormulario: carregarFormulario, contrato: contrato, inspecoes: inspecoes, foto: foto,
    registrarOcorrencia: registrarOcorrencia, sugestoes: sugestoes, decidir: decidir, registrarDecisaoTecnico: registrarDecisaoTecnico,
    // expostos para teste
    _lerZip: lerZip, _lerCsv: lerCsv, _listasDoXform: listasDoXform
  };
})(window);
