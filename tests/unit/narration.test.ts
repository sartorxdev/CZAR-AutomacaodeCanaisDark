import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '@czar/database'
import { createNarrationService } from '../../apps/desktop/electron/main/services/narration'

afterEach(()=>vi.restoreAllMocks())

describe('motor de narração ElevenLabs',()=>{
  it('lista vozes e consulta uso da conta sem expor a chave',async()=>{
    const fetchMock=vi.spyOn(globalThis,'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({voices:[{voice_id:'voice_123456',name:'Voz de teste',category:'premade',labels:{accent:'brazilian'},preview_url:'https://example.com/voice.mp3',available_for_tiers:['starter','creator']}]}),{status:200}))
      .mockResolvedValueOnce(new Response(JSON.stringify({character_count:1200,character_limit:10000,next_character_count_reset_unix:1800000000,tier:'starter'}),{status:200}))
      .mockResolvedValueOnce(new Response(JSON.stringify({character_count:1200,character_limit:10000,next_character_count_reset_unix:1800000000,tier:'starter'}),{status:200}))
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    try{
      const service=createNarrationService(handle.db,async()=>'eleven-secret-key',join(tmpdir(),'czar-audio-unused'))
      const voices=await service.listVoices()
      const usage=await service.usage()
      expect(voices[0].name).toBe('Voz de teste')
      expect(usage.characterCount).toBe(1200)
      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(JSON.stringify(voices)+JSON.stringify(usage)).not.toContain('eleven-secret-key')
    }finally{handle.close()}
  })


  it('não oferece vozes restritas a contas gratuitas',async()=>{
    vi.spyOn(globalThis,'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({voices:[
        {voice_id:'premade_123456',name:'Voz padrão',category:'premade',labels:{language:'pt'},available_for_tiers:['free','starter']},
        {voice_id:'paid__123456',name:'Voz paga',category:'professional',labels:{language:'pt'},available_for_tiers:['creator','pro'],sharing:{free_users_allowed:false}},
        {voice_id:'shared_123456',name:'Voz compartilhada',category:'professional',labels:{language:'pt'},available_for_tiers:['creator'],sharing:{free_users_allowed:true}}
      ]}),{status:200}))
      .mockResolvedValueOnce(new Response(JSON.stringify({character_count:0,character_limit:10000,tier:'free'}),{status:200}))
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    try{
      const service=createNarrationService(handle.db,async()=>'eleven-secret-key',join(tmpdir(),'czar-audio-unused'))
      const voices=await service.listVoices()
      expect(voices.map(v=>v.voiceId)).toEqual(['premade_123456','shared_123456'])
      expect(voices.every(v=>v.eligible)).toBe(true)
    }finally{handle.close()}
  })

  it('gera áudio, registra na biblioteca e permite leitura segura do arquivo',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'czar-narration-'))
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    const audio=Buffer.from([73,68,51,4,5,6,7,8])
    vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response(audio,{status:200,headers:{'content-type':'audio/mpeg'}}))
    try{
      const service=createNarrationService(handle.db,async()=>'eleven-test-key',dir)
      const input={text:'Este é um teste de narração.',voiceId:'voice_123456',modelId:'eleven_multilingual_v2' as const,settings:{stability:0.5,similarityBoost:0.75,style:0,speakerBoost:true}}
      const result=await service.generate(input)
      expect(result.duplicate).toBe(false)
      expect(result.characters).toBe(input.text.length)
      expect(result.asset.kind).toBe('narration')
      const data=await service.read(result.asset.id)
      expect(Buffer.from(data.base64,'base64')).toEqual(audio)
      expect(await service.list()).toHaveLength(1)
      const second=await service.generate(input)
      expect(second.duplicate).toBe(true)
      await service.remove(result.asset.id)
      expect(await service.list()).toHaveLength(0)
    }finally{handle.close();await rm(dir,{recursive:true,force:true})}
  })

  it('bloqueia texto excessivo e não configurado sem chamar a API',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'czar-narration-'))
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    const fetchMock=vi.spyOn(globalThis,'fetch')
    try{
      const service=createNarrationService(handle.db,async()=>null,dir)
      await expect(service.generate({text:'x'.repeat(5001),voiceId:'voice_123456',modelId:'eleven_multilingual_v2',settings:{stability:0.5,similarityBoost:0.5,style:0,speakerBoost:true}})).rejects.toThrow(/5.000/)
      await expect(service.listVoices()).rejects.toThrow(/Configure a chave ElevenLabs/)
      expect(fetchMock).not.toHaveBeenCalled()
    }finally{handle.close();await rm(dir,{recursive:true,force:true})}
  })

  it('traduz falhas HTTP sem devolver segredos',async()=>{
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response('{}',{status:429}))
    try{
      const service=createNarrationService(handle.db,async()=>'secret-key',join(tmpdir(),'czar-audio-unused'))
      await expect(service.listVoices()).rejects.toThrow(/Limite de uso/)
      expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toBeDefined()
    }finally{handle.close()}
  })
})
