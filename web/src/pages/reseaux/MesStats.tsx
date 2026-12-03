import { useEffect, useState } from 'react'
import { useDonnees } from '../../api'
import { Kpi, Kpis, Vide, compact, ilYa, nombre } from '../../components/commun'
import Histogramme from './Histogramme'
import TableauStats, { FiltresVideos, ResumeVideos, depuisPeriode, filtrer, type PeriodeStats, type VideoStat } from './TableauStats'
import type { PlateformeVeille } from './types'

// Relevé public (outils/moteurs/stats_publiques.mjs) : ce que montrent les vidéos du compte ; null = pas connu.
interface StatsPub {
  source: 'public'
  majLe: string | null
  handle: string | null
  abonnes: number | null
  videos?: VideoStat[]
  historique?: { date: string; abonnes: number | null; vues: number | null }[]
}
interface Stats {
  source?: 'api'
  majLe: string | null
  handle: string | null
  abonnes: number
  gagnes30j: number
  perdus30j: number
  vues30j: number
  vues30jAvant: number
  atteints30j: number
  interactions30j: number
  likes30j: number
  commentaires30j: number
  enregistrements30j: number
  partages30j: number
  clicsLien30j: number
  parJour: { date: string; vues: number; nouveauxAbonnes: number }[]
}
interface Reponse { marques: { id: string; nom: string }[]; marque: string | null; stats: Stats | StatsPub | null }

const JOUR_COURT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

// Abonnés gagnés sur la période : l'écart entre le premier relevé de la période et le dernier (un relevé par jour).
export function abonnesGagnes(historique: StatsPub['historique'], depuis: number) {
  const points = (historique ?? []).filter((h) => h.abonnes !== null)
  if (points.length < 2) return { gagnes: null, depuis: null }
  const premier = points.find((h) => Date.parse(`${h.date}T23:59:59`) >= depuis) ?? points[0]
  const dernier = points[points.length - 1]
  if (premier === dernier) return { gagnes: null, depuis: null }
  return { gagnes: (dernier.abonnes ?? 0) - (premier.abonnes ?? 0), depuis: JOUR_COURT.format(new Date(`${premier.date}T12:00:00`)) }
}

function StatsPubliques({ s, formatDepart = 'tous' }: { s: StatsPub; formatDepart?: 'tous' | 'short' | 'long' }) {
  const [periode, setPeriode] = useState<PeriodeStats>('30')
  const [format, setFormat] = useState<'tous' | 'short' | 'long'>(formatDepart)
  const [recherche, setRecherche] = useState('')
  const toutes = s.videos ?? []
  const videos = filtrer(toutes, periode, format, recherche)
  const gagnes = abonnesGagnes(s.historique, depuisPeriode(periode))
  return (
    <>
      <FiltresVideos periode={periode} setPeriode={setPeriode} format={format} setFormat={setFormat} avecFormat={toutes.some((v) => v.format)} recherche={recherche} setRecherche={setRecherche} />
      <ResumeVideos videos={videos} abonnes={{ valeur: s.abonnes, ...gagnes }} />
      <TableauStats videos={videos} />
      <p className="aide">Chiffres publics de chaque vidéo, relevés à chaque veille (8 h et 17 h) et au bouton Actualiser. Une vidéo garde ses derniers chiffres connus quand elle sort de la liste du relevé. La portée et les clics arriveront quand le compte sera connecté à son API.</p>
    </>
  )
}

const NOMS: Record<PlateformeVeille, string> = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' }

function evolution(maintenant: number, avant: number) {
  if (!avant) return null
  const v = ((maintenant - avant) / avant) * 100
  return `${v >= 0 ? '+' : ''}${v.toFixed(0)} % sur les 30 jours d’avant`
}

// version : monte quand la page a fini un relevé, et les stats sont relues (un changement d'adresse, lui, est déjà relu
// par useDonnees).
export default function MesStats({ plateforme, marque, version = 0, format }: { plateforme: PlateformeVeille; marque: string; version?: number; format?: 'short' | 'long' }) {
  const { donnees, erreur, charger } = useDonnees<Reponse>(`/api/reseaux/${plateforme}/stats?marque=${encodeURIComponent(marque)}`, 120_000)
  useEffect(() => {
    if (version) charger()
  }, [version]) // eslint-disable-line react-hooks/exhaustive-deps
  const s = donnees?.stats
  return (
    <>
      <div className="titre-bloc">
        <div>
          <h2>Mes stats</h2>
          <p>{s?.handle ? `@${s.handle} · ` : ''}{s?.source === 'public' ? `${s.videos?.length ?? 0} vidéos connues` : '30 derniers jours'}{s?.majLe ? ` · mis à jour ${ilYa(s.majLe)}` : ''}</p>
        </div>
      </div>
      {erreur ? <Vide titre={erreur} /> : null}
      {donnees && !s ? (
        <Vide titre={`Pas encore de statistiques pour ${donnees.marques.find((m) => m.id === marque)?.nom ?? 'cette marque'} sur ${NOMS[plateforme]}`}>
          Elles arrivent au prochain relevé (bouton Actualiser en haut à droite) dès que le pseudo de ton compte est noté : demande à Claude dans le chat de l’écrire dans donnees/comptes.json.
        </Vide>
      ) : null}
      {s?.source === 'public' ? <StatsPubliques key={format ?? 'tous'} s={s} formatDepart={format} /> : null}
      {s && s.source !== 'public' ? (
        <>
          <Kpis>
            <Kpi libelle="Abonnés" valeur={nombre(s.abonnes)} aide={`+${nombre(s.gagnes30j)} gagnés · −${nombre(s.perdus30j)} perdus`} />
            <Kpi libelle="Vues" valeur={nombre(s.vues30j)} aide={evolution(s.vues30j, s.vues30jAvant) ?? 'sur 30 jours'} ton={s.vues30j >= s.vues30jAvant ? 'vert' : undefined} />
            <Kpi libelle="Comptes atteints" valeur={compact(s.atteints30j)} aide="personnes différentes" />
            <Kpi libelle="Interactions" valeur={compact(s.interactions30j)} aide={`${((s.interactions30j / Math.max(s.vues30j, 1)) * 100).toFixed(1).replace('.', ',')} % des vues`} />
          </Kpis>
          <div className="kpis kpis-cinq">
            <Kpi libelle="J’aime" valeur={compact(s.likes30j)} />
            <Kpi libelle="Commentaires" valeur={compact(s.commentaires30j)} />
            <Kpi libelle="Enregistrements" valeur={compact(s.enregistrements30j)} />
            <Kpi libelle="Partages" valeur={compact(s.partages30j)} />
            <Kpi libelle="Clics sur le lien" valeur={compact(s.clicsLien30j)} />
          </div>
          <div className="graphiques">
            <Histogramme titre="Comptes atteints par jour" sousTitre="30 derniers jours" unite="comptes atteints" points={s.parJour.map((j) => ({ date: j.date, valeur: j.vues }))} />
            <Histogramme titre="Nouveaux abonnés par jour" sousTitre="30 derniers jours" unite="nouveaux abonnés" points={s.parJour.map((j) => ({ date: j.date, valeur: j.nouveauxAbonnes }))} />
          </div>
        </>
      ) : null}
    </>
  )
}
