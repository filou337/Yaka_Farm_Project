import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, can, PROFILE_LABELS, type Member, type MemberCreated, type Profile } from '../api'
import { useAuth } from '../authContext'

export function MembersPage() {
  const { me } = useAuth()
  const [members, setMembers] = useState<Member[]>([])
  const [error, setError] = useState('')
  const [created, setCreated] = useState<MemberCreated | null>(null)
  const [copied, setCopied] = useState(false)
  const [form, setForm] = useState({ email: '', name: '', profile: 'MEMBER' as Profile })
  const [busy, setBusy] = useState(false)

  const canWrite = me ? can(me, 'ACCESS:WRITE:PROJECT') : false
  const profiles: Profile[] = me?.profile === 'PRINCIPAL_ADMIN' ? ['MEMBER', 'ACCOUNTANT', 'ADMIN'] : ['MEMBER', 'ACCOUNTANT']

  useEffect(() => {
    api.members().then(setMembers).catch((e) => setError(e instanceof ApiError ? e.message : 'Erreur de chargement.'))
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const m = await api.createMember(form.email, form.name, form.profile)
      setCreated(m)
      setCopied(false)
      setMembers(await api.members())
      setForm({ email: '', name: '', profile: 'MEMBER' })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Une erreur est survenue.')
    } finally {
      setBusy(false)
    }
  }

  const link = created ? `${window.location.origin}/activation#token=${created.activation_token}` : ''

  return (
    <div className="stack">
      <div>
        <h1>Membres</h1>
        <p className="muted">Chaque compte est créé ici, puis activé par son titulaire avec le lien transmis.</p>
      </div>

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {canWrite && (
        <form className="card form form-inline" onSubmit={submit}>
          <h2>Ajouter un membre</h2>
          <label className="field">
            Nom affiché
            <input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="field">
            Adresse e-mail
            <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label className="field">
            Profil
            <select value={form.profile} onChange={(e) => setForm({ ...form, profile: e.target.value as Profile })}>
              {profiles.map((p) => (
                <option key={p} value={p}>
                  {PROFILE_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy || !form.email || !form.name}>
            {busy ? 'Création…' : 'Créer le compte'}
          </button>
        </form>
      )}

      {created && (
        <div className="card alert-ok" role="status">
          <h2>Compte créé pour {created.display_name}</h2>
          <p className="muted small">
            Transmettez ce lien à la personne par un canal privé. Il est valable 72 heures et ne s’utilise qu’une fois. Il ne
            sera plus affiché ensuite.
          </p>
          <div className="copyrow">
            <code>{link}</code>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}
            >
              {copied ? 'Copié' : 'Copier'}
            </button>
          </div>
        </div>
      )}

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Nom</th>
              <th>E-mail</th>
              <th>Profil</th>
              <th>État</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.user_id}>
                <td>{m.display_name}</td>
                <td>{m.email}</td>
                <td>{PROFILE_LABELS[m.profile]}</td>
                <td>
                  <span className={`badge ${m.active ? 'badge-ok' : 'badge-warn'}`}>{m.active ? 'Actif' : 'À activer'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
