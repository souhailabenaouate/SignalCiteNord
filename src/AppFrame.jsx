import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Menu, X, User, Home, Smartphone, PlusCircle, Map, LifeBuoy, LogIn, ChevronRight } from 'lucide-react'
import { useApp } from './store'
import { Controls } from './shared'

export const homeOf = r => (r === 'admin' ? '/admin' : r === 'citizen' ? '/app' : '/tech')

// Real connection state, shown in the top bar like the "En ligne" pill of the reference app.
function useOnline() {
  const [on, setOn] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  return on
}

/**
 * Phone-app shell used by the landing page and the login page.
 * - On a phone it fills the screen. On a computer it shows as a phone-sized app in the middle of the window.
 * - Top bar: menu button, logo + name, connection pill, profile button. The menu opens a side sheet.
 * - `floating` is rendered inside the frame (used for the Echo chat button) so it stays inside the app on large screens.
 */
export default function AppFrame({ children, accountActive, floating }) {
  const { t, user, lang } = useApp()
  const [open, setOpen] = useState(false)
  const online = useOnline()
  const closeRef = useRef(null)
  const rtl = lang === 'ar'
  const account = user ? homeOf(user.role) : '/login'
  const off = rtl ? '100%' : '-100%'
  const links = [['/', Home, 'cHome'], ['/app', Smartphone, 'enter'], ['/app/report', PlusCircle, 'reportTitle'], ['/app/map', Map, 'map'], ['/app/help', LifeBuoy, 'cHelp'], [account, user ? User : LogIn, user ? 'myAccount' : 'login']]

  useEffect(() => { if (open) closeRef.current?.focus() }, [open])

  return (
    <div className="appview">
      <div className="appframe" onKeyDown={e => e.key === 'Escape' && setOpen(false)}>
        <div className="ascroll">
          <header className="abar">
            <button type="button" className="abtn" aria-label={t('menu')} aria-expanded={open} onClick={() => setOpen(true)}><Menu size={24} /></button>
            <Link to="/" className="abrand" aria-label="SignalCité Nord">
              <img src="/mark.png" alt="" className="amark" />
              <img src="/wordmark.png" alt="SignalCité Nord" className="awm" />
            </Link>
            <span className={'apill' + (online ? '' : ' off')} role="status" title={online ? t('online') : t('offline')}><i /><span>{online ? t('online') : t('offline')}</span></span>
            {accountActive
              ? <span className="abtn round on" aria-hidden="true"><User size={22} /></span>
              : <Link to={account} className="abtn round" aria-label={t('myAccount')}>{user ? <b>{user.name?.[0]?.toUpperCase()}</b> : <User size={22} />}</Link>}
          </header>
          {children}
        </div>

        <AnimatePresence>
          {open && (
            <>
              <motion.div key="scrim" className="ascrim" onClick={() => setOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
              <motion.div key="sheet" className="adrawer" role="dialog" aria-modal="true" aria-label={t('menu')}
                initial={{ x: off }} animate={{ x: 0 }} exit={{ x: off }} transition={{ type: 'spring', damping: 32, stiffness: 340 }}>
                <div className="adr-head">
                  <img src="/mark.png" alt="" className="amark" />
                  <img src="/wordmark.png" alt="SignalCité Nord" className="awm" />
                  <button type="button" ref={closeRef} className="abtn" aria-label={t('closeMenu')} onClick={() => setOpen(false)}><X size={22} /></button>
                </div>
                <nav className="adr-nav">
                  {links.map(([to, I, k]) => (
                    <Link key={k} to={to} onClick={() => setOpen(false)}><I size={20} /><span>{t(k)}</span><ChevronRight size={16} className="chev" /></Link>
                  ))}
                </nav>
                <div className="adr-foot"><small>{t('displayTitle')}</small><Controls /></div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
        {floating}
      </div>
    </div>
  )
}
