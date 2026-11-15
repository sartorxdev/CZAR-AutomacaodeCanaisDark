import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@czar/database'
import { createCustomAiProvidersService } from '../../apps/desktop/electron/main/services/custom-ai-providers'

function setup(){
  const sqlite=new Database(':memory:')
  sqlite.exec("CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0)")
  const db=drizzle(sqlite,{schema})
  const secrets=new Map<string,string>()
  const vault={save:async(id:string,key:string)=>{secrets.set(id,key)},read:async(id:string)=>secrets.get(id)??null,remove:async(id:string)=>{secrets.delete(id)}}
  return {service:createCustomAiProvidersService(db,vault),secrets,close:()=>sqlite.close()}
}
afterEach(()=>vi.restoreAllMocks())
describe('APIs personalizadas da Central de IA',()=>{
  it('cadastra API sem gravar chave no registro de configuração e descobre modelos',async()=>{
    const {service,secrets,close}=setup()
    vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({data:[{id:'model-a'},{id:'model-b'}]}),{status:200}))
    try{
      const item=await service.save({name:'Meu gateway',baseUrl:'https://api.example.com/v1',apiKey:'secret-api-key-123',apiFormat:'openai'})
      expect(secrets.get('custom_'+item.id)).toBe('secret-api-key-123')
      expect(JSON.stringify(service.list())).not.toContain('secret-api-key-123')
      const discovered=await service.discover(item.id)
      expect(discovered.models.map(x=>x.id)).toEqual(['model-a','model-b'])
      expect(String(vi.mocked(fetch).mock.calls[0][0])).toBe('https://api.example.com/v1/models')
    }finally{close()}
  })
  it('exige pelo menos um modelo selecionado e um modelo padrão',async()=>{
    const {service,close}=setup()
    vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({data:[{id:'model-a'}]}),{status:200}))
    try{
      const item=await service.save({name:'Meu gateway',baseUrl:'https://api.example.com/v1',apiKey:'secret-api-key-123',apiFormat:'openai'})
      await service.discover(item.id)
      expect(()=>service.selectModels(item.id,[],null)).toThrow(/Selecione pelo menos/)
      const saved=service.selectModels(item.id,['model-a'],null)
      expect(saved.defaultModel).toBe('model-a')
      expect(saved.models[0].selected).toBe(true)
      const changed=service.selectModels(item.id,['model-a'],'modelo-antigo')
      expect(changed.defaultModel).toBe('model-a')
      expect(changed.models[0].selected).toBe(true)
    }finally{close()}
  })
  it('recusa HTTP público e URLs com credenciais embutidas',async()=>{
    const {service,close}=setup()
    try{
      await expect(service.save({name:'Gateway',baseUrl:'http://api.example.com/v1',apiKey:'secret-api-key-123',apiFormat:'openai'})).rejects.toThrow(/HTTPS/)
      await expect(service.save({name:'Gateway',baseUrl:'https://user:pass@example.com/v1',apiKey:'secret-api-key-123',apiFormat:'openai'})).rejects.toThrow(/não pode conter/)
    }finally{close()}
  })

  it('descobre modelos no catálogo Anthropic usando autenticação própria',async()=>{
    const {service,close}=setup()
    const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({data:[{id:'claude-sonnet'},{id:'claude-haiku'}]}),{status:200}))
    try{const item=await service.save({name:'Anthropic custom',baseUrl:'https://api.anthropic.com/v1',apiKey:'secret-api-key-123',apiFormat:'anthropic'});const found=await service.discover(item.id);expect(found.models).toHaveLength(2);expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({'x-api-key':'secret-api-key-123','anthropic-version':'2023-06-01'})}finally{close()}
  })
  it('descobre apenas modelos Gemini com geração de conteúdo',async()=>{
    const {service,close}=setup()
    const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({models:[{name:'models/gemini-flash',supportedGenerationMethods:['generateContent']},{name:'models/embedding',supportedGenerationMethods:['embedContent']}]}),{status:200}))
    try{const item=await service.save({name:'Gemini custom',baseUrl:'https://generativelanguage.googleapis.com/v1beta',apiKey:'secret-api-key-123',apiFormat:'gemini'});const found=await service.discover(item.id);expect(found.models.map(x=>x.id)).toEqual(['models/gemini-flash']);expect(String(fetchMock.mock.calls[0][0])).toContain('/models?key=secret-api-key-123')}finally{close()}
  })

  it('cadastra API REST proprietária com modelos manuais e testa requisição configurada',async()=>{
    const {service,secrets,close}=setup()
    const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({result:{answer:'{"ok":true}'}}),{status:200}))
    try{
      const item=await service.save({name:'API proprietária',baseUrl:'https://vendor.example',apiKey:'secret-api-key-123',apiFormat:'custom',requestUrl:'https://vendor.example/v2/generate',requestMethod:'POST',headersTemplate:'{"Authorization":"Token {{apiKey}}","Content-Type":"application/json"}',bodyTemplate:'{"engine":"{{model}}","prompt":"{{system}} {{user}}","limit":{{maxOutputTokens}}}',responsePath:'result.answer',manualModels:'engine-alpha\nengine-beta',defaultModel:'engine-alpha'})
      expect(item.models.map(x=>x.id)).toEqual(['engine-alpha','engine-beta'])
      expect(secrets.get('custom_'+item.id)).toBe('secret-api-key-123')
      const result=await service.test(item.id)
      expect(result.ok).toBe(true)
      expect(String(fetchMock.mock.calls[0][0])).toBe('https://vendor.example/v2/generate')
      expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({Authorization:'Token secret-api-key-123'})
      expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({engine:'engine-alpha',limit:100})
    }finally{close()}
  })

  it('permite API REST pública sem chave quando a autenticação não é necessária',async()=>{
    const {service,secrets,close}=setup()
    const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({output:'{"ok":true}'}),{status:200}))
    try{
      const item=await service.save({name:'API pública',baseUrl:'https://public.example',apiKey:'',apiFormat:'custom',requestUrl:'https://public.example/generate',headersTemplate:'{"Content-Type":"application/json"}',bodyTemplate:'{"model":"{{model}}","prompt":"{{user}}"}',responsePath:'output',manualModels:'public-model'})
      expect(item.models[0].id).toBe('public-model')
      expect(secrets.has('custom_'+item.id)).toBe(false)
      const result=await service.test(item.id)
      expect(result.ok).toBe(true)
      expect(fetchMock.mock.calls[0][1]?.headers).not.toHaveProperty('Authorization')
    }finally{close()}
  })
  it('descobre modelos por endpoint e caminhos JSON configuráveis',async()=>{
    const {service,close}=setup()
    const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({payload:{items:[{code:'alpha'},{code:'beta'}]}}),{status:200}))
    try{
      const item=await service.save({name:'API catalogada',baseUrl:'https://vendor.example',apiKey:'secret-api-key-123',apiFormat:'custom',requestUrl:'https://vendor.example/run',responsePath:'result.text',modelsUrl:'https://vendor.example/catalog',modelsPath:'payload.items',modelIdPath:'code',manualModels:'fallback-model'})
      const found=await service.discover(item.id)
      expect(found.models.map(x=>x.id)).toEqual(['alpha','beta'])
      expect(String(fetchMock.mock.calls[0][0])).toBe('https://vendor.example/catalog')
    }finally{close()}
  })
  it('mantém a chave salva ao editar nome, URL e modelo padrão sem informar uma nova chave',async()=>{
    const {service,secrets,close}=setup()
    try{
      const item=await service.save({name:'Gateway original',baseUrl:'https://api.example.com/v1',apiKey:'secret-api-key-123',apiFormat:'openai'})
      const edited=await service.save({id:item.id,name:'NightRouter',baseUrl:'https://api.nightrouter.ai/v1',apiKey:'',apiFormat:'openai'})
      expect(edited.name).toBe('NightRouter')
      expect(secrets.get('custom_'+item.id)).toBe('secret-api-key-123')
    }finally{close()}
  })
  it('remove o provedor e a chave correspondente',async()=>{
    const {service,secrets,close}=setup()
    try{const item=await service.save({name:'Gateway',baseUrl:'https://api.example.com/v1',apiKey:'secret-api-key-123',apiFormat:'openai'});await service.remove(item.id);expect(service.list()).toEqual([]);expect(secrets.has('custom_'+item.id)).toBe(false)}finally{close()}
  })
})
