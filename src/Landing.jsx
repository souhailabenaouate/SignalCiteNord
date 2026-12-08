import { useRef, useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { motion, animate, useInView } from 'framer-motion'
import { MessageCircle, Cpu, Siren, BellRing, MapPinned, Languages, MapPin, PlusCircle, Map, ListChecks, LifeBuoy, ArrowRight, ChevronDown } from 'lucide-react'
import { useApp } from './store'
import { Mountains, Chat } from './shared'
import AppFrame from './AppFrame'
import ChatWidget from './ChatWidget'

const rise = i => ({ initial: { opacity: 0, y: 28 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-40px' }, transition: { delay: i * 0.08, duration: 0.5 } })

function Count({ to }) {
  const ref = useRef(); const on = useInView(ref, { once: true }); const [v, setV] = useState(0)
  useEffect(() => { if (on) { const c = animate(0, to, { duration: 1.6, onUpdate: x => setV(Math.round(x)) }); return c.stop } }, [on, to])
  return <span ref={ref}>{v}</span>
}

const COMMUNES = ['Tanger', 'Assilah', 'M’diq', 'Fnideq', 'Tétouan', 'Chefchaouen', 'Ouezzane']

export default function Landing() {
  const { t, lang, theme } = useApp()
  const steps = [[MessageCircle, 's1'], [Cpu, 's2'], [MapPinned, 's3'], [Siren, 's4']]
  const feats = [[MessageCircle, 'f1'], [Cpu, 'f2'], [Siren, 'f3'], [BellRing, 'f4'], [MapPinned, 'f5'], [Languages, 'f6']]
  const stats = [[7, 'st1'], [3, 'st2'], [24, 'st3'], [2, 'st4']]
  const quick = [[PlusCircle, 'reportTitle', '/app/report', true], [Map, 'map', '/app/map'], [ListChecks, 'cMine', '/app/mine'], [LifeBuoy, 'cHelp', '/app/help']]
  const toHow = () => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return (
    <AppFrame floating={<ChatWidget apiUrl={import.meta.env.VITE_API_URL} role="citizen" lang={lang} theme={theme} />}>
      <main className="amain">
        <motion.section className="agreet" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <h1>{t('appHello')}</h1>
          <p className="aloc"><MapPin size={16} /> {t('appWhere')}</p>
        </motion.section>

        <motion.section className="hero-card" initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.6, delay: 0.1 }}>
          <div className="hc-scene" aria-hidden="true">
            <div className="hc-sun" />
            <span className="hc-cloud c1" /><span className="hc-cloud c2" /><span className="hc-cloud c3" />
            <svg className="hc-birds" viewBox="0 0 110 44" fill="none" stroke="#dbe5ff" strokeWidth="2.4" strokeLinecap="round"><path d="M4 22q7-10 14 0M38 8q6-8 12 0M70 30q5-8 10 0" /></svg>
            <Mountains light />
            <div className="hc-pin"><i /><i /><img src="/mark.png" alt="" /></div>
          </div>
          <div className="hc-body">
            <span className="hc-kick">{t('heroKick')}</span>
            <h2>{t('tag')}</h2>
            <p>{t('heroSub')}</p>
            <div className="hc-chips">{[['f1', MessageCircle], ['f2', Cpu], ['f5', MapPinned]].map(([k, I]) => <span key={k} className="hc-chip"><I size={13} /> {t(k)}</span>)}</div>
            <div className="hc-cta">
              <Link to="/app" className="abtn-y">{t('enter')} <ArrowRight size={18} className="flip" /></Link>
              <button type="button" className="abtn-g" onClick={toHow}>{t('how')} <ChevronDown size={18} /></button>
            </div>
          </div>
        </motion.section>

        <div className="amq" aria-hidden="true"><div>{[0, 1].map(k => <span key={k}>{COMMUNES.map(c => <b key={c + k}>{c}</b>)}</span>)}</div></div>

        <section className="asec">
          <h2>{t('quickTitle')}</h2>
          <div className="qgrid">
            {quick.map(([I, k, to, main], i) => (
              <motion.div key={k} {...rise(i % 2)}>
                <Link to={to} className={'qtile' + (main ? ' main' : '')}><span className="qi"><I size={22} /></span><b>{t(k)}</b></Link>
              </motion.div>
            ))}
          </div>
        </section>

        <section id="how" className="asec">
          <h2>{t('howTitle')}</h2>
          <div className="asteps">
            {steps.map(([I, k], i) => (
              <motion.div key={k} className="astep" {...rise(0)}>
                <span className="asico"><I size={22} /><em>{i + 1}</em></span>
                <div><h3>{t(k)}</h3><p>{t(k + 'd')}</p></div>
              </motion.div>
            ))}
          </div>
        </section>

        <section className="asec">
          <h2>{t('featTitle')}</h2>
          <div className="fscroll">
            {feats.map(([I, k]) => (
              <div key={k} className="fcard"><span className="fi"><I size={20} /></span><h3>{t(k)}</h3><p>{t(k + 'd')}</p></div>
            ))}
          </div>
        </section>

        <section className="astats">
          {stats.map(([n, k]) => <div key={k}><b><Count to={n} /></b><span>{t(k)}</span></div>)}
        </section>

        <section className="asec ashow">
          <motion.div {...rise(0)}><h2>{t('wsTitle')}</h2><p className="lead">{t('wsSub')}</p></motion.div>
          <motion.div {...rise(1)}><Chat /></motion.div>
        </section>

        <section className="acta">
          <h2>{t('ctaTitle')}</h2>
          <Link to="/app" className="abtn-n">{t('ctaBtn')} <ArrowRight size={18} className="flip" /></Link>
        </section>
      </main>
    </AppFrame>
  )
}
