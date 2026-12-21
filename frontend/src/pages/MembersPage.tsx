import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, can, PROFILE_LABELS, type Member, type MemberCreated, type Profile } from '../api'
import { useAuth } from '../authContext'

/** Petite pousse qui ondule : remplace le point du badge « Actif ». Germe une fois si le compte vient d'être activé. */
function Sprout({ germinate }: { germinate?: boolean }) {
  return (
    <svg className={germinate ? 'sprout germinate' : 'sprout'} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M8 15V8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <path d="M8 9C8 6 6 4.5 2.5 4.5 2.5 7.5 4.5 9 8 9Z" fill="currentColor" />
      <path d="M8 7.5C8 4.5 10 2.5 13.5 2.5 13.5 5.8 11.5 7.5 8 7.5Z" fill="currentColor" opacity=".75" />
    </svg>
  )
}

/** Graine : compte « À activer » (la personne n'a pas encore choisi son mot de passe). */
function Seed() {
  return (
    <svg className="seed" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <ellipse cx="8" cy="9" rx="3.6" ry="5" transform="rotate(-25 8 9)" fill="currentColor" />
      <path d="M6.6 5.6C7.6 8 8.4 10 9.2 12.6" stroke="var(--surface-panel)" strokeWidth=".9" strokeLinecap="round" fill="none" opacity=".7" />
    </svg>
  )
}

const SEEDS_KEY = 'yf.seeds.' // + identifiant de l'admin : comptes « À activer » vus à la dernière visite

function seedsKey(viewerId: string) {
  return SEEDS_KEY + viewerId
}

/** Comptes passés de « À activer » à « Actif » depuis la dernière visite de cet écran, sur cet appareil. */
function readGerminated(members: Member[], viewerId: string): Set<string> {
  try {
    const before = new Set<string>(JSON.parse(localStorage.getItem(seedsKey(viewerId)) ?? '[]'))
    return new Set(members.filter((m) => m.active && before.has(m.user_id)).map((m) => m.user_id))
  } catch {
    return new Set() // stockage indisponible (navigation privée) : pas d'animation, rien de grave
  }
}

function rememberSeeds(members: Member[], viewerId: string) {
  try {
    localStorage.setItem(seedsKey(viewerId), JSON.stringify(members.filter((m) => !m.active && !m.has_password).map((m) => m.user_id)))
  } catch {
    // idem
  }
}

export function MembersPage() {
  const { me } = useAuth()
  const [members, setMembers] = useState<Member[]>([])
  const [error, setError] = useState('')
  const [created, setCreated] = useState<MemberCreated | null>(null)
  const [copied, setCopied] = useState(false)
  const [form, setForm] = useState({ email: '', name: '', profile: 'MEMBER' as Profile })
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<{ member: Member; action: 'deactivate' | 'link' } | null>(null)
  const [erase, setErase] = useState<{ member: Member; typed: string } | null>(null)
  const [approveAs, setApproveAs] = useState<Record<string, Profile>>({})

  const [germinated, setGerminated] = useState<Set<string>>(new Set())
  const firstLoad = useRef(true)
  const canWrite = me ? can(me, 'ACCESS:WRITE:PROJECT') : false
  const profiles: Profile[] = me?.profile === 'PRINCIPAL_ADMIN' ? ['MEMBER', 'ACCOUNTANT', 'ADMIN'] : ['MEMBER', 'ACCOUNTANT']

  useEffect(() => {
    api
      .members()
      .then((list) => {
        if (firstLoad.current && me) setGerminated(readGerminated(list, me.user_id)) // une seule fois par visite
        firstLoad.current = false
        setMembers(list)
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Erreur de chargement.'))
  }, [me])

  useEffect(() => {
    if (me && members.length) rememberSeeds(members, me.user_id)
  }, [members, me])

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

  const anonymous = (m: Member) => m.email.endsWith('@anonyme.invalid')

  /** Règles affichées (le serveur les applique de toute façon). */
  function manageable(m: Member): boolean {
    if (!me || !canWrite || m.user_id === me.user_id || m.profile === 'PRINCIPAL_ADMIN') return false
    return m.profile !== 'ADMIN' || me.profile === 'PRINCIPAL_ADMIN'
  }

  async function act(fn: () => Promise<unknown>, after?: (r: unknown) => void) {
    setError('')
    setBusy(true)
    try {
      const r = await fn()
      after?.(r)
      setMembers(await api.members())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Une erreur est survenue.')
    } finally {
      setBusy(false)
      setConfirm(null)
      setErase(null)
    }
  }

  const requests = members.filter((m) => m.pending)
  const accounts = members.filter((m) => !m.pending)

  const link = created ? `${window.location.origin}/activation#token=${created.activation_token}` : ''

  return (
    <div className="stack">
      <div>
        <h1>Membres</h1>
        <p className="muted">
          Créez un compte ici (activé par son titulaire avec le lien transmis), ou acceptez une demande faite depuis la page d’inscription.
        </p>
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
          <h2>Lien d’activation pour {created.display_name}</h2>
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

      {confirm && (
        <div className="card form alert-panel" role="alertdialog" aria-label="Confirmation">
          <p>
            {confirm.action === 'deactivate' ? (
              <>
                Désactiver <strong>{confirm.member.display_name}</strong> ? Ses sessions sont coupées immédiatement, sur tous ses appareils. Ses
                données et son historique sont conservés ; vous pourrez réactiver le compte.
              </>
            ) : (
              <>
                Créer un nouveau lien d’activation pour <strong>{confirm.member.display_name}</strong> ? Son mot de passe actuel ne fonctionnera
                plus et ses sessions sont coupées jusqu’à ce qu’il choisisse un nouveau mot de passe (mot de passe oublié, lien expiré).
              </>
            )}
          </p>
          <div className="actions">
            <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)}>
              Annuler
            </button>
            <button
              type="button"
              className={`btn ${confirm.action === 'deactivate' ? 'btn-danger' : 'btn-primary'}`}
              disabled={busy}
              onClick={() =>
                confirm.action === 'deactivate'
                  ? act(() => api.deactivateMember(confirm.member.user_id))
                  : act(() => api.activationLink(confirm.member.user_id), (r) => {
                      setCreated(r as MemberCreated)
                      setCopied(false)
                    })
              }
            >
              {confirm.action === 'deactivate' ? 'Désactiver' : 'Créer le lien'}
            </button>
          </div>
        </div>
      )}

      {erase && (
        <form
          className="card form alert-panel"
          role="alertdialog"
          aria-label="Anonymiser un compte"
          onSubmit={(e) => {
            e.preventDefault()
            void act(() => api.anonymizeMember(erase.member.user_id))
          }}
        >
          <h2>Anonymiser {erase.member.display_name}</h2>
          <p>
            À faire après une demande de suppression de compte. <strong>Action définitive :</strong> l’e-mail, le mot de passe, les sessions et
            les droits sont supprimés, et le nom devient « Ancien membre ». Les opérations restent dans l’historique des comptes, rattachées à
            ce nom anonyme.
          </p>
          <label className="field">
            Tapez ANONYMISER pour confirmer
            <input autoFocus value={erase.typed} onChange={(e) => setErase({ ...erase, typed: e.target.value })} autoComplete="off" />
          </label>
          <div className="actions">
            <button type="button" className="btn btn-ghost" onClick={() => setErase(null)}>
              Annuler
            </button>
            <button type="submit" className="btn btn-danger" disabled={busy || erase.typed !== 'ANONYMISER'}>
              Anonymiser définitivement
            </button>
          </div>
        </form>
      )}

      {canWrite && requests.length > 0 && (
        <div className="card table-wrap">
          <h2 className="table-title">Demandes d’inscription ({requests.length})</h2>
          <p className="muted small table-note">
            Vérifiez que vous connaissez la personne. Profil Membre : elle ne voit que ses propres données ; vous pourrez élargir ses droits
            ensuite. Une demande refusée est effacée.
          </p>
          <table>
            <thead>
              <tr>
                <th>Nom</th>
                <th>E-mail</th>
                <th>Profil accordé</th>
                <th className="num">Décision</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((m) => (
                <tr key={m.user_id}>
                  <td>{m.display_name}</td>
                  <td>{m.email}</td>
                  <td>
                    <select
                      aria-label={`Profil pour ${m.display_name}`}
                      value={approveAs[m.user_id] ?? 'MEMBER'}
                      onChange={(e) => setApproveAs({ ...approveAs, [m.user_id]: e.target.value as Profile })}
                    >
                      {profiles.map((p) => (
                        <option key={p} value={p}>
                          {PROFILE_LABELS[p]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="num">
                    <span className="row-actions">
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.approveMember(m.user_id, approveAs[m.user_id] ?? 'MEMBER'))}>
                        Accepter
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm danger-text" disabled={busy} onClick={() => act(() => api.rejectMember(m.user_id))}>
                        Refuser
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
              {canWrite && <th className="num">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {accounts.map((m) => (
              <tr key={m.user_id}>
                <td>{m.display_name}</td>
                <td>{anonymous(m) ? <span className="muted">Supprimé</span> : m.email}</td>
                <td>{PROFILE_LABELS[m.profile]}</td>
                <td>
                  {anonymous(m) ? (
                    <span className="badge badge-neutral">Anonymisé</span>
                  ) : (
                    <span className={`badge ${m.active ? 'badge-ok badge-sprout' : m.has_password ? 'badge-error' : 'badge-warn badge-sprout'}`}>
                      {m.active ? <Sprout germinate={germinated.has(m.user_id)} /> : !m.has_password && <Seed />}
                      {m.active ? 'Actif' : m.has_password ? 'Désactivé' : 'À activer'}
                    </span>
                  )}
                </td>
                {canWrite && (
                  <td className="num">
                    {manageable(m) && (
                      <span className="row-actions">
                        {me?.profile === 'PRINCIPAL_ADMIN' && !anonymous(m) && (
                          <Link to={`/membres/${m.user_id}/droits`} className="btn btn-ghost btn-sm">
                            Droits
                          </Link>
                        )}
                        {m.active ? (
                          <button type="button" className="btn btn-ghost btn-sm danger-text" disabled={busy} onClick={() => setConfirm({ member: m, action: 'deactivate' })}>
                            Désactiver
                          </button>
                        ) : (
                          m.has_password && (
                            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => api.reactivateMember(m.user_id))}>
                              Réactiver
                            </button>
                          )
                        )}
                        {!anonymous(m) && (
                          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setConfirm({ member: m, action: 'link' })}>
                            Nouveau lien
                          </button>
                        )}
                        {me?.profile === 'PRINCIPAL_ADMIN' && !m.active && !anonymous(m) && (
                          <button type="button" className="btn btn-ghost btn-sm danger-text" disabled={busy} onClick={() => setErase({ member: m, typed: '' })}>
                            Anonymiser
                          </button>
                        )}
                      </span>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
