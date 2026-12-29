const ValidacoesArcGIS=(()=>{
 const url='https://services6.arcgis.com/QJAp6nG4ishOkuMg/arcgis/rest/services/FALCAO_SST_VALIDACOES_IA_PC406_HML/FeatureServer/0'
 async function post(route,params){
   const session=OlhosDados.sessao()
   if(!session)throw Error('Acesso')
   const r=await fetch(url+'/'+route,{method:'POST',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',credentials:'omit',signal:AbortSignal.timeout(30000),body:new URLSearchParams({...params,f:'json',token:session.token})})
   const j=await r.json()
   if([401,403,498,499].includes(j.error?.code||r.status))throw Error('Acesso')
   if(!r.ok||j.error||j.exceededTransferLimit)throw Error('Consulta incompleta')
   return j
 }
 const sha=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('')
 async function sincronizar({gid,id,hash,items},ambiente='homologacao'){
   if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(gid)||!Number.isSafeInteger(id)||id<1||!['homologacao','teste'].includes(ambiente))throw Error('Referência inválida')
   const foto_hash=await sha(hash)
   const where="pc='406' AND ambiente='"+ambiente+"' AND inspecao_gid='"+gid+"' AND anexo_id='"+id+"' AND foto_hash='"+foto_hash+"'"
   async function consultar(){
     const r=await post('query',{where,outFields:'*',returnGeometry:false})
     return r.features.map(x=>x.attributes)
   }
   let rows=await consultar()
   const adds=[]
   for(const d of items){
     if(d.tecnico!==OlhosDados.sessao()?.usuario)throw Error('Acesso')
     const {x,y,r,b,epi,original}=d.ponto
     const chave=await sha(JSON.stringify([ambiente,gid,id,foto_hash,d.modelo,epi,...[x,y,r,b].map(v=>Math.round(v*640))]))
     if(rows.some(a=>a.chave===chave))continue
     adds.push({attributes:{chave,ambiente,pc:'406',inspecao_gid:gid,anexo_id:String(id),foto_hash,epi,area:JSON.stringify([x,y,r,b]),modelo:d.modelo,sugestao:original,validacao:d.status,texto_final:d.texto,comentario:d.comentario||'',tecnico:d.tecnico,decidido_em:Date.parse(d.data)}})
   }
   if(adds.length){
     await post('addFeatures',{features:JSON.stringify(adds),rollbackOnFailure:false})
     rows=await consultar()
     if(adds.some(f=>!rows.some(r=>r.chave===f.attributes.chave)))throw Error('Gravação não confirmada')
   }
   return rows.map(a=>{
     const [x,y,r,b]=JSON.parse(a.area)
     return {tecnico:a.Creator,data:new Date(a.decidido_em).toISOString(),recebido:a.CreationDate,status:a.validacao,texto:a.texto_final,comentario:a.comentario||'',modelo:a.modelo,ponto:{x,y,r,b,epi:a.epi,original:a.sugestao},inspecao:gid,anexo:id}
   })
 }
 return {sincronizar}
})()
