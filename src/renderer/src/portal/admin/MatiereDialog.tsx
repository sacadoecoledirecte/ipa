// Page /admin : la fenêtre « Modifier la matière » (crayon de chaque carte) et « Nouvelle matière » : nom,
// abréviation, type, voies, programme officiel, couleur et icônes (avec l'aperçu), et la supprimer.

import { useState, type ReactNode } from 'react'
import { BookOpen, ImagePlus, Puzzle, RotateCcw, Save, Star, Trash2 } from 'lucide-react'
import { COULEURS_MATIERE, NIVEAUX, VOIES, type Categorie, type CouleurMatiere, type LibIcone, type Voie } from '../../../../shared/library'
import { CustomIcon, ICONES, PASTELS, SubjectArt, SubjectBanner, subjectColor } from '../Illustrations'
import { adminApi, slugify, type AdminMatiere, type MatiereInput } from './api'
import { CATEGORIE_NAMES, COULEUR_NAMES, Dialog, errorText } from './common'
import { Picker } from '../Picker'

const CATEGORIE_ICONS: Record<Categorie, ReactNode> = { 'tronc-commun': <BookOpen />, specialite: <Star />, option: <Puzzle /> }
const CATEGORIE_TINTS: Record<Categorie, string> = { 'tronc-commun': 'var(--pt-sky)', specialite: 'var(--pt-lemon)', option: 'var(--pt-lilac)' }

// ------------------------------------------------------------ Icônes

/** Image choisie → data: (réduite à 128 px si elle est trop lourde ; un SVG léger est gardé tel quel). */
async function imageToDataUrl(file: File): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('Image illisible.'))
    r.readAsDataURL(file)
  })
  if (raw.length <= 38_000 && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(raw)) return raw
  const img = new Image()
  img.src = raw
  await img.decode().catch(() => {
    throw new Error('Image illisible.')
  })
  for (const size of [128, 96, 64]) {
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    const ctx = c.getContext('2d')!
    const k = Math.min(size / img.width, size / img.height)
    const w = img.width * k
    const h = img.height * k
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
    const out = c.toDataURL('image/webp', 0.85)
    const url = out.startsWith('data:image/webp') ? out : c.toDataURL('image/png')
    if (url.length <= 38_000) return url
  }
  throw new Error('Image trop lourde, même réduite : choisis-en une plus simple.')
}

function IconPicker({ label, value, onChange }: { label: string; value: LibIcone | undefined; onChange: (v: LibIcone | undefined) => void }): ReactNode {
  const [tab, setTab] = useState<'lucide' | 'emoji' | 'image'>(value && 'emoji' in value ? 'emoji' : value && 'image' in value ? 'image' : 'lucide')
  const [q, setQ] = useState('')
  const [error, setError] = useState<string | null>(null)
  const names = Object.keys(ICONES).filter((n) => n.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <fieldset className="edit-iconpicker">
      <legend>{label}</legend>
      <div className="edit-row edit-icon-current">
        <span className="edit-icon-preview">{value ? <CustomIcon icone={value} size={34} /> : <em>Par défaut</em>}</span>
        {value && (
          <button type="button" className="pt-btn edit-small" onClick={() => onChange(undefined)}>
            <RotateCcw size={14} /> Celle par défaut
          </button>
        )}
      </div>
      <div className="pt-chips edit-tabs-small" role="tablist">
        {(
          [
            ['lucide', 'Pictogramme'],
            ['emoji', 'Emoji'],
            ['image', 'Mon image']
          ] as const
        ).map(([t, name]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`pt-chip ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {name}
          </button>
        ))}
      </div>
      {tab === 'lucide' && (
        <>
          <input className="edit-input" placeholder="Chercher (en anglais : book, flask, globe…)" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="edit-icon-grid">
            {names.map((n) => {
              const I = ICONES[n]!
              const on = !!value && 'lucide' in value && value.lucide === n
              return (
                <button key={n} type="button" className={`edit-icon-choice ${on ? 'on' : ''}`} title={n} aria-label={n} aria-pressed={on} onClick={() => onChange({ lucide: n })}>
                  <I size={22} />
                </button>
              )
            })}
          </div>
        </>
      )}
      {tab === 'emoji' && (
        <label className="edit-field">
          <span>Un emoji (Windows : touche Windows + point ; téléphone : clavier emoji)</span>
          <input
            className="edit-emoji-input"
            value={value && 'emoji' in value ? value.emoji : ''}
            maxLength={16}
            placeholder="🧪"
            onChange={(e) => onChange(e.target.value.trim() ? { emoji: e.target.value.trim() } : undefined)}
          />
          <span className="edit-row">
            {['📐', '🧪', '🧬', '🌍', '🏛️', '📜', '⚖️', '💻', '🎨', '🎵', '🏃', '🗣️', '📖', '✒️', '🧠', '💡', '📊', '🔭'].map((e) => (
              <button key={e} type="button" className="edit-emoji" onClick={() => onChange({ emoji: e })}>
                {e}
              </button>
            ))}
          </span>
        </label>
      )}
      {tab === 'image' && (
        <div className="edit-field">
          <span>Ton icône dessinée ailleurs (PNG, JPEG, WebP ou SVG, carrée de préférence). Elle est réduite si elle est trop lourde.</span>
          <label className="pt-btn edit-small edit-file">
            <ImagePlus size={15} /> Choisir une image
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                setError(null)
                try {
                  onChange({ image: await imageToDataUrl(file) })
                } catch (err) {
                  setError(errorText(err))
                }
              }}
            />
          </label>
          {error && <small className="edit-error">{error}</small>}
        </div>
      )}
    </fieldset>
  )
}

interface Form {
  id: string
  nom: string
  court: string
  voies: Voie[]
  categorie: Categorie
  programmeTitre: string
  programmeUrl: string
  couleur?: CouleurMatiere
  icone?: LibIcone
  icone2?: LibIcone
}

function formOf(m: AdminMatiere | null): Form {
  return {
    id: m?.id ?? '',
    nom: m?.nom ?? '',
    court: m?.court ?? '',
    voies: m?.voies ?? ['generale', 'technologique'],
    categorie: m?.categorie ?? 'tronc-commun',
    programmeTitre: m?.programme?.titre ?? '',
    programmeUrl: m?.programme?.url ?? '',
    couleur: m?.couleur,
    icone: m?.icone,
    icone2: m?.icone2
  }
}

/**
 * `m` : la matière à modifier (null : nouvelle matière dans `niveau`). Les catégories et l'ordre des fiches ne sont
 * pas touchés ici (ils se rangent dans l'explorateur de la matière).
 */
export function MatiereDialog({
  niveau,
  m,
  onClose,
  onSaved,
  onDeleted
}: {
  niveau: string
  m: AdminMatiere | null
  onClose: () => void
  onSaved: (id: string, created: boolean) => void
  onDeleted: () => void
}): ReactNode {
  const isNew = !m
  const [form, setForm] = useState<Form>(() => formOf(m))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof Form>(k: K, v: Form[K]): void => setForm((f) => ({ ...f, [k]: v }))
  const id = isNew ? form.id || slugify(form.nom) : m.id
  const look = { id, couleur: form.couleur, icone: form.icone, icone2: form.icone2 }
  const nomNiveau = NIVEAUX.find((n) => n.id === niveau)?.nom ?? niveau

  const run = async (what: () => Promise<unknown>, after: () => void): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await what()
      after()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  const save = (): void => {
    if (!form.nom.trim()) return setError('Donne un nom à la matière.')
    if (!id) return setError('Donne un identifiant à la matière.')
    if (!form.voies.length) return setError('Choisis au moins une voie.')
    const input: Omit<MatiereInput, 'categories' | 'chapitres'> & { chapitres: string[] } = {
      nom: form.nom.trim(),
      court: form.court.trim(),
      voies: form.voies,
      categorie: form.categorie,
      series: m?.series ?? [],
      programme: { titre: form.programmeTitre.trim(), url: form.programmeUrl.trim() },
      // L'ordre des fiches reste celui de l'explorateur.
      chapitres: m ? m.chapitres.filter((c) => !c.supprimee).map((c) => c.id) : [],
      ...(form.couleur ? { couleur: form.couleur } : {}),
      ...(form.icone ? { icone: form.icone } : {}),
      ...(form.icone2 ? { icone2: form.icone2 } : {})
    }
    void run(
      () => adminApi.saveMatiere(niveau, id, input as MatiereInput, isNew),
      () => onSaved(id, isNew)
    )
  }

  const foot = (
    <>
      {!isNew && !m.supprimee && (
        <button
          type="button"
          className="pt-btn edit-danger"
          disabled={busy}
          onClick={() => {
            if (!confirm(`Supprimer la matière « ${m.nom} » ? Les élèves ne la verront plus${m.ajoutee ? ', et ses fiches seront effacées pour de bon' : ''}.`)) return
            void run(() => adminApi.deleteMatiere(niveau, m.id), onDeleted)
          }}
        >
          <Trash2 size={16} /> Supprimer la matière
        </button>
      )}
      {!isNew && !!m.modifiee && !m.ajoutee && (
        <button
          type="button"
          className="pt-btn"
          disabled={busy}
          onClick={() => {
            if (!confirm('Revenir au nom, aux icônes, aux catégories et à l’ordre d’origine de cette matière ? (Les fiches modifiées restent modifiées.)')) return
            void run(() => adminApi.restore(`${niveau}/${m.id}`), () => onSaved(m.id, false))
          }}
        >
          <RotateCcw size={16} /> {m.supprimee ? 'Remettre la matière' : 'Revenir à l’original'}
        </button>
      )}
      <span className="edit-grow" />
      <button type="button" className="pt-btn" onClick={onClose}>
        Annuler
      </button>
      <button type="button" className="pt-btn pt-btn-dark" disabled={busy} onClick={save}>
        <Save size={16} /> {isNew ? 'Créer la matière' : 'Enregistrer'}
      </button>
    </>
  )

  return (
    <Dialog title={isNew ? `Nouvelle matière · ${nomNiveau}` : `Modifier ${m.nom} · ${nomNiveau}`} onClose={onClose} wide foot={foot}>
      <div className="edit-matiere-preview pt-subject-head" style={{ background: subjectColor(look) }}>
        <SubjectBanner id={id || 'x'} m={look} />
        <b>{form.nom || 'Nouvelle matière'}</b>
        <span>{form.court || 'Abr.'}</span>
      </div>

      <h3 className="edit-h3">Nom et programme</h3>
      <div className="edit-grid2">
        <label className="edit-field">
          <span>Nom</span>
          <input value={form.nom} onChange={(e) => set('nom', e.target.value)} placeholder="Histoire-géographie" />
        </label>
        <label className="edit-field">
          <span>Abréviation (cartes, menus)</span>
          <input value={form.court} maxLength={12} onChange={(e) => set('court', e.target.value)} placeholder="HG" />
        </label>
        {isNew && (
          <label className="edit-field">
            <span>Identifiant dans l’adresse (ne change plus ensuite)</span>
            <input value={form.id || slugify(form.nom)} onChange={(e) => set('id', slugify(e.target.value))} placeholder="histoire-geo" />
          </label>
        )}
        <div className="edit-field">
          <span>Type</span>
          <Picker
            inline
            compact
            label="Type de matière"
            options={(Object.keys(CATEGORIE_NAMES) as Categorie[]).map((c) => ({ id: c, label: CATEGORIE_NAMES[c], icon: CATEGORIE_ICONS[c], tint: CATEGORIE_TINTS[c] }))}
            value={form.categorie}
            onChange={(v) => set('categorie', v as Categorie)}
          />
        </div>
      </div>
      <fieldset className="edit-field edit-inline">
        <legend>Voies</legend>
        {(Object.keys(VOIES) as Voie[]).map((v) => (
          <label key={v} className="edit-check">
            <input type="checkbox" checked={form.voies.includes(v)} onChange={(e) => set('voies', e.target.checked ? [...form.voies, v] : form.voies.filter((x) => x !== v))} />
            {VOIES[v]}
          </label>
        ))}
      </fieldset>
      <div className="edit-grid2">
        <label className="edit-field">
          <span>Programme officiel (titre)</span>
          <input value={form.programmeTitre} onChange={(e) => set('programmeTitre', e.target.value)} placeholder="Programme de première, BO du…" />
        </label>
        <label className="edit-field">
          <span>Programme officiel (lien)</span>
          <input value={form.programmeUrl} onChange={(e) => set('programmeUrl', e.target.value)} placeholder="https://www.education.gouv.fr/…" />
        </label>
      </div>

      <h3 className="edit-h3">Couleur et icônes</h3>
      <div className="edit-swatches" role="radiogroup" aria-label="Couleur">
        <button type="button" className={`edit-swatch default ${form.couleur ? '' : 'on'}`} role="radio" aria-checked={!form.couleur} onClick={() => set('couleur', undefined)}>
          Par défaut
        </button>
        {COULEURS_MATIERE.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={form.couleur === c}
            className={`edit-swatch ${form.couleur === c ? 'on' : ''}`}
            style={{ background: `var(--pt-${c}, ${PASTELS[c]})` }}
            onClick={() => set('couleur', c)}
          >
            {COULEUR_NAMES[c]}
          </button>
        ))}
      </div>
      <div className="edit-icons-row">
        <div className="edit-art-preview" style={{ background: subjectColor(look) }}>
          <SubjectArt id={id || 'x'} m={look} size={72} />
          <b>{form.nom || 'Matière'}</b>
        </div>
        <IconPicker label="Icône principale (cartes)" value={form.icone} onChange={(v) => set('icone', v)} />
        <IconPicker label="Petite icône (en-tête de la matière)" value={form.icone2} onChange={(v) => set('icone2', v)} />
      </div>
      {error && (
        <p className="edit-notice error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
