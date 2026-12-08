import { useState } from 'react'
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Mail, Lock, User, ArrowLeft, ShieldCheck, Wrench, KeyRound } from 'lucide-react'
import { useApp, ADMIN_CODE } from './store'
import { Brand, Controls, Mountains } from './shared'

const ROLES = [['admin', ShieldCheck], ['technician', Wrench], ['citizen', User]]
const HINT = { admin: 'admin@signalcite.ma / admin123', technician: 'tech@signalcite.ma / tech123', citizen: '' }
const homeOf = r => (r === 'admin' ? '/admin' : r === 'citizen' ? '/app' : '/tech')

export default function Login() {
  const { t, login, signup, signupCitizen, user } = useApp()
  const nav = useNavigate()
  const loc = useLocation()
  const [role, setRole] = useState(loc.state?.role || 'admin')
  const [mode, setMode] = useState('in') // in | up | forgot
  const [f, setF] = useState({ name: '', email: '', pw: '', code: '' })
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  if (user) return <Navigate to={homeOf(user.role)} replace />
  const set = k => e => { setF({ ...f, [k]: e.target.value }); setErr(false) }
  const go = m => { setMode(m); setErr(false); setMsg('') }
  const submit = async e => {
    e.preventDefault()
    if (mode === 'in') {
      const r = await login(f.email, f.pw, role)
      return r === true ? nav(homeOf(role)) : setErr(r === 'pending' ? t('pendingErr') : t('loginErr'))
    }
    if (mode === 'up') {
      if (role === 'citizen') {
        const r = await signupCitizen(f)
        if (r === 'ok') return nav('/app')
        return setErr(r === 'exists' ? t('existsErr') : r === 'short' ? t('pwShort') : t('netErr'))
      }
      const r = signup({ ...f, role })   // admin: access code, active at once. technician: waits for an admin.
      if (r === 'ok') return nav('/admin')
      if (r === 'pending') return setMsg(t('signupDone'))
      return setErr(r === 'code' ? t('codeErr') : t('existsErr'))
    }
    // Mot de passe oublié : l'envoi n'est fait que pour les techniciens et les citoyens
    if (role === 'technician' || role === 'citizen') {
      try {
        await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:8000'}/auth/forgot-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: f.email, role }),
        })
      } catch (e) { console.error(e) }
    }
    setMsg(t('resetDone'))
  }
  const title = { in: t('signin'), up: t('signup'), forgot: t('resetTitle') }[mode]
  return (
    <div className="authpage">
      <div className="auth-top"><Link to="/" className="back"><ArrowLeft size={16} /> {t('back')}</Link><Controls onDark /></div>
      <motion.div className="auth" initial={{ opacity: 0, y: 40, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', damping: 20 }}>
        <div className="auth-art">
          <Brand />
          <svg className="blob b1" viewBox="0 0 200 200"><path fill="#dbe8f7" d="M44 -62C58 -52 71 -40 77 -25C83 -9 82 9 74 24C66 39 52 52 36 62C20 72 2 78 -17 77C-36 76 -56 67 -66 52C-76 36 -77 14 -72 -5C-67 -24 -56 -42 -41 -52C-26 -62 -7 -64 8 -70C23 -76 30 -72 44 -62Z" transform="translate(100 100)" /></svg>
          <svg className="blob b2" viewBox="0 0 200 200"><path fill="#fbf3b0" d="M39 -55C50 -46 58 -33 63 -19C68 -4 69 12 62 25C55 38 40 48 25 56C10 63 -5 68 -22 65C-38 62 -55 51 -62 36C-69 21 -67 2 -60 -14C-53 -30 -42 -43 -28 -52C-14 -61 6 -65 21 -63C28 -62 28 -63 39 -55Z" transform="translate(100 100)" /></svg>
          <div className="art-pin"><i /><i /><img src="/logo.png" alt="" /></div>
          <Mountains light />
          {[10, 28, 62, 80].map((l, i) => <span key={i} className="bubble" style={{ left: l + '%', animationDelay: i * 1.3 + 's', width: 18 + i * 8, height: 18 + i * 8 }} />)}
        </div>
        <div className="auth-form">
          <div className="roles">
            {ROLES.map(([r, I]) => (
              <button type="button" key={r} className={role === r ? 'on' : ''} onClick={() => { setRole(r); setErr(false); setMsg('') }}>
                {role === r && <motion.i layoutId="rolepill" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
                <span><I size={15} /> {t(r)}</span>
              </button>
            ))}
          </div>
          <AnimatePresence mode="wait">
            <motion.form key={mode} onSubmit={submit} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} transition={{ duration: 0.25 }}>
              <h1>{title}</h1>
              <p className="sub">{role === 'citizen' ? t('citizenSub') : `${t(role)} · ${t('loginSub')}`}</p>
              {mode === 'up' && <label className="pill"><User size={18} /><input required placeholder={t('name')} value={f.name} onChange={set('name')} /></label>}
              <label className="pill"><Mail size={18} /><input type="email" required placeholder={t('email')} value={f.email} onChange={set('email')} /></label>
              {mode === 'up' && role === 'admin' && <><label className="pill"><KeyRound size={18} /><input required placeholder={t('accessCode')} value={f.code} onChange={set('code')} /></label><small className="hint">{t('codeHint')} ({ADMIN_CODE})</small></>}
              {mode !== 'forgot' && <label className="pill"><Lock size={18} /><input type="password" required minLength={mode === 'up' && role === 'citizen' ? 8 : undefined} placeholder={t('pass')} value={f.pw} onChange={set('pw')} /></label>}
              {mode === 'in' && <button type="button" className="lnk end" onClick={() => go('forgot')}>{t('forgot')}</button>}
              {err && <div className="err">{err}</div>}
              {msg && <div className="okmsg">{msg}</div>}
              <button className="btn y big wide">{mode === 'in' ? t('login') : mode === 'up' ? (role === 'technician' ? t('createReq') : t('signup')) : t('resetBtn')}</button>
              {mode === 'in' && <p className="switch">{t('noAcct')} <button type="button" className="lnk" onClick={() => go('up')}>{t('signup')}</button></p>}
              {mode === 'up' && <p className="switch">{t('haveAcct')} <button type="button" className="lnk" onClick={() => go('in')}>{t('signin')}</button></p>}
              {mode === 'forgot' && <p className="switch"><button type="button" className="lnk" onClick={() => go('in')}>{t('backLogin')}</button></p>}
              {mode === 'in' && HINT[role] && <details className="demo"><summary>{t('demo')}</summary><code>{HINT[role]}</code></details>}
            </motion.form>
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  )
}