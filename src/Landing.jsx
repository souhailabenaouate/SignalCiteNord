import { useRef, useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { motion, animate, useInView, useScroll } from 'framer-motion'
import { MessageCircle, Cpu, Siren, BellRing, MapPinned, Languages, LogIn } from 'lucide-react'
import { useApp } from './store'
import { Brand, Controls, Mountains, Wave, Chat } from './shared'

const rise = i => ({ initial: { opacity: 0, y: 36 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-60px' }, transition: { delay: i * 0.1, duration: 0.6 } })

function Count({ to }) {
  const ref = useRef(); const on = useInView(ref, { once: true }); const [v, setV] = useState(0)
  useEffect(() => { if (on) { const c = animate(0, to, { duration: 1.6, onUpdate: x => setV(Math.round(x)) }); return c.stop } }, [on, to])
  return <span ref={ref}>{v}</span>
}

export default function Landing() {
  const { t, user } = useApp()
  const { scrollYProgress } = useScroll()
  const home = user ? (user.role === 'admin' ? '/admin' : '/tech') : '/login'
  const [m, setM] = useState({ x: 0, y: 0 })
  const steps = [[MessageCircle, 's1'], [Cpu, 's2'], [MapPinned, 's3'], [Siren, 's4']]
  const feats = [[MessageCircle, 'f1'], [Cpu, 'f2'], [Siren, 'f3'], [BellRing, 'f4'], [MapPinned, 'f5'], [Languages, 'f6']]
  const stats = [[7, 'st1'], [3, 'st2'], [24, 'st3'], [2, 'st4']]
  return (
    <div className="landing">
      <motion.div className="progress" style={{ scaleX: scrollYProgress }} />
      <header className="lnav">
        <Brand onDark />
        <Link to="/app" className="btn y mid">{t('enter')}</Link>
        <div className="top-r"><Controls onDark /><Link to={home} className="btn g"><LogIn size={16} /> {t('login')}</Link></div>
      </header>

      <section className="lhero" onMouseMove={e => setM({ x: e.clientX / innerWidth - 0.5, y: e.clientY / innerHeight - 0.5 })}>
        <motion.div className="lhero-l" initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.8 }}>
          <span className="kick">{t('heroKick')}</span>
          <h1>{t('tag')}</h1>
          <p>{t('heroSub')}</p>
          <div className="hero-cta"><Link to="/app" className="btn y big">{t('enter')}</Link><a href="#how" className="btn g big">{t('how')}</a></div>
        </motion.div>
        <div className="lhero-r">
          <div className="sun" />
          <div className="pin"><i /><i /><i /><img src="/logo.png" alt="" /></div>
        </div>
        <Mountains px={m.x} py={m.y} light />
      </section>
      <div className="marquee"><div>{[...Array(2)].map((_, k) => <span key={k}>{['Tanger', 'Assilah', 'M’diq', 'Fnideq', 'Tétouan', 'Chefchaouen', 'Ouezzane'].map(c => <b key={c + k}>{c}</b>)}</span>)}</div></div>

      <section id="how" className="sec">
        <h2 className="center">{t('howTitle')}</h2>
        <div className="timeline">
          {steps.map(([I, k], i) => (
            <motion.div key={k} className="tstep" {...rise(i)}>
              <span className="tico"><I size={26} /></span><b className="tn">0{i + 1}</b><h3>{t(k)}</h3><p>{t(k + 'd')}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section className="sec">
        <h2 className="center">{t('featTitle')}</h2>
        <div className="grid3">
          {feats.map(([I, k], i) => (
            <motion.div key={k} className="card feat" {...rise(i % 3)} whileHover={{ y: -6 }}>
              <span className="fico"><I size={22} /></span><h3>{t(k)}</h3><p>{t(k + 'd')}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section className="dark-sec">
        <Wave fill="var(--bg)" flip />
        <div className="stats">{stats.map(([n, k]) => <div key={k}><b><Count to={n} /></b><span>{t(k)}</span></div>)}</div>
      </section>

      <section className="sec showcase">
        <motion.div {...rise(0)}><h2>{t('wsTitle')}</h2><p className="lead">{t('wsSub')}</p>
          <Link to="/app" className="btn big">{t('enter')}</Link></motion.div>
        <motion.div {...rise(1)}><Chat /></motion.div>
      </section>

      <section className="cta">
        <Wave fill="var(--bg)" flip />
        <h2>{t('ctaTitle')}</h2>
        <Link to="/app" className="btn y big">{t('ctaBtn')}</Link>
      </section>
    </div>
  )
}
