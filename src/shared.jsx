import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Sun, Moon, Flame, AlertTriangle, Clock, Info, Camera, MapPin, Mic, Bell, BellRing, LogOut, Timer, User, Check, Home } from 'lucide-react'
import { MapContainer, TileLayer, GeoJSON, CircleMarker, Popup, useMap } from 'react-leaflet'
import { useApp, age, isOverdue, fmt } from './store'
import { TTA_CENTER, TTA_INITIAL_ZOOM, IVT_SCALE, getScaleColor, loadTerritoryData } from './territoryData'

export const LANGS = [['fr', 'FR'], ['en', 'EN'], ['ar', 'عربي']]

export function Brand({ onDark, to = '/', stack }) {
  return (
    <Link to={to} className={'brand' + (stack ? ' stack' : '')}>
      <img src="/logo.png" alt="" className="brand-icon" />
      <img src="/name.png" alt="SignalCité Nord" className={'wm' + (onDark ? ' on-dark' : '')} />
    </Link>
  )
}

export function Controls({ onDark }) {
  const { lang, setLang, theme, setTheme, t } = useApp()
  return (
    <div className={'controls' + (onDark ? ' on-dark' : '')}>
      <div className="seg">{LANGS.map(([k, l]) => <button key={k} className={lang === k ? 'on' : ''} onClick={() => setLang(k)}>{l}</button>)}</div>
      <div className="seg theme" role="group" aria-label="theme">
        <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}><Sun size={15} /> <span>{t('themeLight')}</span></button>
        <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}><Moon size={15} /> <span>{t('themeDark')}</span></button>
      </div>
    </div>
  )
}

export function Mountains({ px = 0, py = 0, light, blend }) {
  const L = [['M0 250 L180 140 L320 220 L520 100 L700 230 L900 130 L1100 240 L1300 150 L1440 220 V400 H0Z', light || blend ? 'rgba(9,91,175,.30)' : 'rgba(9,91,175,.45)', 6],
    ['M0 300 L200 210 L380 290 L600 190 L820 300 L1040 220 L1240 300 L1440 240 V400 H0Z', light || blend ? 'rgba(6,42,120,.55)' : 'rgba(6,42,120,.85)', 12],
    ['M0 350 L240 280 L460 340 L700 270 L960 345 L1200 285 L1440 340 V400 H0Z', blend ? 'var(--bg)' : '#000741', 20]]
  return (
    <svg className="mountains" viewBox="0 0 1440 400" preserveAspectRatio="none" aria-hidden="true">
      {L.map(([d, f, k], i) => <path key={i} d={d} fill={f} style={{ transform: `translate(${px * k}px, ${py * k * 0.4}px)`, transition: 'transform .4s ease-out' }} />)}
    </svg>
  )
}

export function Wave({ fill, flip }) {
  const a = 'M0 60 C240 120 480 0 720 50 C960 100 1200 10 1440 60 V120 H0Z', b = 'M0 50 C240 0 480 110 720 60 C960 10 1200 100 1440 50 V120 H0Z'
  return (
    <svg className={'wave' + (flip ? ' flip' : '')} viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
      <path fill={fill} d={a}><animate attributeName="d" dur="14s" repeatCount="indefinite" values={`${a};${b};${a}`} /></path>
    </svg>
  )
}

const ICON = { critical: Flame, high: AlertTriangle, medium: Clock, low: Info }
export function Urgency({ u }) {
  const { t } = useApp(); const I = ICON[u]
  return <span className={'bd ' + u}><I size={13} /> {t(u)}</span>
}

// Looping WhatsApp conversation (landing + WhatsApp page)
export function Chat() {
  const { t } = useApp(); const [n, setN] = useState(1)
  useEffect(() => { const i = setInterval(() => setN(x => (x >= 6 ? 1 : x + 1)), 1700); return () => clearInterval(i) }, [])
  const body = {
    photo: <div className="pic"><Camera size={22} /><small>{t('photo')}</small></div>,
    voice: <div className="voice"><Mic size={16} />{[6, 12, 8, 16, 10, 14, 7, 12, 9].map((h, i) => <i key={i} style={{ height: h }} />)}<small>0:07</small></div>,
    loc: <div className="loc"><MapPin size={16} /> {t('place')}</div>,
    b1: t('chat1'), b2: t('chat2')
  }
  const M = [['photo', 1], ['voice', 1], ['loc', 1], ['b1'], ['b2']]
  return (
    <div className="phone">
      <div className="ph-top"><img src="/logo.png" alt="" /><div><b>SignalCité Nord</b><small>WhatsApp</small></div></div>
      <div className="ph-body">
        <AnimatePresence>
          {M.slice(0, Math.min(n, 5)).map(([k, me]) => (
            <motion.div key={k} className={'msg' + (me ? ' me' : '')} initial={{ opacity: 0, y: 14, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }}>{body[k]}</motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}

const COL = { critical: '#E9AD17', high: '#EEDD55', medium: '#095BAF', low: '#062A78' }

function MapAutoResize() {
  const map = useMap()
  useEffect(() => {
    map.invalidateSize()
    const timer = setTimeout(() => map.invalidateSize(), 350)
    const el = map.getContainer()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map.invalidateSize()) : null
    if (ro && el) ro.observe(el)
    return () => {
      clearTimeout(timer)
      ro?.disconnect()
    }
  }, [map])
  return null
}

export function AlertMap({ list, h = 420 }) {
  const { t } = useApp()
  const [territory, setTerritory] = useState(null)

  useEffect(() => {
    let alive = true
    loadTerritoryData()
      .then(data => {
        if (alive) setTerritory(data)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const communeCollection = useMemo(
    () => (territory ? { type: 'FeatureCollection', features: territory.features } : null),
    [territory]
  )

  return (
    <MapContainer center={TTA_CENTER} zoom={TTA_INITIAL_ZOOM} style={{ height: h }} className="map" scrollWheelZoom={false}>
      <MapAutoResize />
      <TileLayer
        attribution="© OpenStreetMap contributors"
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        className="tmap-osm-tiles"
      />
      {communeCollection && (
        <GeoJSON
          key="alertmap-communes"
          data={communeCollection}
          interactive={false}
          style={feature => ({
            fillColor: getScaleColor(feature.properties?.ivtData?.ivt ?? 0.5, IVT_SCALE),
            fillOpacity: 0.52,
            color: '#1e3a8a',
            weight: 0.4,
            opacity: 0.25,
          })}
        />
      )}
      {territory?.provinceOutlines && (
        <GeoJSON
          key="alertmap-provinces"
          data={territory.provinceOutlines}
          interactive={false}
          style={{ color: '#1e3a8a', weight: 2, opacity: 0.85, fill: false }}
        />
      )}
      {list.map(a => (
        <CircleMarker key={a.id} center={[a.lat, a.lon]} radius={a.urgency === 'critical' ? 9 : 7} pathOptions={{ color: '#000741', weight: 1.5, fillColor: COL[a.urgency], fillOpacity: 0.92 }}>
          <Popup><b>{a.id}</b><br />{t(a.type)} · {a.commune}<br />{t(a.urgency)}</Popup>
        </CircleMarker>
      ))}
    </MapContainer>
  )
}

const ORDER = ['new', 'assigned', 'progress', 'resolved']
export function Steps({ status }) {
  const { t } = useApp(); const i = ORDER.indexOf(status)
  return <div className="steps">{ORDER.map((k, j) => <div key={k} className={j <= i ? 'on' : ''}><i>{j < i ? <Check size={12} /> : j + 1}</i><span>{t(k)}</span></div>)}</div>
}

export function ACard({ a, children }) {
  const { t } = useApp(); const late = isOverdue(a)
  return (
    <div className={'acard ' + a.urgency}>
      <div className="ahead"><b>{a.id}</b><Urgency u={a.urgency} />{late && <span className="bd critical"><BellRing size={12} /> {t('delay')}</span>}</div>
      <p>{a.desc}</p>
      <div className="ameta"><span>{t(a.type)} · {a.commune}</span><span><Timer size={13} /> {fmt(age(a))}</span><span>{a.src === 'whatsapp' ? t('wWa') : t('wApp')}</span>{a.assignee && <span><User size={13} /> {a.assignee}</span>}</div>
      {children && <div className="acts">{children}</div>}
    </div>
  )
}

// One shell for the 3 spaces: admin, technician, citizen. groups = [[groupKey, [[to, Icon, labelKey, badge, end]]]]
export function AppShell({ cls, groups, home, bell }) {
  const { t, user, logout, notifs, alerts } = useApp()
  const nav = useNavigate(); const loc = useLocation(); const [open, setOpen] = useState(false)
  const who = cls === 'citizen' ? null : user // the citizen space is always shown as a citizen
  const list = !bell ? [] : notifs.filter(n => bell === 'all' || alerts.find(a => a.id === n.id)?.assignee === user?.name)
  return (
    <div className={'shell ' + cls}>
      <aside>
        <Brand to={home} stack onDark={cls !== 'citizen'} />
        {groups.map(([g, items]) => (
          <nav key={g}><small>{t(g)}</small>
            {items.map(([to, I, k, n, end]) => <NavLink key={to} to={to} end={end}><I size={18} /> <span>{t(k)}</span>{n > 0 && <em>{n}</em>}</NavLink>)}
          </nav>
        ))}
        <div className="me">
          <span className="av">{who ? who.name[0] : 'C'}</span>
          <div><b>{who ? who.name : t('citizen')}</b>{who ? <small>{t(who.role)}</small> : <Link to="/" className="lnk2"><Home size={12} /> {t('goHome')}</Link>}</div>
        </div>
      </aside>
      <div className="main">
        <header className="bar">
          <span className="role">{who ? t(who.role) : t('citizen')}</span>
          <div className="top-r">
            {bell && (
              <div className="bellwrap">
                <button className="icon-btn" aria-label={t('notifs')} onClick={() => setOpen(!open)}><Bell size={18} />{list.length > 0 && <i className="badge">{list.length}</i>}</button>
                {open && <div className="drop card"><b>{t('notifs')}</b>{list.length === 0 ? <p>{t('none')}</p> : list.slice(0, 6).map(n => <div key={n.id} className="note"><BellRing size={15} /> {t('overdueMsg')} {n.id}</div>)}</div>}
              </div>
            )}
            <Controls />
            {who ? <button className="btn g" onClick={() => { logout(); nav('/') }}><LogOut size={16} /> {t('logout')}</button> : <Link to="/login" className="btn g">{t('staffLogin')}</Link>}
          </div>
        </header>
        <motion.div key={loc.pathname} className="content" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}><Outlet /></motion.div>
      </div>
    </div>
  )
}
