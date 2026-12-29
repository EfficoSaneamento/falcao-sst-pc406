const Equipe406=(()=>{
  const endpoint=true
  const ponto=(m,a)=>JSON.stringify([m,a.epi,...[a.x,a.y,a.r,a.b].map(v=>Math.round(v*640))])
  function rascunho(key,edit,comentario,hint,inicial){
    const nome='olhos406:rascunho:'+JSON.stringify(key)
    const padrao='Rascunho automático neste navegador.'
    function aviso(texto){hint.textContent=texto}
    function salvar(){
      try{
        if(!comentario.value&&edit.value===inicial){localStorage.removeItem(nome);aviso(padrao);return}
        localStorage.setItem(nome,JSON.stringify({texto:edit.value,comentario:comentario.value}))
        aviso('Rascunho salvo neste navegador.')
      }catch{aviso('Falha ao salvar rascunho. Copie o texto antes de sair.')}
    }
    edit.maxLength=comentario.maxLength=8000
    edit.oninput=comentario.oninput=salvar
    aviso(padrao)
    try{
      const d=JSON.parse(localStorage.getItem(nome))
      if(d){
        comentario.value=d.comentario;edit.value=d.texto
        if(edit.value!==inicial)edit.hidden=false
        aviso('Rascunho recuperado. Confirme sua decisão.')
      }
    }catch{aviso('Rascunhos indisponíveis. Copie o texto antes de sair.')}
    return ()=>{try{localStorage.removeItem(nome)}catch{}}
  }
  function abrir(sec,i,f,hash,tecnico,atual,add){
    const aviso=add(sec,'div','','ia-sync')
    sec.insertBefore(aviso,sec.querySelector('.ia-tabs'))
    const estado=add(aviso,'span',endpoint?'Consultando equipe…':'Somente neste navegador · servidor não configurado','')
    const cards=new Map()
    let fila=Promise.resolve()
    async function executar(){
      if(!endpoint||!atual())return
      const s=OlhosDados.sessao()
      if(!s||s.usuario!==tecnico)return
      const items=[...cards.values()].map(c=>c.local).filter(d=>d?.compartilhar)
      estado.textContent='Sincronizando…'
      try{
        const reviews=await ValidacoesArcGIS.sincronizar({gid:i.globalid.replace(/[{}]/g,'').toLowerCase(),id:Number(f.id),hash,items})
        if(!atual())return
        const mapa=new Map(reviews.map(d=>[ponto(d.modelo,d.ponto),d]))
        let conflito=0
        for(const [id,c] of cards){
          const d=mapa.get(id)
          if(!d){if(c.local?.compartilhar)throw Error();continue}
          if(c.local && (d.tecnico!==c.local.tecnico||d.data!==c.local.data||d.status!==c.local.status||d.texto!==c.local.texto||d.comentario!==c.local.comentario)){
            conflito++;c.alerta.textContent='Divergência. Sua decisão local foi preservada. A equipe registrou '+d.status+' por '+d.tecnico+' em '+new Date(d.data).toLocaleString('pt-BR')+'. '+d.texto+' '+d.comentario
          }else if(!c.local&&c.actions.querySelector('textarea')&&c.dirty()){
            conflito++;c.alerta.textContent='A equipe já decidiu este ponto. Rascunho preservado. '+d.tecnico+' · '+d.status+' · '+d.texto+' '+d.comentario
            c.actions.querySelectorAll('button').forEach(b=>b.disabled=true)
          }else if(!c.local)c.mostrar(d)
        }
        estado.textContent=conflito?conflito+' divergência(s) para revisão':'ArcGIS · Homologação · Sincronizado às '+new Date().toLocaleTimeString('pt-BR')
      }catch(e){estado.textContent=e.message==='Acesso'?'Sem acesso à tabela de homologação. Decisões ficam locais.':'Sem sincronização. Decisões locais preservadas. Tente novamente.'}
    }
    function sync(){fila=fila.then(executar,executar);return fila}
    if(endpoint){
      const b=add(aviso,'button','Sincronizar','ia-zoom')
      b.type='button';b.onclick=sync
    }
    return {ativo:!!endpoint,sync,registrar(m,a,card,actions,mostrar,local){
      const c={local,actions,mostrar,alerta:add(card,'div','','ia-conflito'),dirty:()=>false}
      cards.set(ponto(m,a),c)
      return c
    }}
  }
  return {abrir,rascunho,ponto}
})()
