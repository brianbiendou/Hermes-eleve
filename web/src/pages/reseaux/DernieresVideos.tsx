import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Clock, LayoutGrid, Table, TrendingDown, Users, Video } from 'lucide-react'
import { api, useDonnees } from '../../api'
import { Vide, compact, ilYa, nombre } from '../../components/commun'
import { listerTravaux, type Travail, type TravailCourt } from '../../travaux'
import FenetreRefaire from './FenetreRefaire'
import ListeVideos, { type Vue } from './ListeVideos'
import { NOM_PUBLICATION, PROFIL, type CompteSurveille, type PlateformeVeille, type PublicationVeille, type Veille } from './types'
import './dernieres.css'

// Réponse de /api/reseaux/<réseau>/dernieres?marque=<profil> (server/dernieres.mjs).
interface CompteDernieres extends CompteSurveille {
  releveLe: string | null
  videos: number
  derniereVideo: string | null
}
type PublicationDerniere = PublicationVeille & { format?: 'short' | 'long' | null }
interface Dernieres extends Pick<Veille, 'plateforme' | 'dernierScan' | 'maintenant' | 'seuils' | 'marques'> {
  marque: string
  comptes: CompteDernieres[]
  publications: PublicationDerniere[]
}

// Même bascule Visuel | Tableau que les Inspirations : le choix vaut pour les deux onglets.
const CLE_VUE = 'hermes.reseaux.vue'
function lireVue(): Vue {
  try {
    return localStorage.getItem(CLE_VUE) === 'tableau' ? 'tableau' : 'visuel'
  } catch {
    return 'visuel'
  }
}
const NOMS_RESEAUX: Record<PlateformeVeille, string> = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' }
const PERIODES = [
  { jours: 1, nom: '24 h' },
  { jours: 7, nom: '7 j' },
  { jours: 30, nom: '30 j' },
  { jours: 0, nom: 'Tout' },
] as const
const JOUR = 86_400_000
const dateReleve = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const dateReleveAnnee = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', year: 'numeric' })
const quand = (iso: string, maintenant: number) => (new Date(iso).getFullYear() === new Date(maintenant).getFullYear() ? dateReleve : dateReleveAnnee).format(new Date(iso))
const heureParis = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', hourCycle: 'h23' })

// La veille tourne à 8 h et 17 h, heure de Paris (tâche « veille »).
function prochainReleve(maintenant: number) {
  const h = Number(heureParis.formatToParts(maintenant).find((x) => x.type === 'hour')?.value ?? 0)
  if (h < 8) return 'aujourd’hui à 8 h'
  if (h < 17) return 'aujourd’hui à 17 h'
  return 'demain à 8 h'
}

function KpiIcone({ icone: I, libelle, valeur, aide }: { icone: typeof Users; libelle: string; valeur: string; aide: string }) {
  return (
    <div className="kpi">
      <span className="kpi-libelle"><I size={15} />{libelle}</span>
      <b className="kpi-valeur">{valeur}</b>
      <span className="kpi-aide">{aide}</span>
    </div>
  )
}

// Tout ce que publient les comptes suivis pour cette marque, flops compris, de la plus récente à la plus ancienne.
export default function DernieresVideos({ plateforme, marque, notifier, surChangement, version = 0, base }: {
  plateforme: PlateformeVeille
  // L'adresse de la page (/reseaux/<marque>/<réseau>) : le lien vers les Inspirations reste sur la même entrée.
  base?: string
  marque: string
  notifier: (m: string) => void
  // La page a changé une vidéo (masquée, remake fini) : les Inspirations relisent la veille.
  surChangement?: () => void
  // Monte quand la page a fini un relevé : la liste est relue.
  version?: number
}) {
  const { donnees, setDonnees, erreur, charger } = useDonnees<Dernieres>(`/api/reseaux/${plateforme}/dernieres?marque=${encodeURIComponent(marque)}`)
  useEffect(() => {
    if (version) charger()
  }, [version]) // eslint-disable-line react-hooks/exhaustive-deps
  const nom = NOM_PUBLICATION[plateforme]
  const [compte, setCompte] = useState('tous')
  const [jours, setJours] = useState<(typeof PERIODES)[number]['jours']>(0)
  const [format, setFormat] = useState<'tous' | 'short' | 'long'>('tous')
  const [voirMasquees, setVoirMasquees] = useState(false)
  const [vue, setVueEtat] = useState<Vue>(lireVue)
  const setVue = (v: Vue) => {
    setVueEtat(v)
    try {
      localStorage.setItem(CLE_VUE, v)
    } catch {
      // Sans stockage, la bascule vaut pour la visite.
    }
  }

  // Refaire : la même fenêtre et les mêmes travaux que les Inspirations (« En cours… » sur la carte qui tourne).
  const [fenetre, setFenetre] = useState<PublicationVeille | null>(null)
  const [remakes, setRemakes] = useState<TravailCourt[]>([])
  const enCoursAvant = useRef<Set<string>>(new Set())
  const relire = useCallback(() => {
    charger()
    surChangement?.()
  }, [charger, surChangement])
  const chargerRemakes = useCallback(async () => {
    try {
      const liste = await listerTravaux('remake')
      const tournent = new Set(liste.filter((t) => t.statut === 'en-cours').map((t) => String(t.contexte?.video ?? '')))
      if ([...enCoursAvant.current].some((v) => !tournent.has(v))) relire()
      enCoursAvant.current = tournent
      setRemakes(liste)
    } catch {
      // Sans la liste, les cartes gardent « Refaire » : un clic retrouve quand même le travail.
    }
  }, [relire])
  const enCours = useMemo(() => new Set(remakes.filter((t) => t.statut === 'en-cours').map((t) => String(t.contexte?.video ?? ''))), [remakes])
  const tourne = enCours.size > 0
  useEffect(() => {
    chargerRemakes()
    if (!tourne) return
    const t = setInterval(chargerRemakes, 4000)
    return () => clearInterval(t)
  }, [tourne, chargerRemakes])
  const surStatut = useCallback((t: Travail) => {
    chargerRemakes()
    if (t.statut === 'fini') relire()
  }, [chargerRemakes, relire])

  const maintenant = donnees ? Date.parse(donnees.maintenant) : Date.now()
  const pubs = useMemo(() => donnees?.publications ?? [], [donnees])
  const choisi = donnees?.comptes.find((c) => c.handle === compte) ?? null
  const duCompte = useMemo(() => pubs.filter((p) => compte === 'tous' || p.compte === compte), [pubs, compte])
  const duFormat = useMemo(() => duCompte.filter((p) => format === 'tous' || p.format === format), [duCompte, format])
  const dansPeriode = (p: PublicationDerniere, j: number) => !j || maintenant - Date.parse(p.date) <= j * JOUR
  const periode = duFormat.filter((p) => dansPeriode(p, jours))
  // Déjà triées par le serveur : la plus récente d'abord.
  const visibles = periode.filter((p) => p.masque === voirMasquees)

  if (!donnees) return erreur ? <Vide titre={erreur} /> : null

  async function copier(p: PublicationVeille) {
    if (!p.url) return
    try {
      await navigator.clipboard.writeText(p.url)
      notifier('Lien copié. Colle-le à Claude avec /remake pour en faire ta version.')
    } catch {
      notifier(p.url)
    }
  }
  function refaire(p: PublicationVeille) {
    if (p.url) setFenetre(p)
  }
  async function masquer(p: PublicationVeille) {
    try {
      await api(`/api/reseaux/${plateforme}/publications/${encodeURIComponent(p.id)}`, 'PATCH', { masque: !p.masque })
      if (donnees) setDonnees({ ...donnees, publications: donnees.publications.map((x) => (x.id === p.id ? { ...x, masque: !p.masque } : x)) })
      notifier(p.masque ? 'Remise dans tes propositions.' : 'Mise de côté : elle ne te sera plus proposée. « Mises de côté » la remet.')
      surChangement?.()
    } catch (e) {
      notifier((e as Error).message)
    }
  }

  // Un compte relevé par la veille (releveLe), ou dont on a déjà des vidéos d'un relevé plus ancien.
  const releves = donnees.comptes.filter((c) => c.releveLe || c.scanne).length
  const du24h = duCompte.filter((p) => dansPeriode(p, 1)).length
  const du7j = duCompte.filter((p) => dansPeriode(p, 7)).length
  const sous30j = duCompte.filter((p) => dansPeriode(p, 30) && p.ratio !== null && p.ratio < 1)
  const avecRatio30j = duCompte.filter((p) => dansPeriode(p, 30) && p.ratio !== null).length
  // Tous les comptes : le relevé le plus récent, du fichier ou d'un compte.
  const dernierReleve = [donnees.dernierScan, ...donnees.comptes.map((c) => c.releveLe)].filter((d): d is string => !!d).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null
  const releveDuChoix = choisi ? choisi.releveLe : dernierReleve

  return (
    <>
      <div className="tete-inspirations">
        <div>
          <h2>Dernières vidéos {NOMS_RESEAUX[plateforme]}</h2>
          <p className="aide">Tout ce que publient les comptes que tu suis pour cette marque, flops compris, de la plus récente à la plus ancienne. La pastille dit combien de fois la médiane de son compte la vidéo fait.</p>
        </div>
        <div className="bascule bascule-vue" role="group" aria-label="Affichage">
          <button type="button" aria-pressed={vue === 'visuel'} onClick={() => setVue('visuel')}><LayoutGrid size={16} />Visuel</button>
          <button type="button" aria-pressed={vue === 'tableau'} onClick={() => setVue('tableau')}><Table size={16} />Tableau</button>
        </div>
      </div>
      <div className="kpis">
        <KpiIcone icone={Users} libelle="Comptes suivis" valeur={`${releves}/${donnees.comptes.length}`} aide={`${nombre(pubs.length)} ${nom.des} ${plateforme === 'instagram' ? 'relevés' : 'relevées'}`} />
        <KpiIcone icone={Video} libelle="Publiées en 24 h" valeur={nombre(du24h)} aide={`${nombre(du7j)} sur 7 jours`} />
        <KpiIcone icone={TrendingDown} libelle="Sous la médiane" valeur={nombre(sous30j.length)} aide={avecRatio30j ? `sur ${nombre(avecRatio30j)} en 30 jours` : 'pas encore de médiane'} />
        <KpiIcone
          icone={Clock} libelle="Dernier relevé" valeur={releveDuChoix ? ilYa(releveDuChoix, maintenant).replace('il y a ', '') : 'jamais'}
          aide={`${releveDuChoix ? `${quand(releveDuChoix, maintenant)}, ` : ''}prochain ${prochainReleve(maintenant)}`}
        />
      </div>

      <section className="carte bloc-dernieres">
        <div className="filtres">
          <select className="champ choix-compte" value={compte} onChange={(e) => setCompte(e.target.value)} aria-label="Compte">
            <option value="tous">Tous les comptes ({donnees.comptes.length})</option>
            {donnees.comptes.map((c) => (
              <option key={c.handle} value={c.handle}>@{c.handle} ({c.videos ? `${c.videos} ${c.videos > 1 ? nom.des : nom.un}` : 'pas encore relevé'})</option>
            ))}
          </select>
          <div className="bascule" role="group" aria-label="Période">
            {PERIODES.map((x) => (
              <button key={x.jours} type="button" aria-pressed={jours === x.jours} onClick={() => setJours(x.jours)}>
                {x.nom} <small>{duFormat.filter((p) => dansPeriode(p, x.jours) && !p.masque).length}</small>
              </button>
            ))}
          </div>
          {plateforme === 'youtube' ? (
            <div className="bascule" role="group" aria-label="Format">
              <button type="button" aria-pressed={format === 'tous'} onClick={() => setFormat('tous')}>Tous</button>
              <button type="button" aria-pressed={format === 'short'} onClick={() => setFormat('short')}>Shorts <small>{duCompte.filter((p) => p.format === 'short').length}</small></button>
              <button type="button" aria-pressed={format === 'long'} onClick={() => setFormat('long')}>Vidéos <small>{duCompte.filter((p) => p.format === 'long').length}</small></button>
            </div>
          ) : null}
          <div className="bascule" role="group" aria-label="Mises de côté">
            <button type="button" aria-pressed={!voirMasquees} onClick={() => setVoirMasquees(false)}>Affichées <small>{periode.filter((p) => !p.masque).length}</small></button>
            <button type="button" aria-pressed={voirMasquees} onClick={() => setVoirMasquees(true)}>Mises de côté <small>{periode.filter((p) => p.masque).length}</small></button>
          </div>
        </div>
        {choisi ? (
          <p className="ligne-compte">
            <a href={PROFIL[plateforme](choisi.handle)} target="_blank" rel="noreferrer noopener">@{choisi.handle}</a>
            {choisi.nom ? <span>{choisi.nom}</span> : null}
            <span>{choisi.releveLe ? `relevé ${ilYa(choisi.releveLe, maintenant)}` : 'pas encore relevé'}</span>
            {choisi.mediane90j ? <span>médiane {compact(choisi.mediane90j)} vues sur 90 jours</span> : null}
            {choisi.derniereVideo ? <span>dernière {nom.un} {ilYa(choisi.derniereVideo, maintenant)}</span> : null}
            {choisi.note ? <span className="note-compte">{choisi.note}</span> : null}
          </p>
        ) : null}
        {visibles.length ? (
          <ListeVideos
            key={`dernieres-${vue}-${compte}-${jours}-${format}-${voirMasquees}`}
            videos={visibles} vue={vue} maintenant={maintenant} nomDes={nom.des} parPage={24}
            onCopier={copier} onMasquer={masquer} onRefaire={refaire} enCours={enCours}
          />
        ) : !donnees.comptes.length ? (
          <Vide titre={`Tu ne suis encore aucun compte ${NOMS_RESEAUX[plateforme]} pour cette marque`}>
            Ajoute-les dans l’onglet <a href={`#${base ?? `/reseaux/${marque}/${plateforme}`}/inspirations`}>Inspirations</a> : leurs {nom.des} arriveront ici au relevé suivant, {prochainReleve(maintenant)}.
          </Vide>
        ) : (
          <Vide titre={pubs.length ? 'Rien avec ces filtres' : 'La veille n’a encore rien relevé pour cette marque'}>
            {pubs.length ? 'Élargis la période ou choisis « Tous les comptes ».' : `Les ${nom.des} des comptes que tu suis arriveront ici après le prochain relevé, ${prochainReleve(maintenant)}.`}
          </Vide>
        )}
      </section>
      {fenetre ? <FenetreRefaire p={fenetre} profil={marque} fermer={() => { setFenetre(null); chargerRemakes() }} surStatut={surStatut} /> : null}
    </>
  )
}
