import { useCallback, useEffect, useState } from 'react'
import { Check, CircleAlert, Cpu, Eye, EyeOff, KeyRound, LoaderCircle, Power, RefreshCw, Save, Search, ShieldCheck, Trash2, Wifi, ExternalLink, Pencil } from 'lucide-react'
import { ipc } from '../hooks/useIpc'
import { Card, PageHeader } from '../components/ui'

type ApiProvider = {
  id: 'anthropic' | 'openai' | 'deepseek' | 'openrouter'; label: string; credentialLabel: string; configured: boolean
  hint: string | null; lastTestedAt: string | null; lastTestOk: boolean | null; lastTestMessage: string | null
}
type LocalEngine = 'Ollama' | 'LM Studio' | 'Jan' | 'llama.cpp' | 'OpenAI-compatible'
type LocalCandidate = { id:string; engine:LocalEngine; baseUrl:string; modelId:string; modelName:string; sizeLabel:string|null; status:'available' }
type CustomApi = { id:string; name:string; baseUrl:string; apiFormat:'openai'|'anthropic'|'gemini'|'custom'; models:Array<{id:string;name:string;selected:boolean}>; defaultModel:string|null; enabled:boolean; lastDiscoveredAt:string|null; lastTestOk:boolean|null; lastTestMessage:string|null; credentialConfigured?:boolean; requestUrl?:string; requestMethod?:string; headersTemplate?:string; bodyTemplate?:string; responsePath?:string; modelsUrl?:string; modelsPath?:string; modelIdPath?:string }
type LocalAgent = { id:string; name:string; engine:LocalEngine; baseUrl:string; modelId:string; modelName:string; enabled:boolean; addedAt:string; lastTestedAt:string|null; lastTestOk:boolean|null; lastTestMessage:string|null }

export default function CentralIA() {
  const [providers, setProviders] = useState<ApiProvider[]>([])
  const [keys, setKeys] = useState<Record<string, string>>({})
  const [visible, setVisible] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [localAgents, setLocalAgents] = useState<LocalAgent[]>([])
  const [customApis,setCustomApis]=useState<CustomApi[]>([])
  const [customFormOpen,setCustomFormOpen]=useState(false)
  const [editingCustomId,setEditingCustomId]=useState<string|null>(null)
  const [customName,setCustomName]=useState('')
  const [customUrl,setCustomUrl]=useState('https://api.example.com/v1')
  const [customFormat,setCustomFormat]=useState<'openai'|'anthropic'|'gemini'|'custom'>('openai')
  const [customRequestUrl,setCustomRequestUrl]=useState('https://api.example.com/v1/chat/completions')
  const [customRequestMethod,setCustomRequestMethod]=useState<'POST'|'PUT'|'PATCH'>('POST')
  const [customHeaders,setCustomHeaders]=useState('{"Content-Type":"application/json","Authorization":"Bearer {{apiKey}}"}')
  const [customBody,setCustomBody]=useState('{"model":"{{model}}","messages":[{"role":"system","content":"{{system}}"},{"role":"user","content":"{{user}}"}],"temperature":0.3,"max_tokens":{{maxOutputTokens}}}')
  const [customResponsePath,setCustomResponsePath]=useState('choices.0.message.content')
  const [customModelsUrl,setCustomModelsUrl]=useState('')
  const [customModelsPath,setCustomModelsPath]=useState('data')
  const [customModelIdPath,setCustomModelIdPath]=useState('id')
  const [customManualModels,setCustomManualModels]=useState('')
  const [customDefaultModelInput,setCustomDefaultModelInput]=useState('')
  const [customKey,setCustomKey]=useState('')
  const [customDefault,setCustomDefault]=useState<Record<string,string>>({})
  const [localCandidates, setLocalCandidates] = useState<LocalCandidate[]>([])
  const [localNames, setLocalNames] = useState<Record<string,string>>({})
  const [scanningLocal, setScanningLocal] = useState(false)
  const [loading, setLoading] = useState(true)
  const [openrouterModel, setOpenrouterModel] = useState(() => localStorage.getItem('czar.openrouter.model') || 'openrouter/free')

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [all, local, custom] = await Promise.all([ipc('settings:providers'), ipc('ai:local-list'), ipc('ai:custom-api-list')])
      setProviders(all.filter((item): item is ApiProvider => item.id === 'anthropic' || item.id === 'openai' || item.id === 'deepseek' || item.id === 'openrouter'))
      setLocalAgents(local as LocalAgent[])
      setCustomApis(custom as CustomApi[])
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Não foi possível carregar as conexões.' })
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  async function scanLocal() {
    setScanningLocal(true); setNotice(null)
    try {
      const found = await ipc('ai:local-discover') as LocalCandidate[]
      const registered = new Set(localAgents.map((agent) => [agent.engine, agent.baseUrl, agent.modelId].join('::')))
      const available = found.filter((item) => !registered.has([item.engine, item.baseUrl, item.modelId].join('::')))
      setLocalCandidates(available)
      setNotice({ kind: 'ok', text: found.length ? (available.length ? available.length + ' modelo(s) novo(s) encontrado(s).' : 'Os modelos encontrados já estão cadastrados no CZAR.') : 'Nenhum servidor local ativo foi encontrado. Abra Ollama, LM Studio ou Jan e carregue um modelo; depois tente novamente.' })
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Falha ao procurar IAs locais.' })
    } finally { setScanningLocal(false) }
  }

  async function addLocal(candidate: LocalCandidate) {
    const name = (localNames[candidate.id] || candidate.modelName).trim()
    setBusy('local-add-' + candidate.id); setNotice(null)
    try {
      const result = await ipc('ai:local-add', { candidateId:candidate.id, name, engine:candidate.engine, baseUrl:candidate.baseUrl, modelId:candidate.modelId, modelName:candidate.modelName })
      setLocalAgents(result.agents as LocalAgent[])
      setLocalCandidates((old) => old.filter((item) => item.id !== candidate.id))
      setNotice({ kind:'ok', text: name + ' foi adicionada à Central de IA.' })
    } catch (error) {
      setNotice({ kind:'error', text:error instanceof Error ? error.message : 'Não foi possível adicionar a IA local.' })
    } finally { setBusy(null) }
  }

  async function toggleLocal(agent: LocalAgent) {
    setBusy('local-' + agent.id)
    try {
      const result = await ipc('ai:local-toggle', { id:agent.id, enabled:!agent.enabled })
      setLocalAgents(result.agents as LocalAgent[])
      setNotice({kind:'ok',text:agent.name + (agent.enabled ? ' desativada.' : ' ativada para uso no CZAR.')})
    } catch(error) { setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao alterar a IA local.'}) }
    finally { setBusy(null) }
  }

  async function testLocal(agent: LocalAgent) {
    setBusy('local-' + agent.id); setNotice(null)
    try {
      const result = await ipc('ai:local-test', {id:agent.id})
      setNotice({kind:result.ok?'ok':'error',text:agent.name + ': ' + result.message})
      await refresh()
    } catch(error) { setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao testar IA local.'}) }
    finally { setBusy(null) }
  }

  async function renameLocal(agent: LocalAgent) {
    const name = window.prompt('Nome desta IA no CZAR:', agent.name)
    if (name === null || name.trim() === agent.name) return
    try {
      const result = await ipc('ai:local-rename', {id:agent.id,name:name.trim()})
      setLocalAgents(result.agents as LocalAgent[])
      setNotice({kind:'ok',text:'Nome da IA atualizado.'})
    } catch(error) { setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao renomear IA.'}) }
  }

  async function removeLocal(agent: LocalAgent) {
    if (!window.confirm('Remover ' + agent.name + ' da Central de IA? Isso não desinstala o modelo do computador.')) return
    try {
      const result = await ipc('ai:local-remove', {id:agent.id})
      setLocalAgents(result.agents as LocalAgent[])
      setNotice({kind:'ok',text:agent.name + ' removida do CZAR.'})
    } catch(error) { setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao remover IA local.'}) }
  }

  async function save(provider: ApiProvider) {
    const apiKey = keys[provider.id]?.trim()
    if (!apiKey) { setNotice({ kind: 'error', text: 'Digite a chave antes de salvar.' }); return }
    setBusy(provider.id); setNotice(null)
    try {
      await ipc('settings:save-credential', { provider: provider.id, apiKey })
      setKeys((old) => ({ ...old, [provider.id]: '' }))
      setNotice({ kind: 'ok', text: 'Credencial de ' + provider.label + ' salva no armazenamento seguro.' })
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Falha ao salvar a credencial.' })
    } finally { setBusy(null) }
  }

  async function remove(provider: ApiProvider) {
    if (!window.confirm('Remover a chave salva de ' + provider.label + '?')) return
    setBusy(provider.id); setNotice(null)
    try {
      await ipc('settings:remove-credential', { provider: provider.id })
      setNotice({ kind: 'ok', text: 'Chave de ' + provider.label + ' removida.' })
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Falha ao remover a chave.' })
    } finally { setBusy(null) }
  }

  async function test(provider: ApiProvider) {
    setBusy(provider.id); setNotice(null)
    try {
      const result = await ipc('settings:test-provider', { provider: provider.id })
      setNotice({ kind: result.ok ? 'ok' : 'error', text: provider.label + ': ' + result.message })
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Falha ao testar conexão.' })
    } finally { setBusy(null) }
  }

  function configureCustomApi(item:CustomApi){
    setEditingCustomId(item.id);setCustomName(item.name);setCustomFormat(item.apiFormat);setCustomUrl(item.baseUrl);setCustomKey('');
    setCustomRequestUrl(item.requestUrl||'https://api.example.com/v1/chat/completions');setCustomRequestMethod((item.requestMethod||'POST') as 'POST'|'PUT'|'PATCH');
    setCustomHeaders(item.headersTemplate||'{\"Content-Type\":\"application/json\",\"Authorization\":\"Bearer {{apiKey}}\"}');
    setCustomBody(item.bodyTemplate||'{\"model\":\"{{model}}\",\"messages\":[{\"role\":\"system\",\"content\":\"{{system}}\"},{\"role\":\"user\",\"content\":\"{{user}}\"}],\"temperature\":0.3,\"max_tokens\":{{maxOutputTokens}}}');
    setCustomResponsePath(item.responsePath||'choices.0.message.content');setCustomModelsUrl(item.modelsUrl||'');setCustomModelsPath(item.modelsPath||'data');setCustomModelIdPath(item.modelIdPath||'id');setCustomManualModels(item.models.map(m=>m.id).join(String.fromCharCode(10)));setCustomDefaultModelInput(item.defaultModel||'');setCustomDefault(old=>({...old,[item.id]:item.defaultModel||''}));setCustomFormOpen(true)
  }
  function resetCustomForm(){setCustomFormOpen(false);setEditingCustomId(null);setCustomName('');setCustomKey('');setCustomManualModels('');setCustomDefaultModelInput('')}
  async function saveCustomApi(){
    setBusy('custom-save');setNotice(null)
    try{
      let item=await ipc('ai:custom-api-save',{...(editingCustomId?{id:editingCustomId}:{}),name:customName,baseUrl:customFormat==='custom'?customRequestUrl:customUrl,apiKey:customKey,apiFormat:customFormat,...(customFormat==='custom'?{requestUrl:customRequestUrl,requestMethod:customRequestMethod,headersTemplate:customHeaders,bodyTemplate:customBody,responsePath:customResponsePath,modelsUrl:customModelsUrl,modelsPath:customModelsPath,modelIdPath:customModelIdPath,manualModels:customManualModels,defaultModel:customDefaultModelInput}: {})}) as CustomApi
      const editingItem=editingCustomId?customApis.find(x=>x.id===editingCustomId):undefined
      if(editingItem&&editingItem.models.length){
        // Use the current checkbox state from renderer state; the save IPC returns
        // the previously persisted model selection and must not overwrite user changes.
        const selectedIds=editingItem.models.filter(m=>m.selected).map(m=>m.id)
        const preferredCandidate=customDefault[editingItem.id]||customDefaultModelInput||editingItem.defaultModel||item.defaultModel||''
        const preferred=selectedIds.includes(preferredCandidate)?preferredCandidate:(selectedIds[0]??null)
        item=await ipc('ai:custom-api-select-models',{id:item.id,selectedIds,defaultModel:preferred}) as CustomApi
      }
      let ready=item
      try{ready=await ipc('ai:custom-api-discover',{id:item.id}) as CustomApi}catch{}
      setCustomApis(old=>old.map(x=>x.id===ready.id?ready:x).concat(old.some(x=>x.id===ready.id)?[]:[ready]))
      setNotice({kind:'ok',text:item.name+(editingCustomId?' atualizada.':' cadastrada.')+' Configuração salva.'})
      resetCustomForm()
    }catch(error){setNotice({kind:'error',text:error instanceof Error?error.message:'Não foi possível salvar a API.'})}finally{setBusy(null)}
  }
  async function testCustomApi(item:CustomApi){setBusy('custom-test-'+item.id);setNotice(null);try{const result=await ipc('ai:custom-api-test',{id:item.id}) as {ok:boolean;message:string};setNotice({kind:result.ok?'ok':'error',text:item.name+': '+result.message});await refresh()}catch(error){setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao testar a API.'})}finally{setBusy(null)}}
  async function discoverCustomApi(item:CustomApi){setBusy('custom-discover-'+item.id);setNotice(null);try{const updated=await ipc('ai:custom-api-discover',{id:item.id}) as CustomApi;setCustomApis(old=>old.map(x=>x.id===item.id?updated:x));setCustomDefault(old=>({...old,[item.id]:updated.defaultModel??updated.models.find(m=>m.selected)?.id??''}));setNotice({kind:'ok',text:updated.models.length+' modelos encontrados em '+item.name+'.'})}catch(error){setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao procurar modelos.'})}finally{setBusy(null)}}
  async function saveCustomModels(item:CustomApi){const selectedIds=item.models.filter(m=>m.selected).map(m=>m.id);setBusy('custom-select-'+item.id);try{const updated=await ipc('ai:custom-api-select-models',{id:item.id,selectedIds,defaultModel:customDefault[item.id]||selectedIds[0]||null}) as CustomApi;setCustomApis(old=>old.map(x=>x.id===item.id?updated:x));setNotice({kind:'ok',text:'Modelo padrão e modelos habilitados de '+item.name+' foram salvos.'});resetCustomForm()}catch(error){setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao salvar seleção.'})}finally{setBusy(null)}}
  async function removeCustomApi(item:CustomApi){if(!window.confirm('Remover '+item.name+' e sua chave API salva?'))return;try{await ipc('ai:custom-api-remove',{id:item.id});setCustomApis(old=>old.filter(x=>x.id!==item.id));setNotice({kind:'ok',text:item.name+' removida.'})}catch(error){setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao remover API.'})}}


  return (
    <>
      <PageHeader title="Central de IA" subtitle="Gerencie provedores, modelos personalizados e IAs locais usados pelo CZAR." actions={
        <button onClick={() => void refresh()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs text-czar-muted hover:bg-czar-hover"><RefreshCw size={14}/> Atualizar</button>
      } />
      {notice && <div role="status" className={'mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ' + (notice.kind === 'ok' ? 'border-czar-ok/30 bg-czar-ok/10 text-czar-ok' : 'border-czar-danger/30 bg-czar-danger/10 text-czar-danger')}>{notice.kind === 'ok' ? <Check size={16}/> : <CircleAlert size={16}/>}<span>{notice.text}</span></div>}

      <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="Opção 1 · API oficial">
          <div className="mb-4 flex items-start gap-3">
            <div className="rounded-lg border border-czar-border bg-czar-bg p-2"><KeyRound size={19}/></div>
            <div><h2 className="text-sm font-medium">Conexão direta com o provedor</h2><p className="mt-1 text-xs leading-relaxed text-czar-muted">Conecte Claude, OpenAI, DeepSeek ou OpenRouter. O OpenRouter oferece uma API unificada para modelos de vários fornecedores; preços e modelos gratuitos variam por modelo e disponibilidade.</p></div>
          </div>
          {loading ? <div className="py-5 text-xs text-czar-muted">Carregando...</div> : <div className="space-y-3">
            {providers.map((provider) => (
              <section key={provider.id} className="rounded-lg border border-czar-border bg-black/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{provider.label}</p>
                    <a href={provider.id === 'deepseek' ? 'https://platform.deepseek.com/api_keys' : provider.id === 'openai' ? 'https://platform.openai.com/api-keys' : provider.id === 'openrouter' ? 'https://openrouter.ai/keys' : 'https://console.anthropic.com/settings/keys'} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] text-czar-muted underline decoration-czar-border underline-offset-2 transition-colors hover:text-czar-text hover:decoration-czar-text">Criar chave API <ExternalLink size={10}/></a>
                    <p className="mt-1 text-[11px] text-czar-muted">{provider.configured ? 'Chave salva •••• ' + provider.hint : 'Não configurado'}</p>
                  </div>
                  <span className={'rounded-full border px-2 py-1 text-[10px] ' + (provider.lastTestOk === true ? 'border-czar-ok/30 text-czar-ok' : provider.lastTestOk === false ? 'border-czar-danger/30 text-czar-danger' : 'border-czar-border text-czar-muted')}>{provider.lastTestOk === true ? 'Conectado' : provider.configured ? 'Salvo · não testado' : 'Pendente'}</span>
                </div>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <div className="relative min-w-0 flex-1">
                    <input aria-label={'Chave ' + provider.label} type={visible[provider.id] ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder={provider.configured ? 'Cole uma nova chave para substituir' : 'Cole sua API key'} value={keys[provider.id] ?? ''} onChange={(e) => setKeys((old) => ({ ...old, [provider.id]: e.target.value }))} className="w-full rounded-lg border border-czar-border bg-czar-bg py-2.5 pl-3 pr-10 text-xs outline-none focus:border-white/40"/>
                    <button type="button" aria-label="Mostrar ou ocultar chave" onClick={() => setVisible((old) => ({ ...old, [provider.id]: !old[provider.id] }))} className="absolute right-3 top-1/2 -translate-y-1/2 text-czar-faint hover:text-czar-text">{visible[provider.id] ? <EyeOff size={14}/> : <Eye size={14}/>}</button>
                  </div>
                  <button disabled={busy === provider.id} onClick={() => void save(provider)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-black hover:bg-zinc-200 disabled:opacity-50"><Save size={13}/> Salvar</button>
                  <button disabled={!provider.configured || busy === provider.id} onClick={() => void test(provider)} className="inline-flex items-center justify-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs hover:bg-czar-hover disabled:opacity-40"><Wifi size={13}/> Testar</button>
                  {provider.configured && <button disabled={busy === provider.id} onClick={() => void remove(provider)} aria-label={'Remover chave ' + provider.label} className="inline-flex items-center justify-center rounded-lg border border-czar-border px-3 py-2 text-czar-muted hover:border-czar-danger/50 hover:text-czar-danger disabled:opacity-40"><Trash2 size={13}/></button>}
                </div>
                {provider.lastTestMessage && <p className="mt-2 text-[11px] text-czar-muted">{provider.lastTestMessage}</p>}
              </section>
            ))}
          </div>}
          <div className="mt-4 rounded-lg border border-czar-border bg-black/20 p-3"><label className="block text-xs font-medium">Modelo padrão do OpenRouter</label><p className="mt-1 text-[10px] text-czar-muted">Informe o identificador exato do modelo no catálogo OpenRouter. A disponibilidade de modelos gratuitos pode mudar.</p><div className="mt-2 flex gap-2"><input value={openrouterModel} onChange={e=>{setOpenrouterModel(e.target.value);localStorage.setItem('czar.openrouter.model',e.target.value.trim())}} placeholder="ex.: deepseek/deepseek-chat-v3-0324:free" className="min-w-0 flex-1 rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs"/><a href="https://openrouter.ai/models" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-czar-border px-3 text-[10px] text-czar-muted">Modelos <ExternalLink size={10}/></a></div></div>
          <div className="mt-4 flex gap-2 border-t border-czar-border pt-3 text-[11px] leading-relaxed text-czar-muted"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-czar-ok"/> As chaves ficam no cofre criptografado do sistema operacional; o renderer não recebe os segredos.</div>
        </Card>

        <Card title="Opção 2 · APIs de terceiros">
          <div className="mb-4 flex items-start gap-3">
            <div className="rounded-lg border border-czar-border bg-czar-bg p-2"><Wifi size={19}/></div>
            <div><h2 className="text-sm font-medium">Conecte qualquer provedor compatível</h2><p className="mt-1 text-xs leading-relaxed text-czar-muted">Adicione APIs de terceiros por OpenAI-compatible, Anthropic, Gemini ou REST configurável. Após salvar, o CZAR fecha o cadastro, busca os modelos e habilita o primeiro modelo automaticamente.</p></div>
          </div>
          <div className="mb-3 flex justify-end"><button type="button" onClick={()=>setCustomFormOpen(old=>!old)} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs hover:bg-czar-hover">{customFormOpen?'Fechar cadastro':'Adicionar API'}</button></div>
          {customFormOpen&&<div className="rounded-lg border border-czar-border bg-black/20 p-3">
        <p className="mb-4 text-xs leading-relaxed text-czar-muted">Cadastre provedores com protocolos conhecidos ou configure uma API REST proprietária. Para APIs não padronizadas, informe como autenticar, como enviar o prompt e onde encontrar o texto retornado. A chave permanece no cofre seguro.</p>
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          <input value={customName} onChange={e=>setCustomName(e.target.value)} placeholder="Nome do provedor" className="min-w-0 rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"/>
          <select value={customFormat} onChange={e=>{const format=e.target.value as 'openai'|'anthropic'|'gemini'|'custom';setCustomFormat(format);if(format==='anthropic')setCustomUrl('https://api.anthropic.com/v1');else if(format==='gemini')setCustomUrl('https://generativelanguage.googleapis.com/v1beta');else if(format==='openai')setCustomUrl('https://api.example.com/v1');else setCustomUrl('https://api.example.com')}} className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"><option value="openai">OpenAI-compatible</option><option value="anthropic">Anthropic Messages</option><option value="gemini">Google Gemini</option><option value="custom">API REST personalizada</option></select>
          {customFormat!=='custom'&&<input value={customUrl} onChange={e=>setCustomUrl(e.target.value)} placeholder="URL base" className="min-w-0 rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"/>}
          <input type="password" autoComplete="off" value={customKey} onChange={e=>setCustomKey(e.target.value)} placeholder="Chave API (se necessária)" className="min-w-0 rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"/>
        </div>
        {customFormat==='custom'&&<div className="mt-3 space-y-3 rounded-lg border border-czar-border bg-black/20 p-3">
          <p className="text-xs font-semibold">Configuração HTTP da API</p>
          <div className="grid gap-2 md:grid-cols-[1fr_auto_1fr]"><label className="text-[10px] text-czar-muted">Endpoint de geração<input value={customRequestUrl} onChange={e=>setCustomRequestUrl(e.target.value)} placeholder="https://servidor.com/v1/generate" className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs text-czar-text"/></label><label className="text-[10px] text-czar-muted">Método<select value={customRequestMethod} onChange={e=>setCustomRequestMethod(e.target.value as 'POST'|'PUT'|'PATCH')} className="mt-1 rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs text-czar-text"><option>POST</option><option>PUT</option><option>PATCH</option></select></label><label className="text-[10px] text-czar-muted">Endpoint de listagem de modelos (opcional)<input value={customModelsUrl} onChange={e=>setCustomModelsUrl(e.target.value)} placeholder="https://servidor.com/v1/models" className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs text-czar-text"/></label></div>
          <div className="grid gap-2 md:grid-cols-2"><label className="text-[10px] text-czar-muted">Cabeçalhos HTTP · JSON<textarea value={customHeaders} onChange={e=>setCustomHeaders(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 font-mono text-[10px] text-czar-text"/></label><label className="text-[10px] text-czar-muted">Corpo da requisição · JSON<textarea value={customBody} onChange={e=>setCustomBody(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 font-mono text-[10px] text-czar-text"/></label></div>
          <div className="grid gap-2 md:grid-cols-3"><label className="text-[10px] text-czar-muted">Caminho JSON da resposta<input value={customResponsePath} onChange={e=>setCustomResponsePath(e.target.value)} placeholder="choices.0.message.content" className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs text-czar-text"/></label><label className="text-[10px] text-czar-muted">Caminho da lista de modelos<input value={customModelsPath} onChange={e=>setCustomModelsPath(e.target.value)} placeholder="data" className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs text-czar-text"/></label><label className="text-[10px] text-czar-muted">Caminho do ID do modelo<input value={customModelIdPath} onChange={e=>setCustomModelIdPath(e.target.value)} placeholder="id" className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs text-czar-text"/></label></div>
          <div className="grid gap-2 md:grid-cols-2"><label className="text-[10px] text-czar-muted">IDs de modelos (separados por vírgula ou linha)<textarea value={customManualModels} onChange={e=>setCustomManualModels(e.target.value)} rows={2} placeholder="modelo-1, modelo-2" className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs text-czar-text"/></label><label className="text-[10px] text-czar-muted">Modelo padrão<input value={customDefaultModelInput} onChange={e=>setCustomDefaultModelInput(e.target.value)} placeholder="ID exato do modelo" className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs text-czar-text"/></label></div>
          <p className="text-[10px] leading-relaxed text-czar-faint">Variáveis disponíveis no corpo: <code>{'{{model}}'}</code>, <code>{'{{system}}'}</code>, <code>{'{{user}}'}</code>, <code>{'{{maxOutputTokens}}'}</code>. Nos cabeçalhos: <code>{'{{apiKey}}'}</code>. O caminho da resposta aceita propriedades separadas por ponto e índices numéricos, por exemplo choices.0.message.content.</p>
        </div>}
        {editingCustomId&&customApis.find(api=>api.id===editingCustomId)?.models.length ? <div className="mt-3 rounded-lg border border-czar-border p-3"><p className="mb-2 text-xs font-semibold">Modelos habilitados para esta API</p><div className="grid gap-2 sm:grid-cols-2">{customApis.find(api=>api.id===editingCustomId)!.models.map(model=><label key={model.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-czar-border bg-czar-bg px-3 py-2"><input type="checkbox" checked={model.selected} onChange={e=>setCustomApis(old=>old.map(api=>api.id===editingCustomId?{...api,models:api.models.map(m=>m.id===model.id?{...m,selected:e.target.checked}:m)}:api))}/><span className="truncate text-[10px]">{model.name}</span></label>)}</div><label className="mt-3 block text-[10px] text-czar-muted">Modelo padrão<select value={customDefault[editingCustomId]??customApis.find(api=>api.id===editingCustomId)?.defaultModel??''} onChange={e=>setCustomDefault(old=>({...old,[editingCustomId]:e.target.value}))} className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs">{customApis.find(api=>api.id===editingCustomId)!.models.filter(model=>model.selected).map(model=><option key={model.id} value={model.id}>{model.name}</option>)}</select></label></div>:null}
        <div className="mt-3 flex justify-end gap-2"><button type="button" onClick={resetCustomForm} className="rounded-lg border border-czar-border px-3 py-2 text-xs">Cancelar</button><button disabled={busy==='custom-save'||customName.trim().length<2||(customFormat!=='custom'&&customKey.trim().length<8&&!editingCustomId)||(customFormat==='custom'?(!customRequestUrl.trim()||!customResponsePath.trim()):!customUrl.trim())} onClick={()=>void saveCustomApi()} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black disabled:opacity-40">{busy==='custom-save'?<LoaderCircle size={13} className="animate-spin"/>:<Save size={13}/>} {editingCustomId?'Salvar alterações':'Cadastrar API'}</button></div>
        <p className="mt-2 text-[10px] text-czar-faint">{editingCustomId?'Deixe a chave vazia para manter a chave já salva.':'A chave será guardada no cofre seguro.'} APIs REST precisam responder JSON.</p>
        </div>}
        <div className="mt-5 space-y-2">{customApis.length===0?<div className="rounded-lg border border-dashed border-czar-border p-5 text-center text-xs text-czar-faint">Nenhuma API de terceiros cadastrada.</div>:customApis.map(item=><section key={item.id} className="rounded-lg border border-czar-border bg-black/20 p-3"><div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-medium">{item.name}</p><span className={'rounded-full border px-2 py-0.5 text-[9px] '+(item.lastTestOk===true?'border-czar-ok/30 text-czar-ok':item.lastTestOk===false?'border-czar-danger/30 text-czar-danger':'border-czar-border text-czar-muted')}>{item.lastTestOk===true?'Conectado':item.lastTestOk===false?'Falha no teste':'Não testado'}</span></div><p className="mt-1 truncate text-[10px] text-czar-muted">{item.apiFormat.toUpperCase()} · {item.defaultModel||'Modelo padrão não definido'}</p><p className="mt-1 text-[10px] text-czar-faint">{item.credentialConfigured?'Chave salva ••••••••':'Sem chave salva'} · {item.models.filter(m=>m.selected).length} modelo(s) habilitado(s)</p>{item.lastTestMessage&&<p className="mt-1 text-[10px] text-czar-muted">{item.lastTestMessage}</p>}</div><div className="flex flex-wrap gap-2"><button disabled={busy==='custom-test-'+item.id} onClick={()=>void testCustomApi(item)} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-3 py-2 text-[10px] hover:bg-czar-hover disabled:opacity-40">{busy==='custom-test-'+item.id?<LoaderCircle size={12} className="animate-spin"/>:<Wifi size={12}/>} Testar</button><button onClick={()=>configureCustomApi(item)} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-3 py-2 text-[10px] hover:bg-czar-hover"><Pencil size={12}/> Configurar</button><button onClick={()=>void removeCustomApi(item)} className="rounded-lg border border-czar-border p-2 text-czar-muted hover:text-czar-danger" aria-label={'Remover '+item.name}><Trash2 size={12}/></button></div></div></section>)}</div>
        </Card>
      </div>

      <Card title="IAs locais do computador">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-lg border border-czar-border bg-czar-bg p-2"><Cpu size={20}/></div>
            <div><h2 className="text-sm font-medium">Modelos locais sem chave de API</h2><p className="mt-1 max-w-2xl text-xs leading-relaxed text-czar-muted">O CZAR procura modelos já instalados e expostos por Ollama, LM Studio, Jan ou llama.cpp. Os modelos continuam no seu computador; o CZAR apenas se conecta ao servidor local.</p></div>
          </div>
          <button disabled={scanningLocal} onClick={()=>void scanLocal()} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-black disabled:opacity-50">{scanningLocal?<LoaderCircle size={14} className="animate-spin"/>:<Search size={14}/>} {scanningLocal?'Procurando agentes...':'Procurar IAs no computador'}</button>
        </div>

        {scanningLocal&&<div className="mt-4 flex items-center gap-3 rounded-lg border border-czar-border bg-black/20 p-4"><LoaderCircle size={18} className="animate-spin text-czar-muted"/><div><p className="text-xs font-medium">Procurando agentes de IA no seu computador...</p><p className="mt-1 text-[10px] text-czar-faint">Verificando Ollama, LM Studio, Jan e servidores compatíveis.</p></div></div>}

        {localCandidates.length>0&&<div className="mt-4 space-y-2"><p className="text-[11px] font-semibold uppercase tracking-wide text-czar-muted">Modelos encontrados · escolha quais adicionar</p>{localCandidates.map(candidate=><div key={candidate.id} className="flex flex-col gap-3 rounded-lg border border-czar-border bg-black/20 p-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-xs font-medium">{candidate.modelName}</p><span className="rounded-full border border-czar-ok/30 px-2 py-0.5 text-[9px] text-czar-ok">Disponível</span></div><p className="mt-1 text-[10px] text-czar-muted">{candidate.engine} · {candidate.modelId}{candidate.sizeLabel?' · '+candidate.sizeLabel:''}</p><p className="mt-1 truncate text-[9px] text-czar-faint">{candidate.baseUrl}</p><input aria-label={'Nome no CZAR para '+candidate.modelName} value={localNames[candidate.id]??candidate.modelName} onChange={e=>setLocalNames(old=>({...old,[candidate.id]:e.target.value}))} placeholder="Como você vai chamar essa IA?" className="mt-2 w-full max-w-md rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none focus:border-white/40"/></div>
          <button disabled={busy==='local-add-'+candidate.id||!((localNames[candidate.id]??candidate.modelName).trim().length>=2)} onClick={()=>void addLocal(candidate)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-3 py-2.5 text-xs font-semibold text-black disabled:opacity-40">{busy==='local-add-'+candidate.id?<LoaderCircle size={13} className="animate-spin"/>:<Save size={13}/>} Adicionar ao CZAR</button>
        </div>)}</div>}

        <div className="mt-5 border-t border-czar-border pt-4">
          <div className="mb-3 flex items-center justify-between gap-2"><div><p className="text-[11px] font-semibold uppercase tracking-wide text-czar-muted">IAs locais cadastradas</p><p className="mt-1 text-[10px] text-czar-faint">{localAgents.filter(agent=>agent.enabled).length} ativa(s) · {localAgents.length} cadastrada(s)</p></div><button onClick={()=>void refresh()} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-2.5 py-1.5 text-[10px] text-czar-muted hover:bg-czar-hover"><RefreshCw size={11}/> Atualizar lista</button></div>
          {localAgents.length===0?<div className="rounded-lg border border-dashed border-czar-border bg-black/10 px-4 py-6 text-center"><Cpu size={22} className="mx-auto text-czar-faint"/><p className="mt-2 text-xs text-czar-muted">Nenhuma IA local adicionada ainda.</p><p className="mt-1 text-[10px] text-czar-faint">Use “Procurar IAs no computador” para localizar seus modelos.</p></div>:<div className="space-y-2">{localAgents.map(agent=><section key={agent.id} className="rounded-lg border border-czar-border bg-black/20 p-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-medium">{agent.name}</p><span className={'rounded-full border px-2 py-0.5 text-[9px] '+(agent.enabled?'border-czar-ok/30 text-czar-ok':'border-czar-border text-czar-muted')}>{agent.enabled?'Ativa no CZAR':'Desativada'}</span><span className={'rounded-full border px-2 py-0.5 text-[9px] '+(agent.lastTestOk===true?'border-czar-ok/30 text-czar-ok':agent.lastTestOk===false?'border-czar-danger/30 text-czar-danger':'border-czar-border text-czar-muted')}>{agent.lastTestOk===true?'Teste aprovado':agent.lastTestOk===false?'Teste falhou':'Não testada'}</span></div><p className="mt-1 text-[10px] text-czar-muted">{agent.engine} · {agent.modelName}</p><p className="mt-1 truncate text-[9px] text-czar-faint">{agent.modelId} · {agent.baseUrl}</p>{agent.lastTestMessage&&<p className="mt-2 text-[10px] text-czar-muted">{agent.lastTestMessage}</p>}</div>
              <div className="flex flex-wrap items-center gap-2"><button disabled={busy==='local-'+agent.id} onClick={()=>void testLocal(agent)} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-2.5 py-2 text-[10px] hover:bg-czar-hover disabled:opacity-40"><Wifi size={12}/> Testar</button><button onClick={()=>void renameLocal(agent)} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-2.5 py-2 text-[10px] hover:bg-czar-hover"><Pencil size={12}/> Renomear</button><button disabled={busy==='local-'+agent.id} onClick={()=>void toggleLocal(agent)} className={'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[10px] disabled:opacity-40 '+(agent.enabled?'border-czar-ok/30 text-czar-ok':'border-czar-border text-czar-muted')}><Power size={12}/>{agent.enabled?'Desativar':'Ativar'}</button><button onClick={()=>void removeLocal(agent)} className="rounded-lg border border-czar-border p-2 text-czar-muted hover:border-czar-danger/40 hover:text-czar-danger" aria-label={'Remover '+agent.name}><Trash2 size={12}/></button></div>
            </div>
          </section>)}</div>}
        </div>
        <div className="mt-4 flex gap-2 border-t border-czar-border pt-3 text-[10px] leading-relaxed text-czar-muted"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-czar-ok"/> Os modelos locais são cadastrados no banco do CZAR. Você pode manter vários ativos; durante uma tarefa, o CZAR tenta os agentes ativos em sequência se um deles não responder. Nenhuma chave de API é necessária.</div>
      </Card>


      <Card title="Sobre as conexões de IA"><p className="text-xs leading-relaxed text-czar-muted">As APIs fornecem os modelos usados para gerar roteiros, analisar referências e produzir conteúdo. As chaves ficam no cofre seguro do sistema operacional.</p></Card>
    </>
  )
}
