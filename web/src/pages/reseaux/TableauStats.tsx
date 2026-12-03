import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Search } from 'lucide-react'
import type { LucideProps } from 'lucide-react'
import { compact, nombre } from '../../components/commun'
import { Instagram, TikTok, YouTube } from '../../components/Marques'
import './stats-videos.css'

// Une vidéo de l'un de tes comptes, telle que la relève outils/moteurs/stats_publiques.mjs ; null = pas connu.
export interface VideoStat {
  id: string
  url: string | null
  legende: string
  date: string
  vues: number | null
  likes: number | null
  commentaires: number | null
  partages: number | null
  enregistrements: number | null
  format?: 'short' | 'long' | null
  duree?: number | null
  miniature?: string | null
  // Vue d'ensemble : le compte d'où vient la vidéo.
  marque?: string
  nomMarque?: string
  plateforme?: 'instagram' | 'tiktok' | 'youtube'
}

export const PERIODES_STATS = [
  { id: '7', nom: '7 j', jours: 7 },
  { id: '30', nom: '30 j', jours: 30 },
  { id: '90', nom: '90 j', jours: 90 },
  { id: 'tout', nom: 'Tout', jours: Infinity },
] as const
export type PeriodeStats = (typeof PERIODES_STATS)[number]['id']
export const depuisPeriode = (p: PeriodeStats, maintenant = Date.now()) => maintenant - (PERIODES_STATS.find((x) => x.id === p)?.jours ?? Infinity) * 86_400_000

export const LOGOS: Record<'instagram' | 'tiktok' | 'youtube', { nom: string; logo: ComponentType<LucideProps> }> = {
  instagram: { nom: 'Instagram', logo: Instagram },
  tiktok: { nom: 'TikTok', logo: TikTok },
  youtube: { nom: 'YouTube', logo: YouTube },
}

type Cle = 'date' | 'vues' | 'likes' | 'commentaires' | 'partages' | 'enregistrements' | 'engagement'
const COLONNES: { cle: Cle; nom: string; court: string }[] = [
  { cle: 'vues', nom: 'Vues', court: 'Vues' },
  { cle: 'likes', nom: 'J’aime', court: 'J’aime' },
  { cle: 'commentaires', nom: 'Commentaires', court: 'Comm.' },
  { cle: 'partages', nom: 'Partages', court: 'Partages' },
  { cle: 'enregistrements', nom: 'Enregistrements', court: 'Enreg.' },
  { cle: 'engagement', nom: 'Engagement', court: 'Engag.' },
]

const DATE = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })
const DATE_ANNEE = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Paris' })
const quand = (iso: string) => {
  const d = new Date(iso)
  return d.getFullYear() === new Date().getFullYear() ? DATE.format(d) : DATE_ANNEE.format(d)
}
const somme = (l: VideoStat[], k: 'vues' | 'likes' | 'commentaires' | 'partages' | 'enregistrements') =>
  l.some((v) => v[k] !== null) ? l.reduce((a, v) => a + (v[k] ?? 0), 0) : null
const interactions = (v: Pick<VideoStat, 'likes' | 'commentaires' | 'partages' | 'enregistrements'>) =>
  [v.likes, v.commentaires, v.partages, v.enregistrements].some((x) => x !== null) ? (v.likes ?? 0) + (v.commentaires ?? 0) + (v.partages ?? 0) + (v.enregistrements ?? 0) : null
export const engagement = (vues: number | null, inter: number | null) => (vues && inter !== null ? inter / vues : null)
export const pourcentage = (x: number | null) => (x === null ? 'n/d' : `${(x * 100).toFixed(x < 0.1 ? 1 : 0).replace('.', ',')} %`)
export function mediane(l: number[]) {
  if (!l.length) return null
  const t = [...l].sort((a, b) => a - b)
  const m = Math.floor(t.length / 2)
  return t.length % 2 ? t[m] : Math.round((t[m - 1] + t[m]) / 2)
}
const val = (v: VideoStat, cle: Cle) => (cle === 'date' ? Date.parse(v.date) : cle === 'engagement' ? engagement(v.vues, interactions(v)) : v[cle])
const nd = (x: number | null | undefined) => (x === null || x === undefined ? <span className="nd">n/d</span> : nombre(x))
const duree = (s: number | null | undefined) => (s ? (s >= 60 ? `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.round(s)} s`) : null)

// Le résumé de la sélection, sur une ligne : ce que donnent les vidéos filtrées.
export function ResumeVideos({ videos, abonnes }: { videos: VideoStat[]; abonnes?: { valeur: number | null; gagnes: number | null; depuis: string | null } }) {
  const vues = somme(videos, 'vues')
  const inter = videos.map(interactions).some((x) => x !== null) ? videos.reduce((a, v) => a + (interactions(v) ?? 0), 0) : null
  const med = mediane(videos.map((v) => v.vues).filter((x): x is number => x !== null))
  const elements: { nom: string; valeur: string; aide?: string; ton?: string }[] = []
  if (abonnes) elements.push({ nom: 'Abonnés', valeur: abonnes.valeur === null ? 'n/d' : nombre(abonnes.valeur), aide: abonnes.gagnes !== null && abonnes.depuis ? `${abonnes.gagnes >= 0 ? '+' : ''}${nombre(abonnes.gagnes)} depuis le ${abonnes.depuis}` : undefined, ton: abonnes.gagnes && abonnes.gagnes > 0 ? 'vert' : undefined })
  elements.push(
    { nom: 'Vidéos', valeur: nombre(videos.length) },
    { nom: 'Vues', valeur: vues === null ? 'n/d' : nombre(vues), aide: videos.length && vues !== null ? `${compact(Math.round(vues / videos.length))} en moyenne` : undefined },
    { nom: 'Vues médianes', valeur: med === null ? 'n/d' : nombre(med), aide: 'une vidéo typique' },
    { nom: 'J’aime', valeur: ndTexte(somme(videos, 'likes')) },
    { nom: 'Commentaires', valeur: ndTexte(somme(videos, 'commentaires')) },
    { nom: 'Partages', valeur: ndTexte(somme(videos, 'partages')) },
    { nom: 'Enregistrements', valeur: ndTexte(somme(videos, 'enregistrements')) },
    { nom: 'Engagement', valeur: pourcentage(engagement(vues, inter)), aide: 'interactions / vues' },
  )
  return (
    <dl className="resume-videos">
      {elements.map((e) => (
        <div key={e.nom}>
          <dt>{e.nom}</dt>
          <dd>{e.valeur}</dd>
          {e.aide ? <small className={e.ton}>{e.aide}</small> : null}
        </div>
      ))}
    </dl>
  )
}
const ndTexte = (x: number | null) => (x === null ? 'n/d' : nombre(x))

// La barre de filtres d'un tableau de vidéos : période, format (YouTube), recherche dans la légende.
export function FiltresVideos({ periode, setPeriode, format, setFormat, avecFormat, recherche, setRecherche, children }: {
  periode: PeriodeStats; setPeriode: (p: PeriodeStats) => void
  format: 'tous' | 'short' | 'long'; setFormat: (f: 'tous' | 'short' | 'long') => void; avecFormat: boolean
  recherche: string; setRecherche: (r: string) => void
  children?: ReactNode
}) {
  return (
    <div className="filtres-videos">
      <div className="bascule petite" role="group" aria-label="Période">
        {PERIODES_STATS.map((p) => <button key={p.id} type="button" aria-pressed={periode === p.id} onClick={() => setPeriode(p.id)}>{p.nom}</button>)}
      </div>
      {children}
      {avecFormat ? (
        <div className="bascule petite" role="group" aria-label="Format">
          {([['tous', 'Tout'], ['short', 'Shorts'], ['long', 'Longues']] as const).map(([id, nom]) => <button key={id} type="button" aria-pressed={format === id} onClick={() => setFormat(id)}>{nom}</button>)}
        </div>
      ) : null}
      <label className="recherche recherche-videos">
        <Search size={15} />
        <input type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Chercher une vidéo" aria-label="Chercher une vidéo" />
      </label>
    </div>
  )
}

export function filtrer(videos: VideoStat[], periode: PeriodeStats, format: 'tous' | 'short' | 'long', recherche: string) {
  const depuis = depuisPeriode(periode)
  const r = recherche.trim().toLowerCase()
  return videos.filter((v) => Date.parse(v.date) >= depuis && (format === 'tous' || v.format === format) && (!r || v.legende.toLowerCase().includes(r)))
}

// Une ligne par vidéo, triable par colonne, avec le total en bas. Une vidéo à deux fois la médiane de la sélection
// est marquée (×2, ×5…) : ce sont celles qui ont percé.
// 20 vidéos par page, numéros de page en bas : la page ne dessine pas toutes les vidéos d'un coup.
export const PAR_PAGE_STATS = 20
function numerosPages(page: number, total: number): (number | null)[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const garde = new Set([1, total, page - 1, page, page + 1].filter((p) => p >= 1 && p <= total))
  const liste = [...garde].sort((a, b) => a - b)
  const sortie: (number | null)[] = []
  for (const p of liste) {
    if (sortie.length && p - (sortie[sortie.length - 1] as number) > 1) sortie.push(null)
    sortie.push(p)
  }
  return sortie
}

export default function TableauStats({ videos, avecCompte = false }: { videos: VideoStat[]; avecCompte?: boolean }) {
  const [tri, setTri] = useState<{ cle: Cle; sens: 1 | -1 }>({ cle: 'date', sens: -1 })
  const colonnes = COLONNES.filter((c) => c.cle === 'vues' || c.cle === 'engagement' || videos.some((v) => v[c.cle as 'likes'] !== null))
  const avecFormat = videos.some((v) => v.format)
  const med = mediane(videos.map((v) => v.vues).filter((x): x is number => x !== null))
  const lignes = useMemo(() => [...videos].sort((a, b) => {
    const x = val(a, tri.cle)
    const y = val(b, tri.cle)
    if (x === null && y === null) return 0
    if (x === null) return 1
    if (y === null) return -1
    return (x - y) * tri.sens
  }), [videos, tri])
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(lignes.length / PAR_PAGE_STATS))
  // Une autre sélection (période, format, recherche, tri) repart de la première page.
  const selection = `${videos.length}-${videos[0]?.id ?? ""}-${videos[videos.length - 1]?.id ?? ""}`
  useEffect(() => setPage(1), [selection, tri])
  const pageVue = Math.min(page, pages)
  const visibles = lignes.slice((pageVue - 1) * PAR_PAGE_STATS, pageVue * PAR_PAGE_STATS)
  const trier = (cle: Cle) => setTri((t) => ({ cle, sens: t.cle === cle ? (t.sens === 1 ? -1 : 1) : -1 }))
  const entete = (cle: Cle, nom: string, nb = true) => (
    <th key={cle} className={nb ? 'nb' : undefined} aria-sort={tri.cle === cle ? (tri.sens === 1 ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => trier(cle)}>
        {nom}
        {tri.cle === cle ? (tri.sens === 1 ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : null}
      </button>
    </th>
  )
  const total = (k: Cle) => {
    if (k === 'engagement') {
      const inter = videos.map(interactions).some((x) => x !== null) ? videos.reduce((a, v) => a + (interactions(v) ?? 0), 0) : null
      return pourcentage(engagement(somme(videos, 'vues'), inter))
    }
    if (k === 'date') return null
    return nd(somme(videos, k))
  }

  if (!videos.length) return <p className="aide vide-videos">Aucune vidéo sur cette sélection.</p>
  return (
    <>
    <div className="tableau-videos-zone">
      <table className="tableau-stats-videos">
        <thead>
          <tr>
            <th className="col-video">Vidéo</th>
            {avecCompte ? <th>Compte</th> : null}
            {entete('date', 'Publiée', false)}
            {avecFormat ? <th>Format</th> : null}
            {colonnes.map((c) => entete(c.cle, c.court))}
          </tr>
        </thead>
        <tbody>
          {visibles.map((v) => {
            const ratio = med && v.vues !== null && videos.length >= 3 ? v.vues / med : null
            const L = v.plateforme ? LOGOS[v.plateforme].logo : null
            return (
              <tr key={`${v.plateforme ?? ''}-${v.id}`}>
                <td className="col-video">
                  <div className="video-cellule">
                    {v.miniature ? <img src={v.miniature} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} className={v.format === 'long' ? 'large' : undefined} /> : <span className="miniature-vide" />}
                    <span className="video-texte">
                      {v.url ? <a href={v.url} target="_blank" rel="noreferrer noopener">{v.legende || 'Sans légende'}</a> : <span>{v.legende || 'Sans légende'}</span>}
                      {ratio !== null && ratio >= 2 ? <b className="perce" title={`${ratio.toFixed(1).replace('.', ',')} fois les vues médianes de la sélection`}>×{ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1).replace('.', ',')}</b> : null}
                    </span>
                  </div>
                </td>
                {avecCompte ? (
                  <td className="col-compte">{L ? <L size={15} /> : null}<span>{v.nomMarque}</span></td>
                ) : null}
                <td className="col-date">{quand(v.date)}</td>
                {avecFormat ? <td className="col-format">{v.format === 'short' ? 'Short' : v.format === 'long' ? 'Longue' : ''}{duree(v.duree) ? <small>{duree(v.duree)}</small> : null}</td> : null}
                {colonnes.map((c) => (
                  <td key={c.cle} className={`nb${c.cle === 'vues' ? ' vues' : ''}`}>
                    {c.cle === 'engagement' ? pourcentage(engagement(v.vues, interactions(v))) : nd(v[c.cle as 'vues'])}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr>
            <td className="col-video">Total, {nombre(videos.length)} vidéo{videos.length > 1 ? 's' : ''}</td>
            {avecCompte ? <td /> : null}
            <td />
            {avecFormat ? <td /> : null}
            {colonnes.map((c) => <td key={c.cle} className="nb">{total(c.cle)}</td>)}
          </tr>
        </tfoot>
      </table>
    </div>
      {pages > 1 ? (
        <nav className="pages-videos" aria-label="Pages des vidéos">
          <button type="button" className="page-fleche" onClick={() => setPage(pageVue - 1)} disabled={pageVue === 1} aria-label="Page précédente">‹</button>
          {numerosPages(pageVue, pages).map((p, i) => (p === null
            ? <span key={`trou-${i}`} className="page-trou">…</span>
            : <button key={p} type="button" aria-current={p === pageVue ? 'page' : undefined} onClick={() => setPage(p)}>{p}</button>))}
          <button type="button" className="page-fleche" onClick={() => setPage(pageVue + 1)} disabled={pageVue === pages} aria-label="Page suivante">›</button>
          <span className="page-infos">{nombre((pageVue - 1) * PAR_PAGE_STATS + 1)} à {nombre(Math.min(pageVue * PAR_PAGE_STATS, lignes.length))} sur {nombre(lignes.length)}</span>
        </nav>
      ) : null}
    </>
  )
}
