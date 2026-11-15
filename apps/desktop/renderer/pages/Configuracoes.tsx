import { useCallback, useEffect, useState } from 'react'
import { Check, CircleAlert, CloudDownload, Eye, EyeOff, KeyRound, LoaderCircle, RefreshCw, Search, Save, ShieldCheck, Trash2, Wifi, Video, Unlink } from 'lucide-react'
import { ipc } from '../hooks/useIpc'
import { Card, PageHeader } from '../components/ui'
import { useChannelWorkspace } from '../contexts/ChannelWorkspace'

type Provider = {
  id: 'anthropic' | 'openai' | 'deepseek' | 'openrouter' | 'elevenlabs' | 'pexels' | 'pixabay' | 'youtube'
  label: string
  credentialLabel: string
  configured: boolean
  hint: string | null
  lastTestedAt: string | null
  lastTestOk: boolean | null
  lastTestMessage: string | null
}
type Backup = { name: string; sizeBytes: number; mtimeMs: number }
type YouTubeAccount = { googleSub:string; email:string; channelId:string; channelTitle:string; handle:string|null; avatarUrl?:string|null; connectedAt:string }
type OAuthStatus = { configured:boolean; clientIdHint:string|null; source:'built-in'|'custom'|'missing' }

export default function Configuracoes() {
  const {refreshChannels}=useChannelWorkspace()
  const [providers, setProviders] = useState<Provider[]>([])
  const [keys, setKeys] = useState<Record<string, string>>({})
  const [visible, setVisible] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [backups, setBackups] = useState<Backup[]>([])
  const [loading, setLoading] = useState(true)
  const [oauthClientId, setOauthClientId] = useState('')
  const [oauthClientSecret, setOauthClientSecret] = useState('')
  const [oauthStatus, setOauthStatus] = useState<OAuthStatus>({ configured:false, clientIdHint:null, source:'missing' })
  const [youtubeAccounts, setYoutubeAccounts] = useState<YouTubeAccount[]>([])
  const [cleanup, setCleanup] = useState<{items:Array<{name:string;category:'temp'|'orphan-asset'|'orphan-output';sizeBytes:number;modifiedAt:number}>;totalBytes:number;count:number}|null>(null)
  const [cleanupBusy, setCleanupBusy] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [items, savedBackups, oauth, accounts] = await Promise.all([ipc('settings:providers'), ipc('settings:backup-list'), ipc('youtube:oauth-config-status'), ipc('youtube:oauth-accounts')])
      setProviders(items.filter((item) => item.id !== 'anthropic' && item.id !== 'openai' && item.id !== 'deepseek' && item.id !== 'openrouter'))
      setBackups(savedBackups)
      setOauthStatus(oauth)
      setYoutubeAccounts(accounts)
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Não foi possível carregar as configurações.' })
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  async function save(provider: Provider) {
    const apiKey = keys[provider.id]?.trim()
    if (!apiKey) { setNotice({ kind: 'error', text: 'Digite a chave antes de salvar.' }); return }
    setBusy(provider.id)
    setNotice(null)
    try {
      await ipc('settings:save-credential', { provider: provider.id, apiKey })
      setKeys((old) => ({ ...old, [provider.id]: '' }))
      setNotice({ kind: 'ok', text: `Chave de ${provider.label} salva no armazenamento seguro do sistema.` })
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Falha ao salvar a chave.' })
    } finally { setBusy(null) }
  }

  async function test(provider: Provider) {
    setBusy(provider.id)
    setNotice(null)
    try {
      const result = await ipc('settings:test-provider', { provider: provider.id })
      setNotice({ kind: result.ok ? 'ok' : 'error', text: `${provider.label}: ${result.message}` })
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Falha ao testar conexão.' })
    } finally { setBusy(null) }
  }

  async function remove(provider: Provider) {
    if (!window.confirm(`Remover a chave armazenada de ${provider.label}?`)) return
    setBusy(provider.id)
    try {
      await ipc('settings:remove-credential', { provider: provider.id })
      setNotice({ kind: 'ok', text: `Chave de ${provider.label} removida.` })
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Falha ao remover a chave.' })
    } finally { setBusy(null) }
  }

  async function saveOAuthConfig() {
    setBusy('oauth-config'); setNotice(null)
    try {
      await ipc('youtube:oauth-config-save', { clientId:oauthClientId, clientSecret:oauthClientSecret })
      setOauthClientSecret(''); setNotice({kind:'ok',text:'Credenciais OAuth salvas no armazenamento seguro.'}); await refresh()
    } catch(error) { setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao salvar OAuth.'}) }
    finally { setBusy(null) }
  }

  async function connectYouTube() {
    setBusy('oauth-connect'); setNotice({kind:'ok',text:'O navegador será aberto para autorizar a conta Google.'})
    try {
      const result = await ipc('youtube:oauth-connect')
      setNotice({kind:'ok',text:`Canal conectado: ${result.account.channelTitle} (${result.account.email}).`}); await Promise.all([refresh(),refreshChannels()])
    } catch(error) { setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao conectar conta YouTube.'}) }
    finally { setBusy(null) }
  }

  async function disconnectYouTube(account:YouTubeAccount) {
    if(!window.confirm(`Desconectar ${account.email} do CZAR? Todos os canais dessa conta Google serão desconectados.`)) return
    setBusy('oauth-disconnect');
    try { await ipc('youtube:oauth-disconnect',{googleSub:account.googleSub}); setNotice({kind:'ok',text:'Conta desconectada.'}); await Promise.all([refresh(),refreshChannels()]) }
    catch(error) { setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao desconectar conta.'}) }
    finally { setBusy(null) }
  }

  async function scanCleanup() {
    setCleanupBusy(true)
    try { const result=await ipc('settings:cleanup-scan'); setCleanup(result); setNotice({kind:'ok',text:result.count ? 'Encontrados '+result.count+' itens temporários ou órfãos.' : 'Nenhum arquivo de lixo encontrado.'}) }
    catch(error){setNotice({kind:'error',text:error instanceof Error?error.message:'Falha ao procurar arquivos.'})}
    finally{setCleanupBusy(false)}
  }

  async function runCleanup() {
    if(!cleanup?.count)return
    if(!window.confirm('Excluir '+cleanup.count+' arquivos identificados e liberar até '+formatBytes(cleanup.totalBytes)+'? Arquivos da Biblioteca em uso e produções ativas serão preservados.'))return
    setCleanupBusy(true)
    try{const result=await ipc('settings:cleanup-run');setNotice({kind:'ok',text:'Limpeza concluída: '+result.removed+' itens removidos, '+formatBytes(result.freedBytes)+' liberados.'});const fresh=await ipc('settings:cleanup-scan');setCleanup(fresh)}
    catch(error){setNotice({kind:'error',text:error instanceof Error?error.message:'Falha na limpeza.'})}
    finally{setCleanupBusy(false)}
  }

  async function createBackup() {
    setBusy('backup')
    try {
      const backup = await ipc('settings:backup-create')
      setNotice({ kind: 'ok', text: `Backup criado: ${backup.name}` })
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Falha ao criar backup.' })
    } finally { setBusy(null) }
  }

  const formatBytes = (bytes: number) => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

  return (
    <>
      <PageHeader title="Configurações" subtitle="Gerencie integrações auxiliares do CZAR. As conexões de modelos de IA ficam exclusivamente na Central de IA." actions={
        <button onClick={() => void refresh()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs text-czar-muted hover:bg-czar-hover"><RefreshCw size={14}/> Atualizar</button>
      } />
      {notice && <div role="status" className={`mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${notice.kind === 'ok' ? 'border-czar-ok/30 bg-czar-ok/10 text-czar-ok' : 'border-czar-danger/30 bg-czar-danger/10 text-czar-danger'}`}>{notice.kind === 'ok' ? <Check size={16}/> : <CircleAlert size={16}/>}<span>{notice.text}</span></div>}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Card title="Integrações e serviços">
            <div className="mb-4 flex items-center gap-2 text-xs text-czar-muted"><ShieldCheck size={15}/> Credenciais protegidas pelo sistema operacional. O CZAR nunca exibe a chave completa.</div>
            {loading ? <div className="flex items-center gap-2 py-8 text-sm text-czar-muted"><LoaderCircle className="animate-spin" size={16}/> Carregando provedores...</div> :
              <div className="space-y-3">
                {providers.map((provider) => (
                  <section key={provider.id} className="rounded-lg border border-czar-border bg-black/30 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div><h3 className="text-sm font-medium">{provider.label}</h3><p className="mt-1 text-xs text-czar-muted">{provider.configured ? `Chave salva •••• ${provider.hint}` : 'Não configurado'}</p></div>
                      <span className={`rounded-full border px-2.5 py-1 text-[10px] ${provider.lastTestOk === true ? 'border-czar-ok/30 text-czar-ok' : provider.lastTestOk === false ? 'border-czar-danger/30 text-czar-danger' : provider.configured ? 'border-czar-border text-czar-muted' : 'border-czar-border text-czar-faint'}`}>{provider.lastTestOk === true ? 'Conectado' : provider.lastTestOk === false ? 'Falha no teste' : provider.configured ? 'Salvo • não testado' : 'Pendente'}</span>
                    </div>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <div className="relative min-w-0 flex-1">
                        <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 text-czar-faint" size={15}/>
                        <input aria-label={`Chave ${provider.label}`} type={visible[provider.id] ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder={provider.configured ? 'Cole uma nova chave para substituir' : provider.credentialLabel} value={keys[provider.id] ?? ''} onChange={(e) => setKeys((old) => ({ ...old, [provider.id]: e.target.value }))} className="w-full rounded-lg border border-czar-border bg-czar-bg py-2.5 pl-9 pr-10 text-xs outline-none focus:border-white/40" />
                        <button type="button" aria-label="Mostrar ou ocultar chave" onClick={() => setVisible((old) => ({ ...old, [provider.id]: !old[provider.id] }))} className="absolute right-3 top-1/2 -translate-y-1/2 text-czar-faint hover:text-czar-text">{visible[provider.id] ? <EyeOff size={15}/> : <Eye size={15}/>}</button>
                      </div>
                      <button disabled={busy === provider.id} onClick={() => void save(provider)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-black hover:bg-zinc-200 disabled:opacity-50"><Save size={14}/> Salvar</button>
                      <button disabled={!provider.configured || busy === provider.id} onClick={() => void test(provider)} className="inline-flex items-center justify-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs hover:bg-czar-hover disabled:opacity-40"><Wifi size={14}/> Testar</button>
                      {provider.configured && <button disabled={busy === provider.id} onClick={() => void remove(provider)} aria-label={`Remover chave ${provider.label}`} className="inline-flex items-center justify-center rounded-lg border border-czar-border px-3 py-2 text-czar-muted hover:border-czar-danger/50 hover:text-czar-danger disabled:opacity-40"><Trash2 size={14}/></button>}
                    </div>
                    {provider.lastTestMessage && <p className="mt-2 text-xs text-czar-muted">{provider.lastTestMessage}{provider.lastTestedAt ? ` • ${new Date(provider.lastTestedAt).toLocaleString()}` : ''}</p>}
                  </section>
                ))}
              </div>
            }
          </Card>
          <Card title="Conexão OAuth do YouTube">
            <div className="mb-4 flex items-start gap-3 rounded-lg border border-czar-border bg-black/30 p-3">
              <Video size={20} className="mt-0.5 shrink-0 text-czar-text"/>
              <div><p className="text-xs font-medium">Autorização oficial Google</p><p className="mt-1 text-[11px] leading-relaxed text-czar-muted">O CZAR usa a autorização oficial do Google em uma janela do navegador e retorna automaticamente ao aplicativo. Os tokens de acesso e renovação são criptografados no armazenamento seguro do sistema.</p></div>
            </div>
            {oauthStatus.source === 'built-in' ? <div className="rounded-lg border border-czar-ok/30 bg-czar-ok/5 p-3 text-xs text-czar-ok"><div className="flex items-center gap-2 font-medium"><Check size={14}/> Conexão Google pronta</div><p className="mt-1 text-[11px] leading-relaxed text-czar-muted">As credenciais oficiais já vêm configuradas no CZAR. Basta clicar em “Conectar YouTube” e autorizar seu canal no Google.</p></div> : oauthStatus.source === 'missing' ? <div className="rounded-lg border border-czar-border bg-black/20 p-3"><div className="flex items-center gap-2 text-xs font-medium text-czar-text"><Video size={14}/> Integração oficial em preparação</div><p className="mt-1 text-[11px] leading-relaxed text-czar-muted">A conexão simplificada será ativada quando as credenciais oficiais do aplicativo CZAR forem integradas à versão. Você não precisa criar um projeto Google Cloud nem inserir chaves aqui.</p><p className="mt-2 text-[10px] text-czar-faint">Status: aguardando configuração oficial do CZAR.</p></div> : <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[11px] text-czar-muted">OAuth Client ID<input value={oauthClientId} onChange={e=>setOauthClientId(e.target.value)} placeholder="…apps.googleusercontent.com" autoComplete="off" className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs text-czar-text outline-none focus:border-white/40"/></label>
                <label className="text-[11px] text-czar-muted">OAuth Client Secret<input value={oauthClientSecret} onChange={e=>setOauthClientSecret(e.target.value)} type="password" autoComplete="new-password" placeholder={oauthStatus.configured?'Salvo • informe para substituir':'Cole o Client Secret'} className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs text-czar-text outline-none focus:border-white/40"/></label>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="text-[10px] text-czar-faint">{oauthStatus.configured?`Credenciais configuradas · ${oauthStatus.clientIdHint}`:'OAuth ainda não configurado'}</p><button disabled={busy!==null||!oauthClientId.trim()||!oauthClientSecret.trim()} onClick={()=>void saveOAuthConfig()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-[11px] font-medium disabled:opacity-40"><Save size={13}/>{busy==='oauth-config'?'Salvando…':'Salvar credenciais'}</button></div>
            </>}
            <div className="mt-4 border-t border-czar-border pt-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-medium">Canais autorizados</p><p className="mt-1 text-[10px] text-czar-muted">Todos os canais disponíveis nessa conta Google serão adicionados à lista de canais do CZAR.</p></div><button disabled={!oauthStatus.configured||busy!==null} onClick={()=>void connectYouTube()} className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-[11px] font-semibold text-black disabled:opacity-40"><Video size={14}/>{busy==='oauth-connect'?'Aguardando autorização…':'Conectar YouTube'}</button></div>
              {youtubeAccounts.length===0?<p className="mt-3 rounded-lg border border-dashed border-czar-border p-4 text-center text-[11px] text-czar-faint">Nenhuma conta conectada.</p>:<div className="mt-3 space-y-2">{youtubeAccounts.map(account=><div key={account.channelId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-czar-border bg-black/30 p-3"><div className="min-w-0"><p className="truncate text-xs font-medium">{account.channelTitle}</p><p className="mt-1 truncate text-[10px] text-czar-muted">{account.email} · {account.handle??account.channelId}</p><p className="mt-1 text-[9px] text-czar-faint">Conectado em {new Date(account.connectedAt).toLocaleString()}</p></div><button disabled={busy!==null} onClick={()=>void disconnectYouTube(account)} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-2.5 py-2 text-[10px] text-czar-muted hover:text-czar-danger disabled:opacity-40"><Unlink size={12}/> Desconectar</button></div>)}</div>}
            </div>
          </Card>
          <Card title="Limpeza de arquivos">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-sm font-medium">Procurar lixo no computador</p><p className="mt-1 text-xs text-czar-muted">Identifica arquivos temporários antigos do renderizador, downloads sem registro e vídeos/miniaturas órfãos. Não remove arquivos da Biblioteca que estejam em uso.</p></div>
              <button disabled={cleanupBusy} onClick={()=>void scanCleanup()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs hover:bg-czar-hover disabled:opacity-50"><Search size={14}/>{cleanupBusy?'Verificando…':'Procurar lixo'}</button>
            </div>
            {cleanup&&<div className="mt-4 rounded-lg border border-czar-border bg-black/20 p-3">
              <div className="flex items-center justify-between gap-2"><div><p className="text-xs font-medium">{cleanup.count} itens encontrados</p><p className="mt-1 text-[11px] text-czar-muted">Até {formatBytes(cleanup.totalBytes)} recuperáveis</p></div><button disabled={cleanupBusy||cleanup.count===0} onClick={()=>void runCleanup()} className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black disabled:opacity-40"><Trash2 size={13}/> Limpar arquivos</button></div>
              {cleanup.items.length>0&&<div className="mt-3 max-h-48 space-y-2 overflow-y-auto border-t border-czar-border pt-3">{cleanup.items.slice(0,30).map((item,index)=><div key={item.name+index} className="flex items-center justify-between gap-3 text-[10px]"><span className="min-w-0 truncate text-czar-muted">{item.name}<span className="ml-2 text-czar-faint">{item.category==='temp'?'Temporário':item.category==='orphan-asset'?'Download órfão':'Vídeo órfão'}</span></span><span className="shrink-0 tabular-nums text-czar-faint">{formatBytes(item.sizeBytes)}</span></div>)}</div>}
            </div>}
          </Card>
          <Card title="Banco de dados e backups">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-sm font-medium">Backup local</p><p className="mt-1 text-xs text-czar-muted">Cria uma cópia consistente do banco. São mantidas as 10 cópias mais recentes.</p></div>
              <button disabled={busy === 'backup'} onClick={() => void createBackup()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs hover:bg-czar-hover disabled:opacity-50"><CloudDownload size={14}/> Criar backup</button>
            </div>
            {backups.length > 0 && <div className="mt-4 divide-y divide-czar-border border-t border-czar-border">{backups.map((backup) => <div key={backup.name} className="flex items-center justify-between gap-3 py-2.5 text-xs"><span className="truncate text-czar-muted">{backup.name}</span><span className="shrink-0 text-czar-faint">{formatBytes(backup.sizeBytes)}</span></div>)}</div>}
            {backups.length === 0 && <p className="mt-4 border-t border-czar-border pt-3 text-xs text-czar-faint">Nenhum backup criado ainda.</p>}
          </Card>
        </div>
        <aside className="space-y-4">
          <Card title="Segurança">
            <ul className="space-y-3 text-xs leading-relaxed text-czar-muted">
              <li className="flex gap-2"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-czar-ok"/> Chaves criptografadas pelo Keychain no macOS e pelo mecanismo protegido do Windows.</li>
              <li className="flex gap-2"><KeyRound size={15} className="mt-0.5 shrink-0 text-czar-ok"/> Segredos nunca são enviados ao renderer nem escritos nos logs.</li>
              <li className="flex gap-2"><Wifi size={15} className="mt-0.5 shrink-0 text-czar-ok"/> Testes fazem chamadas reais aos endpoints oficiais dos provedores.</li>
            </ul>
          </Card>
          <Card title="Sobre os conectores">
            <p className="text-xs leading-relaxed text-czar-muted">Anthropic e ElevenLabs habilitam geração de texto e voz. Pexels e Pixabay habilitam pesquisa de mídia. A chave do YouTube Data API permite consultas públicas; publicação exige OAuth 2.0, que será configurado na etapa de integração do YouTube.</p>
          </Card>
        </aside>
      </div>
    </>
  )
}
