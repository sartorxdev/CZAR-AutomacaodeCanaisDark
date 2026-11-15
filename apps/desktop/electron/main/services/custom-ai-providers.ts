import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { settings, type CzarDb } from '@czar/database'

type Vault = { save(provider:string,key:string):Promise<void>; read(provider:string):Promise<string|null>; remove(provider:string):Promise<void> }
type Model = { id:string; name:string; selected:boolean }
type ApiFormat='openai'|'anthropic'|'gemini'|'custom'
type Config = { id:string; name:string; baseUrl:string; apiFormat:ApiFormat; models:Model[]; defaultModel:string|null; enabled:boolean; createdAt:string; lastDiscoveredAt:string|null; lastTestOk:boolean|null; lastTestMessage:string|null; requestUrl?:string; requestMethod?:string; headersTemplate?:string; bodyTemplate?:string; responsePath?:string; modelsUrl?:string; modelsPath?:string; modelIdPath?:string }
const STORAGE_KEY='custom_ai_providers_v1'
function normalizeUrl(value:string,allowQuery=false){
  let url:URL
  try{url=new URL(value.trim())}catch{throw new Error('Informe uma URL válida, incluindo https://.')}
  if(!['https:','http:'].includes(url.protocol))throw new Error('A URL precisa usar HTTPS. HTTP só é permitido para localhost.')
  if(url.protocol==='http:'&&!['localhost','127.0.0.1','::1'].includes(url.hostname))throw new Error('Use HTTPS para endpoints fora do computador local.')
  if(url.username||url.password||url.hash||(!allowQuery&&url.search))throw new Error('A URL não pode conter usuário, senha, fragmento ou parâmetros nesta configuração.')
  return url.toString()
}
function readPath(value:any,path:string){return path.split('.').filter(Boolean).reduce((current,key)=>current==null?undefined:current[/^\d+$/.test(key)?Number(key):key],value)}
function replaceTemplate(value:any,vars:Record<string,any>):any{
  if(Array.isArray(value))return value.map(item=>replaceTemplate(item,vars))
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,replaceTemplate(item,vars)]))
  if(typeof value!=='string')return value
  const exact=value.match(/^(?:__CZAR_VAR_|\{\{)([a-zA-Z0-9_]+)(?:__|\}\})$/)
  if(exact&&Object.prototype.hasOwnProperty.call(vars,exact[1]))return vars[exact[1]]
  return value.replace(/(?:__CZAR_VAR_([a-zA-Z0-9_]+)__|\{\{([a-zA-Z0-9_]+)\}\})/g,(_,a,b)=>String(vars[a||b]??''))
}
function parseTemplate(source:string,label:string){const normalized=source.replace(/(?<![\"'])\{\{([a-zA-Z0-9_]+)\}\}(?![\"'])/g,(_,name)=>JSON.stringify('__CZAR_VAR_'+name+'__'));try{return JSON.parse(normalized)}catch{throw new Error(label+' precisa ser um JSON válido.')}}
function customHeaders(item:Config,key:string){
  const source=item.headersTemplate?.trim()?parseTemplate(item.headersTemplate,'Cabeçalhos'):{'Content-Type':'application/json','Authorization':'Bearer {{apiKey}}'}
  if(!source||typeof source!=='object'||Array.isArray(source))throw new Error('Cabeçalhos precisam ser um objeto JSON.')
  const rendered=replaceTemplate(source,{apiKey:key})
  const headers:Record<string,string>={}
  for(const [name,value] of Object.entries(rendered)){if(typeof value!=='string'||/[\r\n]/.test(value))throw new Error('Cada cabeçalho precisa ter um valor de texto válido.');headers[name]=value}
  if(!Object.keys(headers).some(name=>name.toLowerCase()==='content-type'))headers['Content-Type']='application/json'
  return headers
}
function customBody(item:Config,vars:Record<string,any>){
  const template=item.bodyTemplate?.trim()||'{"model":"{{model}}","messages":[{"role":"system","content":"{{system}}"},{"role":"user","content":"{{user}}"}],"temperature":0.3,"max_tokens":{{maxOutputTokens}}}'
  return replaceTemplate(parseTemplate(template,'Corpo da requisição'),vars)
}
export function buildCustomApiRequest(item:Config,key:string,vars:Record<string,any>){
  if(item.apiFormat!=='custom'||!item.requestUrl)throw new Error('Configuração HTTP personalizada incompleta.')
  return {url:item.requestUrl,method:item.requestMethod||'POST',headers:customHeaders(item,key),body:customBody(item,vars)}
}
export function extractCustomApiResponse(payload:any,item:Config){
  const value=readPath(payload,item.responsePath||'')
  if(value==null)throw new Error('O caminho JSON configurado não encontrou o conteúdo da resposta.')
  return value
}
async function readResponse(response:Response,name:string){
  if(!response.ok){let detail='';try{const body=await response.clone().json() as any;detail=body?.error?.message||body?.message||''}catch{};throw new Error('Falha na API '+name+' (HTTP '+response.status+'). '+String(detail).replace(/[\r\n\t]+/g,' ').slice(0,200))}
  try{return JSON.parse(await response.text())}catch{throw new Error('A API '+name+' não retornou um JSON válido. Configure um endpoint que responda JSON.')}
}
export function createCustomAiProvidersService(db:CzarDb,vault:Vault){
  const read=():Config[]=>{const row=db.select().from(settings).where(eq(settings.key,STORAGE_KEY)).get();return Array.isArray(row?.value)?row.value as Config[]:[]}
  const write=(items:Config[])=>{db.insert(settings).values({key:STORAGE_KEY,value:items}).onConflictDoUpdate({target:settings.key,set:{value:items,updatedAt:new Date()}}).run()}
  const publicConfig=(item:Config)=>({...item})
  return {
    list(){return read().map(publicConfig)},
    async save(input:{id?:string;name:string;baseUrl:string;apiKey:string;apiFormat:ApiFormat;requestUrl?:string;requestMethod?:string;headersTemplate?:string;bodyTemplate?:string;responsePath?:string;modelsUrl?:string;modelsPath?:string;modelIdPath?:string;manualModels?:string;defaultModel?:string}){
      const name=input.name.trim(),baseUrl=normalizeUrl(input.baseUrl)
      if(name.length<2||name.length>80)throw new Error('O nome precisa ter entre 2 e 80 caracteres.')
      if(input.apiFormat!=='custom'&&input.apiKey.trim().length<8&&!input.id)throw new Error('Informe uma chave API válida.')
      if(!['openai','anthropic','gemini','custom'].includes(input.apiFormat))throw new Error('Protocolo de API inválido.')
      const requestUrl=input.apiFormat==='custom'?normalizeUrl(input.requestUrl||'',true):undefined
      const requestMethod=(input.requestMethod||'POST').toUpperCase()
      if(input.apiFormat==='custom'&&!['POST','PUT','PATCH'].includes(requestMethod))throw new Error('O método da requisição deve ser POST, PUT ou PATCH.')
      if(input.apiFormat==='custom'){
        parseTemplate(input.headersTemplate||'{"Content-Type":"application/json","Authorization":"Bearer {{apiKey}}"}','Cabeçalhos')
        parseTemplate(input.bodyTemplate||'{"model":"{{model}}","messages":[{"role":"system","content":"{{system}}"},{"role":"user","content":"{{user}}"}],"max_tokens":{{maxOutputTokens}}}','Corpo da requisição')
        if(!(input.responsePath||'').trim())throw new Error('Informe o caminho JSON onde a resposta de texto aparece.')
      }
      const modelsUrl=input.modelsUrl?.trim()?normalizeUrl(input.modelsUrl,true):undefined
      const items=read(),id=input.id||randomUUID(),existing=items.find(x=>x.id===id)
      if(input.apiKey.trim())await vault.save('custom_'+id,input.apiKey)
      else if(!existing)await vault.remove('custom_'+id)
      const manual=(input.manualModels||'').split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean).slice(0,500)
      const manualRows=manual.map(model=>({id:model,name:model,selected:existing?.models.find(old=>old.id===model)?.selected??true}))
      const next:Config={id,name,baseUrl,apiFormat:input.apiFormat,models:input.apiFormat==='custom'&&manualRows.length?manualRows:(existing?.models??[]),defaultModel:input.defaultModel?.trim()||existing?.defaultModel||manualRows[0]?.id||null,enabled:existing?.enabled??true,createdAt:existing?.createdAt??new Date().toISOString(),lastDiscoveredAt:existing?.lastDiscoveredAt??null,lastTestOk:null,lastTestMessage:null,...(input.apiFormat==='custom'?{requestUrl,requestMethod,headersTemplate:input.headersTemplate||'{"Content-Type":"application/json","Authorization":"Bearer {{apiKey}}"}',bodyTemplate:input.bodyTemplate||'{"model":"{{model}}","messages":[{"role":"system","content":"{{system}}"},{"role":"user","content":"{{user}}"}],"temperature":0.3,"max_tokens":{{maxOutputTokens}}}',responsePath:input.responsePath,modelsUrl,modelsPath:input.modelsPath||'data',modelIdPath:input.modelIdPath||'id'}:{})}
      if(next.defaultModel&&!next.models.some(model=>model.id===next.defaultModel))next.defaultModel=next.models[0]?.id??null
      write(existing?items.map(x=>x.id===id?next:x):[...items,next])
      return publicConfig(next)
    },
    async discover(id:string){
      const items=read(),item=items.find(x=>x.id===id);if(!item)throw new Error('API personalizada não encontrada.')
      const key=await vault.read('custom_'+id)||'';if(!key&&item.apiFormat!=='custom')throw new Error('Chave API não encontrada no cofre seguro.')
      let discovered:Model[]=[]
      if(item.apiFormat==='custom'){
        if(!item.modelsUrl){if(!item.models.length)throw new Error('Esta API não possui catálogo automático. Cadastre os IDs dos modelos manualmente na configuração.');discovered=item.models}
        else{
          const response=await fetch(item.modelsUrl,{headers:customHeaders(item,key),signal:AbortSignal.timeout(18000)})
          const body=await readResponse(response,item.name),rows=readPath(body,item.modelsPath||'data')
          if(!Array.isArray(rows))throw new Error('O caminho do catálogo não retornou uma lista. Confira o caminho JSON configurado.')
          discovered=rows.map((row:any)=>{const idValue=typeof row==='string'?row:readPath(row,item.modelIdPath||'id');return typeof idValue==='string'?idValue: null}).filter((value:any):value is string=>typeof value==='string'&&value.trim().length>0).map((model:string)=>({id:model.trim(),name:model.trim(),selected:item.models.some(old=>old.id===model.trim()&&old.selected)}))
        }
      }else{
        const modelUrl=item.apiFormat==='gemini'?item.baseUrl+'/models?key='+encodeURIComponent(key):item.baseUrl+'/models'+(item.apiFormat==='anthropic'?'?limit=100':'')
        const headers:Record<string,string>=item.apiFormat==='openai'?{Authorization:'Bearer '+key,Accept:'application/json'}:item.apiFormat==='anthropic'?{'x-api-key':key,'anthropic-version':'2023-06-01',Accept:'application/json'}:{Accept:'application/json'}
        const response=await fetch(modelUrl,{headers,signal:AbortSignal.timeout(18000)}),body=await readResponse(response,item.name)
        const rows=Array.isArray(body?.data)?body.data:Array.isArray(body?.models)?body.models:[]
        discovered=rows.filter((x:any)=>item.apiFormat!=='gemini'||!Array.isArray(x.supportedGenerationMethods)||x.supportedGenerationMethods.includes('generateContent')).map((x:any)=>typeof x==='string'?x:x?.id??x?.name).filter((x:any)=>typeof x==='string'&&x.trim()).map((model:string)=>({id:model.trim(),name:model.trim(),selected:item.models.some(old=>old.id===model.trim()&&old.selected)}))
      }
      if(!discovered.length)throw new Error('A API respondeu, mas não retornou modelos. Confira o endpoint do catálogo ou cadastre os IDs manualmente.')
      const hadSelectedModels=item.models.some(model=>model.selected)
      const merged:Model[]=discovered.map((model,index)=>({...model,selected:item.models.some(old=>old.id===model.id&&old.selected)||(!hadSelectedModels&&index===0)}))
      const updated={...item,models:merged,defaultModel:item.defaultModel&&merged.some(m=>m.id===item.defaultModel&&m.selected)?item.defaultModel:merged.find(m=>m.selected)?.id??null,lastDiscoveredAt:new Date().toISOString(),lastTestOk:true,lastTestMessage:merged.length+' modelo(s) encontrados; '+merged.filter(m=>m.selected).length+' habilitado(s).'}
      write(items.map(x=>x.id===id?updated:x));return publicConfig(updated)
    },
    selectModels(id:string,selectedIds:string[],defaultModel:string|null){
      const items=read(),item=items.find(x=>x.id===id);if(!item)throw new Error('API personalizada não encontrada.')
      const selected=new Set(selectedIds)
      const models=item.models.map(x=>({...x,selected:selected.has(x.id)}))
      const selectedModels=models.filter(x=>x.selected)
      if(!selectedModels.length)throw new Error('Selecione pelo menos um modelo para habilitar esta API.')
      // A seleção pode mudar enquanto o modelo padrão anterior permanece no estado da tela.
      // Nesse caso, escolhe o primeiro modelo habilitado em vez de abortar o salvamento.
      const validDefault=defaultModel&&selectedModels.some(x=>x.id===defaultModel)?defaultModel:selectedModels[0].id
      const updated={...item,models,defaultModel:validDefault}
      write(items.map(x=>x.id===id?updated:x));return publicConfig(updated)
    },
    async test(id:string){
      const item=read().find(x=>x.id===id);if(!item)throw new Error('API personalizada não encontrada.')
      if(item.apiFormat!=='custom')return this.discover(id).then(result=>({ok:true,message:result.lastTestMessage??'Conexão validada.',checkedAt:result.lastDiscoveredAt}))
      const key=await vault.read('custom_'+id)||'';if(!key&&item.apiFormat!=='custom')throw new Error('Chave API não encontrada no cofre seguro.')
      const model=item.defaultModel||item.models[0]?.id;if(!model)throw new Error('Cadastre pelo menos um ID de modelo antes de testar.')
      const body=customBody(item,{model,system:'Responda apenas com JSON válido.',user:'Retorne {"ok":true}.',maxOutputTokens:100})
      const response=await fetch(item.requestUrl!,{method:item.requestMethod||'POST',headers:customHeaders(item,key),body:JSON.stringify(body),signal:AbortSignal.timeout(25000)})
      const payload=await readResponse(response,item.name),value=readPath(payload,item.responsePath||'')
      if(value==null||!(typeof value==='string'||typeof value==='object'))throw new Error('A chamada respondeu, mas o caminho JSON da resposta não encontrou conteúdo. Verifique o caminho configurado.')
      const updated={...item,lastTestOk:true,lastTestMessage:'Conexão e formato de resposta validados.',lastDiscoveredAt:new Date().toISOString()};write(read().map(x=>x.id===id?updated:x))
      return {ok:true,message:updated.lastTestMessage,checkedAt:updated.lastDiscoveredAt}
    },
    async remove(id:string){const items=read();if(!items.some(x=>x.id===id))return {removed:true};await vault.remove('custom_'+id);write(items.filter(x=>x.id!==id));return {removed:true}}
  }
}
