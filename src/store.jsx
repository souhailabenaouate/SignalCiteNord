import { createContext, useContext, useEffect, useState } from 'react'
import { T } from './i18n'
const API = import.meta.env.VITE_API_URL || 'http://localhost:8000'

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
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.documentElement.lang = lang
    document.documentElement.dataset.theme = theme
    localStorage.setItem('lang', lang); localStorage.setItem('theme', theme)
  }, [lang, theme])
  useEffect(() => { const i = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(i) }, [])

  const t = k => T[lang][k] || T.fr[k] || k
  const upd = (id, p) => setAlerts(l => l.map(a => (a.id === id ? { ...a, ...p } : a)))
  const escalate = (id, manual) => { upd(id, { escalated: true }); setNotifs(n => [{ id, time: Date.now(), manual }, ...n]) }
  // Automatic escalation: an overdue alert not yet escalated notifies the technicians.
  useEffect(() => { alerts.filter(a => isOverdue(a) && !a.escalated).forEach(a => escalate(a.id)) })

  const enter = u => { const s = { name: u.name, email: u.email, role: u.role }; setUser(s); localStorage.setItem('user', JSON.stringify(s)) }
  const login = async (email, pw, role) => {
    email = email.trim().toLowerCase()
    if (role === 'technician') {
      try {
        const res = await fetch(`${API}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password: pw }),
        })
        if (res.ok) {
          const d = await res.json()
          enter({ name: d.name, email: d.email, role: 'technician' })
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
  const approve = email => setUsers(l => l.map(u => (u.email === email ? { ...u, ok: true } : u)))
  const reject = email => setUsers(l => l.filter(u => u.email !== email))
  const logout = () => { setUser(null); localStorage.removeItem('user') }
  const addAlert = f => {
    const id = 'SCN-' + String(151 + alerts.length - seed.length).padStart(4, '0')
    const urgency = f.type === 'water' ? 'high' : 'medium' // placeholder for the AI urgency score
    setAlerts(l => [...l, { id, ...f, urgency, created: Date.now(), src: 'app', status: 'new', assignee: null }])
    setMine(m => { const n = [...m, id]; localStorage.setItem('mine', JSON.stringify(n)); return n })
    return id
  }
  const assign = (id, name) => upd(id, { assignee: name || null, status: name ? 'assigned' : 'new' })
  const setSla = (k, v) => { SLA[k] = Math.max(1, +v || 1); tick(x => x + 1) }
  return (
    <Ctx.Provider value={{ lang, setLang, theme, setTheme, user, users, login, signup, approve, reject, logout, alerts, upd, addAlert, assign, mine, notifs, escalate, setSla, t }}>
      {children}
    </Ctx.Provider>
  )
}
