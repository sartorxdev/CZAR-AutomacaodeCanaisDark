import React from 'react'
import {Composition,registerRoot} from 'remotion'
import {CzarVideo} from './Composition'
import type {Timeline} from '@czar/shared'
const empty:Timeline={fps:30,width:1920,height:1080,durationSec:1,scenes:[],captions:{enabled:false,position:'bottom',fontFamily:'Arial',fontSize:48,color:'#ffffff',highlightColor:'#ffff00',strokeColor:'#000000',uppercase:false,wordsPerLine:4,animation:'none'},colorGrade:'none',music:{path:null,volume:0,duckingDb:-12}}
const Root:React.FC=()=> <Composition id="CZAR-VIDEO" component={CzarVideo} durationInFrames={30} fps={30} width={1920} height={1080} defaultProps={{timeline:empty}} calculateMetadata={({props})=>{const timeline=props?.timeline??empty;return {durationInFrames:Math.max(1,Math.ceil(timeline.durationSec*timeline.fps)),fps:timeline.fps,width:timeline.width,height:timeline.height}}}/>
registerRoot(Root)
