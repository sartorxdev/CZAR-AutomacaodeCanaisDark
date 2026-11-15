import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { and, eq } from 'drizzle-orm'
import { assets, sceneAssets, productions, molds, type CzarDb } from '@czar/database'
import { aiFetch } from '@czar/ai-engine'
export function createVisualGenerationService(db:CzarDb,readOpenAiKey:()=>Promise<string|null>,assetsDir:string) {
 return { async generateImage(input:{productionId:number;sceneIndex:number;prompt:string}) {
  const production=db.select().from(productions).where(eq(productions.id,input.productionId)).get()
  if(!production)throw new Error('Produção não encontrada.')
  if(!Number.isInteger(input.sceneIndex)||input.sceneIndex<0)throw new Error('Cena inválida.')
  if(input.prompt.trim().length<8||input.prompt.length>1800)throw new Error('Descreva a imagem com pelo menos 8 caracteres.')
  const key=await readOpenAiKey();if(!key)throw new Error('Configure sua chave OpenAI nas Configurações para gerar imagens.')
  const mold=db.select().from(molds).where(eq(molds.id,production.moldId)).get()
  const response=await aiFetch('https://api.openai.com/v1/images/generations',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:'gpt-image-1',prompt:input.prompt.trim()+'; cinematic visual for YouTube, no text, no logos, no watermark.',size:mold?.resolution==='1080x1920'?'1024x1536':'1536x1024',quality:'medium',n:1})})
  if(!response.ok)throw new Error(response.status===429?'Limite de geração de imagens atingido.':'Falha na geração de imagem (HTTP '+response.status+'): '+(await response.text()).slice(0,240))
  const body=await response.json() as {data?:Array<{b64_json?:string}>};const encoded=body.data?.[0]?.b64_json
  if(!encoded)throw new Error('O gerador não retornou a imagem.')
  const buffer=Buffer.from(encoded,'base64');if(buffer.length<1024)throw new Error('A imagem gerada está vazia.')
  const sha256=createHash('sha256').update(buffer).digest('hex')
  const [existing]=await db.select().from(assets).where(and(eq(assets.sha256,sha256),eq(assets.kind,'image'))).limit(1)
  let asset=existing
  if(!asset){const dir=join(assetsDir,'image','generated');await mkdir(dir,{recursive:true});const path=join(dir,'czar-ai-'+sha256.slice(0,20)+'.png');await writeFile(path,buffer,{flag:'wx'}).catch(async error=>{if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error});[asset]=await db.insert(assets).values({kind:'image',path,thumbPath:null,sha256,mime:'image/png',sizeBytes:buffer.length,provider:'openai-image',providerAssetId:sha256,sourceUrl:null,author:'Gerado no CZAR com OpenAI',license:'Imagem gerada por IA',attribution:'Imagem gerada por IA no CZAR.',attributionRequired:false,tags:['gerado-por-ia']}).returning()}
  db.delete(sceneAssets).where(and(eq(sceneAssets.productionId,input.productionId),eq(sceneAssets.sceneIndex,input.sceneIndex),eq(sceneAssets.role,'visual'))).run()
  db.insert(sceneAssets).values({productionId:input.productionId,sceneIndex:input.sceneIndex,assetId:asset.id,role:'visual',query:'Imagem gerada por IA: '+input.prompt.trim().slice(0,100),manual:true}).run()
  return {assetId:asset.id,path:asset.path,sizeBytes:buffer.length,sceneIndex:input.sceneIndex}
 }}
}
