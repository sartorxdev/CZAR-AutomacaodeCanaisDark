import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '@czar/database'
import { createAssetsService } from '../../apps/desktop/electron/main/services/assets'

afterEach(() => vi.restoreAllMocks())

describe('Biblioteca de recursos', () => {
  it('pesquisa imagens Pexels e preserva metadados de autoria/licença', async () => {
    vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({
      photos:[{id:123,width:1920,height:1080,url:'https://www.pexels.com/photo/example-123/',photographer:'Pessoa Autora',photographer_url:'https://www.pexels.com/@autor',alt:'Paisagem',src:{medium:'https://images.pexels.com/photos/123/medium.jpeg',original:'https://images.pexels.com/photos/123/original.jpeg'}}]
    }),{status:200}))
    const dir=await mkdtemp(join(tmpdir(),'czar-assets-'))
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    try {
      const service=createAssetsService(handle.db,async()=> 'pexels-test-key',dir)
      const found=await service.search({query:'paisagem',provider:'pexels',kind:'image'})
      const cached=await service.search({query:'paisagem',provider:'pexels',kind:'image'})
      expect(cached).toHaveLength(1)
      expect(found).toHaveLength(1)
      expect(found[0].author).toBe('Pessoa Autora')
      expect(found[0].license).toContain('Pexels')
      expect(found[0].downloadUrl).toContain('images.pexels.com')
      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1)
    } finally {handle.close();await rm(dir,{recursive:true,force:true})}
  })

  it('pesquisa Commons e registra exigência de atribuição CC BY-SA', async () => {
    vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({
      query:{pages:[{pageid:77,title:'File:Example.jpg',imageinfo:[{url:'https://upload.wikimedia.org/wikipedia/commons/a/a1/Example.jpg',thumburl:'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Example.jpg/640px-Example.jpg',width:1200,height:800,mime:'image/jpeg',extmetadata:{LicenseShortName:{value:'CC BY-SA 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0/'},Artist:{value:'Author'},AttributionRequired:{value:'true'}}}]}]}
    }),{status:200}))
    const dir=await mkdtemp(join(tmpdir(),'czar-assets-'))
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    try {
      const service=createAssetsService(handle.db,async()=>null,dir)
      const found=await service.search({query:'example',provider:'wikimedia',kind:'image'})
      expect(found[0].license).toBe('CC BY-SA 4.0')
      expect(found[0].attributionRequired).toBe(true)
      expect(found[0].sourceUrl).toContain('commons.wikimedia.org')
    } finally {handle.close();await rm(dir,{recursive:true,force:true})}
  })

  it('baixa arquivo permitido, persiste metadados e identifica duplicata por hash', async () => {
    const dir=await mkdtemp(join(tmpdir(),'czar-assets-'))
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(new Uint8Array([1,2,3,4]),{status:200,headers:{'content-type':'image/jpeg'}}))
    try {
      const service=createAssetsService(handle.db,async()=>null,dir)
      const item={provider:'pexels' as const,providerAssetId:'12345',kind:'image' as const,title:'Teste',previewUrl:'https://images.pexels.com/preview.jpg',downloadUrl:'https://images.pexels.com/photos/123/file.jpg',sourceUrl:'https://www.pexels.com/photo/test/',author:'Autora',authorUrl:null,license:'Pexels License',licenseUrl:'https://www.pexels.com/license/',attribution:'Photo by Autora on Pexels',attributionRequired:false,width:1920,height:1080,durationSec:null,mime:'image/jpeg',tags:['teste']}
      const first=await service.download(item)
      const second=await service.download(item)
      expect(first.duplicate).toBe(false)
      expect(second.duplicate).toBe(true)
      expect((await service.list())).toHaveLength(1)
      expect(first.asset.license).toBe('Pexels License')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {handle.close();await rm(dir,{recursive:true,force:true})}
  })

  it('bloqueia URL de download fora da lista de domínios autorizados', async () => {
    const dir=await mkdtemp(join(tmpdir(),'czar-assets-'))
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    const fetchMock=vi.spyOn(globalThis,'fetch')
    try {
      const service=createAssetsService(handle.db,async()=>null,dir)
      const item={provider:'pexels' as const,providerAssetId:'1',kind:'image' as const,title:'x',previewUrl:'https://images.pexels.com/x.jpg',downloadUrl:'https://example.com/x.jpg',sourceUrl:'https://www.pexels.com/x',author:'x',authorUrl:null,license:'Pexels',licenseUrl:null,attribution:'x',attributionRequired:false,width:null,height:null,durationSec:null,mime:null,tags:[]}
      await expect(service.download(item)).rejects.toThrow(/domínio autorizado/)
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {handle.close();await rm(dir,{recursive:true,force:true})}
  })
})
