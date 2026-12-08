import ChatWidget from "./ChatWidget";
import { useState } from 'react'
import { LayoutDashboard, ListChecks, Map, Play, CheckCircle2, Navigation, Timer, BellRing } from 'lucide-react'
import { useApp, age, isOverdue, sortAlerts, fmt } from './store'
import { AppShell, ACard, AlertMap, Steps } from './shared'

const mineOpen = (alerts, user) => sortAlerts(alerts.filter(a => a.assignee === user.name && a.status !== 'resolved'))

export function TechShell() {
  const { alerts, user, lang } = useApp()
  return (
    <>
      <AppShell cls="tech" home="/tech" bell="mine" groups={[['grpWork', [['/tech', LayoutDashboard, 'tDash', 0, true], ['/tech/tasks', ListChecks, 'tasks', mineOpen(alerts, user).length], ['/tech/map', Map, 'map']]]]} />
      <ChatWidget apiUrl={import.meta.env.VITE_API_URL} role="technician" technicianId={user?.name} lang={lang} />
    </>
  )
}

function Task({ a }) {
  const { t, upd } = useApp()
  const [note, setNote] = useState('')
  const [fin, setFin] = useState(false)
  const [urgOk, setUrgOk] = useState(() => Boolean(a.urgencyVerified || JSON.parse(localStorage.getItem('verified_urg') || '{}')[a.id]))
  const markVerified = () => {
    const v = JSON.parse(localStorage.getItem('verified_urg') || '{}')
    v[a.id] = true
    localStorage.setItem('verified_urg', JSON.stringify(v))
    setUrgOk(true)
  }
  return (
    <div>
      <ACard a={a}>
        <a className="btn sm g" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lon}`}><Navigation size={14} /> {t('route')}</a>
        {a.status === 'assigned' && <button className="btn sm" onClick={() => upd(a.id, { status: 'progress' })}><Play size={14} /> {t('start')}</button>}
        {a.status === 'progress' && !fin && <button className="btn sm y" onClick={() => setFin(true)}><CheckCircle2 size={14} /> {t('finish')}</button>}
      </ACard>
      <div className="row" style={{ marginTop: 8, alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <small>Urgence citoyen : <b>{t(a.urgency)}</b></small>
        <select
          value={a.urgency}
          onChange={e => { upd(a.id, { urgency: e.target.value, urgencyVerified: true }); markVerified() }}
          style={{ width: 'auto', padding: '4px 8px' }}
        >
          {['low', 'medium', 'high', 'critical'].map(u => <option key={u} value={u}>{t(u)}</option>)}
        </select>
        {!urgOk ? (
          <button className="btn sm g" type="button" onClick={() => { upd(a.id, { urgency: a.urgency, urgencyVerified: true }); markVerified() }}>
            Valider le degré
          </button>
        ) : (
          <small style={{ color: '#22c55e', fontWeight: 600 }}>✓ Degré validé</small>
        )}
      </div>
      <Steps status={a.status} />
      {fin && <div className="card noteform"><label>{t('note')}<textarea rows={2} value={note} onChange={e => setNote(e.target.value)} /></label>
        <button className="btn sm y" onClick={() => upd(a.id, { status: 'resolved', note })}>{t('resolve')}</button></div>}
    </div>
  )
}

export function TechDash() {
  const { t, alerts, user } = useApp()
  const open = mineOpen(alerts, user)
  const done = alerts.filter(a => a.assignee === user.name && a.status === 'resolved').length
  const late = open.filter(isOverdue).length
  const next = open[0]
  const kpi = [['myTasks', open.length], ['kOver', late], ['tasksDone', done]]
  return (
    <>
      <section className="welcome tech-w"><div><h1>{t('tDash')}, {user.name}</h1><p><b>{open.length}</b> {t('openTasks')}</p></div>
        {next && <div className="timer"><Timer size={18} /> {fmt(age(next))}<small>{next.id}</small></div>}</section>
      <div className="kpis">{kpi.map(([k, v]) => <div key={k} className="card kpi"><b>{v}</b><span>{t(k)}</span></div>)}</div>
      <div className="dash-grid">
        <div><h2>{t('nextTask')}</h2>{next ? <Task a={next} /> : <p className="lead">{t('noTasks')}</p>}</div>
        <div className="side"><h2>{t('map')}</h2><AlertMap list={open} h={300} /></div>
      </div>
      <small>{t('demoData')}</small>
    </>
  )
}

export function TechTasks() {
  const { t, alerts, user } = useApp()
  const [tab, setTab] = useState('open')
  const mine = sortAlerts(alerts.filter(a => a.assignee === user.name))
  const list = mine.filter(a => (tab === 'open' ? a.status !== 'resolved' : a.status === 'resolved'))
  return (
    <>
      <h1>{t('tasks')}</h1>
      <div className="seg wide">{[['open', 'myTasks'], ['done', 'tasksDone']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(l)}</button>)}</div>
      <div className="cards">{list.length ? list.map(a => <Task key={a.id} a={a} />) : <p className="lead">{t('noTasks')}</p>}</div>
    </>
  )
}

export function TechMap() {
  const { t, alerts, user } = useApp()
  return <><h1>{t('map')}</h1><AlertMap list={mineOpen(alerts, user)} h={560} /></>
}
