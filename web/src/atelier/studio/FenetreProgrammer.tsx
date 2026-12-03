// Fenêtre « Programmer » du Studio : les réseaux, le moment (Claude choisit ou tu choisis), puis l'avancement
// du travail `programmer` de Claude (légendes, hashtags, dossier de chaque réseau, envoi au Planning) et le résultat.
// Les heures proposées viennent du serveur (GET /api/planning/creneaux), avec les règles du skill /planifier.
import { CalendarCheck, CalendarDays, Clock, LoaderCircle, Sparkles, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api as apiHermes } from '../../api'
import Avancement from '../../components/Avancement'
import { instant } from '../../temps'
import { annulerTravail, lancerTravail, travailActif, useTravail } from '../../travaux'
import { LIBELLES_PLATEFORME, type Plateforme, type Projet, type Version } from '../api'
import { LogoPlateforme } from '../components/commun'
import { useEtat } from '../etat'
import Fenetre, { dateLongue, enumerer, heureLisible, jourParis } from './Fenetre'

export interface CompteCreneau { cle: string; plateforme: Plateforme; handle: string | null; connecte: boolean; via: 'buffer' | null; cap: number }
export interface Creneaux {
  jour: string
  marque: { id: string; nom: string } | null
  comptes: CompteCreneau[]
  reseaux: Plateforme[]
  heures: { heure: string; quand: string; plage: string; conseille: boolean }[]
  prochain: { jour: string; heure: string; quand: string } | null
}

const nom = (p: string) => LIBELLES_PLATEFORME[p as Plateforme] ?? p
const PLAGES: Record<string, string> = { soir: 'Soir', midi: 'Midi', matinee: 'Matinée', matin: 'Matin' }

// Une heure libre tapée à la main : refusée la nuit (22h30 à 7h30) et dans le passé.
function problemeHeure(quand: string | null) {
  if (!quand) return null
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(quand))
  const m = Number(p.find((x) => x.type === 'hour')?.value) * 60 + Number(p.find((x) => x.type === 'minute')?.value)
  if (m >= 22 * 60 + 30 || m < 7 * 60 + 30) return 'Pas entre 22h30 et 7h30 : une vidéo qui sort la nuit meurt avant le réveil de ton public.'
  if (Date.parse(quand) < Date.now() + 5 * 60e3) return 'Cette heure est déjà passée : choisis-en une plus tard.'
  return null
}

export default function FenetreProgrammer({ projet, version, onFermer }: { projet: Projet; version: Version; onFermer: () => void }) {
  const { toast } = useEtat()
  const slug = projet.slug
  const [coches, setCoches] = useState<Plateforme[] | null>(null)
  const [mode, setMode] = useState<'auto' | 'choix'>('auto')
  const [jour, setJour] = useState(() => jourParis())
  const [chip, setChip] = useState<string | null>(null)
  const [libre, setLibre] = useState('')
  const [donnees, setDonnees] = useState<Creneaux | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [envoi, setEnvoi] = useState(false)
  const [lance, setLance] = useState(false)
  const suivi = useTravail(`programmer-${slug}`)
  const travail = suivi.travail && (lance || travailActif(suivi.travail)) ? suivi.travail : null

  // Les heures libres du jour pour les réseaux cochés (et, au premier passage, les comptes du pôle).
  const reseauxParam = coches ? coches.join(',') : null
  useEffect(() => {
    let vivant = true
    const q = new URLSearchParams({ slug, jour })
    if (reseauxParam != null) q.set('reseaux', reseauxParam)
    apiHermes<Creneaux>(`/api/planning/creneaux?${q}`)
      .then((d) => {
        if (!vivant) return
        setDonnees(d)
        setErreur(null)
        setCoches((c) => c ?? d.reseaux)
      })
      .catch((e) => vivant && setErreur((e as Error).message))
    return () => {
      vivant = false
    }
  }, [slug, jour, reseauxParam])

  const basculer = (p: Plateforme) => {
    setChip(null)
    setCoches((c) => {
      const s = new Set(c ?? [])
      if (s.has(p)) s.delete(p)
      else s.add(p)
      return (donnees?.comptes ?? []).map((x) => x.plateforme).filter((x) => s.has(x))
    })
  }

  const quandLibre = libre && /^\d{2}:\d{2}$/.test(libre) ? instant(jour, Number(libre.slice(0, 2)), Number(libre.slice(3)), 'Europe/Paris') : null
  const quandChoisi = mode === 'auto' ? null : chip ?? quandLibre
  const probleme = mode === 'choix' && !chip ? problemeHeure(quandLibre) : null
  const pret = Boolean(coches?.length) && (mode === 'auto' || (quandChoisi && !probleme))

  const programmer = async () => {
    if (!pret || !coches) return
    setEnvoi(true)
    try {
      const t = await lancerTravail('programmer', { slug, reseaux: coches, quand: quandChoisi ?? 'auto' })
      setLance(true)
      suivi.setTravail(t)
      suivi.relire()
    } catch (e) {
      toast(`Programmation impossible : ${(e as Error).message}`)
    } finally {
      setEnvoi(false)
    }
  }

  // ---------- Après le lancement : l'avancement, puis le résultat ----------
  if (travail) {
    const r = travail.resultat as { quand?: string; reseaux?: string[]; message?: string } | null
    const fini = travail.statut === 'fini'
    return (
      <Fenetre
        titre={fini ? 'C’est programmé' : `Programmer la ${version.nom}`}
        sous={projet.titre}
        onFermer={onFermer}
        pied={
          <>
            <button type="button" className="bouton" onClick={onFermer}>Fermer</button>
            {fini && <a href="#/planning" className="bouton principal"><CalendarDays size={14} /> Voir le Planning</a>}
          </>
        }
      >
        {fini ? (
          <div className="fs-resultat" role="status">
            <CalendarCheck size={20} />
            <div>
              <p><b>{r?.quand ? `Programmé le ${dateLongue(r.quand)}` : 'Programmé'}{r?.reseaux?.length ? ` sur ${enumerer(r.reseaux.map(nom))}` : ''}.</b></p>
              {r?.message && <p className="second">{r.message}</p>}
            </div>
          </div>
        ) : (
          <p className="second">Claude prépare la légende, les hashtags et la vidéo de chaque réseau, puis l’envoie au Planning. Tu peux fermer cette fenêtre : il continue.</p>
        )}
        <Avancement
          travail={travail}
          onRelancer={programmer}
          onAnnuler={async () => suivi.setTravail(await annulerTravail(travail.id))}
        />
      </Fenetre>
    )
  }

  // ---------- Le choix ----------
  return (
    <Fenetre
      titre={`Programmer la ${version.nom}`}
      sous={projet.titre}
      onFermer={onFermer}
      classe="fp-fenetre"
      pied={
        <>
          <button type="button" className="bouton" onClick={onFermer}>Annuler</button>
          <button type="button" className="bouton principal" disabled={!pret || envoi} onClick={programmer}>
            {envoi ? <LoaderCircle size={14} className="st-tourne" /> : <CalendarCheck size={14} />} Programmer
          </button>
        </>
      }
    >
      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      <fieldset className="fs-bloc">
        <legend>Réseaux</legend>
        {!donnees ? (
          <p className="discret">Chargement des comptes…</p>
        ) : donnees.comptes.length === 0 ? (
          <p className="discret">Aucun compte TikTok, Instagram ou YouTube Shorts pour {donnees.marque?.nom ?? projet.pole} dans le Planning.</p>
        ) : (
          <div className="fp-reseaux">
            {donnees.comptes.map((c) => (
              <label key={c.cle} className="fp-reseau">
                <input type="checkbox" checked={coches?.includes(c.plateforme) ?? false} onChange={() => basculer(c.plateforme)} />
                <LogoPlateforme plateforme={c.plateforme} taille={18} />
                <span className="fp-reseau-nom">
                  <b>{nom(c.plateforme)}</b>
                  {c.handle && <small className="discret">{c.handle}</small>}
                </span>
                <span className={`fp-auto${c.connecte ? ' oui' : ''}`}>{c.connecte ? 'Part tout seul' : 'À poster à la main'}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset className="fs-bloc">
        <legend>Quand</legend>
        <div className="fp-modes" role="radiogroup" aria-label="Qui choisit le créneau">
          <button type="button" role="radio" aria-checked={mode === 'auto'} className="fp-mode" onClick={() => setMode('auto')}>
            <Sparkles size={16} />
            <span>
              <b>Laisse Claude choisir</b>
              <small>
                Le meilleur créneau libre, la même minute sur chaque réseau
                {donnees?.prochain ? `. Sans doute le ${dateLongue(donnees.prochain.quand)}.` : '.'}
              </small>
            </span>
          </button>
          <button type="button" role="radio" aria-checked={mode === 'choix'} className="fp-mode" onClick={() => setMode('choix')}>
            <Clock size={16} />
            <span>
              <b>Je choisis</b>
              <small>Un jour, puis une heure proposée ou la tienne.</small>
            </span>
          </button>
        </div>

        {mode === 'choix' && (
          <div className="fp-choix">
            <label className="etiquette">
              Jour
              <input
                type="date"
                className="champ fp-jour"
                value={jour}
                min={jourParis()}
                onChange={(e) => {
                  if (!e.target.value) return
                  setJour(e.target.value)
                  setChip(null)
                }}
              />
            </label>
            <div className="etiquette">
              Heures libres sur {coches?.length ? enumerer(coches.map(nom)) : 'les réseaux cochés'}
              {!donnees ? (
                <p className="discret">Chargement…</p>
              ) : !coches?.length ? (
                <p className="discret">Coche au moins un réseau.</p>
              ) : donnees.heures.length === 0 ? (
                <p className="discret">Plus aucune heure libre ce jour-là sur tous les comptes cochés : essaie le lendemain ou une heure à toi.</p>
              ) : (
                <div className="fp-heures" role="radiogroup" aria-label="Heures proposées">
                  {donnees.heures.map((h) => (
                    <button
                      key={h.quand}
                      type="button"
                      role="radio"
                      aria-checked={chip === h.quand}
                      className="fp-heure"
                      title={`${PLAGES[h.plage] ?? h.plage}${h.conseille ? ', le créneau conseillé' : ''}`}
                      onClick={() => {
                        setChip(h.quand)
                        setLibre('')
                      }}
                    >
                      {h.conseille && <Star size={11} aria-label="Conseillé" />}
                      {heureLisible(h.heure)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label className="etiquette fp-libre">
              Ou une autre heure
              <input
                type="time"
                className="champ"
                value={libre}
                onChange={(e) => {
                  setLibre(e.target.value)
                  setChip(null)
                }}
              />
            </label>
            {probleme && <p className="erreur" role="alert">{probleme}</p>}
            {quandChoisi && !probleme && <p className="second">Sortie le <b>{dateLongue(quandChoisi)}</b>, à la même minute sur chaque réseau coché.</p>}
          </div>
        )}
      </fieldset>

      <p className="discret fs-note">Claude prépare la légende, les hashtags et la vidéo de chaque réseau, puis l’envoie au Planning. Rien ne part avant l’heure.</p>
    </Fenetre>
  )
}
