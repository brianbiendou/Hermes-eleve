import { useMemo, useState } from 'react'
import { useDonnees } from '../../api'
import { Titre, Vide, ilYa, nombre } from '../../components/commun'
import { useProfils } from '../../profils'
import { abonnesGagnes } from '../reseaux/MesStats'
import TableauStats, { FiltresVideos, LOGOS, ResumeVideos, depuisPeriode, engagement, filtrer, mediane, pourcentage, type PeriodeStats, type VideoStat } from '../reseaux/TableauStats'
import '../reseaux.css'

type Plateforme = 'instagram' | 'tiktok' | 'youtube'
interface Compte {
  marque: string
  nom: string
  plateforme: Plateforme
  handle: string | null
  majLe: string | null
  abonnes: number | null
  historique: { date: string; abonnes: number | null; vues: number | null }[]
  videos: VideoStat[]
}

const somme = (l: VideoStat[], k: 'vues' | 'likes' | 'commentaires' | 'partages' | 'enregistrements') => l.reduce((a, v) => a + (v[k] ?? 0), 0)
const inter = (l: VideoStat[]) => l.reduce((a, v) => a + (v.likes ?? 0) + (v.commentaires ?? 0) + (v.partages ?? 0) + (v.enregistrements ?? 0), 0)

// Stats > Réseaux : la vue d'ensemble de tous tes comptes (Instagram, TikTok, YouTube, pour chacune de tes marques),
// un compte par ligne, puis toutes leurs vidéos dans un seul tableau filtrable.
export default function Reseaux() {
  const profils = useProfils()
  const { donnees, erreur } = useDonnees<{ comptes: Compte[] }>('/api/stats/reseaux', 120_000)
  const [periode, setPeriode] = useState<PeriodeStats>('30')
  const [format, setFormat] = useState<'tous' | 'short' | 'long'>('tous')
  const [recherche, setRecherche] = useState('')
  const [profil, setProfil] = useState('tous')
  const [reseau, setReseau] = useState<'tous' | Plateforme>('tous')
  const comptes = (donnees?.comptes ?? []).filter((c) => (profil === 'tous' || c.marque === profil) && (reseau === 'tous' || c.plateforme === reseau))
  const toutes = useMemo(() => comptes.flatMap((c) => c.videos.map((v) => ({ ...v, marque: c.marque, nomMarque: c.nom, plateforme: c.plateforme }))), [comptes])
  const videos = filtrer(toutes, periode, format, recherche)
  const depuis = depuisPeriode(periode)
  const majLe = (donnees?.comptes ?? []).map((c) => c.majLe).filter((x): x is string => Boolean(x)).sort().pop()
  const abonnes = comptes.some((c) => c.abonnes !== null) ? comptes.reduce((a, c) => a + (c.abonnes ?? 0), 0) : null
  const gagnesParCompte = comptes.map((c) => abonnesGagnes(c.historique, depuis))
  const gagnes = gagnesParCompte.some((g) => g.gagnes !== null) ? gagnesParCompte.reduce((a, g) => a + (g.gagnes ?? 0), 0) : null

  return (
    <>
      <Titre
        titre="Réseaux"
        sousTitre={<>Tous tes comptes, vidéo par vidéo{majLe ? ` · mis à jour ${ilYa(majLe)}` : ''}. Clique sur un compte pour ouvrir sa page.</>}
      />
      {erreur ? <Vide titre={erreur} /> : null}
      {donnees ? (
        <>
          <FiltresVideos periode={periode} setPeriode={setPeriode} format={format} setFormat={setFormat} avecFormat={reseau === 'youtube'} recherche={recherche} setRecherche={setRecherche}>
            {profils.length > 1 ? (
              <select value={profil} onChange={(e) => setProfil(e.target.value)} aria-label="Marque">
                <option value="tous">Toutes les marques</option>
                {profils.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
              </select>
            ) : null}
            <select value={reseau} onChange={(e) => { setReseau(e.target.value as 'tous' | Plateforme); if (e.target.value !== 'youtube') setFormat('tous') }} aria-label="Réseau">
              <option value="tous">Tous les réseaux</option>
              {(Object.keys(LOGOS) as Plateforme[]).map((p) => <option key={p} value={p}>{LOGOS[p].nom}</option>)}
            </select>
          </FiltresVideos>
          <ResumeVideos videos={videos} abonnes={{ valeur: abonnes, gagnes, depuis: gagnes !== null ? 'début de la période' : null }} />

          <section className="bloc-stats">
            <h3>Par compte</h3>
            <div className="tableau-videos-zone">
              <table className="tableau-stats-videos tableau-comptes">
                <thead>
                  <tr>
                    <th className="col-video">Compte</th>
                    <th className="nb">Abonnés</th>
                    <th className="nb">Vidéos</th>
                    <th className="nb">Vues</th>
                    <th className="nb">Vues médianes</th>
                    <th className="nb">J’aime</th>
                    <th className="nb">Comm.</th>
                    <th className="nb">Engag.</th>
                    <th>Relevé</th>
                  </tr>
                </thead>
                <tbody>
                  {comptes.map((c, i) => {
                    const l = filtrer(c.videos, periode, format, recherche)
                    const L = LOGOS[c.plateforme].logo
                    const g = gagnesParCompte[i]
                    const ouvrir = () => { location.hash = `#/reseaux/${c.marque}/${c.plateforme}/stats` }
                    return (
                      <tr key={`${c.marque}-${c.plateforme}`} onClick={ouvrir} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') ouvrir() }}>
                        <td className="col-video">
                          <span className="compte-stats"><L size={16} />{c.nom}<small>{c.handle ? `@${c.handle.replace(/^@/, '')}` : 'pas de pseudo'}</small></span>
                        </td>
                        <td className="nb">{c.abonnes === null ? <span className="nd">n/d</span> : nombre(c.abonnes)}{g.gagnes ? <small className={g.gagnes > 0 ? 'gain' : 'perte'}> {g.gagnes > 0 ? '+' : ''}{nombre(g.gagnes)}</small> : null}</td>
                        <td className="nb">{nombre(l.length)}</td>
                        <td className="nb vues">{nombre(somme(l, 'vues'))}</td>
                        <td className="nb">{nombre(mediane(l.map((v) => v.vues).filter((x): x is number => x !== null)) ?? 0)}</td>
                        <td className="nb">{nombre(somme(l, 'likes'))}</td>
                        <td className="nb">{nombre(somme(l, 'commentaires'))}</td>
                        <td className="nb">{pourcentage(engagement(somme(l, 'vues'), inter(l)))}</td>
                        <td className="col-date">{c.majLe ? ilYa(c.majLe) : 'jamais'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bloc-stats">
            <h3>Toutes les vidéos</h3>
            <TableauStats videos={videos} avecCompte />
          </section>
        </>
      ) : null}
    </>
  )
}
