import { createContext, useContext, useEffect, useState } from 'react'
import { T } from './i18n'
const API = import.meta.env.VITE_API_URL || 'http://localhost:8000'

// Conversion front <-> back
const TYPE_API = { waste: 'dechets', road: 'voirie', light: 'eclairage', water: 'eau', coast: 'littoral' }
const TYPE_UI = Object.fromEntries(Object.entries(TYPE_API).map(([k, v]) => [v, k]))
const STATUS_UI = { ouvert: 'new', en_cours: 'progress', resolu: 'resolved' }
const urgencyUI = n => (n >= 5 ? 'critical' : n === 4 ? 'high' : n === 3 ? 'medium' : 'low')
const toAlert = r => ({
  id: r.tracking_code || String(r.id), type: TYPE_UI[r.type] || 'road', urgency: urgencyUI(r.urgency),
  commune: r.commune || '', lat: r.lat, lon: r.lon, created: Date.parse(r.timestamp + 'Z'),
  src: 'app', status: STATUS_UI[r.status] || 'new', desc: r.text || '', assignee: r.assigned_to || null,
})

export const SLA = { critical: 2, high: 6, medium: 24, low: 72 } // hours before technicians are alerted (editable by admins)
export const RANK = { critical: 0, high: 1, medium: 2, low: 3 }
export const ADMIN_CODE = 'SCN-ADMIN-2026' // demo code: lets a new admin activate their account immediately
const H = 36e5
const mk = (id, type, urgency, commune, lat, lon, h, src, status, desc, assignee = null) =>
  ({ id, type, urgency, commune, lat, lon, created: Date.now() - h * H, src, status, desc, assignee })
// Demo data. Replace with GET /reports (see cahier des charges).
const seed = [
  mk('SCN-0142', 'road', 'critical', 'Tanger', 35.767, -5.80, 5, 'whatsapp', 'assigned', 'Gros nid-de-poule devant une école', 'Technicien'),
  mk('SCN-0143', 'water', 'high', 'Tétouan', 35.572, -5.37, 9, 'whatsapp', 'progress', 'Fuite d’eau sur la chaussée', 'Karim'),
  mk('SCN-0144', 'light', 'medium', 'Assilah', 35.465, -6.035, 30, 'app', 'new', 'Trois lampadaires éteints'),
  mk('SCN-0145', 'waste', 'medium', 'M’diq', 35.685, -5.325, 3, 'whatsapp', 'assigned', 'Conteneurs débordants', 'Technicien'),
  mk('SCN-0146', 'coast', 'high', 'Fnideq', 35.848, -5.357, 1, 'app', 'assigned', 'Déchets sur la plage', 'Salma'),
  mk('SCN-0147', 'road', 'low', 'Chefchaouen', 35.17, -5.268, 20, 'whatsapp', 'new', 'Chaussée abîmée'),
  mk('SCN-0148', 'water', 'critical', 'Ouezzane', 34.797, -5.578, 0.5, 'whatsapp', 'new', 'Canalisation rompue'),
  mk('SCN-0149', 'light', 'low', 'Tanger', 35.78, -5.83, 100, 'app', 'progress', 'Poteau penché', 'Technicien'),
  mk('SCN-0150', 'waste', 'high', 'Tétouan', 35.58, -5.36, 2, 'app', 'resolved', 'Dépôt sauvage nettoyé', 'Karim')
]
const USERS0 = [
  { email: 'admin@signalcite.ma', pw: 'admin123', role: 'admin', name: 'Admin', ok: true },
  { email: 'tech@signalcite.ma', pw: 'tech123', role: 'technician', name: 'Technicien', ok: true },
  { email: 'karim@signalcite.ma', pw: 'tech123', role: 'technician', name: 'Karim', ok: true },
  { email: 'salma@signalcite.ma', pw: 'tech123', role: 'technician', name: 'Salma', ok: true },
  { email: 'yassine@signalcite.ma', pw: 'tech123', role: 'technician', name: 'Yassine', ok: false } // pending request (demo)
]
export const age = a => (Date.now() - a.created) / H
export const isOverdue = a => a.status !== 'resolved' && age(a) > SLA[a.urgency]
export const sortAlerts = l => [...l].sort((a, b) => RANK[a.urgency] - RANK[b.urgency] || a.created - b.created)
export const fmt = h => (h < 1 ? Math.round(h * 60) + ' min' : h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' j')

const Ctx = createContext()
export const useApp = () => useContext(Ctx)

export function Provider({ children }) {
  const ls = (k, d) => localStorage.getItem(k) || d
  const [lang, setLang] = useState(ls('lang', 'fr'))
  const [theme, setTheme] = useState(ls('theme', 'light'))
  const [user, setUser] = useState(JSON.parse(ls('user', 'null')))
  const [users, setUsers] = useState(USERS0)
  const [alerts, setAlerts] = useState(seed)
  const [notifs, setNotifs] = useState([])
  const [mine, setMine] = useState(JSON.parse(ls('mine', '[]')))
  const [, tick] = useState(0)
  useEffect(() => {
    const revType = { dechets: 'waste', voirie: 'road', eclairage: 'light', eau: 'water', littoral: 'coast', autre: 'other' }
    const revUrg = u => (u >= 5 ? 'critical' : u === 4 ? 'high' : u === 3 ? 'medium' : 'low')
    const revStatus = { ouvert: 'new', en_cours: 'progress', resolu: 'resolved' }
    const baseUrl = (import.meta.env?.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '')

    fetch(`${baseUrl}/reports?limit=500`)
      .then(r => (r.ok ? r.json() : null))
      .then(rows => {
        if (!Array.isArray(rows) || !rows.length) return
        setAlerts(
          rows.map(r => ({
            id: r.tracking_code || `SCN-${String(r.id).padStart(4, '0')}`,
            type: revType[r.type] || r.type || 'road',
            urgency: typeof r.urgency === 'number' ? revUrg(r.urgency) : r.urgency || 'medium',
            commune: r.commune || '',
            lat: r.lat,
            lon: r.lon,
            created: Date.parse(r.timestamp) || Date.now(),
            src: 'app',
            status: r.status === 'ouvert' && r.assigned_to ? 'assigned' : (revStatus[r.status] || r.status || 'new'),
            desc: r.text || '',
            assignee: r.assigned_to || null,
          }))
        )
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.documentElement.lang = lang
    document.documentElement.dataset.theme = theme
    localStorage.setItem('lang', lang); localStorage.setItem('theme', theme)
  }, [lang, theme])
  useEffect(() => { const i = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(i) }, [])

  // Citoyen connecté : charge ses signalements depuis le serveur (utilisable depuis n'importe quel appareil)
  useEffect(() => {
    if (user?.role !== 'citizen' || !user.token) return
    fetch(`${API}/reports/mine`, { headers: { Authorization: `Bearer ${user.token}` } })
      .then(r => (r.ok ? r.json() : []))
      .then(rows => {
        const mapped = rows.map(toAlert)
        setAlerts(l => [...l.filter(a => !mapped.some(m => m.id === a.id)), ...mapped])
        setMine(m => {
          const n = [...new Set([...m, ...mapped.map(x => x.id)])]
          localStorage.setItem('mine', JSON.stringify(n))
          return n
        })
      })
      .catch(console.error)
  }, [user])

  const t = k => T[lang][k] || T.fr[k] || k
  const upd = (id, p) => {
    setAlerts(l => l.map(a => (a.id === id ? { ...a, ...p } : a)))
    const statusMap = { new: 'ouvert', assigned: 'ouvert', progress: 'en_cours', resolved: 'resolu' }
    const urgMap = { low: 2, medium: 3, high: 4, critical: 5 }
    const baseUrl = (import.meta.env?.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '')
    const payload = {}
    if (p.status) payload.status = statusMap[p.status] || p.status
    if ('assignee' in p && p.assignee) payload.assigned_to = p.assignee
    if (p.urgency) payload.urgency = urgMap[p.urgency] || 3
    if (Object.keys(payload).length) {
      fetch(`${baseUrl}/reports/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {})
    }
  }
  const escalate = (id, manual) => { upd(id, { escalated: true }); setNotifs(n => [{ id, time: Date.now(), manual }, ...n]) }
  // Automatic escalation: an overdue alert not yet escalated notifies the technicians.
  useEffect(() => { alerts.filter(a => isOverdue(a) && !a.escalated).forEach(a => escalate(a.id)) })

  const enter = u => {
    const s = { name: u.name, email: u.email, role: u.role, token: u.token }
    setUser(s); localStorage.setItem('user', JSON.stringify(s))
  }
  const login = async (email, pw, role) => {
    email = email.trim().toLowerCase()
    if (role === 'technician' || role === 'citizen') {
      try {
        const res = await fetch(`${API}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password: pw, role }),
        })
        if (res.ok) {
          const d = await res.json()
          enter({ name: d.name, email: d.email, role, token: d.token })
          return true
        }
      } catch (e) { console.error(e) }
    }
    const u = users.find(x => x.email === email && x.pw === pw && x.role === role)
    if (!u) return false
    if (!u.ok) return 'pending'
    enter(u); return true
  }
  const signup = ({ name, email, pw, role, code }) => {
    email = email.trim().toLowerCase()
    if (users.some(x => x.email === email)) return 'exists'
    if (role === 'admin') { // admins activate themselves with the access code, no other admin needed
      if (code !== ADMIN_CODE) return 'code'
      const u = { name, email, pw, role, ok: true }; setUsers(l => [...l, u]); enter(u); return 'ok'
    }
    setUsers(l => [...l, { name, email, pw, role, ok: false }]); return 'pending' // technicians wait for an admin
  }
  // Inscription citoyen : compte créé côté serveur, connexion immédiate
  const signupCitizen = async ({ name, email, pw }) => {
    try {
      const res = await fetch(`${API}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email: email.trim().toLowerCase(), password: pw }),
      })
      if (res.status === 409) return 'exists'
      if (!res.ok) return 'error'
      const d = await res.json()
      enter({ name: d.name, email: d.email, role: 'citizen', token: d.token })
      return 'ok'
    } catch (e) { return 'error' }
  }
  const approve = email => setUsers(l => l.map(u => (u.email === email ? { ...u, ok: true } : u)))
  const reject = email => setUsers(l => l.filter(u => u.email !== email))
  const logout = () => {
    // Sur un appareil partagé, un citoyen qui se déconnecte ne doit pas laisser ses signalements visibles
    if (user?.role === 'citizen') { setMine([]); localStorage.removeItem('mine') }
    setUser(null); localStorage.removeItem('user')
  }
  const addAlert = async f => {
    const typeMap = { waste: 'dechets', road: 'voirie', light: 'eclairage', water: 'eau', coast: 'littoral', other: 'autre' }
    const fullDesc = f.type === 'other' && f.customType?.trim()
      ? `[Autre: ${f.customType.trim()}] ${f.desc || ''}`.trim()
      : (f.desc || '')
    const urgMap = { low: 2, medium: 3, high: 4, critical: 5 }
    const urgencyStr = f.urgency || 'medium'
    const urgencyNum = urgMap[urgencyStr] || 3
    const baseUrl = (import.meta.env?.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '')
    let id = 'SCN-' + String(151 + alerts.length - seed.length).padStart(4, '0')
    try {
      const res = await fetch(`${baseUrl}/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(user?.token ? { Authorization: `Bearer ${user.token}` } : {}) },
        body: JSON.stringify({
          type: typeMap[f.type] || 'voirie',
          urgency: urgencyNum,
          lat: Number(f.lat),
          lon: Number(f.lon),
          text: fullDesc,
        }),
      })
      if (res.ok) {
        const saved = await res.json()
        if (saved?.tracking_code) id = saved.tracking_code
      }
    } catch (e) { console.error(e) }
    setAlerts(l => [...l, { id, ...f, urgency: urgencyStr, created: Date.now(), src: 'app', status: 'new', assignee: null }])
    setMine(m => { const n = [...m, id]; localStorage.setItem('mine', JSON.stringify(n)); return n })
    return id
  }
  const assign = (id, name) => upd(id, { assignee: name || null, status: name ? 'assigned' : 'new' })
  const setSla = (k, v) => { SLA[k] = Math.max(1, +v || 1); tick(x => x + 1) }
  return (
    <Ctx.Provider value={{ lang, setLang, theme, setTheme, user, users, login, signup, signupCitizen, approve, reject, logout, alerts, upd, addAlert, assign, mine, notifs, escalate, setSla, t }}>
      {children}
    </Ctx.Provider>
  )
}