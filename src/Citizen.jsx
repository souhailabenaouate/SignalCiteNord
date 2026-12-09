import ChatWidget from "./ChatWidget";
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useApp } from './store'
import { AppShell, AlertMap, ACard, Steps } from './shared'
import TerritoryMap from './TerritoryMap'
import { MessageCircle, LocateFixed, Send, CheckCircle2, Home, PlusCircle, ListChecks, Map, LifeBuoy, ArrowRight, LogOut } from 'lucide-react'
const TYPES = ['waste', 'road', 'light', 'water', 'coast', 'other']
const WA = 'https://wa.me/212600000000?text=Bonjour%20SignalCit%C3%A9%20Nord' // replace with the real WhatsApp number

const N8N_CHAT_URL =
  import.meta.env.VITE_N8N_CHAT_URL ||
  'http://localhost:5678/webhook/1a939fef-1a34-47f2-9afd-f106709be2f7/chat'

export function CitizenShell() {
  const { mine, lang } = useApp()
  return (
    <>
      <AppShell cls="citizen" home="/app" groups={[
        ['grpCit', [['/app', Home, 'cHome', 0, true], ['/app/report', PlusCircle, 'reportTitle'], ['/app/mine', ListChecks, 'cMine', mine.length], ['/app/map', Map, 'map']]],
        ['grpSupport', [['/app/help', LifeBuoy, 'cHelp']]]
      ]} />
      <ChatWidget apiUrl={import.meta.env.VITE_API_URL} webhookUrl={N8N_CHAT_URL} role="citizen" lang={lang} />
    </>
  )
}

const useMine = () => { const { alerts, mine } = useApp(); return alerts.filter(a => mine.includes(a.id)).reverse() }

// Invitation à se connecter pour suivre ses signalements (masquée si déjà connecté)
// Non connecté : invitation à se connecter. Connecté : nom + bouton Déconnexion.
function LoginBanner() {
  const { t, user, logout } = useApp()
  if (user?.role === 'citizen') {
    return (
      <div className="card row">
        <p>{user.name} · {user.email}</p>
        <button type="button" className="btn g sm" onClick={logout}><LogOut size={14} /> {t('logout')}</button>
      </div>
    )
  }
  return (
    <div className="card row">
      <p>{t('trackBanner')}</p>
      <Link to="/login" state={{ role: 'citizen' }} className="btn sm">{t('signin')}</Link>
    </div>
  )
}

export function CitizenHome() {
  const { t, alerts } = useApp()
  const my = useMine()
  const solved = Math.round((alerts.filter(a => a.status === 'resolved').length / alerts.length) * 100)
  return (
    <>
      <section className="welcome"><div><h1>{t('welcomeC')}</h1><p>{t('quick')}</p></div></section>
      <LoginBanner />
      <div className="quick">
        <motion.a whileHover={{ y: -6 }} className="card wa" href={WA} target="_blank" rel="noreferrer"><MessageCircle size={34} /><h3>{t('wa')}</h3><p>{t('waSub')}</p></motion.a>
        <motion.div whileHover={{ y: -6 }}><Link to="/app/report" className="card qa"><PlusCircle size={34} /><h3>{t('form')}</h3><p>{t('reportSub')}</p></Link></motion.div>
      </div>
      <div className="kpis">
        <div className="card kpi"><b>{my.length}</b><span>{t('cMine')}</span></div>
        <div className="card kpi"><b>{alerts.length}</b><span>{t('community')}</span></div>
        <div className="card kpi"><b>{solved}%</b><span>{t('resRate')}</span></div>
      </div>
      <div className="dash-grid">
        <div><h2>{t('cMine')}</h2>{my.length ? <div className="cards">{my.slice(0, 2).map(a => <div key={a.id}><ACard a={a} /><Steps status={a.status} /></div>)}</div> : <p className="lead">{t('noMine')}</p>}</div>
        <div className="side"><h2>{t('map')}</h2><AlertMap list={alerts.filter(a => a.status !== 'resolved')} h={280} /><Link to="/app/map" className="btn g sm">{t('map')} <ArrowRight size={14} /></Link></div>
      </div>
      <small>{t('demoData')}</small>
    </>
  )
}

export function CitizenReport() {
  const { t, addAlert } = useApp()
  const [f, setF] = useState({ type: 'road', customType: '', urgency: 'medium', desc: '', commune: 'Tanger', lat: 35.767, lon: -5.8 })
  const [loc, setLoc] = useState(false)
  const [done, setDone] = useState(null)
  const locate = () => navigator.geolocation?.getCurrentPosition(p => { setF(x => ({ ...x, lat: p.coords.latitude, lon: p.coords.longitude })); setLoc(true) })
  const submit = async e => {
    e.preventDefault()
    const code = await addAlert(f)
    setDone(code)
    setF({ ...f, customType: '', urgency: 'medium', desc: '' })
    setLoc(false)
  }
  return (
    <>
      <h1>{t('reportTitle')}</h1><p className="lead">{t('reportSub')}</p>
      <LoginBanner />
      <div className="two">
        <a className="card wa" href={WA} target="_blank" rel="noreferrer"><MessageCircle size={34} /><h3>{t('wa')}</h3><p>{t('waSub')}</p></a>
        <form className="card" onSubmit={submit}>
          <h3>{t('form')}</h3>
          <label>{t('type')}<select value={f.type} onChange={e => setF({ ...f, type: e.target.value })}>{TYPES.map(k => <option key={k} value={k}>{t(k)}</option>)}</select></label>
          {f.type === 'other' && (
            <label>{t('otherLabel')}<input required placeholder="Ex: Bruit, animal errant, arbre tombé..." value={f.customType} onChange={e => setF({ ...f, customType: e.target.value })} /></label>
          )}
          <label>{t('commune')}<select value={f.commune} onChange={e => setF({ ...f, commune: e.target.value })}>{['Tanger', 'Assilah', 'M’diq', 'Fnideq', 'Tétouan', 'Chefchaouen', 'Ouezzane'].map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Degré d'urgence<select value={f.urgency} onChange={e => setF({ ...f, urgency: e.target.value })}>{['low', 'medium', 'high', 'critical'].map(u => <option key={u} value={u}>{t(u)}</option>)}</select></label>
          <label>{t('desc')}<textarea required rows={3} value={f.desc} onChange={e => setF({ ...f, desc: e.target.value })} /></label>
          <div className="row"><button type="button" className="btn g" onClick={locate}><LocateFixed size={16} /> {loc ? t('located') : t('locate')}</button><button className="btn"><Send size={16} /> {t('send')}</button></div>
          <small>{t('ai')}</small>
          {done && <div className="ok"><CheckCircle2 size={18} /> {t('sent')} <b>{done}</b></div>}
        </form>
      </div>
    </>
  )
}

export function CitizenMine() {
  const { t } = useApp()
  const my = useMine()
  return (
    <>
      <h1>{t('cMine')}</h1>
      {my.length ? <div className="cards">{my.map(a => <div key={a.id}><ACard a={a} /><Steps status={a.status} /></div>)}</div>
        : <div className="card empty"><ListChecks size={40} /><p>{t('noMine')}</p><Link to="/app/report" className="btn">{t('reportTitle')}</Link></div>}
    </>
  )
}

export function CitizenMap() {
  const { t } = useApp()
  return <><h1>{t('map')}</h1><TerritoryMap h={540} /></>
}

export function CitizenHelp() {
  const { t } = useApp()
  const [f, setF] = useState({ subject: 'claim', message: '' })
  const [sent, setSent] = useState([])
  // Replace with POST /feedback when the backend is ready.
  const submit = e => { e.preventDefault(); setSent(s => [{ ...f, at: Date.now() }, ...s]); setF({ ...f, message: '' }) }
  return (
    <>
      <h1>{t('helpTitle')}</h1><p className="lead">{t('helpSub')}</p>
      <div className="two">
        <form className="card" onSubmit={submit}>
          <label>{t('subject')}<select value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })}>{['claim', 'question', 'bug', 'idea', 'other'].map(k => <option key={k} value={k}>{t(k)}</option>)}</select></label>
          <label>{t('message')}<textarea required rows={6} value={f.message} onChange={e => setF({ ...f, message: e.target.value })} /></label>
          <button className="btn"><Send size={16} /> {t('sendMsg')}</button>
        </form>
        <div className="card"><h3>{t('myTickets')}</h3>
          {sent.length === 0 ? <p>{t('none')}</p> : sent.map((s, i) => <div key={i} className="wa-row"><CheckCircle2 size={16} /><span><b>{t(s.subject)}</b><br /><small>{s.message}</small></span></div>)}</div>
      </div>
    </>
  )
}