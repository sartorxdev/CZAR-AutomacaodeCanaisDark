import { readdir, lstat, unlink, rm } from 'node:fs/promises'
import { join, resolve, relative, isAbsolute, extname } from 'node:path'
import { tmpdir } from 'node:os'
import { eq } from 'drizzle-orm'
import { assets, productions, thumbnails, type CzarDb } from '@czar/database'

type CleanupItem = { path:string; name:string; category:'temp'|'orphan-asset'|'orphan-output'; sizeBytes:number; modifiedAt:number }
async function walk(dir:string):Promise<string[]> {
  const out:string[]=[]
  let entries:any[]=[]
  try{entries=await readdir(dir,{withFileTypes:true}) as any[]}catch{return out}
  for(const entry of entries){const path=join(dir,entry.name);if(entry.isDirectory())out.push(...await walk(path));else if(entry.isFile())out.push(path)}
  return out
}
const safeInside=(root:string,path:string)=>{const rel=relative(resolve(root),resolve(path));return !!rel&&!rel.startsWith('..')&&!isAbsolute(rel)}
export function createStorageCleanupService(db:CzarDb, userData:string, videoRoot:string) {
  const assetsRoot=join(userData,'assets')
  async function scan():Promise<CleanupItem[]> {
    const items:CleanupItem[]=[]
    const assetRows=db.select({path:assets.path}).from(assets).all()
    const knownAssets=new Set(assetRows.map(row=>resolve(row.path)))
    for(const file of await walk(assetsRoot)){
      if(knownAssets.has(resolve(file)))continue
      const info=await lstat(file).catch(()=>null);if(info?.isFile())items.push({path:file,name:relative(assetsRoot,file),category:'orphan-asset',sizeBytes:info.size,modifiedAt:info.mtimeMs})
    }
    const knownOutputs=new Set<string>()
    for(const p of db.select({videoPath:productions.videoPath,previewPath:productions.previewPath}).from(productions).all())for(const file of [p.videoPath,p.previewPath])if(file)knownOutputs.add(resolve(file))
    for(const t of db.select({path:thumbnails.path}).from(thumbnails).all())if(t.path)knownOutputs.add(resolve(t.path))
    for(const file of await walk(videoRoot)){
      if(knownOutputs.has(resolve(file)))continue
      const ext=extname(file).toLowerCase()
      if(!['.mp4','.jpg','.jpeg','.png','.webp'].includes(ext))continue
      const info=await lstat(file).catch(()=>null);if(info?.isFile())items.push({path:file,name:relative(videoRoot,file),category:'orphan-output',sizeBytes:info.size,modifiedAt:info.mtimeMs})
    }
    const tempRoot=tmpdir()
    let tempEntries:any[]=[]
    try{tempEntries=await readdir(tempRoot,{withFileTypes:true}) as any[]}catch{}
    const cutoff=Date.now()-24*60*60*1000
    for(const entry of tempEntries){
      if(!entry.isDirectory()||!/^czar-(ffmpeg|render|media)-/.test(entry.name))continue
      const path=join(tempRoot,entry.name),info=await lstat(path).catch(()=>null)
      if(!info||info.mtimeMs>cutoff)continue
      let size=0;for(const file of await walk(path)){const stat=await lstat(file).catch(()=>null);size+=stat?.size??0}
      items.push({path,name:entry.name,category:'temp',sizeBytes:size,modifiedAt:info.mtimeMs})
    }
    return items.sort((a,b)=>b.sizeBytes-a.sizeBytes)
  }
  return {
    async scan(){const items=await scan();return {items:items.map(({path,...item})=>item),totalBytes:items.reduce((sum,item)=>sum+item.sizeBytes,0),count:items.length}},
    async clean(){const items=await scan();let removed=0,freedBytes=0;for(const item of items){try{if(item.category==='temp'){if(!safeInside(tmpdir(),item.path))continue;await rm(item.path,{recursive:true,force:true})}else{const root=item.category==='orphan-asset'?assetsRoot:videoRoot;if(!safeInside(root,item.path))continue;await unlink(item.path)}removed++;freedBytes+=item.sizeBytes}catch{}}
      return {removed,freedBytes,remaining:(await scan()).length}
    }
  }
}
