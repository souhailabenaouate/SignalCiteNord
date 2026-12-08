import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

const API = import.meta.env.VITE_API_URL || 'http://localhost:8000'

export default function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [msg, setMsg] = useState(null)
  const [loading, setLoading] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setMsg(null)
    if (password.length < 8) return setMsg({ type: 'err', text: 'Minimum 8 caractères.' })
    if (password !== confirm) return setMsg({ type: 'err', text: 'Les mots de passe ne correspondent pas.' })
    setLoading(true)
    try {
      const res = await fetch(`${API}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Erreur')
      setMsg({ type: 'ok', text: 'Mot de passe modifié. Redirection…' })
      setTimeout(() => navigate('/login'), 1500)
    } catch (err) {
      setMsg({ type: 'err', text: err.message })
    } finally {
      setLoading(false)
    }
  }

  const input = { width: '100%', padding: '14px 18px', borderRadius: 999, border: 'none', background: '#243272', color: '#fff', fontSize: 16, marginBottom: 12, boxSizing: 'border-box' }

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0a1450', padding: 16 }}>
      <form onSubmit={submit} style={{ width: '100%', maxWidth: 420, color: '#fff' }}>
        <h1 style={{ fontSize: 32, marginBottom: 20 }}>Nouveau mot de passe</h1>
        {!token && <p style={{ color: '#f5c518' }}>Lien invalide : aucun jeton trouvé.</p>}
        <input style={input} type="password" placeholder="Nouveau mot de passe" value={password} onChange={e => setPassword(e.target.value)} />
        <input style={input} type="password" placeholder="Confirmer le mot de passe" value={confirm} onChange={e => setConfirm(e.target.value)} />
        {msg && <p style={{ color: msg.type === 'ok' ? '#7CFC9A' : '#f5c518' }}>{msg.text}</p>}
        <button type="submit" disabled={loading || !token} style={{ width: '100%', padding: 16, borderRadius: 999, border: 'none', background: 'linear-gradient(90deg,#f2dc4a,#e8aa14)', fontWeight: 700, fontSize: 16, cursor: 'pointer' }}>
          {loading ? 'Envoi…' : 'Valider'}
        </button>
        <p style={{ textAlign: 'center', marginTop: 16 }}>
          <Link to="/login" style={{ color: '#f5c518' }}>Retour à la connexion</Link>
        </p>
      </form>
    </div>
  )
}