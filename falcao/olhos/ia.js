const RevisaoLocal = (() => {
  const modelo = 'mancalazure/construction-ppe-safety@70cc801710f246765f70ada7248d9560ec749bb2'
  let rede, observer, fila = Promise.resolve()
  async function analisar(canvas) {
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmPaths = new URL('ia/',location.href).href
    if (!rede) rede = await ort.InferenceSession.create('ia/model.onnx',{executionProviders:['wasm']})
    const rgb = canvas.getContext('2d').getImageData(0,0,640,640).data
    const n = 640*640, a = new Float32Array(n*3)
    for(let i=0;i<n;i++) for(let j=0;j<3;j++) a[i+j*n]=rgb[4*i+j]/255
    const result = await rede.run({[rede.inputNames[0]]:new ort.Tensor('float32',a,[1,3,640,640])})
    return result[rede.outputNames[0]]
  }
  function detectar({dims,data},w,h,cabecas=false) {
    if(dims.join()!=='1,14,8400') throw Error('Formato incompatível')
    const items=[], kept=[]
    const norm=(v,l)=>Math.max(0,Math.min(1,(v-(640-l)/2)/l))
    for(let k=0;k<8400;k++){
      const v=j=>data[j*8400+k]
      let c=0
      for(let j=1;j<10;j++) if(v(j+4)>v(c+4)) c=j
      const epi=cabecas?({0:'com',2:'sem'}[c]):{2:'capacete',3:'máscara',4:'colete de segurança'}[c], score=v(c+4)
      if(!epi || !(score>=.45)) continue
      const x=norm(v(0)-v(2)/2,w), y=norm(v(1)-v(3)/2,h)
      const r=norm(v(0)+v(2)/2,w), b=norm(v(1)+v(3)/2,h)
      if(r>x && b>y) items.push({cap:c===0,epi,x,y,r,b,score,original:'Possível ausência de '+epi+'.'})
    }
    for(const a of items.sort((a,b)=>b.score-a.score)){
      if(!kept.some(b=>{
        const inter=Math.max(0,Math.min(a.r,b.r)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.b,b.b)-Math.max(a.y,b.y))
        return a.epi===b.epi && inter/((a.r-a.x)*(a.b-a.y)+(b.r-b.x)*(b.b-b.y)-inter)>.45
      })) kept.push(a)
    }
    return kept
  }
  let vision,labels
  const versao='clip-vit-base-patch32@6b7c5237-v1'
  function interpretar(scores,capacete){
    function ler(inicio,nomes){
      const ordem=nomes.map((nome,j)=>({nome,v:scores[inicio+j]})).sort((a,b)=>b.v-a.v)
      return ordem[0].v-ordem[1].v>=.015 ? ordem[0].nome : null
    }
    return [ler(0,['possível uso de concha','possível uso de plugue','orelha possivelmente descoberta',null]),
      capacete?ler(4,['possivelmente presa sob o queixo','possivelmente solta','sem tira aparente sob o queixo',null]):null]
  }
  async function detalhe(img,a){
    const W=img.naturalWidth,H=img.naturalHeight
    const lado=Math.max((a.r-a.x)*W*1.65,(a.b-a.y)*H*(a.cap?3:1.35))
    const cx=(a.x+a.r)*W/2,cy=(a.y+a.b)*H/2+(a.cap?.21:0)*lado
    const rect={x:Math.max(0,(cx-lado/2)/W),r:Math.min(1,(cx+lado/2)/W),y:Math.max(0,(cy-lado/2)/H),b:Math.min(1,(cy+lado/2)/H)}
    const cv=document.createElement('canvas')
    cv.width=cv.height=224
    const c=cv.getContext('2d',{willReadFrequently:true})
    c.fillStyle='#777';c.fillRect(0,0,224,224)
    c.drawImage(img,cx-lado/2,cy-lado/2,lado,lado,0,0,224,224)
    let sinais=[null,null], motivo='imagem inconclusiva'
    if(lado<112 || cy+lado/2>H || cx-lado/2<0 || cx+lado/2>W || cy-lado/2<0) motivo='recorte pequeno ou incompleto'
    else try{
      if(!labels)labels=await (await fetch('ia/labels.json')).json()
      if(!vision)vision=await ort.InferenceSession.create('ia/vision.onnx',{executionProviders:['wasm']})
      const px=c.getImageData(0,0,224,224).data,n=224*224,t=new Float32Array(n*3)
      for(let i=0;i<n;i++)for(let j=0;j<3;j++)t[j*n+i]=(px[i*4+j]/255-[.48145466,.4578275,.40821073][j])/[.26862954,.26130258,.27577711][j]
      const v=(await vision.run({pixel_values:new ort.Tensor('float32',t,[1,3,224,224])})).image_embeds.data
      sinais=interpretar(labels.map(l=>l.reduce((s,x,j)=>s+x*v[j],0)/(Math.hypot(...l)*Math.hypot(...v))),a.cap)
    }catch{motivo='modelo complementar indisponível'}
    return sinais.map((s,j)=>{
      const epi=j?'Jugular do capacete':'Protetor auricular'
      return {...rect,epi,recorte:j?null:cv,complementar:true,incerto:!s,original:epi+' — '+(s||'verificar manualmente ('+motivo+')')+'.'}
    }).slice(0,a.cap?2:1)
  }

  function banco(key,novo) {
    return new Promise((ok,erro)=>{
      const req=indexedDB.open('pc406-revisoes',1)
      req.onupgradeneeded=()=>req.result.createObjectStore('decisoes')
      req.onerror=()=>erro(req.error)
      req.onsuccess=()=>{
        const db=req.result,t=db.transaction('decisoes',novo?'readwrite':'readonly')
        const store=t.objectStore('decisoes'),q=novo?store.add(novo,key):store.get(key)
        t.oncomplete=()=>ok(q.result)
        t.onabort=()=>erro(t.error)
        db.close()
      }
    })
  }
  async function abrir(sec,img,i,f){
    observer?.disconnect()
    document.getElementById('ia-marcas')?.remove()
    const user=()=>OlhosDados.sessao()?.usuario
    const tecnico=user()
    function add(p,tag,text,cls='ol-nota'){
      const e=document.createElement(tag)
      e.className=cls;e.textContent=text;p.append(e);return e
    }
    sec.classList.add('ia-ui')
    sec.parentElement.scrollTop=0
    add(sec.querySelector('h3'),'span','IA local · Experimental','ia-local')
    const msg=add(sec,'p','Analisando neste computador…')
    try{
      msg.setAttribute('role','status')
      await img.decode()
      if(!sec.isConnected)return
      if(!tecnico || !i.globalid || f.id==null) throw Error('Identificação incompleta')
      const src=img.src
      const atual=()=>sec.isConnected && img.src===src && user()===tecnico
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=640
      const ctx=canvas.getContext('2d',{willReadFrequently:true}), scale=640/Math.max(img.naturalWidth,img.naturalHeight)
      const w=img.naturalWidth*scale,h=img.naturalHeight*scale
      ctx.fillStyle='#727272';ctx.fillRect(0,0,640,640)
      ctx.drawImage(img,(640-w)/2,(640-h)/2,w,h)
      const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).join('-')
      const anterior=await digest(ctx.getImageData(0,0,640,640).data)
      if(!src.startsWith('blob:'))throw Error('Foto local necessária')
      const hash=await digest(await (await fetch(src)).arrayBuffer())
      if(!atual())return
      const historico=await new Promise((resolve,reject)=>{
        const req=indexedDB.open('pc406-revisoes',1)
        req.onupgradeneeded=()=>req.result.createObjectStore('decisoes')
        req.onerror=()=>reject(req.error)
        req.onsuccess=()=>{
          const db=req.result,store=db.transaction('decisoes').objectStore('decisoes')
          const prefix=[tecnico,i.globalid,String(f.id)]
          const q=store.getAll(IDBKeyRange.bound(prefix,[...prefix,[]]))
          q.onsuccess=()=>resolve(q.result)
          q.onerror=()=>reject(q.error)
          db.close()
        }
      }).catch(()=>null)
      if(!atual())return
      if(historico?.length){
        const hist=add(sec,'details','','ia-info')
        add(hist,'summary','Histórico local do anexo ('+historico.length+')','')
        for(const d of historico){
          add(hist,'p',d.ponto.original+' · '+d.status+' por '+d.tecnico+' em '+new Date(d.data).toLocaleString('pt-BR'))
          if(d.texto!==d.ponto.original)add(hist,'p',d.texto)
          if(d.comentario)add(hist,'p',d.comentario)
        }
      }
      const job=fila.then(()=>atual()?analisar(canvas):null)
      fila=job.catch(()=>{})
      const out=await job
      if(!atual())return
      const pontos=detectar(out,w,h)

      const heads=detectar(out,w,h,true)
      msg.textContent=(pontos.length?'Confira os pontos de EPI. ':'Sem alertas do detector inicial. ')+(heads.length?'Analisando protetor auricular e jugular…':'Sem cabeça localizada. Confira protetor auricular e jugular manualmente.')
      if(heads.length){
        for(const head of heads){
          const task=fila.then(()=>atual()?detalhe(img,head):[])
          fila=task.catch(()=>{})
          pontos.push(...await task)
          if(!atual())return
        }
        msg.textContent='Análise experimental. Confira o protetor auricular e, nos capacetes localizados, a jugular sob o queixo. Os recortes podem incluir outras pessoas. Revise também o restante da foto.'
      }
      if(!pontos.length)return
      const total=pontos.filter(a=>!a.incerto).length
      const manual=pontos.length-total
      const tabs=add(sec,'div','','ia-tabs')
      const panels=[0,1].map(()=>add(sec,'div','','ia-lista'))
      const buttons=['Sugestões','Inconclusivos'].map((nome,k)=>{
        const b=add(tabs,'button',nome,'')
        add(b,'span',String(k?manual:total),'')
        b.type='button'
        b.disabled=!(k?manual:total)
        b.onclick=()=>selecionar(k)
        return b
      })
      function selecionar(k){ sec.querySelector('.ia-focus[aria-pressed=true]')?.click()
        panels.forEach((p,i)=>{p.hidden=i!==k;buttons[i].setAttribute('aria-pressed',String(i===k))})
        msg.textContent=k?'Confira os recortes. Se faltar detalhe, marque “Não visível”.':heads.length?'Confira cada ponto na foto antes de decidir.':'Confira protetor e jugular manualmente. Nenhuma cabeça localizada.'
      }
      selecionar(total?0:1)
      sec.insertBefore(tabs,msg)
      const equipe=Equipe406.abrir(sec,i,f,hash,tecnico,atual,add)
      const nota=add(sec,'details','','ia-info')
      add(nota,'summary','Como as decisões são salvas?','')
      add(nota,'p','Rascunhos são locais. Novas decisões e comentários são enviados à tabela de homologação do ArcGIS ao salvar ou reabrir esta foto. Rascunhos e imagens não são enviados pela revisão. Limpar dados do site apaga os registros locais. Aprovar não abre ocorrência. Confira toda a foto, pois um recorte pode incluir várias pessoas.')
      const grupos=new Map()
      let recorte=0, mini
      const layer=add(img.parentElement,'div','','')
      layer.id='ia-marcas'
      layer.style.cssText='position:absolute;pointer-events:none'
      function resize(){
        const s=Math.min(img.clientWidth/img.naturalWidth,img.clientHeight/img.naturalHeight)
        const width=img.naturalWidth*s,height=img.naturalHeight*s
        Object.assign(layer.style,{left:img.offsetLeft+(img.clientWidth-width)/2+'px',top:img.offsetTop+(img.clientHeight-height)/2+'px',width:width+'px',height:height+'px'})
      }
      observer=new ResizeObserver(resize);observer.observe(img);observer.observe(img.parentElement);resize()
      for(const [n,a] of pontos.entries()){
        if(!atual())return
        const key=[tecnico,i.globalid,String(f.id),hash,a.complementar?modelo+versao:modelo,a.epi,...[a.x,a.y,a.r,a.b].map(x=>Math.round(x*640))]
        const mark=add(layer,'div','','')
        mark.style.cssText='position:absolute;border:3px solid #ffbf27;box-shadow:0 0 0 1px #222;left:'+a.x*100+'%;top:'+a.y*100+'%;width:'+(a.r-a.x)*100+'%;height:'+(a.b-a.y)*100+'%'
        add(mark,'b',String(n+1),'').style.cssText='background:#ffbf27;color:#142432;padding:2px 5px'
        if(a.complementar){mark.style.borderColor='#67ccff';if(!a.recorte)mark.firstChild.style.cssText+=';position:absolute;right:0;top:0'}
        const panel=panels[Number(!!a.incerto)]
        let parent=panel
        if(a.complementar){
          if(a.recorte){mini=a.recorte;recorte++;delete a.recorte}
          const id=recorte+'-'+!!a.incerto
          if(!grupos.has(id)){
            const group=add(panel,'details','','ia-group')
            group.open=!panel.children[1]
            const head=add(group,'summary','','')
            const canvas=mini.cloneNode()
            canvas.getContext('2d').drawImage(mini,0,0)
            head.append(canvas)
            const text=add(head,'div','','')
            add(text,'strong','Recorte '+String(recorte).padStart(2,'0'),'')
            add(text,'small','Conferência de EPI','')
            const zoom=add(group,'button','Ampliar recorte','ia-zoom')
            zoom.type='button'
            zoom.onclick=()=>{
              const grande=group.classList.toggle('ampliado')
              zoom.textContent=grande?'Reduzir recorte':'Ampliar recorte'
            }
            grupos.set(id,group)
          }
          parent=grupos.get(id)
        }
        const card=add(parent,'article','','ia-card'+(a.complementar?' ia-extra':''))
        const title=add(card,'div','','ia-title')
        add(title,'span',String(n+1),'ia-num')
        const content=add(title,'div','','')
        add(content,'strong',a.epi[0].toUpperCase()+a.epi.slice(1),'')
        const desc=a.incerto?(a.original.split('(')[1]||'').replace(').',''):a.complementar?a.original.split(' — ')[1]:'Possível ausência'
        add(content,'small',desc.charAt(0).toUpperCase()+desc.slice(1),'')
        const focus=add(title,'button','◎','ia-focus')
        focus.type='button'
        focus.setAttribute('aria-label','Destacar ponto '+(n+1)+' na foto')
        focus.title='Destacar na foto'
        focus.onclick=()=>{
          const active=mark.classList.contains('ia-ativo')
          layer.querySelectorAll('.ia-ativo').forEach(e=>e.classList.remove('ia-ativo'))
          sec.querySelectorAll('.ia-focus').forEach(e=>e.setAttribute('aria-pressed','false'))
          mark.classList.toggle('ia-ativo',!active)
          focus.setAttribute('aria-pressed',String(!active))
        }
        const actions=add(card,'div','','ia-actions')
        function mostrar(d){
          actions.replaceChildren()
          card.classList.add('ia-done')
          if(mark.classList.contains('ia-ativo'))focus.click()
          focus.hidden=true
          mark.hidden=['Descartada','Não visível'].includes(d.status)
          mark.style.borderColor='#51da94'
          add(actions,'p',d.status+' por '+d.tecnico+' em '+new Date(d.data).toLocaleString('pt-BR'))
          if(d.texto!==a.original)add(actions,'p',d.texto)
          if(d.comentario){
            const registro=add(actions,'div','','ia-registro')
            add(registro,'strong','Comentário do técnico','')
            add(registro,'p',d.comentario,'')
          }
        }
        let saved
        try{saved=await banco(key)||await banco(key.map((v,j)=>j===3?anterior:v))}catch{add(actions,'p','Histórico indisponível. Aprovação bloqueada.');continue}
        const item=equipe.registrar(a.complementar?modelo+versao:modelo,a,card,actions,mostrar,saved)
        if(saved){mostrar(saved);if(!saved.compartilhar)item.alerta.textContent='Histórico anterior, somente local.';continue}
        const edit=add(actions,'textarea',a.original,'')
        edit.setAttribute('aria-label','Ajustar sugestão '+(n+1))
        edit.hidden=true;edit.style.width='100%'
        const campo=add(actions,'label','','ia-comentario')
        add(campo,'span','Comentário do técnico (opcional)','')
        const comentario=add(campo,'textarea','','')
        comentario.rows=2
        comentario.placeholder='O que você observou na foto?'
        comentario.setAttribute('aria-label','Comentário do técnico no ponto '+(n+1))
        const hint=add(campo,'small','','')
        if(a.incerto)edit.value=''
        const inicial=edit.value
        const limpar=Equipe406.rascunho(key,edit,comentario,hint,inicial)
        item.dirty=()=>!!comentario.value||edit.value!==inicial
        function btn(label,fn){
          const b=add(actions,'button',label,'ol-bt ol-bt-sec')
          b.type='button';b.onclick=fn
        }
        async function decidir(status){
          if(!atual())return
          const texto=['Aprovada','Avaliada'].includes(status)?edit.value.trim():a.original
          if(!texto){edit.focus();edit.required=true;edit.reportValidity();return}
          const d={tecnico,data:new Date().toISOString(),status,texto,compartilhar:equipe.ativo,comentario:comentario.value.trim(),ponto:a,modelo:a.complementar?modelo+versao:modelo,inspecao:i.globalid,anexo:f.id}
          actions.inert=true
          try{await banco(key,d);item.local=d;limpar();mostrar(d);equipe.sync()}
          catch{add(actions,'p','Não foi possível salvar. Reabra a foto para conferir o histórico.')}
          finally{actions.inert=false}
        }
        if(a.incerto){
          edit.placeholder='Descreva o que verificou'
          btn(edit.hidden?'Avaliar':'Registrar avaliação',ev=>{
            if(edit.hidden){edit.hidden=false;edit.focus();ev.currentTarget.textContent='Registrar avaliação'}
            else decidir('Avaliada')
          })
          btn('Não visível',()=>decidir('Não visível'))
          continue
        }
        btn('Aprovar',()=>decidir('Aprovada'))
        btn('Ajustar',()=>{edit.hidden=false;edit.focus()})
        btn('Descartar',()=>decidir('Descartada'))
      }
      equipe.sync()
    }catch(e){msg.textContent='Análise local indisponível. Revise manualmente.';console.warn('IA local',e.message)}
  }
  return {abrir,detectar,banco,interpretar}
})()
