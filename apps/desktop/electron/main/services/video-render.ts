import {existsSync} from 'node:fs'
import {copyFile,mkdir,mkdtemp,realpath,rm,stat,writeFile} from 'node:fs/promises'
import {basename,extname,join,relative,sep} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'
import {and,eq} from 'drizzle-orm'
import {productions,productionLogs,productionSteps,type CzarDb} from '@czar/database'
import {QaReportSchema,TimelineSchema,type Timeline,type TimelineScene} from '@czar/shared'
const execFileAsync=promisify(execFile)
type RenderResult={productionId:number;path:string;name:string;sizeBytes:number;durationSec:number;width:number;height:number;fps:number}
function assTime(seconds:number){const cs=Math.max(0,Math.round(seconds*100));return `${Math.floor(cs/360000)}:${String(Math.floor(cs/6000)%60).padStart(2,'0')}:${String(Math.floor(cs/100)%60).padStart(2,'0')}.${String(cs%100).padStart(2,'0')}`}
function escapeAss(value:string){return value.replace(/\\\\/g,'\\\\\\\\').replace(/{/g,'\\\\{').replace(/}/g,'\\\\}').replace(/\n/g,'\\N')}
function graphicFont(){const candidates=process.platform==='win32'?['C:/Windows/Fonts/arialbd.ttf','C:/Windows/Fonts/Arial.ttf']:process.platform==='darwin'?['/System/Library/Fonts/Supplemental/Arial Bold.ttf','/System/Library/Fonts/Arial.ttf']:['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf','/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf'];return candidates.find(path=>existsSync(path))??null}
function filterPath(value:string){return value.replace(/\\/g,'\\\\').replace(/:/g,'\\:').replace(/'/g,"\\'").replace(/,/g,'\\,')}
function graphicContent(scene:TimelineScene){const text=scene.narrationText;const metric=text.match(/(?:R\$\s?)?\b\d[\d.,%xº°-]*/)?.[0];const structured=/\b(primeiro|segundo|terceiro|etapa|fase|passo|aument|queda|cres|redu|compar|resultado|percentual|por cento)\b/i.test(text);if(!metric&&!structured)return null;const title=(text.replace(/\s+/g,' ').trim().split(/[.!?]/)[0]??'').slice(0,72);return {metric:metric??'01',title}}
function makeAss(scene:TimelineScene,timeline:Timeline){const c=timeline.captions;const header=`[Script Info]\nScriptType: v4.00+\nPlayResX: ${timeline.width}\nPlayResY: ${timeline.height}\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,${c.fontFamily},${c.fontSize},&H00FFFFFF,&H0000FFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,2,1,${c.position==='top'?8:c.position==='center'?5:2},60,60,60,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;if(!c.enabled)return header;const events:string[]=[];for(let i=0;i<scene.captionWords.length;i+=Math.max(1,c.wordsPerLine)){const group=scene.captionWords.slice(i,i+Math.max(1,c.wordsPerLine));if(!group.length)continue;const start=Math.max(0,group[0].startSec-scene.startSec),end=Math.max(start+.05,group[group.length-1].endSec-scene.startSec);const text=group.map(w=>c.uppercase?w.text.toUpperCase():w.text).join(' ');events.push(`Dialogue: 0,${assTime(start)},${assTime(Math.min(scene.durationSec,end))},Default,,0,0,0,,{${c.animation==='fade'?'\\\\fad(120,0)':''}}${escapeAss(text)}`)}return header+events.join('\n')+'\n'}
export function createVideoRenderService(db:CzarDb,appPath:string,assetsDir:string,outputDir:string){
 const log=(id:number,message:string,level:'info'|'warn'|'error'='info')=>db.insert(productionLogs).values({productionId:id,level,step:'render',message}).run()
 const run=async(args:string[])=>{if(!ffmpegStatic)throw new Error('FFmpeg não está disponível nesta instalação.');await execFileAsync(ffmpegStatic,args,{timeout:15*60*1000,maxBuffer:8*1024*1024})}
 const inspectOutput=async(path:string,timeline:Timeline)=>{if(!ffprobeStatic.path)throw new Error('FFprobe não está disponível nesta instalação.');const {stdout}=await execFileAsync(ffprobeStatic.path,['-v','error','-show_entries','format=duration:stream=codec_name,codec_type,width,height,r_frame_rate','-of','json',path],{timeout:20000,maxBuffer:1024*1024});const data=JSON.parse(stdout.toString()) as {format?:{duration?:string};streams?:Array<{codec_name:string;codec_type:string;width?:number;height?:number;r_frame_rate?:string}>};const streams=data.streams??[];const video=streams.find(s=>s.codec_type==='video'),audio=streams.find(s=>s.codec_type==='audio');const duration=Number(data.format?.duration);const fps=video?.r_frame_rate==='0/0'?0:video?.r_frame_rate?Number(video.r_frame_rate.split('/')[0])/Number(video.r_frame_rate.split('/')[1]):0;const issues:Array<{severity:'info'|'warning'|'error';step:'render';message:string}>=[];if(!video)issues.push({severity:'error',step:'render',message:'O arquivo final não contém stream de vídeo.'});if(!audio)issues.push({severity:'error',step:'render',message:'O arquivo final não contém stream de áudio.'});if(video&&video.codec_name!=='h264')issues.push({severity:'error',step:'render',message:`Codec de vídeo inesperado: ${video.codec_name}.`});if(audio&&audio.codec_name!=='aac')issues.push({severity:'error',step:'render',message:`Codec de áudio inesperado: ${audio.codec_name}.`});if(video&&(video.width!==timeline.width||video.height!==timeline.height))issues.push({severity:'error',step:'render',message:`Resolução final ${video.width}×${video.height}; esperado ${timeline.width}×${timeline.height}.`});if(video&&Math.abs(fps-timeline.fps)>.01)issues.push({severity:'error',step:'render',message:`FPS final ${fps}; esperado ${timeline.fps}.`});if(!Number.isFinite(duration)||duration<=0)issues.push({severity:'error',step:'render',message:'Duração final inválida ou ausente.'});else if(Math.abs(duration-timeline.durationSec)>Math.max(.5,timeline.durationSec*.03))issues.push({severity:'error',step:'render',message:`Duração final ${duration.toFixed(2)}s diverge da timeline (${timeline.durationSec.toFixed(2)}s).`});else if(Math.abs(duration-timeline.durationSec)>.12)issues.push({severity:'warning',step:'render',message:`Pequena diferença entre duração final (${duration.toFixed(2)}s) e timeline (${timeline.durationSec.toFixed(2)}s).`});const errors=issues.filter(i=>i.severity==='error').length;const report=QaReportSchema.parse({approved:errors===0,score:Math.max(0,100-errors*25-issues.filter(i=>i.severity==='warning').length*5),issues});return {report,duration,width:video?.width??0,height:video?.height??0,fps}}
 const safeMedia=async(source:string,label:string,allowed:string,dest:string,index:number)=>{const actual=await realpath(source),rel=relative(allowed,actual);if(rel.startsWith('..'+sep)||rel==='..'||rel==='')throw new Error(`${label}: arquivo fora da Biblioteca de mídia do CZAR.`);const info=await stat(actual);if(!info.isFile()||info.size===0)throw new Error(`${label}: arquivo vazio ou inválido.`);const filename=`media-${index}${extname(actual).toLowerCase()||'.bin'}`;await copyFile(actual,join(dest,filename));return join(dest,filename)}
 return {async render(id:number,preview=false):Promise<RenderResult>{
  const production=db.select().from(productions).where(eq(productions.id,id)).get();if(!production)throw new Error('Produção não encontrada.')
  if(!production.timeline)throw new Error('Construa e valide a timeline antes de renderizar.')
  const parsed=TimelineSchema.safeParse(production.timeline);if(!parsed.success)throw new Error('A timeline salva é inválida. Recalcule a timeline antes de renderizar.')
  const timeline:Timeline=structuredClone(parsed.data);if(!timeline.scenes.length)throw new Error('A timeline não possui cenas.')
  if(preview){const scale=Math.min(640/timeline.width,360/timeline.height,1);timeline.width=Math.max(2,Math.round(timeline.width*scale/2)*2);timeline.height=Math.max(2,Math.round(timeline.height*scale/2)*2);timeline.fps=Math.min(24,timeline.fps)}
  await mkdir(outputDir,{recursive:true});const root=await realpath(assetsDir),work=await mkdtemp(join(tmpdir(),'czar-ffmpeg-')),mediaDir=join(work,'media'),segmentsDir=join(work,'segments');await mkdir(mediaDir);await mkdir(segmentsDir)
  const output=join(outputDir,preview?`czar-${id}-preview-${Date.now()}.mp4`:`czar-${id}-${Date.now()}.mp4`);let index=0
  try{
   const staged=new Map<string,string>();const stage=async(path:string,label:string)=>{const cached=staged.get(path);if(cached)return cached;const value=await safeMedia(path,label,root,mediaDir,++index);staged.set(path,value);return value}
   for(const scene of timeline.scenes){if(!scene.audioPath)throw new Error(`Cena ${scene.index+1}: narração ausente.`);scene.audioPath=await stage(scene.audioPath,`Narração da cena ${scene.index+1}`);for(const visual of scene.visuals)visual.path=await stage(visual.path,`Mídia da cena ${scene.index+1}`);for(const sfx of scene.sfx)sfx.path=await stage(sfx.path,'Efeito sonoro')}
   if(timeline.music.path)timeline.music.path=await stage(timeline.music.path,'Trilha musical')
   if(!preview){db.update(productions).set({state:'RENDERING',currentStep:'render',progress:98,error:null,updatedAt:new Date()}).where(eq(productions.id,id)).run();db.update(productionSteps).set({status:'running',startedAt:new Date(),error:null}).where(and(eq(productionSteps.productionId,id),eq(productionSteps.step,'render'))).run()}
   log(id,`${preview?'Prévia':'Renderização final'} FFmpeg iniciada: ${timeline.width}×${timeline.height}, ${timeline.fps} FPS.`)
   const segmentFiles:string[]=[]
   for(let i=0;i<timeline.scenes.length;i++){
    const scene=timeline.scenes[i],duration=scene.durationSec,segment=join(segmentsDir,`scene-${String(i).padStart(4,'0')}.mp4`),ass=join(segmentsDir,`scene-${String(i).padStart(4,'0')}.ass`)
    if(!scene.visuals.length)throw new Error(`Cena ${scene.index+1}: nenhum visual foi definido.`)
    const visualDuration=scene.visuals.reduce((sum,item)=>sum+item.durationSec,0)
    if(Math.abs(visualDuration-duration)>Math.max(.15,duration*.02))throw new Error(`Cena ${scene.index+1}: a soma dos visuais (${visualDuration.toFixed(2)}s) não cobre a duração da narração (${duration.toFixed(2)}s).`)
    await writeFile(ass,makeAss(scene,timeline),'utf8')
    const args=['-hide_banner','-loglevel','error','-y']
    for(const visual of scene.visuals){if(visual.kind==='image')args.push('-loop','1','-t',String(visual.durationSec),'-i',visual.path);else args.push('-stream_loop','-1','-i',visual.path)}
    const graphic=graphicContent(scene)
    const graphicMetricFile=graphic?join(segmentsDir,'graphic-metric-'+String(i).padStart(4,'0')+'.txt'):null
    const graphicTitleFile=graphic?join(segmentsDir,'graphic-title-'+String(i).padStart(4,'0')+'.txt'):null
    if(graphic&&graphicMetricFile&&graphicTitleFile){await writeFile(graphicMetricFile,graphic.metric,'utf8');await writeFile(graphicTitleFile,graphic.title,'utf8')}
    const audioIndex=scene.visuals.length
    args.push('-i',scene.audioPath!)
    for(const sfx of scene.sfx)args.push('-i',sfx.path)
    const grade=timeline.colorGrade==='warm'?'eq=saturation=1.12:gamma_r=1.04:gamma_b=0.96':timeline.colorGrade==='cold'?'eq=saturation=0.9:gamma_r=0.97:gamma_b=1.04':timeline.colorGrade==='desaturated'?'hue=s=0.55':timeline.colorGrade==='vivid'?'eq=saturation=1.3':timeline.colorGrade==='cinematic'?'eq=contrast=1.12:saturation=0.88':'null'
    const filters:string[]=[]
    scene.visuals.forEach((visual,j)=>{
     const frames=Math.max(1,Math.round(visual.durationSec*timeline.fps)),intensity=Math.max(0.001,Math.min(0.5,visual.motionIntensity||0.05)),zoomStep=intensity/frames,ow=Math.ceil(timeline.width*(1+intensity)),oh=Math.ceil(timeline.height*(1+intensity))
     const centered='scale='+timeline.width+':'+timeline.height+':force_original_aspect_ratio=increase,crop='+timeline.width+':'+timeline.height
     let motion=centered
     if(visual.motion==='zoom_in')motion='scale='+ow+':'+oh+':force_original_aspect_ratio=increase,crop='+ow+':'+oh+",zoompan=z='min(zoom+"+zoomStep.toFixed(6)+","+(1+intensity).toFixed(3)+")':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s="+timeline.width+'x'+timeline.height+':fps='+timeline.fps
     else if(visual.motion==='zoom_out')motion='scale='+ow+':'+oh+':force_original_aspect_ratio=increase,crop='+ow+':'+oh+",zoompan=z='if(eq(on,0),"+(1+intensity).toFixed(3)+",max(1,zoom-"+zoomStep.toFixed(6)+"))':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s="+timeline.width+'x'+timeline.height+':fps='+timeline.fps
     else if(visual.motion.startsWith('pan_')){const x=visual.motion==='pan_left'?'(iw-iw/zoom)*(on/'+frames+')':visual.motion==='pan_right'?'(iw-iw/zoom)*(1-on/'+frames+')':'iw/2-(iw/zoom/2)';const y=visual.motion==='pan_up'?'(ih-ih/zoom)*(on/'+frames+')':visual.motion==='pan_down'?'(ih-ih/zoom)*(1-on/'+frames+')':'ih/2-(ih/zoom/2)';motion='scale='+ow+':'+oh+':force_original_aspect_ratio=increase,crop='+ow+':'+oh+",zoompan=z='"+(1+intensity).toFixed(3)+"':x='"+x+"':y='"+y+"':d=1:s="+timeline.width+'x'+timeline.height+':fps='+timeline.fps}
     const fade=''
     filters.push(`[${j}:v]${motion},fps=${timeline.fps},setsar=1,${grade},trim=duration=${visual.durationSec},setpts=PTS-STARTPTS${fade}[v${j}]`)
    })
    const visualInputs=scene.visuals.map((_,j)=>`[v${j}]`).join('')
    if(scene.visuals.length===1)filters.push(visualInputs+'subtitles=\''+ass.replace(/'/g,"\'")+'\'[vbase]')
    else filters.push(visualInputs+'concat=n='+scene.visuals.length+':v=1:a=0,subtitles=\''+ass.replace(/'/g,"\'")+'\'[vbase]')
    if(graphic&&graphicMetricFile&&graphicTitleFile){
     const font=graphicFont()
     if(font){
      const portrait=timeline.height>timeline.width
      const x=portrait?'iw*0.08':'iw*0.62',y=portrait?'ih*0.24':'ih*0.25',w=portrait?'iw*0.84':'iw*0.32',h=portrait?'ih*0.26':'ih*0.42'
      const metricSize=portrait?'main_h*0.075':'main_h*0.105',titleSize=portrait?'main_h*0.022':'main_h*0.027'
      const textX=portrait?'main_w*0.1472':'main_w*0.6456',metricY=portrait?'main_h*0.2712':'main_h*0.3004',titleY=portrait?'main_h*0.396':'main_h*0.502'
      filters.push('[vbase]drawbox=x='+x+'+12:y='+y+'+12:w='+w+':h='+h+':color=black@0.38:t=fill[gshadow]')
      filters.push('[gshadow]drawbox=x='+x+':y='+y+':w='+w+':h='+h+':color=0x0B1422@0.86:t=fill[gcard]')
      filters.push('[gcard]drawbox=x='+x+':y='+y+':w=8:h='+h+':color=0x82C5FF@0.98:t=fill[gaccent]')
      filters.push('[gaccent]drawtext=fontfile=\''+filterPath(font)+'\':textfile=\''+filterPath(graphicMetricFile)+'\':fontcolor=white:fontsize='+metricSize+':x='+textX+':y='+metricY+':borderw=2:bordercolor=black@0.35:alpha=\'min(1,t/0.35)\'[gmetric]')
      filters.push('[gmetric]drawtext=fontfile=\''+filterPath(font)+'\':textfile=\''+filterPath(graphicTitleFile)+'\':fontcolor=0xD8E9F8:fontsize='+titleSize+':x='+textX+':y='+titleY+':borderw=1:bordercolor=black@0.3:alpha=\'min(1,t/0.45)\'[gtitle]')
      const bars=[.30,.50,.38,.72,.58,.90]
      let barInput='gtitle'
      bars.forEach((height,index)=>{const output='gbar'+index;const offsetX=(.0256+index*.04).toFixed(3),offsetY=(.22-height*.15).toFixed(3),barHeight=(height*.15).toFixed(3);filters.push('['+barInput+']drawbox=x='+x+'+iw*'+offsetX+':y='+y+'+ih*'+offsetY+':w=iw*0.006:h=ih*'+barHeight+':color=0x82C5FF@'+(.35+index*.09).toFixed(2)+':t=fill:enable=\'gte(t,0.25)\'['+output+']');barInput=output})
      filters.push('['+barInput+']null[v]')
     }else filters.push('[vbase]null[v]')
    }else filters.push('[vbase]null[v]')
    if(scene.sfx.length){const inputs=[`[${audioIndex}:a]`];scene.sfx.forEach((sfx,j)=>inputs.push(`[${audioIndex+j+1}:a]adelay=${Math.round(sfx.atSec*1000)}:all=1,volume=${sfx.volume}[sfx${j}]`));const mix=scene.sfx.map((_,j)=>`[sfx${j}]`).join('');filters.push(`${inputs[0]}volume=1[a0]`,...inputs.slice(1),`${mix}[a0]amix=inputs=${scene.sfx.length+1}:duration=first:dropout_transition=0,apad,atrim=duration=${duration}[a]`)}else filters.push(`[${audioIndex}:a]apad,atrim=duration=${duration}[a]`)
    args.push('-filter_complex',filters.join(';'),'-map','[v]','-map','[a]','-t',String(duration),'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-ar','48000','-r',String(timeline.fps),segment)
    await run(args);segmentFiles.push(segment);log(id,`Cena ${i+1}/${timeline.scenes.length} renderizada.`)
   }
   const transitionFilters:string[]=[]
   for(let i=0;i<segmentFiles.length;i++)transitionFilters.push('['+i+':v]settb=AVTB,setpts=PTS-STARTPTS,fps='+timeline.fps+',settb=AVTB,format=yuv420p[scenev'+i+']')
   let videoLabel='scenev0'
   let accumulated=timeline.scenes[0].durationSec
   for(let i=1;i<segmentFiles.length;i++){
    const scene=timeline.scenes[i]
    const requested=scene.transitionIn.durationSec
    const transitionDuration=Math.min(requested,accumulated*.45,scene.durationSec*.45)
    const type=scene.transitionIn.type
    const transitions:Record<string,string>={fade:'fade',dip_to_black:'fadeblack',slide_left:'slideleft',slide_right:'slideright',zoom:'zoomin',wipe:'wipeleft'}
    const transition=transitions[type]
    const nextLabel='joinedv'+i
    if(type==='cut'||!transition||transitionDuration<.05){
     transitionFilters.push('['+videoLabel+'][scenev'+i+']concat=n=2:v=1:a=0,settb=AVTB['+nextLabel+']')
     accumulated+=scene.durationSec
     if(type!=='cut'&&!transition)log(id,'Transição '+type+' desconhecida; aplicado corte seguro.','warn')
    }else{
     const offset=Math.max(0,accumulated-transitionDuration)
     transitionFilters.push('['+videoLabel+'][scenev'+i+']xfade=transition='+transition+':duration='+transitionDuration.toFixed(3)+':offset='+offset.toFixed(3)+',settb=AVTB['+nextLabel+']')
     accumulated+=scene.durationSec-transitionDuration
     log(id,'Transição '+type+' aplicada entre cenas '+i+' e '+(i+1)+' ('+transitionDuration.toFixed(2)+'s).')
    }
    videoLabel=nextLabel
   }
   const audioInputs=segmentFiles.map((_,i)=>'['+i+':a]').join('')
   transitionFilters.push(audioInputs+'concat=n='+segmentFiles.length+':v=0:a=1,apad,atrim=duration='+timeline.durationSec+'[aout]')
   transitionFilters.push('['+videoLabel+']tpad=stop_mode=clone:stop_duration='+timeline.durationSec+',trim=duration='+timeline.durationSec+',setpts=PTS-STARTPTS[vout]')
   const joined=join(work,'joined.mp4')
   const joinArgs=['-hide_banner','-loglevel','error','-y']
   for(const segment of segmentFiles)joinArgs.push('-i',segment)
   joinArgs.push('-filter_complex',transitionFilters.join(';'),'-map','[vout]','-map','[aout]','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-ar','48000','-t',String(timeline.durationSec),joined)
   await run(joinArgs)
   if(timeline.music.path){await run(['-hide_banner','-loglevel','error','-y','-i',joined,'-i',timeline.music.path,'-filter_complex','[1:a]volume='+timeline.music.volume+'[music];[0:a][music]amix=inputs=2:duration=first:dropout_transition=2,atrim=duration='+timeline.durationSec+'[a]','-map','0:v','-map','[a]','-c:v','copy','-c:a','aac','-b:a','192k','-t',String(timeline.durationSec),output])}else await run(['-hide_banner','-loglevel','error','-y','-i',joined,'-c','copy',output])
   const info=await stat(output);if(info.size<1024)throw new Error('O MP4 gerado está vazio ou incompleto.')
   const checked=await inspectOutput(output,timeline)
   if(preview){db.update(productions).set({previewPath:output,updatedAt:new Date()}).where(eq(productions.id,id)).run()}
   else{db.update(productions).set({videoPath:output,previewPath:null,outputDir,qaReport:checked.report,state:'QUALITY_CHECK',currentStep:'quality',progress:100,error:checked.report.approved?null:'A validação técnica do MP4 encontrou problemas.',updatedAt:new Date()}).where(eq(productions.id,id)).run();db.update(productionSteps).set({status:'done',finishedAt:new Date(),output:{path:output,sizeBytes:info.size,durationSec:checked.duration,width:checked.width,height:checked.height,fps:checked.fps,qaScore:checked.report.score},error:null}).where(and(eq(productionSteps.productionId,id),eq(productionSteps.step,'render'))).run();db.update(productionSteps).set({status:checked.report.approved?'done':'failed',finishedAt:new Date(),output:checked.report,error:checked.report.approved?null:'Falha na validação técnica do MP4.'}).where(and(eq(productionSteps.productionId,id),eq(productionSteps.step,'quality'))).run()}
   for(const issue of checked.report.issues)log(id,issue.message,issue.severity==='error'?'error':issue.severity==='warning'?'warn':'info')
   log(id,`MP4 validado: ${(info.size/1024/1024).toFixed(1)} MB · nota ${checked.report.score}/100.`)
   if(!checked.report.approved)throw new Error(preview?'A prévia reprovou no controle técnico. Consulte o histórico da produção.':'O MP4 foi gerado, mas reprovou no controle de qualidade. Consulte o relatório da produção.')
   return {productionId:id,path:output,name:basename(output),sizeBytes:info.size,durationSec:checked.duration,width:checked.width,height:checked.height,fps:checked.fps}
  }catch(error){await rm(output,{force:true}).catch(()=>undefined);const message=error instanceof Error?error.message:'Falha desconhecida na renderização.';if(!preview){db.update(productions).set({state:'FAILED',videoPath:null,error:message,updatedAt:new Date()}).where(eq(productions.id,id)).run();db.update(productionSteps).set({status:'failed',finishedAt:new Date(),error:message}).where(and(eq(productionSteps.productionId,id),eq(productionSteps.step,'render'))).run()}log(id,(preview?'Prévia: ':'')+message,'error');throw error
  }finally{await rm(work,{recursive:true,force:true}).catch(()=>undefined)}
 }}
}
