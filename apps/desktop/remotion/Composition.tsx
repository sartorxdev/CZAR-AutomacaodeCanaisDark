import React from 'react'
import {AbsoluteFill,Audio,Img,Loop,OffthreadVideo,Sequence,interpolate,staticFile,useCurrentFrame,useVideoConfig} from 'remotion'
import type {Timeline,TimelineScene} from '@czar/shared'
type Props={timeline:Timeline}
const CaptionTrack:React.FC<{scene:TimelineScene;timeline:Timeline}>=({scene,timeline})=>{
 const frame=useCurrentFrame(),{fps}=useVideoConfig(),c=timeline.captions
 if(!c.enabled||!scene.captionWords.length)return null
 const words=scene.captionWords.map(w=>({...w,start:Math.max(0,Math.round((w.startSec-scene.startSec)*fps)),end:Math.max(1,Math.round((w.endSec-scene.startSec)*fps))}))
 const active=words.findIndex(w=>frame>=w.start&&frame<w.end)
 if(active<0)return null
 const first=Math.floor(active/c.wordsPerLine)*c.wordsPerLine,line=words.slice(first,first+c.wordsPerLine)
 const opacity=c.animation==='fade'?interpolate(frame,[words[active].start,words[active].start+Math.max(1,Math.round(fps*.12))],[0,1],{extrapolateRight:'clamp'}):1
 const scale=c.animation==='pop'?interpolate(frame,[words[active].start,words[active].start+Math.max(1,Math.round(fps*.12))],[.88,1],{extrapolateRight:'clamp'}):1
 return <AbsoluteFill style={{justifyContent:c.position==='top'?'flex-start':c.position==='center'?'center':'flex-end',alignItems:'center',padding:c.position==='top'?'10% 7%':'7% 7%',pointerEvents:'none'}}><div style={{display:'flex',flexWrap:'wrap',justifyContent:'center',gap:c.fontSize*.22,maxWidth:'94%',opacity,transform:`scale(${scale})`,textAlign:'center'}}>{line.map((word,i)=><span key={first+i} style={{fontFamily:c.fontFamily,fontSize:c.fontSize,fontWeight:900,lineHeight:1.2,textTransform:c.uppercase?'uppercase':'none',color:c.animation==='karaoke'&&first+i===active?c.highlightColor:c.color,WebkitTextStroke:`1px ${c.strokeColor}`,textShadow:'0 3px 14px rgba(0,0,0,.95)',letterSpacing:'.01em'}}>{word.text}</span>)}</div></AbsoluteFill>
}
const Scene:React.FC<{scene:TimelineScene;timeline:Timeline}>=({scene,timeline})=>{
 const frame=useCurrentFrame(),{fps}=useVideoConfig(),duration=Math.max(1,Math.round(scene.durationSec*fps)),transition=Math.min(Math.round(scene.transitionIn.durationSec*fps),Math.floor(duration/2)),visual=scene.visuals[0],progress=frame/Math.max(1,duration),intensity=visual.motionIntensity
 const zoom=visual.motion==='zoom_out'?1+intensity*(1-progress):visual.motion==='zoom_in'?1+intensity*progress:1+intensity*.35
 const x=visual.motion==='pan_left'?intensity*100*(.5-progress):visual.motion==='pan_right'?intensity*100*(progress-.5):0
 const y=visual.motion==='pan_up'?intensity*100*(.5-progress):visual.motion==='pan_down'?intensity*100*(progress-.5):0
 const fadeIn=transition>0?interpolate(frame,[0,transition],[scene.transitionIn.type==='dip_to_black'?0:.12,1],{extrapolateRight:'clamp'}):1
 const slide=scene.transitionIn.type==='slide_left'?interpolate(frame,[0,Math.max(1,transition)],[35,0],{extrapolateRight:'clamp'}):scene.transitionIn.type==='slide_right'?interpolate(frame,[0,Math.max(1,transition)],[-35,0],{extrapolateRight:'clamp'}):0
 const grade=timeline.colorGrade==='warm'?'sepia(.2) saturate(1.12)':timeline.colorGrade==='cold'?'hue-rotate(12deg) saturate(.9)':timeline.colorGrade==='desaturated'?'saturate(.55)':timeline.colorGrade==='vivid'?'saturate(1.3)':timeline.colorGrade==='cinematic'?'contrast(1.12) saturate(.88)':'none'
 const video=<OffthreadVideo src={staticFile(visual.path)} muted style={{width:'100%',height:'100%',objectFit:'cover',transform:`scale(${zoom}) translate(${x}%,${y}%)`,filter:grade}}/>
 return <AbsoluteFill style={{backgroundColor:'#000',overflow:'hidden'}}><AbsoluteFill style={{opacity:fadeIn,transform:`translateX(${slide}%)`}}>
 {visual.kind==='video'?(visual.loop&&visual.sourceDurationSec?<Loop durationInFrames={Math.max(1,Math.round(visual.sourceDurationSec*fps))}>{video}</Loop>:video):<Img src={staticFile(visual.path)} style={{width:'100%',height:'100%',objectFit:'cover',transform:`scale(${zoom}) translate(${x}%,${y}%)`,filter:grade}}/>}
 <AbsoluteFill style={{background:'linear-gradient(180deg,rgba(0,0,0,.10),transparent 28%,transparent 65%,rgba(0,0,0,.30))'}}/><CaptionTrack scene={scene} timeline={timeline}/></AbsoluteFill>
 {scene.audioPath&&<Audio src={staticFile(scene.audioPath)} volume={1}/>}
 {scene.sfx.map((sfx,i)=><Sequence key={i} from={Math.max(0,Math.round((sfx.atSec-scene.startSec)*fps))}><Audio src={staticFile(sfx.path)} volume={sfx.volume}/></Sequence>)}
 </AbsoluteFill>
}
export const CzarVideo:React.FC<Props>=({timeline})=><AbsoluteFill style={{backgroundColor:'#000'}}>{timeline.scenes.map(scene=><Sequence key={scene.index} from={Math.round(scene.startSec*timeline.fps)} durationInFrames={Math.max(1,Math.round(scene.durationSec*timeline.fps))}><Scene scene={scene} timeline={timeline}/></Sequence>)}{timeline.music.path&&<Audio src={staticFile(timeline.music.path)} volume={timeline.music.volume}/>}</AbsoluteFill>
