import { createContext, useContext } from 'react'

export type WorkspaceChannel = {
  id:number
  name:string
  niche:string
  language:string
  country:string
  youtubeChannelId:string|null
  connectedAccount:string|null
  handle:string|null
  productionSettings?:Record<string,unknown>|null
}

export type ChannelWorkspaceValue = {
  activeChannel:WorkspaceChannel
  setActiveChannel:(channel:WorkspaceChannel|null)=>void
  refreshChannels:()=>Promise<WorkspaceChannel[]>
}

export const ChannelWorkspaceContext = createContext<ChannelWorkspaceValue|null>(null)

export function useChannelWorkspace(){
  const value=useContext(ChannelWorkspaceContext)
  if(!value)throw new Error('Workspace de canais indisponível.')
  return value
}

export function channelAvatar(channel:WorkspaceChannel){
  const settings=channel.productionSettings??{}
  // A foto oficial do canal conectado prevalece; a imagem manual fica como fallback.
  return typeof settings.youtubeAvatarDataUrl==='string'&&settings.youtubeAvatarDataUrl.startsWith('data:image/')?settings.youtubeAvatarDataUrl:
    typeof settings.avatarUrl==='string'&&settings.avatarUrl.trim()?settings.avatarUrl:
    typeof settings.avatarDataUrl==='string'?settings.avatarDataUrl:null
}
