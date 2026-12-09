/* Olhos do Falcão: interface. O técnico revisa as fotos das inspeções, decide as sugestões da IA
   (aprovar / ajustar / descartar) e registra a ocorrência com o mesmo conteúdo do formulário Survey123. */
(function () {
  'use strict';
  var D = window.OlhosDados;
  if (/[?&](code|error)=/.test(location.search) && window.opener) return; // janela de retorno do login

  // aberta como aba dentro do painel do Falcão (iframe): o painel e o login são do app
  if (window.self !== window.top || /[?&]embutido=1/.test(location.search)) document.documentElement.classList.add('ol-embutido');
  var $ = function (id) { return document.getElementById(id); };
  var estado = { form: null, contrato: null, inspecoes: [], ocorrencias: [], sugestoes: null, insp: null, fotoIdx: 0, busca: '', filtro: 'todas' };
  var miniaturas = {}; // cache de object URLs: "camada/oid/anexo" -> url

  // ---------- utilitários ----------
  function el(tag, attrs, filhos) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'texto') e.textContent = v;
      else if (k === 'classe') e.className = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    (filhos || []).forEach(function (f) { if (f != null) e.appendChild(typeof f === 'string' ? document.createTextNode(f) : f); });
    return e;
  }
  function limpar(no) { while (no.firstChild) no.removeChild(no.firstChild); return no; }
  function dataHora(v) { return v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'; }
  function dataCurta(v) { return v ? new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—'; }
  function paraInput(v) { if (!v) return ''; var d = new Date(v); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
  function deInput(s) { return s ? new Date(s).getTime() : null; }
  function rotulo(campo, valor) {
    var l = (estado.form && estado.form.listas[campo]) || [];
    var it = l.find(function (x) { return x.v === valor; });
    return it ? it.t : (valor ? String(valor).replace(/_/g, ' ') : '—');
  }
  function rotuloTipo(cod) { var d = (estado.form && estado.form.desvios || []).find(function (x) { return x.name === cod; }); return d ? d.label : (cod || '—'); }
  function aviso(txt, erro) {
    var a = $('ol-aviso'); a.textContent = txt; a.className = 'ol-aviso' + (erro ? ' ol-erro' : ''); a.hidden = false;
    clearTimeout(aviso.t); aviso.t = setTimeout(function () { a.hidden = true; }, erro ? 9000 : 4500);
  }
  function tratarErro(e) {
    console.error(e);
    if (e && e.sessao) { D.sair(); mostrarEntrada('Sua sessão expirou. Entre de novo para continuar.'); return; }
    aviso((e && e.message) || 'Algo deu errado.', true);
  }

  // ---------- fotos ----------
  function chaveFoto(camada, oid, anexo) { return camada + '/' + oid + '/' + anexo.id; }
  function urlFoto(camada, oid, anexo) {
    var k = chaveFoto(camada, oid, anexo);
    if (miniaturas[k]) return Promise.resolve(miniaturas[k]);
    return D.foto(camada, oid, anexo.id).then(function (b) { miniaturas[k] = URL.createObjectURL(b); return miniaturas[k]; });
  }
  var observador = 'IntersectionObserver' in window ? new IntersectionObserver(function (entradas) {
    entradas.forEach(function (en) {
      if (!en.isIntersecting) return;
      observador.unobserve(en.target);
      carregarImg(en.target);
    });
  }, { rootMargin: '200px' }) : null;
  function carregarImg(img) {
    var d = img.dataset;
    urlFoto(Number(d.camada), Number(d.oid), { id: Number(d.anexo) }).then(function (u) { img.src = u; img.classList.add('ol-ok'); }).catch(function () { img.alt = 'Foto indisponível'; img.classList.add('ol-falha'); });
  }
  // poucas fotos: carrega todas já; muitas: só as que aparecem na tela
  function imgPreguicosa(camada, oid, anexo, alt, muitas) {
    var img = el('img', { alt: alt || '', 'data-camada': camada, 'data-oid': oid, 'data-anexo': anexo.id });
    if (muitas && observador) observador.observe(img); else carregarImg(img);
    return img;
  }

  // Foto da inspeção que já virou ocorrência: a cópia anexada à ocorrência tem o mesmo nome e tamanho.
  function ocorrenciasDaFoto(insp, foto) {
    return estado.ocorrencias.filter(function (o) {
      return o.parentglobalid && o.parentglobalid.toLowerCase() === insp.globalid.toLowerCase() &&
        (o._fotos || []).some(function (f) { return f.name === foto.name && f.size === foto.size; });
    });
  }
  function ocorrenciasDaInspecao(insp) { return estado.ocorrencias.filter(function (o) { return String(o.parentglobalid).toLowerCase() === insp.globalid.toLowerCase(); }); }
  function sugestoesDaFoto(insp, foto) {
    return (estado.sugestoes || []).filter(function (s) { return String(s.inspecao_gid).toLowerCase() === insp.globalid.toLowerCase() && Number(s.anexo_id) === foto.id; });
  }
  // Situação da foto: registrada (virou ocorrência), sem_desvio (técnico confirmou), sugerida (IA aguardando decisão), revisar
  function situacaoFoto(insp, foto) {
    if (ocorrenciasDaFoto(insp, foto).length) return 'registrada';
    var s = sugestoesDaFoto(insp, foto);
    if (s.some(function (x) { return x.status === 'pendente'; })) return 'sugerida';
    if (s.some(function (x) { return x.status === 'sem_desvio' || x.status === 'aprovada' || x.status === 'ajustada'; })) return 'revisada';
    if (s.length && s.every(function (x) { return x.status === 'descartada'; })) return 'revisada';
    return 'revisar';
  }
  var SITUACAO = {
    registrada: { t: 'Ocorrência registrada', c: 'ol-st-ok' },
    revisada: { t: 'Revisada', c: 'ol-st-neutro' },
    sugerida: { t: 'Sugestão da IA', c: 'ol-st-ia' },
    revisar: { t: 'A revisar', c: 'ol-st-aberto' }
  };

  // ---------- telas ----------
  function mostrarEntrada(msg, erro) {
    $('ol-app').hidden = true; $('ol-entrada').hidden = false;
    var m = $('ol-entrada').querySelector('.ol-msg');
    m.textContent = msg || 'Revisão das fotos das inspeções de campo.';
    m.classList.toggle('ol-erro', !!erro);
    $('ol-entrar').disabled = false;
  }
  async function iniciar() {
    $('ol-entrada').hidden = true; $('ol-app').hidden = false;
    var s = D.sessao();
    $('ol-usuario').textContent = s ? s.usuario : '';
    limpar($('ol-detalhe')).appendChild(el('div', { classe: 'ol-carregando', texto: 'Carregando inspeções e fotos…' }));
    try {
      if (!estado.form) estado.form = await D.carregarFormulario();
      if (!estado.contrato) estado.contrato = await D.contrato();
      $('ol-sub').textContent = (estado.contrato.projeto || ('PC ' + D.CFG.idPc)) + ' · Revisão das fotos das inspeções';
      await recarregar();
    } catch (e) { tratarErro(e); }
  }
  async function recarregar() {
    var r = await D.inspecoes(estado.contrato.globalid);
    estado.inspecoes = r.inspecoes; estado.ocorrencias = r.ocorrencias;
    estado.sugestoes = await D.sugestoes(r.inspecoes.map(function (i) { return i.globalid; }));
    if (estado.insp) estado.insp = estado.inspecoes.find(function (i) { return i.objectid === estado.insp.objectid; }) || null;
    if (!estado.insp) estado.insp = estado.inspecoes[0] || null;
    desenharTudo();
  }
  function desenharTudo() { desenharKpis(); desenharLista(); desenharDetalhe(); }

  function desenharKpis() {
    var fotos = 0, registradas = 0, revisar = 0, pend = 0;
    estado.inspecoes.forEach(function (i) {
      i._fotos.forEach(function (f) {
        fotos++;
        var s = situacaoFoto(i, f);
        if (s === 'registrada') registradas++;
        if (s === 'revisar' || s === 'sugerida') revisar++;
      });
    });
    (estado.sugestoes || []).forEach(function (s) { if (s.status === 'pendente' && s.origem !== 'tecnico') pend++; });
    var k = limpar($('ol-kpis'));
    [['Inspeções', estado.inspecoes.length], ['Fotos', fotos], ['A revisar', revisar], ['Com ocorrência', registradas],
      ['Ocorrências registradas', estado.ocorrencias.length]].concat(estado.sugestoes ? [['Sugestões da IA pendentes', pend]] : [])
      .forEach(function (x) { k.appendChild(el('div', { classe: 'ol-kpi' }, [el('span', { texto: x[0] }), el('strong', { texto: String(x[1]) })])); });
    var f = $('ol-faixa-ia');
    f.hidden = !!estado.sugestoes;
    if (!estado.sugestoes) f.textContent = 'A análise automática por IA ainda não está ativa. Revise as fotos e registre as ocorrências que identificar; as sugestões aparecerão aqui quando a IA for ligada.';
  }

  function inspecaoVisivel(i) {
    var b = estado.busca;
    if (b) {
      var alvo = [i.sst_codigo_obra, i.sst_atividade_executada, rotulo('sst_inspecao_tecnico', i.sst_inspecao_tecnico), rotulo('sst_inspecao_frente', i.sst_inspecao_frente)].join(' ').toLowerCase();
      if (alvo.indexOf(b) < 0) return false;
    }
    if (estado.filtro === 'abertas') return i._fotos.some(function (f) { var s = situacaoFoto(i, f); return s === 'revisar' || s === 'sugerida'; });
    if (estado.filtro === 'ocorrencia') return ocorrenciasDaInspecao(i).length > 0;
    return true;
  }
  function desenharLista() {
    var box = limpar($('ol-inspecoes'));
    var vis = estado.inspecoes.filter(inspecaoVisivel);
    if (!vis.length) { box.appendChild(el('p', { classe: 'ol-vazio', texto: estado.inspecoes.length ? 'Nenhuma inspeção com esse filtro.' : 'Ainda não há inspeções registradas.' })); return; }
    vis.forEach(function (i) {
      var abertas = i._fotos.filter(function (f) { var s = situacaoFoto(i, f); return s === 'revisar' || s === 'sugerida'; }).length;
      var oc = ocorrenciasDaInspecao(i).length;
      box.appendChild(el('button', {
        type: 'button', role: 'listitem', classe: 'ol-item' + (estado.insp && estado.insp.objectid === i.objectid ? ' ol-ativo' : ''),
        onclick: function () { estado.insp = i; desenharLista(); desenharDetalhe(); }
      }, [
        el('span', { classe: 'ol-item-data', texto: dataHora(i.sst_inspecao_em) }),
        el('strong', { texto: 'Obra ' + (i.sst_codigo_obra || '—') }),
        el('span', { classe: 'ol-item-ativ', texto: (i.sst_atividade_executada || '').trim() || 'Sem descrição da atividade' }),
        el('span', { classe: 'ol-item-pe' }, [
          el('span', { texto: i._fotos.length + (i._fotos.length === 1 ? ' foto' : ' fotos') }),
          abertas ? el('span', { classe: 'ol-tag ol-st-aberto', texto: abertas + ' a revisar' }) : el('span', { classe: 'ol-tag ol-st-neutro', texto: 'Revisada' }),
          oc ? el('span', { classe: 'ol-tag ol-st-ok', texto: oc + (oc === 1 ? ' ocorrência' : ' ocorrências') }) : null
        ])
      ]));
    });
  }

  function desenharDetalhe() {
    var box = limpar($('ol-detalhe')), i = estado.insp;
    if (!i) { box.appendChild(el('p', { classe: 'ol-vazio', texto: 'Selecione uma inspeção.' })); return; }
    var info = [
      ['Data da inspeção', dataHora(i.sst_inspecao_em)], ['Obra', i.sst_codigo_obra], ['Frente', rotulo('sst_inspecao_frente', i.sst_inspecao_frente)],
      ['Encarregado', rotulo('sst_inspecao_lider', i.sst_inspecao_lider)], ['Engenheiro / Gestor', rotulo('sst_inspecao_gestor', i.sst_inspecao_gestor)],
      ['Técnico SST', rotulo('sst_inspecao_tecnico', i.sst_inspecao_tecnico)], ['Houve paralisação?', rotulo('sst_houve_paralisacao', i.sst_houve_paralisacao)]
    ];
    box.appendChild(el('header', { classe: 'ol-det-topo' }, [
      el('div', {}, [el('p', { classe: 'ol-sobre', texto: 'INSPEÇÃO DE CAMPO' }), el('h2', { texto: (i.sst_atividade_executada || '').trim() || 'Inspeção sem descrição' })]),
      el('dl', { classe: 'ol-info' }, info.map(function (x) { return el('div', {}, [el('dt', { texto: x[0] }), el('dd', { texto: x[1] || '—' })]); }))
    ]));
    box.appendChild(el('h3', { classe: 'ol-sec', texto: 'Fotos da inspeção (' + i._fotos.length + ')' }));
    if (!i._fotos.length) box.appendChild(el('p', { classe: 'ol-vazio', texto: 'Esta inspeção não tem fotos.' }));
    var grade = el('div', { classe: 'ol-grade' });
    i._fotos.forEach(function (f, idx) {
      var st = SITUACAO[situacaoFoto(i, f)], nSug = sugestoesDaFoto(i, f).filter(function (s) { return s.status === 'pendente'; }).length;
      grade.appendChild(el('button', { type: 'button', classe: 'ol-foto', onclick: function () { abrirVisor(idx); }, 'aria-label': 'Abrir foto ' + (idx + 1) + ' — ' + st.t }, [
        imgPreguicosa(1, i.objectid, f, '', i._fotos.length > 24),
        el('span', { classe: 'ol-tag ' + st.c, texto: nSug ? nSug + (nSug === 1 ? ' sugestão da IA' : ' sugestões da IA') : st.t })
      ]));
    });
    box.appendChild(grade);
    var ocs = ocorrenciasDaInspecao(i);
    box.appendChild(el('h3', { classe: 'ol-sec', texto: 'Ocorrências desta inspeção (' + ocs.length + ')' }));
    box.appendChild(listaOcorrencias(ocs));
  }
  function listaOcorrencias(ocs) {
    if (!ocs.length) return el('p', { classe: 'ol-vazio', texto: 'Nenhuma ocorrência registrada.' });
    return el('ul', { classe: 'ol-ocs' }, ocs.map(function (o) {
      return el('li', {}, [
        el('span', { classe: 'ol-tag ol-tipo-' + (o.tipo_ocorrencia || 'x'), texto: rotulo('tipo_ocorrencia', o.tipo_ocorrencia) }),
        el('div', {}, [
          el('strong', { texto: o.sst_tipo ? rotuloTipo(o.sst_tipo) : rotulo('tipo_ocorrencia', o.tipo_ocorrencia) }),
          el('span', { texto: [o.sst_grupo ? rotulo('sst_grupo', o.sst_grupo) : null, 'Status: ' + rotulo('sst_status', o.sst_status), o.sst_prazo_dias != null ? 'Prazo: ' + o.sst_prazo_dias + ' dia(s)' : null, o.sst_correcao_responsavel ? 'Responsável: ' + rotulo('sst_correcao_responsavel', o.sst_correcao_responsavel) : null].filter(Boolean).join(' · ') }),
          o.obs_sst ? el('p', { texto: o.obs_sst }) : null
        ])
      ]);
    }));
  }

  // ---------- visor de foto ----------
  function abrirVisor(idx) { estado.fotoIdx = idx; $('ol-visor').hidden = false; document.body.classList.add('ol-travado'); desenharVisor(); $('ol-fechar').focus(); }
  function fecharVisor() { $('ol-visor').hidden = true; document.body.classList.remove('ol-travado'); desenharTudo(); }
  function moverFoto(d) { var n = estado.insp._fotos.length; if (!n) return; estado.fotoIdx = (estado.fotoIdx + d + n) % n; desenharVisor(); }
  function desenharVisor() {
    var i = estado.insp, f = i._fotos[estado.fotoIdx];
    var img = $('ol-img'); img.removeAttribute('src'); img.alt = 'Foto ' + (estado.fotoIdx + 1) + ' da inspeção da obra ' + (i.sst_codigo_obra || '');
    urlFoto(1, i.objectid, f).then(function (u) { if (i._fotos[estado.fotoIdx] === f) img.src = u; }).catch(tratarErro);
    $('ol-contador').textContent = (estado.fotoIdx + 1) + ' de ' + i._fotos.length;
    $('ol-ant').hidden = $('ol-prox').hidden = i._fotos.length < 2;
    var p = limpar($('ol-painel'));
    p.appendChild(el('p', { classe: 'ol-sobre', texto: 'OBRA ' + (i.sst_codigo_obra || '—') + ' · ' + dataHora(i.sst_inspecao_em) }));
    p.appendChild(el('h2', { texto: 'O que há nesta foto?' }));

    // sugestões da IA
    var sec = el('section', { classe: 'ol-bloco' }, [el('h3', { texto: 'Sugestões da IA' })]);
    var sugs = sugestoesDaFoto(i, f).filter(function (s) { return s.origem !== 'tecnico'; });
    if (!estado.sugestoes) sec.appendChild(el('p', { classe: 'ol-nota', texto: 'A análise automática ainda não está ativa. Registre abaixo o que você identificar.' }));
    else if (!sugs.length) sec.appendChild(el('p', { classe: 'ol-nota', texto: 'A IA ainda não analisou esta foto ou não encontrou desvios.' }));
    sugs.forEach(function (s) { sec.appendChild(cartaoSugestao(i, f, s)); });
    p.appendChild(sec);

    // ocorrências já registradas com esta foto
    var ocsFoto = ocorrenciasDaFoto(i, f);
    if (ocsFoto.length) p.appendChild(el('section', { classe: 'ol-bloco' }, [el('h3', { texto: 'Já registrado com esta foto' }), listaOcorrencias(ocsFoto)]));

    // ações do técnico
    var acoes = el('section', { classe: 'ol-bloco ol-acoes-foto' }, [
      el('h3', { texto: 'Sua avaliação' }),
      el('button', { type: 'button', classe: 'ol-bt ol-bt-pri', texto: '+ Registrar ocorrência nesta foto', onclick: function () { abrirFormulario({ insp: i, foto: f }); } })
    ]);
    if (estado.sugestoes) {
      var jaSem = sugestoesDaFoto(i, f).some(function (s) { return s.status === 'sem_desvio'; });
      acoes.appendChild(el('button', {
        type: 'button', classe: 'ol-bt ol-bt-sec', disabled: jaSem, texto: jaSem ? 'Marcada como sem desvio' : 'Nenhum desvio nesta foto',
        onclick: function (ev) {
          ev.target.disabled = true;
          D.registrarDecisaoTecnico(i, f, 'sem_desvio').then(function (r) { estado.sugestoes.push(r); aviso('Foto marcada como revisada, sem desvio.'); desenharVisor(); }).catch(function (e) { ev.target.disabled = false; tratarErro(e); });
        }
      }));
    }
    p.appendChild(acoes);
  }
  var RISCO = { baixo: 'Baixo', medio: 'Médio', alto: 'Alto', critico: 'Crítico' };
  function cartaoSugestao(i, f, s) {
    var decidida = s.status !== 'pendente';
    var c = el('article', { classe: 'ol-sug' + (decidida ? ' ol-sug-feita' : '') }, [
      el('div', { classe: 'ol-sug-topo' }, [
        el('strong', { texto: rotuloTipo(s.tipo) }),
        s.confianca != null ? el('span', { classe: 'ol-conf', texto: Math.round(Number(s.confianca) * 100) + '% de confiança' }) : null
      ]),
      el('span', { classe: 'ol-sug-meta', texto: [rotulo('sst_grupo', s.grupo), s.risco ? 'Risco ' + (RISCO[s.risco] || s.risco) : null].filter(Boolean).join(' · ') }),
      s.descricao ? el('p', { texto: s.descricao }) : null
    ]);
    if (decidida) {
      c.appendChild(el('span', { classe: 'ol-tag ' + (s.status === 'descartada' ? 'ol-st-neutro' : 'ol-st-ok'), texto: ({ aprovada: 'Aprovada', ajustada: 'Ajustada pelo técnico', descartada: 'Descartada' }[s.status] || s.status) + (s.decidido_por ? ' por ' + s.decidido_por : '') }));
      if (s.motivo) c.appendChild(el('p', { classe: 'ol-nota', texto: 'Motivo: ' + s.motivo }));
      return c;
    }
    c.appendChild(el('div', { classe: 'ol-sug-bts' }, [
      el('button', { type: 'button', classe: 'ol-bt ol-bt-pri', texto: 'Aprovar', onclick: function () { abrirFormulario({ insp: i, foto: f, sugestao: s, modo: 'aprovada' }); } }),
      el('button', { type: 'button', classe: 'ol-bt ol-bt-sec', texto: 'Ajustar', onclick: function () { abrirFormulario({ insp: i, foto: f, sugestao: s, modo: 'ajustada' }); } }),
      el('button', { type: 'button', classe: 'ol-bt ol-bt-perigo', texto: 'Descartar', onclick: function () { descartar(s); } })
    ]));
    return c;
  }
  function descartar(s) {
    var d = $('ol-form'); limpar(d);
    var motivo = el('textarea', { id: 'ol-motivo', rows: 3, maxlength: 500, placeholder: 'Ex.: o trabalhador está fora da área de risco; o EPI aparece em outra foto.' });
    var f = el('form', { method: 'dialog', classe: 'ol-form-in', onsubmit: function (ev) {
      ev.preventDefault();
      var bt = f.querySelector('[type=submit]'); bt.disabled = true;
      D.decidir(s, 'descartada', { motivo: motivo.value.trim() || null }).then(function () { d.close(); aviso('Sugestão descartada.'); desenharVisor(); }).catch(function (e) { bt.disabled = false; tratarErro(e); });
    } }, [
      el('h2', { id: 'ol-form-t', texto: 'Descartar sugestão' }),
      el('p', { classe: 'ol-nota', texto: rotuloTipo(s.tipo) }),
      el('label', { for: 'ol-motivo', texto: 'Por que a sugestão não procede? (opcional, ajuda a melhorar a IA)' }), motivo,
      el('div', { classe: 'ol-form-pe' }, [
        el('button', { type: 'button', classe: 'ol-bt ol-bt-sec', texto: 'Cancelar', onclick: function () { d.close(); } }),
        el('button', { type: 'submit', classe: 'ol-bt ol-bt-perigo', texto: 'Descartar' })
      ])
    ]);
    d.appendChild(f); d.showModal(); motivo.focus();
  }

  // ---------- formulário de ocorrência (mesmos campos e regras do Survey123) ----------
  function opcoes(campo, valor, vazio) {
    var l = (estado.form.listas[campo] || []);
    return [el('option', { value: '', texto: vazio || 'Selecione…' })].concat(l.map(function (x) { return el('option', { value: x.v, texto: x.t, selected: x.v === valor }); }));
  }
  function campo(id, rotuloTxt, controle, dica) {
    return el('div', { classe: 'ol-campo', 'data-campo': id }, [el('label', { for: 'f-' + id, texto: rotuloTxt }), controle, dica ? el('small', { texto: dica }) : null]);
  }
  function prazosRapidos(alvo) {
    var linhas = (estado.form.prazos || []).filter(function (p) { return p.risco; });
    if (!linhas.length) return null;
    return el('div', { classe: 'ol-prazos' }, linhas.map(function (p) {
      var h = Number(p.proposta_horas), dias = isFinite(h) && h > 0 ? Math.round(h / 24) : 0;
      return el('button', { type: 'button', classe: 'ol-chip', texto: (RISCO[p.risco] || p.risco) + ': ' + (dias ? dias + (dias === 1 ? ' dia' : ' dias') : 'imediato'), onclick: function () { alvo.value = dias; alvo.dispatchEvent(new Event('input')); } });
    }));
  }

  function abrirFormulario(ctx) {
    var i = ctx.insp, s = ctx.sugestao, d = $('ol-form'); limpar(d);
    var v = {
      data_ocorreica: i.sst_inspecao_em || Date.now(), tipo_ocorrencia: 'desvio', sst_grupo: s ? s.grupo : '', sst_tipo: s ? s.tipo : '',
      obs_sst: s && s.descricao ? s.descricao : '', sst_prazo_dias: s && s.prazo_dias != null ? s.prazo_dias : '', sst_status: 'pendente'
    };
    var E = {}; // controles
    function entrada(id, tipo, attrs) { E[id] = el(tipo === 'textarea' ? 'textarea' : 'input', Object.assign({ id: 'f-' + id, name: id }, tipo === 'textarea' ? { rows: 3 } : { type: tipo }, attrs || {})); return E[id]; }
    function selecao(id, listaCampo, valor) { E[id] = el('select', { id: 'f-' + id, name: id }, opcoes(listaCampo || id, valor)); return E[id]; }

    var agora = paraInput(Date.now());
    var tipoSel = selecao('tipo_ocorrencia', null, v.tipo_ocorrencia);
    var grupoSel = selecao('sst_grupo', null, v.sst_grupo);
    E.sst_tipo = el('select', { id: 'f-sst_tipo', name: 'sst_tipo' });
    function preencherTipos() {
      var g = grupoSel.value, atual = E.sst_tipo.value || v.sst_tipo;
      limpar(E.sst_tipo).appendChild(el('option', { value: '', texto: g ? 'Selecione…' : 'Escolha o grupo primeiro' }));
      estado.form.desvios.filter(function (x) { return x.grupo_codigo === g; }).forEach(function (x) { E.sst_tipo.appendChild(el('option', { value: x.name, texto: x.label, selected: x.name === atual })); });
    }
    var prazo = entrada('sst_prazo_dias', 'number', { min: 0, step: 1, inputmode: 'numeric', value: v.sst_prazo_dias });
    var fotoAtual = el('input', { type: 'checkbox', id: 'f-foto-atual', checked: true });
    E.fotos_extra = el('input', { type: 'file', id: 'f-fotos_extra', accept: 'image/*', multiple: true });
    E.evidencia = el('input', { type: 'file', id: 'f-evidencia', accept: 'image/*', multiple: true });
    var miniatura = el('img', { classe: 'ol-form-mini', alt: 'Foto da inspeção selecionada' });
    urlFoto(1, i.objectid, ctx.foto).then(function (u) { miniatura.src = u; }).catch(function () {});

    var grupos = {
      desvio: el('div', { classe: 'ol-grupo' }, [
        campo('sst_grupo', 'Grupo *', grupoSel),
        campo('sst_tipo', 'Tipo de desvio *', E.sst_tipo, 'Selecione a condição ou fator associado. Descreva o evento efetivamente ocorrido na observação.'),
        campo('obs_sst', 'Observação *', entrada('obs_sst', 'textarea', { maxlength: 255, value: null }), 'Descreva a condição encontrada ou o evento ocorrido.'),
        campo('sst_prazo_dias', 'Prazo (dias) *', el('div', {}, [prazo, prazosRapidos(prazo)]), 'Dias corridos. Os atalhos seguem a tabela de prazos por risco do formulário.')
      ]),
      concluido: el('fieldset', { classe: 'ol-grupo' }, [
        el('legend', { texto: 'Tratativa imediata' }),
        campo('sst_correcao_em', 'Data e hora da correção', entrada('sst_correcao_em', 'datetime-local', { max: agora })),
        campo('sst_correcao_descricao', 'Correção realizada', entrada('sst_correcao_descricao', 'textarea', { maxlength: 2000 })),
        campo('evidencia', 'Evidência fotográfica', E.evidencia)
      ]),
      acidente: el('fieldset', { classe: 'ol-grupo' }, [
        el('legend', { texto: 'Investigação de acidente' }),
        campo('status_acidente', 'Afastamento decorrente do acidente *', selecao('status_acidente')),
        campo('sst_tipo_exposicao', 'Tipo de exposição *', selecao('sst_tipo_exposicao')),
        campo('sst_exposicao_descricao', 'Descrição da exposição observada *', entrada('sst_exposicao_descricao', 'textarea', { maxlength: 500 })),
        campo('dias_afastado', 'Dias afastado *', entrada('dias_afastado', 'number', { min: 0, step: 1 })),
        campo('valor_homem_hora', 'Valor homem/hora *', entrada('valor_homem_hora', 'number', { min: 0, step: '0.01' })),
        campo('custo_afastamento', 'Custos do afastamento', entrada('custo_afastamento', 'number', { readonly: true, tabindex: -1 }), 'Calculado: dias afastado × valor homem/hora.'),
        campo('cid', 'CID *', entrada('cid', 'text', { maxlength: 255 }), 'Quando disponível e pertinente à apuração.'),
        campo('n_cat', 'Nº da CAT *', entrada('n_cat', 'text', { maxlength: 255 }), 'Preencha quando emitida.'),
        campo('situacao_ocorrencia', 'Situação da ocorrência *', selecao('situacao_ocorrencia'))
      ])
    };
    E.obs_sst.value = v.obs_sst;

    var origem = s ? el('p', { classe: 'ol-origem' }, [el('strong', { texto: ctx.modo === 'aprovada' ? 'Sugestão da IA aprovada. ' : 'Ajustando a sugestão da IA. ' }), 'Confira e complete os campos antes de salvar.']) : null;
    var erroBox = el('p', { classe: 'ol-form-erro', role: 'alert', hidden: true });
    var form = el('form', { classe: 'ol-form-in', novalidate: true }, [
      el('header', { classe: 'ol-form-topo' }, [
        el('div', {}, [el('p', { classe: 'ol-sobre', texto: 'OBRA ' + (i.sst_codigo_obra || '—') + ' · INSPEÇÃO DE ' + dataCurta(i.sst_inspecao_em) }), el('h2', { id: 'ol-form-t', texto: 'Registro de ocorrência' })]),
        el('button', { type: 'button', classe: 'ol-fechar-form', 'aria-label': 'Fechar', texto: '×', onclick: function () { d.close(); } })
      ]),
      origem,
      el('div', { classe: 'ol-form-foto' }, [miniatura, el('label', { classe: 'ol-check', for: 'f-foto-atual' }, [fotoAtual, ' Anexar esta foto da inspeção como foto da ocorrência'])]),
      campo('fotos_extra', 'Outras fotos da ocorrência', E.fotos_extra, 'Pelo menos uma foto é obrigatória (esta ou outra).'),
      campo('data_ocorreica', 'Data e hora *', entrada('data_ocorreica', 'datetime-local', { max: agora, value: paraInput(v.data_ocorreica) })),
      campo('tipo_ocorrencia', 'Tipo de ocorrência *', tipoSel),
      grupos.desvio,
      campo('sst_status', 'Status *', selecao('sst_status', null, v.sst_status)),
      campo('sst_correcao_responsavel', 'Responsável pela tratativa *', selecao('sst_correcao_responsavel'), 'Quem irá realizar a tratativa da ocorrência apontada.'),
      grupos.concluido,
      grupos.acidente,
      erroBox,
      el('div', { classe: 'ol-form-pe' }, [
        el('button', { type: 'button', classe: 'ol-bt ol-bt-sec', texto: 'Cancelar', onclick: function () { d.close(); } }),
        el('button', { type: 'submit', classe: 'ol-bt ol-bt-pri', texto: 'Salvar ocorrência' })
      ])
    ]);

    function visivel(id, sim) { var c = form.querySelector('[data-campo="' + id + '"]'); if (c) c.hidden = !sim; }
    function regras() {
      var t = tipoSel.value, desvio = t === 'desvio' || t === 'incidente', acid = t === 'acidente' || t === 'fatalidade';
      grupos.desvio.hidden = !desvio;
      grupos.concluido.hidden = E.sst_status.value !== 'concluido';
      grupos.acidente.hidden = !acid;
      visivel('status_acidente', t === 'acidente');
      var afast = t === 'acidente' && E.status_acidente.value === 'afastamento';
      ['dias_afastado', 'valor_homem_hora', 'custo_afastamento'].forEach(function (k) { visivel(k, afast); });
      var dias = parseFloat(E.dias_afastado.value), val = parseFloat(E.valor_homem_hora.value);
      E.custo_afastamento.value = afast && isFinite(dias) && isFinite(val) ? (dias * val).toFixed(2) : '';
    }
    grupoSel.addEventListener('change', function () { E.sst_tipo.value = ''; preencherTipos(); });
    form.addEventListener('change', regras); form.addEventListener('input', regras);
    preencherTipos(); regras();

    function validar() {
      var t = tipoSel.value, desvio = t === 'desvio' || t === 'incidente', acid = t === 'acidente' || t === 'fatalidade';
      var afast = t === 'acidente' && E.status_acidente.value === 'afastamento';
      var obrig = ['data_ocorreica', 'tipo_ocorrencia', 'sst_status', 'sst_correcao_responsavel'];
      if (desvio) obrig = obrig.concat(['sst_grupo', 'sst_tipo', 'obs_sst', 'sst_prazo_dias']);
      if (acid) obrig = obrig.concat(['sst_tipo_exposicao', 'sst_exposicao_descricao', 'cid', 'n_cat', 'situacao_ocorrencia']);
      if (t === 'acidente') obrig.push('status_acidente');
      if (afast) obrig = obrig.concat(['dias_afastado', 'valor_homem_hora']);
      form.querySelectorAll('.ol-invalido').forEach(function (x) { x.classList.remove('ol-invalido'); });
      var faltando = obrig.filter(function (k) { return !String(E[k].value || '').trim(); });
      var msgs = [];
      if (faltando.length) msgs.push('Preencha os campos obrigatórios.');
      var dOc = deInput(E.data_ocorreica.value);
      if (dOc && dOc > Date.now()) { faltando.push('data_ocorreica'); msgs.push('A data e hora não pode estar no futuro.'); }
      var dCor = deInput(E.sst_correcao_em.value);
      if (E.sst_status.value === 'concluido' && dCor && dCor > Date.now()) { faltando.push('sst_correcao_em'); msgs.push('A data da correção não pode estar no futuro.'); }
      if (desvio && Number(E.sst_prazo_dias.value) < 0) { faltando.push('sst_prazo_dias'); msgs.push('O prazo não pode ser negativo.'); }
      if (!fotoAtual.checked && !E.fotos_extra.files.length) { faltando.push('fotos_extra'); msgs.push('Anexe pelo menos uma foto da ocorrência.'); }
      faltando.forEach(function (k) { var c = form.querySelector('[data-campo="' + k + '"]'); if (c) c.classList.add('ol-invalido'); });
      return msgs;
    }
    function atributos() {
      var t = tipoSel.value, desvio = t === 'desvio' || t === 'incidente', acid = t === 'acidente' || t === 'fatalidade';
      var afast = t === 'acidente' && E.status_acidente.value === 'afastamento', concl = E.sst_status.value === 'concluido';
      var txt = function (k) { var x = String(E[k].value || '').trim(); return x || null; };
      var num = function (k) { var x = parseFloat(E[k].value); return isFinite(x) ? x : null; };
      return {
        data_ocorreica: deInput(E.data_ocorreica.value), tipo_ocorrencia: t,
        sst_grupo: desvio ? txt('sst_grupo') : null, sst_tipo: desvio ? txt('sst_tipo') : null, obs_sst: desvio ? txt('obs_sst') : null,
        sst_prazo_dias: desvio ? Math.round(num('sst_prazo_dias')) : null,
        sst_status: txt('sst_status'), sst_correcao_responsavel: txt('sst_correcao_responsavel'),
        sst_correcao_em: concl ? deInput(E.sst_correcao_em.value) : null, sst_correcao_descricao: concl ? txt('sst_correcao_descricao') : null,
        status_acidente: t === 'acidente' ? txt('status_acidente') : null,
        sst_tipo_exposicao: acid ? txt('sst_tipo_exposicao') : null, sst_exposicao_descricao: acid ? txt('sst_exposicao_descricao') : null,
        dias_afastado: afast ? Math.round(num('dias_afastado')) : null, valor_homem_hora: afast ? num('valor_homem_hora') : null,
        custo_afastamento: afast ? num('custo_afastamento') : null,
        cid: acid ? txt('cid') : null, n_cat: acid ? txt('n_cat') : null, situacao_ocorrencia: acid ? txt('situacao_ocorrencia') : null
      };
    }

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var msgs = validar();
      if (msgs.length) { erroBox.textContent = msgs.join(' '); erroBox.hidden = false; var p = form.querySelector('.ol-invalido'); if (p) p.scrollIntoView({ block: 'center' }); return; }
      erroBox.hidden = true;
      var bt = form.querySelector('[type=submit]'); bt.disabled = true; bt.textContent = 'Salvando…';
      try {
        var attrs = atributos();
        var fotos = [];
        if (fotoAtual.checked) fotos.push({ blob: await D.foto(1, i.objectid, ctx.foto.id), nome: ctx.foto.name });
        Array.prototype.forEach.call(E.fotos_extra.files, function (f) { fotos.push({ blob: f, nome: f.name }); });
        var evid = attrs.sst_status === 'concluido' ? Array.prototype.map.call(E.evidencia.files, function (f) { return { blob: f, nome: f.name }; }) : [];
        var r = await D.registrarOcorrencia(i, attrs, fotos, evid);
        var avisos = r.avisos.slice();
        try {
          if (s) {
            var ajuste = ctx.modo === 'ajustada' || attrs.sst_grupo !== s.grupo || attrs.sst_tipo !== s.tipo;
            await D.decidir(s, ajuste ? 'ajustada' : 'aprovada', { ocorrencia_gid: r.globalId, grupo_final: attrs.sst_grupo, tipo_final: attrs.sst_tipo });
          } else if (estado.sugestoes) {
            var reg = await D.registrarDecisaoTecnico(i, ctx.foto, 'aprovada', { ocorrencia_gid: r.globalId, grupo: attrs.sst_grupo, tipo: attrs.sst_tipo, grupo_final: attrs.sst_grupo, tipo_final: attrs.sst_tipo, descricao: attrs.obs_sst });
            if (reg) estado.sugestoes.push(reg);
          }
        } catch (e2) { avisos.push('Decisão da IA não registrada: ' + e2.message); }
        d.close();
        await recarregar();
        if (!$('ol-visor').hidden) desenharVisor();
        if (avisos.length) aviso('Ocorrência salva, com avisos: ' + avisos.join(' | '), true);
        else aviso('Ocorrência registrada e vinculada à inspeção.');
      } catch (e) {
        bt.disabled = false; bt.textContent = 'Salvar ocorrência';
        if (e && e.sessao) { d.close(); }
        tratarErro(e);
      }
    });

    d.appendChild(form);
    d.showModal();
    (s ? E.sst_correcao_responsavel : tipoSel).focus();
  }

  // ---------- eventos ----------
  $('ol-entrar').addEventListener('click', function () {
    var b = this; b.disabled = true;
    $('ol-entrada').querySelector('.ol-msg').textContent = 'Conclua o login na janela do ArcGIS…';
    D.entrar().then(iniciar).catch(function (e) { mostrarEntrada(e.message || 'O login não foi concluído.', true); });
  });
  $('ol-sair').addEventListener('click', function () { D.sair(); estado.form = estado.contrato = null; mostrarEntrada('Você saiu.'); });
  $('ol-atualizar').addEventListener('click', function () { var b = this; b.disabled = true; recarregar().catch(tratarErro).then(function () { b.disabled = false; aviso('Dados atualizados.'); }); });
  $('ol-busca').addEventListener('input', function () { estado.busca = this.value.trim().toLowerCase(); desenharLista(); });
  $('ol-filtro').addEventListener('change', function () { estado.filtro = this.value; desenharLista(); });
  $('ol-fechar').addEventListener('click', fecharVisor);
  $('ol-ant').addEventListener('click', function () { moverFoto(-1); });
  $('ol-prox').addEventListener('click', function () { moverFoto(1); });
  document.addEventListener('keydown', function (ev) {
    if ($('ol-visor').hidden || $('ol-form').open) return;
    if (ev.key === 'Escape') fecharVisor();
    else if (ev.key === 'ArrowLeft') moverFoto(-1);
    else if (ev.key === 'ArrowRight') moverFoto(1);
  });

  // ---------- início ----------
  D.concluirRetornoNaAba().then(function (s) {
    if (s || D.sessao()) iniciar(); else mostrarEntrada();
  }).catch(function (e) { mostrarEntrada(e.message, true); });
})();
