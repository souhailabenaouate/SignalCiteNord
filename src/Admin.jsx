import ChatWidget from "./ChatWidget";
import { useState } from 'react'
import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { LayoutDashboard, Siren, Map, MessageCircle, Users, BarChart3, Settings, BellRing, CheckCircle2, ClipboardList, Flame, UserCheck, X, Copy } from 'lucide-react'
import { useApp, age, isOverdue, sortAlerts, fmt, SLA, ADMIN_CODE } from './store'
import { AppShell, Urgency, Chat, ACard } from './shared'
import TerritoryMap from './TerritoryMap'

export function AdminShell() {
  const { alerts, users, lang } = useApp()
  const urgent = alerts.filter(a => a.status !== 'resolved' && (a.urgency === 'critical' || a.urgency === 'high')).length
  const pend = users.filter(u => u.role === 'technician' && !u.ok).length
  return (
    <>
      <AppShell cls="admin" home="/admin" bell="all" groups={[
        ['grpMain', [['/admin', LayoutDashboard, 'dash', 0, true], ['/admin/alerts', Siren, 'alerts', urgent], ['/admin/map', Map, 'map']]],
        ['grpAdmin', [['/admin/team', Users, 'team', pend], ['/admin/analytics', BarChart3, 'analytics'], ['/admin/settings', Settings, 'settings']]],
        ['grpChan', [['/admin/whatsapp', MessageCircle, 'whatsapp']]]
      ]} />
      <ChatWidget apiUrl={import.meta.env.VITE_API_URL} role="admin" lang={lang} />
    </>
  )
}

function AssignSelect({ a }) {
  const { t, users, assign } = useApp()
  return (
    <select className="asg" value={a.assignee || ''} onChange={e => assign(a.id, e.target.value)}>
      <option value="">{t('assignTo')}</option>
      {users.filter(u => u.role === 'technician' && u.ok).map(u => <option key={u.email} value={u.name}>{u.name}</option>)}
    </select>
  )
}

export function AdminDash() {
  const { t, alerts, users, escalate, user } = useApp()
  const open = alerts.filter(a => a.status !== 'resolved')
  const late = open.filter(isOverdue)
  const urgent = open.filter(a => a.urgency === 'critical' || a.urgency === 'high')
  const unassigned = sortAlerts(open.filter(a => !a.assignee))
  const techs = users.filter(u => u.role === 'technician' && u.ok)
  const [sent, setSent] = useState(false)
  const kpi = [['kOpen', open.length, ClipboardList], ['kUrgent', urgent.length, Flame], ['kOver', late.length, BellRing], ['kRes', alerts.length - open.length, CheckCircle2]]
  return (
    <>
      <section className="welcome"><div><h1>{t('hello')} {user.name}</h1><p><b>{unassigned.length}</b> {t('unassigned').toLowerCase()} · <b>{urgent.length}</b> {t('urgentToday')}</p></div>
        <Link to="/admin/alerts" className="btn y">{t('alerts')}</Link></section>
      {late.length > 0 && <div className="banner"><BellRing size={22} /><span><b>{late.length}</b> {t('overdueTitle')}</span>
        <button className="btn y sm" onClick={() => { late.forEach(a => escalate(a.id, true)); setSent(true) }}>{sent ? t('notified') : t('notify')}</button></div>}
      <div className="kpis">{kpi.map(([k, v, I]) => <div key={k} className={'card kpi ' + k}><span className="kico"><I size={20} /></span><b>{v}</b><span>{t(k)}</span></div>)}</div>
      <TerritoryMap h={470} />
      <div className="dash-grid">
        <div><h2>{t('unassigned')}</h2><div className="cards">{unassigned.slice(0, 4).map(a => <ACard key={a.id} a={a}><AssignSelect a={a} /></ACard>)}</div></div>
        <div className="side"><div className="card"><h3>{t('workload')}</h3>
          {techs.map(u => { const n = open.filter(a => a.assignee === u.name).length; return <div key={u.email} className="hbar"><span>{u.name}</span><div><motion.i initial={{ width: 0 }} animate={{ width: Math.min(100, n * 25) + '%' }} transition={{ duration: 0.9 }} /></div><b>{n}</b></div> })}</div></div>
      </div>
      <small>{t('demoData')}</small>
    </>
  )
}

export function AlertsPage() {
  const { t, alerts } = useApp()
  const [flt, setFlt] = useState('all')
  const list = sortAlerts(alerts).filter(a => flt === 'all' || a.status === flt)
  return (
    <>
      <h1>{t('alerts')}</h1>
      <div className="seg wide">{['all', 'new', 'assigned', 'progress', 'resolved'].map(k => <button key={k} className={flt === k ? 'on' : ''} onClick={() => setFlt(k)}>{t(k)}</button>)}</div>
      <div className="scroll"><table>
        <thead><tr><th>ID</th><th>{t('type')}</th><th>{t('urgency')}</th><th>{t('age')}</th><th>{t('source')}</th><th>{t('status')}</th><th>{t('assignTo')}</th></tr></thead>
        <tbody>{list.map(a => (
          <tr key={a.id} className={isOverdue(a) ? 'late' : ''}>
            <td><b>{a.id}</b><br /><small>{a.desc}</small></td><td>{t(a.type)}<br /><small>{a.commune}</small></td>
            <td><Urgency u={a.urgency} /></td><td>{fmt(age(a))}</td><td>{a.src === 'whatsapp' ? t('wWa') : t('wApp')}</td><td>{t(a.status)}</td>
            <td>{a.status === 'resolved' ? a.assignee : <AssignSelect a={a} />}</td>
          </tr>))}</tbody>
      </table></div>
    </>
  )
}

export function MapPage() {
  const { t } = useApp()
  return <><h1>{t('map')}</h1><TerritoryMap h={560} /></>
}

export function TeamPage() {
  const { t, users, alerts, approve, reject } = useApp()
  const pend = users.filter(u => u.role === 'technician' && !u.ok)
  const techs = users.filter(u => u.role === 'technician' && u.ok)
  return (
    <>
      <h1>{t('team')}</h1>
      <h2>{t('pendingReq')}</h2>
      {pend.length === 0 ? <p className="lead">{t('noPending')}</p> : <div className="cards">{pend.map(u => (
        <div key={u.email} className="card req"><span className="av">{u.name[0]}</span><div><b>{u.name}</b><br /><small>{u.email}</small></div>
          <button className="btn sm y" onClick={() => approve(u.email)}><UserCheck size={14} /> {t('approve')}</button>
          <button className="btn sm g" onClick={() => reject(u.email)}><X size={14} /> {t('reject')}</button></div>))}</div>}
      <h2>{t('technician')}</h2>
      <div className="grid3">{techs.map(u => { const n = alerts.filter(a => a.assignee === u.name && a.status !== 'resolved').length; const d = alerts.filter(a => a.assignee === u.name && a.status === 'resolved').length
        return <div key={u.email} className="card"><span className="av">{u.name[0]}</span><h3>{u.name}</h3><small>{u.email}</small><p><b>{n}</b> {t('openTasks')} · <b>{d}</b> {t('tasksDone')}</p><span className="bd medium">{t('activeTag')}</span></div> })}</div>
    </>
  )
}

export function AnalyticsPage() {
  const { t, alerts } = useApp()
  const rate = Math.round((alerts.filter(a => a.status === 'resolved').length / alerts.length) * 100)
  const open = alerts.filter(a => a.status !== 'resolved')
  const avg = open.length ? open.reduce((s, a) => s + age(a), 0) / open.length : 0
  const communes = [...new Set(alerts.map(a => a.commune))].map(c => [c, alerts.filter(a => a.commune === c).length]).sort((a, b) => b[1] - a[1])
  const wa = alerts.filter(a => a.src === 'whatsapp').length
  const Bars = ({ rows }) => { const max = Math.max(1, ...rows.map(r => r[1])); return rows.map(([k, n]) => <div key={k} className="hbar"><span>{k}</span><div><motion.i initial={{ width: 0 }} animate={{ width: (n / max) * 100 + '%' }} transition={{ duration: 0.9 }} /></div><b>{n}</b></div>) }
  return (
    <>
      <h1>{t('analytics')}</h1>
      <div className="kpis"><div className="card kpi"><b>{rate}%</b><span>{t('resRate')}</span></div><div className="card kpi"><b>{fmt(avg)}</b><span>{t('openAge')}</span></div></div>
      <div className="grid3"><div className="card"><h3>{t('byCommune')}</h3><Bars rows={communes} /></div>
        <div className="card"><h3>{t('bySource')}</h3><Bars rows={[[t('wWa'), wa], [t('wApp'), alerts.length - wa]]} /></div>
        <div className="card"><h3>{t('byType')}</h3><Bars rows={['waste', 'road', 'light', 'water', 'coast', 'other'].map(k => [t(k), alerts.filter(a => a.type === k).length])} /></div></div>
      <small>{t('demoData')}</small>
    </>
  )
}

export function SettingsPage() {
  const { t, setSla } = useApp()
  const [copied, setCopied] = useState(false)
  return (
    <>
      <h1>{t('settings')}</h1>
      <div className="two">
        <div className="card"><h3>{t('slaTitle')}</h3><p>{t('slaHelp')}</p>
          {Object.keys(SLA).map(k => <label key={k}><span><Urgency u={k} /></span><input type="number" min="1" value={SLA[k]} onChange={e => setSla(k, e.target.value)} /></label>)}</div>
        <div className="card"><h3>{t('adminCode')}</h3><p>{t('adminCodeHelp')}</p>
          <div className="row"><code className="codebox">{ADMIN_CODE}</code><button className="btn sm" onClick={() => { navigator.clipboard?.writeText(ADMIN_CODE); setCopied(true) }}><Copy size={14} /> {copied ? '✓' : 'Copy'}</button></div></div>
      </div>
    </>
  )
}

export function WhatsAppPage() {
  const { t, alerts } = useApp()
  const wa = alerts.filter(a => a.src === 'whatsapp')
  const qr = Array.from({ length: 169 }, (_, i) => ((i * 7 + (i >> 3) * 5 + (i % 13) * 3) % 5 < 2) || [0, 1, 2, 13, 14, 15, 26, 27, 28].includes(i))
  return (
    <>
      <h1>{t('whatsapp')}</h1>
      <div className="wa-page">
        <div className="wa-left">
          <div className="card wa-status"><span className="pulse-dot" /> <b>{t('waStatus')}</b><code>+212 6 00 00 00 00</code></div>
          <div className="wa-stats"><div className="card kpi"><b>{wa.length}</b><span>{t('waTotal')}</span></div><div className="card kpi"><b>{Math.round((wa.length / alerts.length) * 100)}%</b><span>{t('waShare')}</span></div></div>
          <div className="card qrcard"><div className="qr">{qr.map((on, i) => <i key={i} className={on ? 'on' : ''} />)}</div><p>{t('qr')}</p></div>
          <div className="card"><h3>{t('recent')}</h3>{wa.slice(-4).reverse().map(a => <div key={a.id} className="wa-row"><i className={'dot ' + a.urgency} /><span><b>{a.id}</b> {a.commune}<br /><small>{a.desc}</small></span></div>)}</div>
        </div>
        <div className="wa-right"><Chat /></div>
      </div>
      <small>{t('demoData')}</small>
    </>
  )
}
