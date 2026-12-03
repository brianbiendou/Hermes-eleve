import { useCallback, useEffect, useEffectEvent, useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  CalendarCheck, CalendarDays, Check, ChevronRight, Clapperboard, Copy, LoaderCircle, MessageSquarePlus, MonitorPlay, RotateCcw, Send, Sparkles,
  TriangleAlert, Upload, Video, X,
} from 'lucide-react'
import { EnLigne, texteBrut } from './enLigne'
import { LIBELLES_PLATEFORME, api as atelier, media, type Commentaire, type Projet } from '../../atelier/api'
import FenetreProgrammer from '../../atelier/studio/FenetreProgrammer'
import Avancement from '../../components/Avancement'
import ChoixStyle, { styleParDefaut, type StyleMontage } from '../../components/ChoixStyle'
import { annulerTravail, lancerTravail, travailActif, useTravail, type Travail } from '../../travaux'
import { rafraichirRemakes } from './remakes'
import { court, type PublicationVeille } from './types'
import './refaire.css'

// Même clé que server/travaux.mjs : un remake par vidéo, retrouvé quand on rouvre la fenêtre.
export const idRemake = (video: string) => `remake-${video.replace(/[^a-z0-9-]/gi, '').toLowerCase()}`

// Une section « ## Titre » de script.md, sans les puces.
function section(script: string | null, titre: RegExp) {
  if (!script) return [] as string[]
  const lignes = script.split(/\r?\n/)
  const debut = lignes.findIndex((l) => /^##\s/.test(l) && titre.test(l.replace(/^##\s+/, '')))
  if (debut < 0) return []
  const fin = lignes.findIndex((l, i) => i > debut && /^##?\s/.test(l))
  return lignes.slice(debut + 1, fin < 0 ? undefined : fin).map((l) => l.replace(/^\s*([-*]|\d+[.)])\s+/, '').trim()).filter(Boolean)
}

async function copierTexte(texte: string) {
  try {
    await navigator.clipboard.writeText(texte)
    return true
  } catch {
    // Presse-papiers refusé (page sans focus, navigateur strict) : l'ancienne méthode.
    const zone = document.createElement('textarea')
    zone.value = texte
    zone.style.position = 'fixed'
    zone.style.opacity = '0'
    document.body.appendChild(zone)
    zone.select()
    const ok = document.execCommand('copy')
    zone.remove()
    return ok
  }
}

// Durée d'une vidéo choisie sur le PC, pour le journal de la prise (0 si le navigateur ne sait pas la lire).
function dureeDe(fichier: File) {
  return new Promise<number>((ok) => {
    const v = document.createElement('video')
    const url = URL.createObjectURL(fichier)
    const finir = (d: number) => {
      URL.revokeObjectURL(url)
      ok(Number.isFinite(d) ? d : 0)
    }
    v.preload = 'metadata'
    v.onloadedmetadata = () => finir(v.duration)
    v.onerror = () => finir(0)
    setTimeout(() => finir(0), 4000)
    v.src = url
  })
}

const minutes = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const dateCourte = (jour?: string, heure?: string) => {
  if (!jour) return 'pas encore calée'
  const d = new Date(`${jour}T12:00:00Z`)
  return `${new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(d)}${heure ? ` à ${heure.replace(':', 'h')}` : ''}`
}

// La fenêtre Programmer du Studio vit dans la zone de l'atelier : leurs styles sont rangés sous .zone-atelier.
function ZoneAtelier({ children }: { children: ReactNode }) {
  return createPortal(<div className="zone-atelier">{children}</div>, document.body)
}

// Où en est le projet : le script, ta vidéo, le montage, tes corrections, la publication.
type Phase = 'tourner' | 'style' | 'montage' | 'version' | 'revue' | 'publication'
const ETAPES = [
  { id: 'script', nom: 'Script' },
  { id: 'video', nom: 'Ta vidéo' },
  { id: 'montage', nom: 'Montage' },
  { id: 'corrections', nom: 'Corrections' },
  { id: 'publication', nom: 'Publication' },
]
const RANG_PHASE: Record<Phase, number> = { tourner: 1, style: 2, montage: 2, version: 3, revue: 3, publication: 4 }

function Etapes({ phase, publie }: { phase: Phase; publie: boolean }) {
  const actuelle = RANG_PHASE[phase]
  return (
    <ol className="refaire-etapes" aria-label="Où en est ta vidéo">
      {ETAPES.map((e, i) => {
        const etat = i < actuelle || (publie && i === actuelle) ? 'fait' : i === actuelle ? 'actuelle' : 'a-venir'
        return (
          <li key={e.id} className={`refaire-etape ${etat}`} aria-current={etat === 'actuelle' ? 'step' : undefined}>
            <i aria-hidden="true">{etat === 'fait' ? <Check size={12} /> : i + 1}</i>
            <span>{e.nom}</span>
          </li>
        )
      })}
    </ol>
  )
}

// Un bloc replié par défaut : un en-tête cliquable (chevron, aria-expanded, clavier), à dérouler si tu veux.
function Repli({ titre, classe, children }: { titre: string; classe?: string; children: ReactNode }) {
  const [ouvert, setOuvert] = useState(false)
  const id = useId()
  return (
    <div className={`refaire-bloc refaire-repli${ouvert ? ' ouvert' : ''}${classe ? ` ${classe}` : ''}`}>
      <button type="button" className="refaire-repli-tete" aria-expanded={ouvert} aria-controls={id} onClick={() => setOuvert(!ouvert)}>
        <ChevronRight size={16} aria-hidden="true" />
        <span>{titre}</span>
      </button>
      <div id={id} className="refaire-repli-corps" hidden={!ouvert}>{children}</div>
    </div>
  )
}

// Le hook : celui de projet.json (la section « ## Hook » du remake porte aussi les notes de plan : À l'écran, Note…),
// sinon la première ligne de la section qui n'est pas une note.
function hookDe(projet: Projet) {
  if (projet.hook?.trim()) return projet.hook.trim()
  return section(projet.script, /^hook/i).find((l) => !/^(à l[’']écran|texte (à l[’'])?écran|note)\s*:/i.test(l)) ?? ''
}

// Le script : le hook, le texte à dire ligne par ligne (Copier), puis, repliés, pourquoi l'original a marché et les visuels.
// Le Markdown du fichier est rendu (gras, liens, code), jamais affiché brut ; la copie part sans aucune syntaxe.
function Script({ projet }: { projet: Projet }) {
  const [copie, setCopie] = useState<'oui' | 'non' | null>(null)
  const hook = hookDe(projet)
  const pourquoi = section(projet.script, /^pourquoi/i)
  const visuels = section(projet.script, /^visuels/i)
  const lignes = projet.lignes ?? []
  async function copier() {
    setCopie((await copierTexte(lignes.map(texteBrut).join('\n'))) ? 'oui' : 'non')
    setTimeout(() => setCopie(null), 2500)
  }
  return (
    <>
      {hook ? (
        <div className="refaire-bloc">
          <h3>Hook</h3>
          <p className="refaire-hook"><EnLigne texte={hook} /></p>
        </div>
      ) : null}
      <div className="refaire-bloc">
        <div className="refaire-bloc-tete">
          <h3>Texte à dire</h3>
          <button type="button" className="bouton" onClick={copier} disabled={!lignes.length}>
            {copie === 'oui' ? <Check size={15} /> : <Copy size={15} />}
            {copie === 'oui' ? 'Script copié' : copie === 'non' ? 'Copie impossible' : 'Copier le script'}
          </button>
        </div>
        {lignes.length ? (
          <ol className="refaire-lignes">{lignes.map((l, i) => <li key={i}><EnLigne texte={l} /></li>)}</ol>
        ) : <p className="aide">La section « Texte à dire » est vide : demande à Claude de la compléter.</p>}
      </div>
      {pourquoi.length ? (
        <Repli titre="Pourquoi l’original a marché">
          <ul className="refaire-pourquoi">{pourquoi.map((l, i) => <li key={i}><EnLigne texte={l} /></li>)}</ul>
        </Repli>
      ) : null}
      {visuels.length ? (
        <Repli titre="Les visuels, plan par plan">
          <ul className="refaire-pourquoi refaire-visuels">{visuels.map((l, i) => <li key={i}><EnLigne texte={l} /></li>)}</ul>
        </Repli>
      ) : null}
    </>
  )
}

// Toute la vie de la vidéo, sans passer par Contenu : le script, tourner ou importer, le style puis le montage,
// la version à revoir et corriger, puis la programmation.
// Les boutons d'action de chaque étape vont dans le pied de la fenêtre (`pied`), toujours visible : seul le contenu défile.
function VieProjet({ slug, surDisparu, pied }: { slug: string; surDisparu: () => void; pied: HTMLElement | null }) {
  const auPied = (children: ReactNode) => (pied ? createPortal(<>{children}</>, pied) : null)
  const [projet, setProjet] = useState<Projet | null>(null)
  const [erreurProjet, setErreurProjet] = useState<{ message: string; absent: boolean } | null>(null)
  const [reference, setReference] = useState(false)
  const [style, setStyle] = useState<StyleMontage | null>(null)
  const [envoi, setEnvoi] = useState<{ envoye: number; total: number } | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [texte, setTexte] = useState('')
  const [temps, setTemps] = useState(0)
  const [occupe, setOccupe] = useState(false)
  const [publier, setPublier] = useState<'programmer' | null>(null)
  const choix = useRef<HTMLInputElement>(null)
  const lecteur = useRef<HTMLVideoElement>(null)
  const montage = useTravail(`montage-${slug}`)
  const revue = useTravail(`revue-${slug}`)
  const prog = useTravail(`programmer-${slug}`)

  const recharger = useCallback(async () => {
    try {
      const p = await atelier.projet(slug)
      setProjet(p)
      setErreurProjet(null)
    } catch (e) {
      const message = (e as Error).message
      setErreurProjet({ message, absent: /introuvable/i.test(message) })
    }
  }, [slug])
  useEffect(() => {
    recharger()
    // Le relevé de la vidéo d'origine (reference.md, écrit par /remake) : sans lui, pas de « style de la vidéo d'origine ».
    atelier.texte(`projets/${slug}/reference.md`).then((t) => setReference(Boolean(t?.trim())), () => setReference(false))
  }, [slug, recharger])
  // Un montage, une revue ou une programmation qui finit change le projet : nouvelle version, nouveau statut.
  const fins = `${montage.travail?.statut}|${revue.travail?.statut}|${prog.travail?.statut}`
  const finsAvant = useRef(fins)
  useEffect(() => {
    if (finsAvant.current !== fins) recharger()
    finsAvant.current = fins
  }, [fins, recharger])
  // Une nouvelle version repart du début : le repère des retours aussi.
  const nomDerniere = projet?.versionsDetail.at(-1)?.nom
  useEffect(() => setTemps(0), [nomDerniere])

  if (erreurProjet) {
    return (
      <div className="refaire-bloc">
        <p className="avancement-erreur" role="alert">
          <TriangleAlert size={16} />
          <span>{erreurProjet.absent ? `Le projet « ${slug} » n’existe plus sur le PC.` : `Le projet est illisible ici (${erreurProjet.message}).`}</span>
        </p>
        {auPied(erreurProjet.absent ? (
          <button type="button" className="bouton principal" onClick={surDisparu}><Sparkles size={15} />Refaire l’analyse</button>
        ) : (
          <button type="button" className="bouton" onClick={recharger}><RotateCcw size={15} />Réessayer</button>
        ))}
      </div>
    )
  }
  if (!projet) return <p className="refaire-attente"><LoaderCircle size={16} className="tourne" />Ouverture du script…</p>

  const derniere = projet.versionsDetail.at(-1) ?? null
  const progActif = travailActif(prog.travail)
  const phase: Phase = travailActif(revue.travail)
    ? 'revue'
    : travailActif(montage.travail)
      ? 'montage'
      : derniere && (['publication', 'publie'].includes(projet.statut) || progActif)
        ? 'publication'
        : derniere
          ? 'version'
          : projet.rushes.length
            ? 'style'
            : 'tourner'
  const styleChoisi = style ?? styleParDefaut(projet.styleMontage, reference)
  const ouverts: Commentaire[] = derniere ? (projet.revues[derniere.nom]?.commentaires ?? []).filter((c) => c.statut === 'ouvert') : []
  // Ce que la dernière revue a changé : les retours résolus de la version d'avant, avec la réponse de Claude.
  const avant = derniere ? projet.versionsDetail.at(-2) : null
  const changes = avant ? (projet.revues[avant.nom]?.commentaires ?? []).filter((c) => c.statut === 'resolu' && c.reponse) : []
  const pourcentage = envoi ? Math.round((envoi.envoye / Math.max(1, envoi.total)) * 100) : 0

  async function importer(e: ChangeEvent<HTMLInputElement>) {
    const fichier = e.target.files?.[0]
    e.target.value = ''
    if (!fichier) return
    const ext = (fichier.name.match(/\.(mp4|webm|mov)$/i)?.[1].toLowerCase() ?? (/webm/.test(fichier.type) ? 'webm' : 'mp4')) as 'mp4' | 'webm'
    setErreur(null)
    setEnvoi({ envoye: 0, total: fichier.size })
    try {
      const duree = await dureeDe(fichier)
      await atelier.envoyerPrise(slug, fichier, ext, duree, { progression: (envoye, total) => setEnvoi({ envoye, total }) })
      setEnvoi(null)
      await recharger()
    } catch (x) {
      setEnvoi(null)
      setErreur(`L’envoi a échoué : ${(x as Error).message}`)
    }
  }
  async function lancerMontage() {
    setErreur(null)
    setOccupe(true)
    try {
      // Le choix est rangé dans projet.json : /montage le relit, et la fenêtre le retrouve la prochaine fois.
      await atelier.majProjet(slug, { styleMontage: styleChoisi })
      montage.setTravail(await lancerTravail('montage', { slug, styleMontage: styleChoisi }))
    } catch (x) {
      setErreur(`Le montage n’a pas pu partir : ${(x as Error).message}`)
    } finally {
      setOccupe(false)
    }
  }
  // Un retour au temps courant du lecteur, dans revues/vN.json (le même que le Studio écrit).
  async function noter() {
    if (!derniere || !texte.trim()) return true
    try {
      await atelier.ajouterCommentaire(slug, derniere.nom, { t: Math.round((lecteur.current?.currentTime ?? temps) * 100) / 100, texte: texte.trim() })
      setTexte('')
      await recharger()
      return true
    } catch (x) {
      setErreur(`Ton retour n’a pas été enregistré : ${(x as Error).message}`)
      return false
    }
  }
  async function envoyerRetours() {
    if (!derniere) return
    setErreur(null)
    setOccupe(true)
    try {
      if (!(await noter())) return
      lecteur.current?.pause()
      revue.setTravail(await lancerTravail('revue', { slug, version: derniere.nom }))
    } catch (x) {
      setErreur(`Claude n’a pas pu partir sur tes corrections : ${(x as Error).message}`)
    } finally {
      setOccupe(false)
    }
  }

  const boutonsTourner = (
    <>
      <a className={projet.rushes.length ? 'bouton' : 'bouton principal'} href={`#/contenu/recorder/${encodeURIComponent(slug)}`}><Video size={15} />{projet.rushes.length ? 'Refaire une prise' : 'Lancer le Recorder'}</a>
      <button type="button" className="bouton" onClick={() => choix.current?.click()} disabled={envoi !== null}>
        <Upload size={15} />{projet.rushes.length ? 'Importer une vidéo' : 'Importer ma vidéo'}
      </button>
    </>
  )
  const lecteurVideo = derniere ? (
    <video
      key={derniere.nom}
      ref={lecteur}
      className="refaire-video"
      src={media(derniere.fichier)}
      controls
      playsInline
      preload="metadata"
      onTimeUpdate={(e) => setTemps(e.currentTarget.currentTime)}
      aria-label={`Ta vidéo, ${derniere.nom}`}
    />
  ) : null
  const studio = derniere ? `#/contenu/studio/${encodeURIComponent(slug)}/${encodeURIComponent(derniere.nom)}` : null

  return (
    <div className="refaire-script" data-phase={phase}>
      <Etapes phase={phase} publie={projet.statut === 'publie'} />

      {phase === 'tourner' || phase === 'style' ? (
        <>
          {phase === 'tourner' ? <p className="refaire-pret"><Check size={16} />Ton script est prêt, basé sur la vraie vidéo.</p> : null}
          {phase === 'tourner' ? <Script projet={projet} /> : (
            <details className="refaire-replie">
              <summary>Revoir le script</summary>
              <Script projet={projet} />
            </details>
          )}
        </>
      ) : (
        <details className="refaire-replie">
          <summary>Revoir le script</summary>
          <Script projet={projet} />
        </details>
      )}

      <input ref={choix} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" hidden onChange={importer} aria-label="Ta vidéo déjà tournée" />
      {phase === 'tourner' ? auPied(boutonsTourner) : null}

      {phase === 'style' ? (
        <div className="refaire-bloc refaire-choix-style">
          <h3>Le style du montage</h3>
          <p className="aide">
            Ta vidéo est sur le PC ({projet.rushes.length} prise{projet.rushes.length > 1 ? 's' : ''} dans le dossier du projet). Choisis comment Claude la monte.
          </p>
          <ChoixStyle valeur={styleChoisi} onChange={setStyle} reference={reference} origine={projet.remake?.compte ?? null} />
          {montage.travail && (montage.travail.statut === 'erreur' || montage.travail.statut === 'annule') ? (
            <Avancement travail={montage.travail} />
          ) : null}
          {auPied(
            <>
              <button type="button" className="bouton principal" onClick={lancerMontage} disabled={occupe}>
                <Clapperboard size={15} />Lancer le montage
              </button>
              {boutonsTourner}
            </>,
          )}
        </div>
      ) : null}

      {phase === 'montage' && montage.travail ? (
        <div className="refaire-bloc refaire-montage">
          <h3>Montage de ta vidéo</h3>
          <Avancement travail={montage.travail} onRelancer={lancerMontage} onAnnuler={async () => montage.setTravail(await annulerTravail(montage.travail!.id))} />
          <p className="aide">Tu peux fermer cette fenêtre et refaire d’autres vidéos : Claude continue, la carte dit où il en est.</p>
        </div>
      ) : null}

      {phase === 'revue' && revue.travail ? (
        <div className="refaire-bloc refaire-montage">
          <h3>Claude applique tes corrections</h3>
          {lecteurVideo}
          <Avancement travail={revue.travail} onAnnuler={async () => revue.setTravail(await annulerTravail(revue.travail!.id))} />
          <p className="aide">La nouvelle version arrive ici dès qu’elle est rendue. Rien n’est publié.</p>
        </div>
      ) : null}

      {phase === 'version' && derniere ? (
        <>
          <div className="refaire-bloc refaire-version">
            <div className="refaire-bloc-tete">
              <h3>Ta vidéo est prête : {derniere.nom}</h3>
              {studio ? <a className="refaire-lien" href={studio}><MonitorPlay size={15} />Ouvrir dans le Studio</a> : null}
            </div>
            {lecteurVideo}
            {changes.length ? (
              <div className="refaire-changes">
                <h4>Ce que Claude a changé depuis la {avant!.nom}</h4>
                <ul>{changes.map((c) => <li key={c.id}><EnLigne texte={c.reponse ?? ''} /></li>)}</ul>
              </div>
            ) : null}
          </div>
          <div className="refaire-bloc refaire-corrections">
            <label className="refaire-champ">
              <span>Ce que tu veux changer</span>
              <textarea
                className="champ"
                rows={3}
                value={texte}
                onChange={(e) => setTexte(e.target.value)}
                placeholder="Ex. : le zoom arrive trop tard, les sous-titres plus gros, coupe le silence du début…"
              />
            </label>
            <p className="aide">Repère : {minutes(temps)} dans la vidéo. Mets-la en pause au bon moment avant d’écrire. Pour un retour dessiné, ouvre le Studio.</p>
            {ouverts.length ? (
              <ul className="refaire-retours" aria-label="Retours déjà notés">
                {ouverts.map((c) => <li key={c.id}><b>{minutes(c.t)}</b><span>{c.texte ? <EnLigne texte={c.texte} /> : 'Retour dessiné dans le Studio'}</span></li>)}
              </ul>
            ) : null}
            <div className="refaire-actions">
              <button type="button" className="bouton" onClick={noter} disabled={!texte.trim() || occupe}><MessageSquarePlus size={15} />Noter et continuer</button>
            </div>
          </div>
          <p className="aide refaire-publier-aide"><b>Elle te va ?</b> « Publier » : tu choisis les réseaux et l’heure, Claude prépare le reste.</p>
          {auPied(
            <>
              <button type="button" className="bouton" onClick={envoyerRetours} disabled={(!texte.trim() && !ouverts.length) || occupe}>
                <Send size={15} />Envoyer à Claude
              </button>
              <button type="button" className="bouton principal bouton-publier" onClick={() => setPublier('programmer')}>
                <CalendarCheck size={15} />Publier
              </button>
            </>,
          )}
        </>
      ) : null}

      {phase === 'publication' ? (
        <div className="refaire-bloc refaire-publication">
          <h3>Publication</h3>
          {lecteurVideo}
          {progActif && prog.travail ? (
            <Avancement travail={prog.travail} onAnnuler={async () => prog.setTravail(await annulerTravail(prog.travail!.id))} />
          ) : (
            <p className="refaire-pret">
              <CalendarCheck size={16} />
              {projet.statut === 'publie'
                ? 'Publiée.'
                : projet.publicationDetail.plan.entrees.some((e) => e.date)
                  ? 'Programmée : elle part toute seule à l’heure prévue.'
                  : 'Le dossier de publication est prêt, il reste à la programmer.'}
            </p>
          )}
          {projet.publicationDetail.plan.entrees.length ? (
            <ul className="refaire-programme">
              {projet.publicationDetail.plan.entrees.map((e) => (
                <li key={e.id}><b>{LIBELLES_PLATEFORME[e.plateforme] ?? e.plateforme}</b><span>{e.statut === 'publie' ? 'publiée' : dateCourte(e.date, e.heure)}</span></li>
              ))}
            </ul>
          ) : null}
          {auPied(
            <>
              {studio ? <a className="bouton" href={studio}><MonitorPlay size={15} />Ouvrir dans le Studio</a> : null}
              <a className="bouton" href="#/planning"><CalendarDays size={15} />Voir le Planning</a>
              {!progActif && projet.statut !== 'publie' && !projet.publicationDetail.plan.entrees.some((e) => e.date) ? (
                <button type="button" className="bouton principal" onClick={() => setPublier('programmer')}><CalendarCheck size={15} />Programmer</button>
              ) : null}
            </>,
          )}
        </div>
      ) : null}

      {envoi ? (
        <div className="refaire-envoi">
          <span>Envoi de ta vidéo sur le PC : {pourcentage} %</span>
          <div className="refaire-barre" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pourcentage} aria-label="Envoi de ta vidéo">
            <i style={{ width: `${pourcentage}%` }} />
          </div>
        </div>
      ) : null}
      {erreur ? <p className="avancement-erreur" role="alert"><TriangleAlert size={16} /><span>{erreur}</span></p> : null}

      {publier === 'programmer' && derniere ? (
        <ZoneAtelier>
          <FenetreProgrammer
            projet={projet}
            version={derniere}
            onFermer={() => {
              setPublier(null)
              prog.relire()
              recharger()
            }}
          />
        </ZoneAtelier>
      ) : null}
    </div>
  )
}

// La fenêtre Refaire : la première fois, lance /remake en arrière-plan (ou retrouve celui qui tourne ou attend sa place),
// montre son avancement, puis toute la suite de la vidéo. Une vidéo déjà scriptée s'ouvre sur son projet, sans rien relancer.
// Fermer n'arrête rien.
export default function FenetreRefaire({ p, profil, fermer, surStatut }: {
  p: PublicationVeille
  profil: string
  fermer: () => void
  surStatut?: (t: Travail) => void
}) {
  const id = idRemake(p.id)
  // Le projet disparu du disque : tu peux relancer l'analyse, et seulement dans ce cas.
  const [refaire, setRefaire] = useState(false)
  const scripte = !refaire && typeof p.scripte === 'string' && p.scripte ? p.scripte : null
  const { travail, setTravail, charge, erreur, relire } = useTravail(scripte ? null : id)
  const [erreurLancement, setErreurLancement] = useState<string | null>(null)
  const lance = useRef(false)
  const fenetre = useRef<HTMLDivElement>(null)
  // Le pied de la fenêtre : chaque étape y place ses boutons (portail), il ne défile jamais.
  const [pied, setPied] = useState<HTMLDivElement | null>(null)

  async function lancer() {
    setErreurLancement(null)
    if (!p.url) {
      setErreurLancement('Pas de lien vers cette vidéo : Claude ne peut pas la regarder.')
      return
    }
    try {
      setTravail(await lancerTravail('remake', { url: p.url, profil, video: p.id }))
      // Les cartes (de toutes les pages) passent tout de suite à « En cours… » ou « En attente ».
      rafraichirRemakes()
    } catch (e) {
      setErreurLancement((e as Error).message)
    }
  }
  // Jamais lancé pour cette vidéo : on lance tout de suite (le serveur rend le projet si elle est déjà faite).
  // Déjà lancé (en cours, en file, fini, en erreur) : on le montre. Projet disparu : tu as demandé une nouvelle analyse.
  useEffect(() => {
    if (scripte || !charge || erreur || lance.current) return
    if (travail && (!refaire || travailActif(travail))) return
    lance.current = true
    lancer()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scripte, charge, travail, erreur, refaire])
  const statut = travail?.statut
  useEffect(() => {
    if (!travail) return
    rafraichirRemakes()
    surStatut?.(travail)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statut])

  // Le focus va dans la fenêtre, et revient au bouton de la carte quand elle se ferme.
  // Échap ferme, où que soit le focus ; une fenêtre du Studio ouverte par-dessus (Programmer) arrête
  // Échap avant (écoute en capture) : elle se ferme seule, la fenêtre Refaire reste.
  const surEchap = useEffectEvent(() => fermer())
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null
    fenetre.current?.focus()
    const touche = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      surEchap()
    }
    window.addEventListener('keydown', touche)
    return () => {
      window.removeEventListener('keydown', touche)
      avant?.focus?.()
    }
  }, [])

  // Après « Refaire l'analyse », l'ancien résultat (projet disparu) ne compte plus tant que la nouvelle n'est pas partie.
  const slug = scripte ?? (travail?.statut === 'fini' && typeof travail.resultat?.slug === 'string' && !(refaire && !lance.current) ? travail.resultat.slug : null)
  return (
    <div className="modale-fond fond-refaire" onMouseDown={(e) => e.target === e.currentTarget && fermer()}>
      <div
        ref={fenetre}
        className="modale carte fenetre-refaire"
        role="dialog"
        aria-modal="true"
        aria-labelledby="refaire-titre"
        tabIndex={-1}
      >
        <div className="modale-tete">
          <h2 id="refaire-titre">Ta version de cette vidéo</h2>
          <button type="button" className="outil" onClick={fermer} aria-label="Fermer la fenêtre"><X size={17} /></button>
        </div>
        {/* Le corps défile ; le pied (les boutons de l'étape) reste toujours visible en bas de la fenêtre. */}
        <div className="refaire-corps">
          <p className="refaire-source">
            {p.miniature ? <img src={p.miniature} alt="" /> : null}
            <span>
              <span><b>@{p.compte}</b> · {court(p.vues)} vues</span>
              <small>{p.legende || 'Sans légende'}</small>
            </span>
          </p>

          {slug ? (
            <VieProjet
              slug={slug}
              pied={pied}
              surDisparu={() => {
                lance.current = false
                setRefaire(true)
              }}
            />
          ) : erreurLancement ? (
            <div className="refaire-bloc">
              <p className="avancement-erreur" role="alert"><TriangleAlert size={16} /><span>{erreurLancement}</span></p>
              {pied ? createPortal(<button type="button" className="bouton" onClick={lancer}>Relancer</button>, pied) : null}
            </div>
          ) : !travail && erreur ? (
            <div className="refaire-bloc">
              <p className="avancement-erreur" role="alert"><TriangleAlert size={16} /><span>{erreur}</span></p>
              {pied ? createPortal(<button type="button" className="bouton" onClick={relire}>Réessayer</button>, pied) : null}
            </div>
          ) : !travail ? (
            <p className="refaire-attente"><LoaderCircle size={16} className="tourne" />Claude démarre…</p>
          ) : (
            <>
              <Avancement travail={travail} onRelancer={lancer} onAnnuler={async () => setTravail(await annulerTravail(travail.id))} />
              {travail.statut === 'en-cours' ? (
                <p className="aide">Tu peux fermer cette fenêtre et lancer d’autres vidéos : Claude continue, la carte affiche « En cours… » et la rouvre.</p>
              ) : travail.statut === 'fini' ? (
                <p className="avancement-erreur" role="alert"><TriangleAlert size={16} /><span>Claude a fini sans donner le projet : {travail.message}</span></p>
              ) : null}
            </>
          )}
        </div>
        <div className="refaire-pied" ref={setPied} />
      </div>
    </div>
  )
}
