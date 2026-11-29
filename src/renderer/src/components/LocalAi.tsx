// Mise en route de l'IA gratuite (Ollama) : détection, choix et téléchargement du modèle.

import { useEffect, useState, type ReactNode } from 'react'
import { Check, Cpu, Download, ExternalLink, Gem, HardDrive, Monitor, Trash2, X } from 'lucide-react'
import type { AiStatus, LocalAiStatus, PullProgress, Settings } from '../../../shared/types'
import { errorMessage } from '../lib/format'
import { api } from '../lib/hooks'
import { isPhoneApp } from '../lib/platform'
import { useToast } from './Toasts'
import { Spinner } from './ui'

/** Modèles conseillés : multimodaux (ils lisent les photos de cours) et bons en français. */
export const LOCAL_PRESETS = [
  { name: 'gemma4:e4b', label: 'Gemma 4 · 4B', hint: 'Recommandé : bon en français, lit les photos de cours.', size: '≈ 7 Go' },
  { name: 'qwen3.5:4b', label: 'Qwen 3.5 · 4B', hint: 'Le plus rapide et le plus léger, lit aussi les photos.', size: '≈ 3,5 Go' },
  { name: 'gemma4:12b', label: 'Gemma 4 · 12B', hint: 'Meilleure qualité, mais 2 à 3 fois plus lent.', size: '≈ 8 Go' }
]

function gb(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} Go`
}

function installed(local: LocalAiStatus, model: string): boolean {
  const want = model.includes(':') ? model : `${model}:latest`
  return local.models.some((m) => m.name === want || m.name === model)
}

/** Même clé que src/web/platform.ts : le site n'interroge Ollama qu'après accord de l'élève. */
const OLLAMA_OPT_IN = 'sacado:ollama-web'

export function LocalAiSetup({ onReady }: { onReady?: (s: AiStatus) => void }): ReactNode {
  const [tryWeb, setTryWeb] = useState(() => {
    try {
      return localStorage.getItem(OLLAMA_OPT_IN) === '1'
    } catch {
      return false
    }
  })
  // Sur téléphone, Ollama ne peut pas tourner : on propose Gemini, gratuit lui aussi.
  if (isPhoneApp()) return <PhoneLocalAi onReady={onReady} />
  if (api().platform === 'web' && !tryWeb) {
    return (
      <div className="ai-setup">
        <div className="ai-setup-icon">
          <Monitor size={20} />
        </div>
        <div className="ai-setup-body">
          <strong>L’IA gratuite tourne sur ton PC</strong>
          <p>
            Elle utilise Ollama, installé sur ton ordinateur. Le plus simple : l’appli Sacado pour Windows. Si Ollama est déjà
            installé sur ce PC, le site peut aussi s’en servir. Sinon, <strong>Gemini</strong> (l’IA de Google) est gratuit aussi
            et marche partout, avec ta clé.
          </p>
          <div className="ai-setup-actions">
            <UseGeminiButton onReady={onReady} />
            <button
              className="btn"
              onClick={() => {
                try {
                  localStorage.setItem(OLLAMA_OPT_IN, '1')
                } catch {
                  /* stockage indisponible */
                }
                setTryWeb(true)
              }}
            >
              <Cpu size={15} /> Utiliser Ollama sur ce PC
            </button>
          </div>
        </div>
      </div>
    )
  }
  return <LocalAiPanel onReady={onReady} />
}

/** Passe au moteur Gemini (gratuit, marche sur téléphone et sur le site). */
function UseGeminiButton({ onReady }: { onReady?: (s: AiStatus) => void }): ReactNode {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  return (
    <button
      className="btn btn-primary"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void (async () => {
          const s = await api().settings.get()
          await api().settings.set({ ai: { ...s.ai, provider: 'gemini' } })
          onReady?.(await api().ai.status())
        })()
          .catch((e: unknown) => toast(errorMessage(e), 'error'))
          .finally(() => setBusy(false))
      }}
    >
      <Gem size={15} /> Utiliser Gemini (gratuit)
    </button>
  )
}

function PhoneLocalAi({ onReady }: { onReady?: (s: AiStatus) => void }): ReactNode {
  return (
    <div className="ai-setup">
      <div className="ai-setup-icon">
        <Monitor size={20} />
      </div>
      <div className="ai-setup-body">
        <strong>Cette IA gratuite tourne sur un PC</strong>
        <p>
          Elle a besoin de la puissance d’un ordinateur (Ollama, avec l’appli Sacado pour Windows). Sur ton téléphone, choisis
          plutôt <strong>Gemini</strong> : l’IA de Google, gratuite elle aussi, avec ta propre clé.
        </p>
        <div className="ai-setup-actions">
          <UseGeminiButton onReady={onReady} />
        </div>
      </div>
    </div>
  )
}

function LocalAiPanel({ onReady }: { onReady?: (s: AiStatus) => void }): ReactNode {
  const toast = useToast()
  const [local, setLocal] = useState<LocalAiStatus | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [progress, setProgress] = useState<Record<string, PullProgress>>({})

  /** Après un téléchargement : si le modèle choisi n'est pas installé, on prend celui-ci. */
  const adopt = async (model: string): Promise<void> => {
    const [l, s] = await Promise.all([api().ai.localStatus(), api().settings.get()])
    if (!installed(l, s.ai.localModel)) await api().settings.set({ ai: { ...s.ai, provider: 'local', localModel: model } })
    await refresh()
  }

  const refresh = async (): Promise<void> => {
    const [l, s] = await Promise.all([api().ai.localStatus(), api().settings.get()])
    setLocal(l)
    setSettings(s)
    onReady?.(await api().ai.status())
  }

  useEffect(() => {
    void refresh()
    // Tant qu'Ollama n'est pas lancé, on vérifie régulièrement : la page se met à jour toute seule.
    const t = setInterval(() => {
      void api()
        .ai.localStatus()
        .then((l) => {
          setLocal((prev) => {
            if (!prev?.running && l.running) void refresh()
            return l
          })
        })
    }, 4000)
    const off = api().on('ai-pull', (p) => {
      setProgress((m) => ({ ...m, [p.model]: p }))
      if (p.done) {
        if (p.error) {
          toast(p.error, 'error')
          void refresh()
        } else {
          toast(`Modèle ${p.model} prêt ✨`, 'success')
          void adopt(p.model)
        }
      }
    })
    return () => {
      clearInterval(t)
      off()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!local || !settings) {
    return (
      <div className="card-loading">
        <Spinner />
      </div>
    )
  }

  const select = async (model: string): Promise<void> => {
    const s = await api().settings.set({ ai: { ...settings.ai, provider: 'local', localModel: model } })
    setSettings(s)
    onReady?.(await api().ai.status())
  }

  const pull = async (model: string): Promise<void> => {
    setProgress((m) => ({ ...m, [model]: { model, status: 'Démarrage…' } }))
    try {
      await api().ai.pull(model)
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  const remove = async (model: string): Promise<void> => {
    if (!confirm(`Supprimer le modèle ${model} de ton PC ?`)) return
    try {
      setLocal(await api().ai.deleteModel(model))
      onReady?.(await api().ai.status())
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  if (!local.running) {
    return (
      <div className="ai-setup">
        <div className="ai-setup-icon">
          <Cpu size={20} />
        </div>
        <div className="ai-setup-body">
          <strong>Installe l’IA gratuite sur ton PC</strong>
          <p>Elle tourne directement sur ton ordinateur : gratuite, sans compte, sans limite, et tes cours ne quittent pas ton PC.</p>
          <ol>
            <li>
              Télécharge et installe <strong>Ollama</strong> (gratuit) :{' '}
              <button className="link-btn" onClick={() => void api().app.openExternal('https://ollama.com/download/windows')}>
                ollama.com/download <ExternalLink size={12} />
              </button>
            </li>
            <li>Lance-le : une petite icône de lama apparaît près de l’horloge.</li>
            <li>Reviens ici : Sacado le détecte tout seul, puis tu choisis un modèle à télécharger.</li>
          </ol>
          {api().platform === 'web' && (
            <p className="setting-note">
              Sur le site, le navigateur doit aussi avoir le droit de parler à Ollama : ajoute la variable d’environnement
              Windows <code>OLLAMA_ORIGINS</code> = <code>{location.origin}</code>, puis relance Ollama. Le plus simple reste l’appli
              Sacado pour Windows.
            </p>
          )}
          <div className="waiting">
            <Spinner size={14} /> En attente d’Ollama…
          </div>
        </div>
      </div>
    )
  }

  const presetNames = new Set(LOCAL_PRESETS.map((p) => p.name))
  const others = local.models.filter((m) => !presetNames.has(m.name)).map((m) => ({ name: m.name, label: m.name, hint: 'Déjà installé sur ton PC.', size: gb(m.size) }))

  return (
    <div className="settings-list">
      <div className="ai-ok">
        <Check size={15} /> Ollama {local.version ?? ''} est prêt sur ton PC.
      </div>
      <div className="model-list">
        {[...LOCAL_PRESETS, ...others].map((m, i) => {
          const isInstalled = installed(local, m.name)
          const p = progress[m.name]
          const pulling = p && !p.done
          const pct = p?.total && p.completed ? Math.round((p.completed / p.total) * 100) : null
          const selected = settings.ai.localModel === m.name
          return (
            <div key={m.name} className={`model ${selected && isInstalled ? 'selected' : ''}`}>
              <input
                type="radio"
                name="local-model"
                checked={selected && isInstalled}
                disabled={!isInstalled}
                onChange={() => void select(m.name)}
                aria-label={m.label}
              />
              <div className="model-text">
                <div className="toggle-label">
                  {m.label}
                  {i === 0 && <span className="pill pill-accent pill-small">Conseillé</span>}
                </div>
                <div className="toggle-hint">
                  {m.hint} <HardDrive size={11} /> {m.size}
                </div>
                {pulling && (
                  <div className="pull">
                    <div className="progress">
                      <span style={{ width: `${pct ?? 3}%` }} />
                    </div>
                    <span className="pull-text">
                      {pct !== null ? `${pct} %` : p.status}
                      {p.total ? ` · ${gb(p.completed ?? 0)} / ${gb(p.total)}` : ''}
                    </span>
                  </div>
                )}
              </div>
              <div className="model-actions">
                {isInstalled ? (
                  <>
                    <span className="pill pill-ok pill-small">Installé</span>
                    <button className="icon-btn" title="Supprimer du PC" onClick={() => void remove(m.name)}>
                      <Trash2 size={14} />
                    </button>
                  </>
                ) : pulling ? (
                  <button className="icon-btn" title="Annuler" onClick={() => void api().ai.cancelPull(m.name)}>
                    <X size={15} />
                  </button>
                ) : (
                  <button className="btn btn-small" onClick={() => void pull(m.name)}>
                    <Download size={14} /> Télécharger
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <p className="setting-note">
        1 à 3 minutes par fiche. Rien ne part sur internet.
      </p>
    </div>
  )
}
