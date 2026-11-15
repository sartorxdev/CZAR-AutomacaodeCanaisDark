import { useCallback, useEffect, useState } from 'react'
import { HashRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { ipc } from './hooks/useIpc'
import { ChannelWorkspaceContext, type WorkspaceChannel } from './contexts/ChannelWorkspace'
import ChannelPicker from './pages/ChannelPicker'
import { AppShell } from './layouts/AppShell'
import Analytics from './pages/Analytics'
import Biblioteca from './pages/Biblioteca'
import Cacador from './pages/Cacador'
import CentralIA from './pages/CentralIA'
import Configuracoes from './pages/Configuracoes'
import Dashboard from './pages/Dashboard'
import Ideias from './pages/Ideias'
import Logs from './pages/Logs'
import Moldes from './pages/Moldes'
import Narracao from './pages/Narracao'
import Producoes from './pages/Producoes'
import Publicacoes from './pages/Publicacoes'
import Thumbnails from './pages/Thumbnails'

function ChannelGate(){
  const navigate=useNavigate()
  const [channels,setChannels]=useState<WorkspaceChannel[]>([])
  const [activeChannel,setActiveChannel]=useState<WorkspaceChannel|null>(null)
  const [loading,setLoading]=useState(true)
  const refreshChannels=useCallback(async()=>{
    const list=await ipc('production:channels') as WorkspaceChannel[]
    setChannels(list)
    setActiveChannel(current=>current?list.find(item=>item.id===current.id)??current:null)
    return list
  },[])
  useEffect(()=>{
    let mounted=true
    void ipc('production:channels').then(list=>{
      if(mounted)setChannels(list as WorkspaceChannel[])
    }).catch(()=>{}).finally(()=>{if(mounted)setLoading(false)})
    return()=>{mounted=false}
  },[])
  const refresh=useCallback(async()=>{
    const list=await refreshChannels()
    if(activeChannel){
      const updated=list.find(item=>item.id===activeChannel.id)
      if(updated)setActiveChannel(updated)
    }
    return list
  },[activeChannel,refreshChannels])
  return <ChannelWorkspaceContext.Provider value={{
    activeChannel:activeChannel as WorkspaceChannel,
    setActiveChannel,
    refreshChannels:refresh
  }}>
    {!activeChannel?<ChannelPicker channels={channels} loading={loading} onSelect={channel=>{navigate('/');setActiveChannel(channel)}} onCreated={channel=>{navigate('/');setChannels(old=>[...old,channel]);setActiveChannel(channel)}} onUpdated={refresh}/>:<Routes>
      <Route element={<AppShell/>}>
        <Route index element={<Dashboard/>}/>
        <Route path="cacador" element={<Cacador/>}/>
        <Route path="moldes" element={<Moldes/>}/>
        <Route path="ideias" element={<Ideias/>}/>
        <Route path="producoes" element={<Producoes/>}/>
        <Route path="thumbnails" element={<Thumbnails/>}/>
        <Route path="publicacoes" element={<Publicacoes/>}/>
        <Route path="analytics" element={<Analytics/>}/>
        <Route path="biblioteca" element={<Biblioteca/>}/>
        <Route path="narracao" element={<Narracao/>}/>
        <Route path="central-ia" element={<CentralIA/>}/>
        <Route path="logs" element={<Logs/>}/>
        <Route path="configuracoes" element={<Configuracoes/>}/>
      </Route>
    </Routes>}
  </ChannelWorkspaceContext.Provider>
}

export default function App(){
  return <HashRouter><ChannelGate/></HashRouter>
}
