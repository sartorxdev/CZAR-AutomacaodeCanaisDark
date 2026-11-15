import {mkdtemp,mkdir,rm,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import ffmpeg from 'ffmpeg-static'
import ffprobe from 'ffprobe-static'
import {openDatabase,channels,molds,productions,productionSteps,productionLogs} from '@czar/database'
import {BUILTIN_PRESETS,PIPELINE_STEPS} from '@czar/shared'
import {createVideoRenderService} from '../apps/desktop/electron/main/services/video-render'

async function main(){
 const root=await mkdtemp(join(tmpdir(),'czar-render-smoke-')),assetsDir=join(root,'assets'),outputDir=join(root,'videos')
 await mkdir(assetsDir,{recursive:true})
 const dbHandle=openDatabase(join(root,'test.sqlite'),join(process.cwd(),'packages/database/drizzle'))
 try{
  if(!ffmpeg||!ffprobe.path)throw new Error('FFmpeg/FFprobe não encontrados.')
  const voiceA=join(assetsDir,'voice-a.mp3'),voiceB=join(assetsDir,'voice-b.mp3'),image=join(assetsDir,'scene.jpg')
  const video=join(assetsDir,'scene.mp4'),sfx=join(assetsDir,'impact.mp3'),music=join(assetsDir,'music.mp3')
  execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=1.4','-q:a','7','-y',voiceA])
  execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=520:duration=1.4','-q:a','7','-y',voiceB])
  execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=0x202020:s=640x360','-frames:v','1','-y',image])
  execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=640x360:rate=30:duration=1.4','-an','-c:v','libx264','-pix_fmt','yuv420p','-y',video])
  execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=880:duration=0.35','-q:a','7','-y',sfx])
  execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=220:duration=3.5','-q:a','7','-y',music])
  const [mold]=dbHandle.db.insert(molds).values({name:'Render smoke',profile:BUILTIN_PRESETS[0].profile,resolution:'1920x1080',fps:30}).returning().all()
  const [channel]=dbHandle.db.insert(channels).values({name:'Render smoke'}).returning().all()
  const [production]=dbHandle.db.insert(productions).values({channelId:channel.id,moldId:mold.id,topic:'Teste de renderização CZAR',state:'EDITING',currentStep:'timeline',progress:97}).returning().all()
  for(const step of PIPELINE_STEPS)dbHandle.db.insert(productionSteps).values({productionId:production.id,step,status:step==='timeline'?'done':'pending'}).run()
  const profile=BUILTIN_PRESETS[0].profile
  const timeline={fps:30,width:640,height:360,durationSec:2.8,scenes:[
   {index:0,startSec:0,durationSec:1.4,narrationText:'Cena de imagem com efeito sonoro',audioPath:voiceA,visuals:[{assetId:null,kind:'image' as const,path:image,startSec:0,durationSec:.467,sourceDurationSec:null,loop:false,motion:'zoom_in' as const,motionIntensity:.05},{assetId:null,kind:'video' as const,path:video,startSec:.467,durationSec:.466,sourceDurationSec:1.4,loop:false,motion:'zoom_out' as const,motionIntensity:.04},{assetId:null,kind:'video' as const,path:video,startSec:.933,durationSec:.467,sourceDurationSec:1.4,loop:false,motion:'pan_right' as const,motionIntensity:.04}],captionWords:[{text:'CENA UM',startSec:0,endSec:1.4}],transitionIn:{type:'cut' as const,durationSec:0},sfx:[{path:sfx,atSec:.2,volume:.35}]},
   {index:1,startSec:1.4,durationSec:1.4,narrationText:'Cena com vídeo',audioPath:voiceB,visuals:[{assetId:null,kind:'video' as const,path:video,startSec:1.4,durationSec:.467,sourceDurationSec:1.4,loop:false,motion:'pan_left' as const,motionIntensity:.08},{assetId:null,kind:'video' as const,path:video,startSec:1.867,durationSec:.466,sourceDurationSec:1.4,loop:false,motion:'pan_up' as const,motionIntensity:.06},{assetId:null,kind:'image' as const,path:image,startSec:2.333,durationSec:.467,sourceDurationSec:null,loop:false,motion:'pan_down' as const,motionIntensity:.06}],captionWords:[{text:'CENA DOIS',startSec:1.4,endSec:2.8}],transitionIn:{type:'slide_left' as const,durationSec:.2},sfx:[]}
  ],captions:{...profile.captions,enabled:true,fontSize:32},colorGrade:'cinematic' as const,music:{path:music,volume:.12,duckingDb:-12}}
  dbHandle.db.update(productions).set({timeline}).where((await import('drizzle-orm')).eq(productions.id,production.id)).run()
  const service=createVideoRenderService(dbHandle.db,process.cwd(),assetsDir,outputDir)
  try{
   const preview=await service.render(production.id,true),previewInfo=await stat(preview.path)
   const previewSaved=dbHandle.db.select().from(productions).where((await import('drizzle-orm')).eq(productions.id,production.id)).get()
   const previewProbe=JSON.parse(execFileSync(ffprobe.path,['-v','error','-show_entries','stream=codec_name,codec_type,width,height,r_frame_rate','-of','json',preview.path],{encoding:'utf8'})) as {streams:Array<{codec_name:string;codec_type:string;width?:number;height?:number;r_frame_rate?:string}>}
   const previewVideo=previewProbe.streams.find(stream=>stream.codec_type==='video'),previewAudio=previewProbe.streams.find(stream=>stream.codec_type==='audio')
   if(previewInfo.size<1024||!previewVideo||!previewAudio||previewVideo.width!==640||previewVideo.height!==360||previewVideo.r_frame_rate!=='24/1'||previewVideo.codec_name!=='h264'||previewAudio.codec_name!=='aac')throw new Error('Prévia de baixa resolução/FPS inválida.')
   if(previewSaved?.previewPath!==preview.path||previewSaved.videoPath!==null||previewSaved.state!=='EDITING')throw new Error('A prévia alterou indevidamente o estado ou o vídeo final da produção.')
   const result=await service.render(production.id),info=await stat(result.path)
   const probe=JSON.parse(execFileSync(ffprobe.path,['-v','error','-show_entries','format=duration:stream=codec_name,codec_type,width,height,r_frame_rate','-of','json',result.path],{encoding:'utf8'})) as {format:{duration:string};streams:Array<{codec_name:string;codec_type:string;width?:number;height?:number;r_frame_rate?:string}>}
   const videoStream=probe.streams.find(stream=>stream.codec_type==='video'),audioStream=probe.streams.find(stream=>stream.codec_type==='audio')
   if(info.size<1024||!videoStream||!audioStream)throw new Error('MP4 sem streams válidos de vídeo/áudio.')
   if(videoStream.codec_name!=='h264'||audioStream.codec_name!=='aac')throw new Error('Codecs de saída diferentes de H.264/AAC.')
   if(videoStream.width!==640||videoStream.height!==360||videoStream.r_frame_rate!=='30/1')throw new Error('Resolução/FPS de saída incorretos.')
   if(Math.abs(Number(probe.format.duration)-2.8)>.25)throw new Error('Duração final fora da tolerância esperada.')
   const saved=dbHandle.db.select().from(productions).where((await import('drizzle-orm')).eq(productions.id,production.id)).get()
   const quality=dbHandle.db.select().from(productionSteps).where((await import('drizzle-orm')).and((await import('drizzle-orm')).eq(productionSteps.productionId,production.id),(await import('drizzle-orm')).eq(productionSteps.step,'quality'))).get()
   const qa=saved?.qaReport as {approved?:boolean;score?:number;issues?:unknown[]}|null
   const transitionLog=dbHandle.db.select().from(productionLogs).all().some(entry=>entry.message.includes('Transição slide_left aplicada'))
   if(!qa?.approved||qa.score!==100||qa.issues?.length!==0||quality?.status!=='done'||!transitionLog||saved?.previewPath!==null)throw new Error('O relatório QA, a transição ou a limpeza da prévia após exportação final não foi validada.')
   console.log('CZAR_RENDER_SMOKE_OK',JSON.stringify({preview:{name:preview.name,bytes:previewInfo.size,width:previewVideo.width,height:previewVideo.height,fps:previewVideo.r_frame_rate},name:result.name,bytes:info.size,duration:Number(probe.format.duration),width:videoStream.width,height:videoStream.height,fps:videoStream.r_frame_rate,videoCodec:videoStream.codec_name,audioCodec:audioStream.codec_name,scenes:2,qaScore:qa.score,qualityStep:quality.status,features:['multiple-visuals-per-scene','image','video','zoom-in','zoom-out','pan-left','pan-right','pan-up','pan-down','captions','sfx','music','ffprobe-qa']}))
  }catch(error){console.error('RENDER_LOGS',dbHandle.db.select().from(productionLogs).all());throw error}
 }finally{dbHandle.close();await rm(root,{recursive:true,force:true})}
}
void main().catch(error=>{console.error(error);process.exitCode=1})
