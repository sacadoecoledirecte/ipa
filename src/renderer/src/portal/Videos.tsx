// Vidéos d'une fiche : une autre façon de réviser. Rien n'est demandé à YouTube tant que l'élève n'a pas cliqué
// (pas de vignette, pas de lecteur) ; au clic, le lecteur YouTube « sans cookies » (youtube-nocookie.com).

import { useState, type ReactNode } from 'react'
import { ExternalLink, Play } from 'lucide-react'
import type { LibVideo } from '../../../shared/library'
import { Spot } from './Illustrations'

const TINTS = ['var(--pt-sky)', 'var(--pt-pink)', 'var(--pt-mint)']

export function Videos({ videos }: { videos: LibVideo[] }): ReactNode {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <section className="pt-videos" aria-labelledby="pt-videos-title">
      <div className="pt-videos-head">
        <Spot name="video" />
        <div>
          <h2 id="pt-videos-title">En vidéo</h2>
          <p className="pt-sub">Pour comprendre autrement, ou revoir le chapitre en écoutant quelqu’un l’expliquer. Ensuite, teste-toi avec le quiz.</p>
        </div>
      </div>
      <div className="pt-video-list">
        {videos.map((v, i) =>
          open === v.youtube ? (
            <div key={v.youtube} className="pt-video pt-video-on">
              <div className="pt-video-frame">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${v.youtube}?autoplay=1&rel=0&hl=fr`}
                  title={v.titre}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
              <div className="pt-video-meta">
                <b>{v.titre}</b>
                <span>
                  {v.chaine} ·{' '}
                  <a href={`https://www.youtube.com/watch?v=${v.youtube}`} target="_blank" rel="noopener noreferrer">
                    Ouvrir sur YouTube <ExternalLink size={13} />
                  </a>
                </span>
              </div>
            </div>
          ) : (
            <button key={v.youtube} type="button" className="pt-video" style={{ background: TINTS[i % TINTS.length] }} onClick={() => setOpen(v.youtube)}>
              <span className="pt-video-play" aria-hidden="true">
                <Play size={26} fill="currentColor" />
              </span>
              <span className="pt-video-meta">
                <b>{v.titre}</b>
                <span>
                  {v.chaine} · {v.minutes} min
                </span>
              </span>
            </button>
          )
        )}
      </div>
      <p className="pt-fineprint">
        Vidéos de chaînes YouTube choisies pour ce chapitre, lues avec le lecteur sans cookies de YouTube. Rien n’est chargé avant ton clic.
      </p>
    </section>
  )
}
