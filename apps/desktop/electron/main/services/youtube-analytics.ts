import { channels, type CzarDb } from '@czar/database'
import { eq } from 'drizzle-orm'

type OAuth={getAccessTokenForChannel(channelId:string,requireAnalyticsScope?:boolean):Promise<string>}
type Header={name:string}
type Report={columnHeaders?:Header[];rows?:Array<Array<string|number>>}
function number(value:unknown):number{const n=Number(value);return Number.isFinite(n)?n:0}
function dateOnly(date:Date):string{return date.toISOString().slice(0,10)}
function reportRows(report:Report){
  const names=(report.columnHeaders??[]).map(item=>item.name)
  return (report.rows??[]).map(row=>Object.fromEntries(names.map((name,index)=>[name,row[index]])))
}
function dateRange(startDate:string,days:number){
  const result:string[]=[]
  const cursor=new Date(startDate+'T00:00:00.000Z')
  for(let index=0;index<days;index++){
    result.push(dateOnly(cursor))
    cursor.setUTCDate(cursor.getUTCDate()+1)
  }
  return result
}
const ZERO={views:0,watchMinutes:0,subscribersGained:0,subscribersLost:0,likes:0,comments:0,shares:0}

export function createYouTubeAnalyticsService(db:CzarDb,oauth:OAuth,fetcher:typeof fetch=fetch){
  async function request(url:string,token:string):Promise<Record<string,unknown>>{
    const response=await fetcher(url,{headers:{authorization:'Bearer '+token}})
    const data=await response.json().catch(()=>({})) as Record<string,unknown>
    if(!response.ok){
      const apiError=data.error&&typeof data.error==='object'?data.error as Record<string,unknown>:{}
      const message=typeof apiError.message==='string'?apiError.message:''
      const details=Array.isArray(apiError.errors)?apiError.errors as Array<Record<string,unknown>>:[]
      const reason=details.map(item=>typeof item.reason==='string'?item.reason:'').filter(Boolean)[0]??''
      if(response.status===401)throw new Error('A autorização do YouTube expirou. Reconecte a conta em Configurações.')
      if(response.status===403){
        if(/accessNotConfigured|has not been used|disabled/i.test(reason+' '+message))throw new Error('YOUTUBE_ANALYTICS_API_DISABLED: '+message)
        if(/insufficientPermissions|insufficient authentication scopes/i.test(reason+' '+message))throw new Error('YOUTUBE_ANALYTICS_SCOPE_MISSING: '+message)
        throw new Error('A API do YouTube Analytics retornou acesso negado (403). '+(message||'Verifique as permissões do canal.'))
      }
      throw new Error(`Falha ao consultar YouTube Analytics (HTTP ${response.status}). ${message}`.trim())
    }
    return data
  }
  async function get(channelId:number,days:number){
    if(!Number.isInteger(days)||days<7||days>365)throw new Error('Selecione um período entre 7 e 365 dias.')
    const channel=db.select().from(channels).where(eq(channels.id,channelId)).get()
    if(!channel?.youtubeChannelId)throw new Error('Selecione um canal YouTube conectado.')
    const token=await oauth.getAccessTokenForChannel(channel.youtubeChannelId,false)
    const end=new Date(),start=new Date(end.getTime()-((days-1)*86400000))
    const startDate=dateOnly(start),endDate=dateOnly(end)
    const base=new URL('https://youtubeanalytics.googleapis.com/v2/reports')
    const common={ids:'channel==MINE',startDate,endDate}
    const dailyUrl=new URL(base)
    Object.entries({...common,metrics:'views,estimatedMinutesWatched,subscribersGained,subscribersLost,likes,comments,shares',dimensions:'day',sort:'day'}).forEach(([k,v])=>dailyUrl.searchParams.set(k,v))
    const videosUrl=new URL(base)
    Object.entries({...common,metrics:'views,estimatedMinutesWatched,averageViewDuration,likes,comments,shares',dimensions:'video',sort:'-views',maxResults:'10'}).forEach(([k,v])=>videosUrl.searchParams.set(k,v))

    // Fetch channel-level statistics first. They remain useful even when the
    // Analytics API has no rows or has not yet been enabled in Google Cloud.
    const channelData=await request('https://www.googleapis.com/youtube/v3/channels?part=snippet%2Cstatistics&id='+encodeURIComponent(channel.youtubeChannelId),token)
    const channelItems=Array.isArray(channelData.items)?channelData.items as Array<Record<string,unknown>>:[]
    const item=channelItems[0]??{}
    const stats=(item.statistics&&typeof item.statistics==='object'?item.statistics:{}) as Record<string,unknown>
    const snippet=(item.snippet&&typeof item.snippet==='object'?item.snippet:{}) as Record<string,unknown>

    let dailyRows:ReturnType<typeof reportRows>=[]
    let videoRows:ReturnType<typeof reportRows>=[]
    let notice:string|null=null
    try{
      const [dailyData,videoData]=await Promise.all([request(dailyUrl.toString(),token),request(videosUrl.toString(),token)])
      dailyRows=reportRows(dailyData as Report)
      videoRows=reportRows(videoData as Report)
    }catch(error){
      const message=error instanceof Error?error.message:'Falha desconhecida no YouTube Analytics.'
      if(message.startsWith('YOUTUBE_ANALYTICS_API_DISABLED:')){
        notice='A API YouTube Analytics está desativada no projeto Google Cloud. O CZAR está exibindo as estatísticas públicas do canal e métricas analíticas zeradas até a API ser ativada.'
      }else if(message.startsWith('YOUTUBE_ANALYTICS_SCOPE_MISSING:')){
        notice='A conta ainda não concedeu acesso ao YouTube Analytics. Reconecte o canal em Configurações para atualizar as permissões. As estatísticas básicas do canal continuam disponíveis.'
      }else{
        notice='Não foi possível carregar os relatórios detalhados do YouTube Analytics: '+message+' As estatísticas básicas do canal continuam disponíveis.'
      }
    }

    const dailyMap=new Map(dailyRows.map(row=>[String(row.day??''),row]))
    const daily=dateRange(startDate,days).map(date=>{
      const row=dailyMap.get(date)??{}
      return {date,views:number(row.views),watchMinutes:number(row.estimatedMinutesWatched),subscribersGained:number(row.subscribersGained),subscribersLost:number(row.subscribersLost),likes:number(row.likes),comments:number(row.comments),shares:number(row.shares)}
    })
    const summary=daily.reduce((total,row)=>({
      views:total.views+row.views,watchMinutes:total.watchMinutes+row.watchMinutes,
      subscribersGained:total.subscribersGained+row.subscribersGained,subscribersLost:total.subscribersLost+row.subscribersLost,
      likes:total.likes+row.likes,comments:total.comments+row.comments,shares:total.shares+row.shares
    }),{...ZERO})
    const ids=videoRows.map(row=>String(row.video??'')).filter(id=>/^[A-Za-z0-9_-]{11}$/.test(id))
    let titles=new Map<string,string>()
    if(ids.length){
      try{
        const details=await request('https://www.googleapis.com/youtube/v3/videos?part=snippet&id='+ids.join(','),token)
        const items=Array.isArray(details.items)?details.items as Array<Record<string,unknown>>:[]
        titles=new Map(items.map(video=>[String(video.id),String((video.snippet as Record<string,unknown>|undefined)?.title??'Vídeo sem título')]))
      }catch{/* keep analytics metrics even if video metadata is temporarily unavailable */}
    }
    const videos=videoRows.map(row=>({
      videoId:String(row.video??''),title:titles.get(String(row.video??''))??'Vídeo sem título',
      views:number(row.views),watchMinutes:number(row.estimatedMinutesWatched),averageViewDuration:number(row.averageViewDuration),
      likes:number(row.likes),comments:number(row.comments),shares:number(row.shares)
    }))
    return {
      channel:{id:channel.youtubeChannelId,title:String(snippet.title??channel.name),subscriberCount:stats.hiddenSubscriberCount===true||stats.subscriberCount===undefined?null:number(stats.subscriberCount),viewCount:number(stats.viewCount),videoCount:number(stats.videoCount)},
      period:{startDate,endDate,days},summary:{...summary,netSubscribers:summary.subscribersGained-summary.subscribersLost,averageViewDuration:summary.views?summary.watchMinutes*60/summary.views:0},
      daily,videos,notice
    }
  }
  return {get}
}
