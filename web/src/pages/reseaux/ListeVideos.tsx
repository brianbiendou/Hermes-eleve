import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Send } from 'lucide-react'
import CarteReel, { PasPourMoi, SuiteReel, useADecider, type ActionsReel } from './CarteReel'
import { court, decimale, engagementDe, pourcent, vuesParJourDe, type PublicationVeille } from './types'

export type Vue = 'visuel' | 'tableau'
const PAR_PAGE = 12
const dateCourte = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

type Colonne = { id: string; nom: string; valeur?: (p: PublicationVeille, t: number) => number | string | null; nombre?: boolean }
const COLONNES: Colonne[] = [
  { id: 'miniature', nom: '' },
  { id: 'compte', nom: 'Compte', valeur: (p) => p.compte.toLowerCase() },
  { id: 'legende', nom: 'Légende', valeur: (p) => p.legende.toLowerCase() },
  { id: 'vues', nom: 'Vues', valeur: (p) => p.vues, nombre: true },
  { id: 'ratio', nom: '× médiane', valeur: (p) => p.ratio, nombre: true },
  { id: 'parJour', nom: 'Vues/jour', valeur: (p, t) => vuesParJourDe(p, t), nombre: true },
  { id: 'likes', nom: 'Likes', valeur: (p) => p.likes, nombre: true },
  { id: 'commentaires', nom: 'Comm.', valeur: (p) => p.commentaires, nombre: true },
  { id: 'partages', nom: 'Partages', valeur: (p) => p.partages, nombre: true },
  { id: 'enregistrements', nom: 'Enreg.', valeur: (p) => p.enregistrements ?? null, nombre: true },
  { id: 'engagement', nom: 'Engag.', valeur: (p) => engagementDe(p), nombre: true },
  { id: 'date', nom: 'Date', valeur: (p) => Date.parse(p.date), nombre: true },
  { id: 'actions', nom: '' },
]

const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? court(v) : '')

function Tableau({ videos, limite, maintenant, onCopier, onMasquer, onRefaire, enCours }: { videos: PublicationVeille[]; limite: number; maintenant: number } & ActionsReel) {
  const [tri, setTri] = useState<{ id: string; sens: 1 | -1 } | null>(null)
  const lignes = useMemo(() => {
    const col = tri && COLONNES.find((c) => c.id === tri.id)
    if (!tri || !col?.valeur) return videos.slice(0, limite)
    const lire = col.valeur
    return [...videos].sort((a, b) => {
      const x = lire(a, maintenant)
      const y = lire(b, maintenant)
      // Les valeurs inconnues vont toujours en bas.
      if (x === null) return y === null ? 0 : 1
      if (y === null) return -1
      return (x < y ? -1 : x > y ? 1 : 0) * tri.sens
    }).slice(0, limite)
  }, [videos, tri, maintenant, limite])
  const trier = (c: Colonne) => {
    if (!c.valeur) return
    setTri(tri?.id === c.id ? { id: c.id, sens: tri.sens === -1 ? 1 : -1 } : { id: c.id, sens: c.nombre ? -1 : 1 })
  }
  return (
    <div className="tableau-videos-zone">
      <table className="tableau-videos">
        <thead>
          <tr>
            {COLONNES.map((c) => (
              <th key={c.id} className={c.nombre ? 'nb' : undefined} aria-sort={tri?.id === c.id ? (tri.sens === 1 ? 'ascending' : 'descending') : undefined}>
                {c.valeur ? (
                  <button type="button" onClick={() => trier(c)}>
                    {c.nom}
                    {tri?.id === c.id ? (tri.sens === 1 ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : null}
                  </button>
                ) : c.nom}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map((p) => {
            const e = engagementDe(p)
            return (
              <tr key={p.id} className={p.masque ? 'masque' : undefined}>
                <td>
                  {p.miniature ? <img className="tableau-miniature" src={p.miniature} alt="" loading="lazy" /> : <span className="tableau-miniature" />}
                </td>
                <td className="tableau-compte">
                  @{p.compte}
                  {p.inspiration ? <Send size={12} className="marque-envoyee" aria-label="Vidéo que tu as envoyée" /> : null}
                  {p.intemporel === false ? <span className="jeton-orange jeton-date" title={p.raisonDatee ?? 'Parle d’une actualité'}>Daté</span> : null}
                </td>
                <td className="tableau-legende">
                  {p.url ? <a href={p.url} target="_blank" rel="noreferrer noopener" title={p.legende}>{p.legende || 'Sans légende'}</a> : <span title={p.legende}>{p.legende || 'Sans légende'}</span>}
                </td>
                <td className="nb"><b>{court(p.vues)}</b></td>
                <td className="nb ratio">{p.ratio !== null ? `${decimale(p.ratio)}×` : ''}</td>
                <td className="nb">{n(vuesParJourDe(p, maintenant))}</td>
                <td className="nb">{n(p.likes)}</td>
                <td className="nb">{n(p.commentaires)}</td>
                <td className="nb">{n(p.partages)}</td>
                <td className="nb">{n(p.enregistrements)}</td>
                <td className="nb">{e !== null ? pourcent(e) : ''}</td>
                <td className="nb">{dateCourte.format(new Date(p.date))}</td>
                <td>
                  <span className="tableau-actions">
                    <SuiteReel p={p} onRefaire={onRefaire} enCours={enCours?.has(p.id)} />
                    <button type="button" className="outil" onClick={() => onCopier(p)} disabled={!p.url} title="Copier le lien" aria-label="Copier le lien"><Copy size={15} /></button>
                    <PasPourMoiLigne p={p} onMasquer={onMasquer} enCours={enCours?.has(p.id)} />
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// « Pas pour moi » dans le tableau : seulement sur une vidéo encore à décider, ou « Remettre » si elle est de côté.
function PasPourMoiLigne({ p, onMasquer, enCours }: { p: PublicationVeille; onMasquer: ActionsReel['onMasquer']; enCours?: boolean }) {
  const aDecider = useADecider(p, enCours)
  return aDecider || p.masque ? <PasPourMoi p={p} onMasquer={onMasquer} compact /> : null
}

// La même liste de vidéos en cartes ou en tableau, avec « Plus de vidéos (N) ».
export default function ListeVideos({ videos, vue, maintenant, nomDes, parPage = PAR_PAGE, plus, ...actions }: {
  videos: PublicationVeille[]; vue: Vue; maintenant: number; nomDes: string; parPage?: number; plus?: string
} & ActionsReel) {
  const [affiches, setAffiches] = useState(parPage)
  return (
    <>
      {vue === 'tableau' ? (
        <Tableau videos={videos} limite={affiches} maintenant={maintenant} {...actions} />
      ) : (
        <div className="grille-reels">
          {videos.slice(0, affiches).map((p) => <CarteReel key={p.id} p={p} maintenant={maintenant} {...actions} />)}
        </div>
      )}
      {videos.length > affiches ? (
        <button type="button" className="bouton plus-reels" onClick={() => setAffiches(affiches + parPage)}>{plus ?? `Plus de ${nomDes}`} ({videos.length - affiches})</button>
      ) : null}
    </>
  )
}
