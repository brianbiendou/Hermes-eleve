import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { decalageLibelle, hhmm, nomCourt, parties } from '../../temps'
import CartePost from './CartePost'
import { PLATEFORMES, type Compte, type Publication } from './types'

export interface PostVisible { post: Publication; comptes: Compte[] }

const HEURES = Array.from({ length: 24 }, (_, h) => h)

export function surDepot(onDeposer: (id: string) => void) {
  return {
    onDragOver: (e: DragEvent) => {
      if (e.dataTransfer.types.includes('text/hermes-post')) {
        e.preventDefault()
        e.currentTarget.classList.add('survole')
      }
    },
    onDragLeave: (e: DragEvent) => e.currentTarget.classList.remove('survole'),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      e.currentTarget.classList.remove('survole')
      const id = e.dataTransfer.getData('text/hermes-post')
      if (id) onDeposer(id)
    },
  }
}

export function EnTeteJour({ jour, posts, aujourdhui, depasse, etiquette = true }: { jour: string; posts: PostVisible[]; aujourdhui: boolean; depasse: boolean; etiquette?: boolean }) {
  const parReseau = PLATEFORMES.map((p) => ({ ...p, n: posts.reduce((s, x) => s + x.comptes.filter((c) => c.plateforme === p.id).length, 0) })).filter((p) => p.n)
  return (
    <div className={aujourdhui ? 'jour-tete aujourdhui' : 'jour-tete'}>
      <span className="jour-nom">
        {aujourdhui && etiquette ? <em>Aujourd’hui</em> : null}
        {nomCourt(jour)} <b>{jour.slice(8).replace(/^0/, '')}</b>
      </span>
      <span className="jour-compteurs">
        {parReseau.map((p) => {
          const L = p.logo
          return <span key={p.id}><L size={13} />{p.n}</span>
        })}
        {depasse ? <i className="point-rouge" title="Un compte dépasse son maximum de posts ce jour-là" /> : null}
      </span>
    </div>
  )
}

export default function Grille({ jours, postsParJour, fuseau, maintenant, compact, hauteur, aujourdhui, joursDepasses, onDeposer }: {
  jours: string[]
  postsParJour: Map<string, PostVisible[]>
  fuseau: string
  maintenant: number
  compact: boolean
  hauteur: number
  aujourdhui: string
  joursDepasses: Set<string>
  onDeposer: (id: string, jour: string, heure: number | null) => void
}) {
  const defile = useRef<HTMLDivElement>(null)
  const tete = useRef<HTMLDivElement>(null)
  const lignes = useRef<(HTMLDivElement | null)[]>([])
  const [visibles, setVisibles] = useState<[number, number]>([0, 23])
  const now = parties(maintenant, fuseau)

  const mesurer = useCallback(() => {
    const d = defile.current
    if (!d) return
    const haut = d.scrollTop + (tete.current?.offsetHeight ?? 0)
    const bas = d.scrollTop + d.clientHeight
    let premiere = 23, derniere = 0
    lignes.current.forEach((l, h) => {
      if (!l) return
      const milieu = l.offsetTop + l.offsetHeight / 2
      if (milieu >= haut && milieu <= bas) {
        premiere = Math.min(premiere, h)
        derniere = Math.max(derniere, h)
      }
    })
    setVisibles(premiere > derniere ? [0, 23] : [premiere, derniere])
  }, [])

  // À l'ouverture d'une période : on se place à 7 h, ou une heure avant maintenant si aujourd'hui est affiché.
  const cle = jours.join()
  useLayoutEffect(() => {
    const d = defile.current
    const h = jours.includes(aujourdhui) ? Math.max(0, now.heure - 1) : 7
    const l = lignes.current[h]
    if (d && l) d.scrollTop = l.offsetTop - (tete.current?.offsetHeight ?? 0)
    mesurer()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle, hauteur])

  useEffect(() => {
    const r = new ResizeObserver(mesurer)
    if (defile.current) r.observe(defile.current)
    return () => r.disconnect()
  }, [mesurer])

  const heureDe = (x: PostVisible) => (x.post.quand ? parties(x.post.quand, fuseau).heure : 0)
  // Sept jours tiennent dans la largeur sur ordinateur ; sur téléphone, la grille défile dans son cadre.
  const colonnes = `56px repeat(${jours.length}, minmax(${jours.length > 3 ? 104 : 150}px, 1fr))`

  return (
    <div className="grille carte" ref={defile} onScroll={mesurer} style={{ ['--hauteur' as string]: `${hauteur}px` }}>
      <div className="grille-interne" style={{ gridTemplateColumns: colonnes }}>
        <div className="grille-tete" ref={tete} style={{ gridColumn: `1 / span ${jours.length + 1}`, gridTemplateColumns: colonnes }}>
          <div className="fuseau-coin">{decalageLibelle(fuseau, new Date(maintenant)).replace('UTC', 'UTC\n')}</div>
          {jours.map((j) => {
            const posts = postsParJour.get(j) ?? []
            const avant = posts.filter((x) => heureDe(x) < visibles[0]).length
            return (
              <div key={j} className="tete-colonne">
                <EnTeteJour jour={j} posts={posts} aujourdhui={j === aujourdhui} depasse={joursDepasses.has(j)} etiquette={jours.length <= 3} />
                <span className="hors-vue">{avant ? <><ArrowUp size={12} />{avant} plus tôt</> : null}</span>
              </div>
            )
          })}
        </div>
        {HEURES.map((h) => (
          <div key={h} className="rangee" style={{ display: 'contents' }}>
            <div className="heure" ref={(el) => { lignes.current[h] = el }}>{hhmm(h, 0)}</div>
            {jours.map((j) => {
              const posts = (postsParJour.get(j) ?? []).filter((x) => heureDe(x) === h)
              const ici = j === aujourdhui && now.heure === h
              return (
                <div key={j} className={j === aujourdhui ? 'case-heure aujourdhui' : 'case-heure'} {...surDepot((id) => onDeposer(id, j, h))}>
                  {ici ? <span className="maintenant" style={{ top: `${(now.minute / 60) * 100}%` }} /> : null}
                  {posts.map((x) => (
                    <CartePost key={x.post.id} post={x.post} comptes={x.comptes} fuseau={fuseau} compact={compact} />
                  ))}
                </div>
              )
            })}
          </div>
        ))}
        <div className="grille-pied" style={{ gridColumn: `1 / span ${jours.length + 1}`, gridTemplateColumns: colonnes }}>
          <div />
          {jours.map((j) => {
            const apres = (postsParJour.get(j) ?? []).filter((x) => heureDe(x) > visibles[1]).length
            return <div key={j}>{apres ? <span className="hors-vue"><ArrowDown size={12} />{apres} plus tard</span> : null}</div>
          })}
        </div>
      </div>
    </div>
  )
}
