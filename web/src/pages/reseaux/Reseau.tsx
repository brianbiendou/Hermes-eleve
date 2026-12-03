import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, BarChart3, Copy, ExternalLink, Flame, History, LoaderCircle, LogIn, RefreshCw, Sparkles, X } from 'lucide-react'
import { useDonnees } from '../../api'
import { Vide, ilYa } from '../../components/commun'
import { Instagram, TikTok, YouTube } from '../../components/Marques'
import { useProfils } from '../../profils'
import Concurrents from './Concurrents'
import DernieresVideos from './DernieresVideos'
import MesStats from './MesStats'
import { useReleve, type Releve } from './releve'
import type { PlateformeVeille, Veille } from './types'
import '../reseaux.css'
import './releve.css'

const RESEAUX: Record<PlateformeVeille, { nom: string; logo: typeof Instagram }> = {
  instagram: { nom: 'Instagram', logo: Instagram },
  tiktok: { nom: 'TikTok', logo: TikTok },
  youtube: { nom: 'YouTube', logo: YouTube },
}
const ONGLETS = [
  { id: 'stats', nom: 'Mes stats', icone: BarChart3 },
  { id: 'inspirations', nom: 'Inspirations', icone: Flame },
  // Tout ce que publient les comptes suivis, flops compris, la plus récente d'abord.
  { id: 'dernieres', nom: 'Dernières vidéos', icone: History },
] as const
type Onglet = (typeof ONGLETS)[number]['id']

// Un relevé fini qui te demande quelque chose (une connexion, un compte à suivre, une erreur) : il reste affiché
// sous l'en-tête jusqu'à ce qu'il le ferme, avec la commande à copier quand le réseau attend sa connexion.
function AvisReleve({ r, nom, base, fermer, notifier }: { r: Releve; nom: string; base: string; fermer: () => void; notifier: (m: string) => void }) {
  const resume = r.resume
  const issue = resume?.issue ?? 'erreur'
  const commande = resume?.commande ?? null
  async function copier() {
    if (!commande) return
    try {
      await navigator.clipboard.writeText(commande)
      notifier('Commande copiée : colle-la dans un terminal ouvert dans le dossier de Hermes.')
    } catch {
      notifier(commande)
    }
  }
  const titre = issue === 'connexion'
    ? (resume?.connexion === 'captcha' ? `${nom} a demandé une vérification` : `${nom} attend ta connexion`)
    : issue === 'vide' ? `Aucun compte ${nom} à relever pour cette marque`
    : issue === 'alerte' ? `Relevé ${nom} incomplet`
    : `Le relevé ${nom} n’a pas abouti`
  return (
    <div className={`avis-releve avis-${issue}`} role="alert">
      {issue === 'connexion' ? <LogIn size={18} className="avis-icone" /> : <AlertTriangle size={18} className="avis-icone" />}
      <div className="avis-texte">
        <b>{titre}</b>
        {issue === 'connexion' && commande ? (
          <>
            <p>
              {resume?.connexion === 'captcha'
                ? 'Le relevé s’est arrêté net, sans insister. Ouvre le site une fois à la main pour passer la vérification, puis relance :'
                : `Sans session dans le Chrome de Hermes, le relevé n’a pu que remettre à jour les vidéos déjà connues${resume?.bilan ? ` (${resume.bilan})` : ''}. Connecte-toi une fois, ferme la fenêtre, puis relance :`}
            </p>
            <p className="avis-commande">
              <code>{commande}</code>
              <button type="button" className="outil" onClick={copier} title="Copier la commande" aria-label="Copier la commande"><Copy size={15} />Copier</button>
            </p>
          </>
        ) : issue === 'vide' ? (
          <p>Ajoute des comptes à suivre dans l’onglet <a href={`#${base}/inspirations`}>Inspirations</a>, puis relance.</p>
        ) : (
          <p>{r.message}</p>
        )}
      </div>
      <button type="button" className="outil avis-fermer" onClick={fermer} aria-label="Fermer ce message"><X size={16} /></button>
    </div>
  )
}

// Une page par marque et par réseau : /reseaux/<marque>/<réseau>/<onglet>.
export default function Reseau({ marque, plateforme: adresse, chemin }: { marque: string; plateforme: string; chemin: string }) {
  const base = `/reseaux/${marque}/${adresse}`
  const plateforme = (adresse in RESEAUX ? adresse : 'instagram') as PlateformeVeille
  const onglets = ONGLETS
  const demande = chemin.slice(base.length + 1)
  // Sans onglet dans l'adresse, les Inspirations : c'est là qu'on commence (suivre des comptes, voir ce qui perce).
  const onglet: Onglet = onglets.find((o) => o.id === demande)?.id ?? 'inspirations'
  const profils = useProfils()
  const nomProfil = (id?: string) => profils.find((p) => p.id === id)?.nom ?? 'une autre marque'
  const { donnees, setDonnees, erreur, charger } = useDonnees<Veille>(`/api/reseaux/${plateforme}/veille?marque=${encodeURIComponent(marque)}`)
  const [message, setMessage] = useState<string | null>(null)
  // Monte à chaque relevé fini : les blocs qui lisent leurs propres données (stats, dernières vidéos, fouille) les relisent.
  const [version, setVersion] = useState(0)
  const [avis, setAvis] = useState<Releve | null>(null)
  const [, tic] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tic((n) => n + 1), 10_000)
    return () => clearInterval(t)
  }, [])
  // Un message long (le bilan d'un relevé) reste plus longtemps.
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(null), Math.min(12_000, 4000 + message.length * 35))
    return () => clearTimeout(t)
  }, [message])
  useEffect(() => setAvis(null), [plateforme])

  const R = RESEAUX[plateforme]
  const Logo = R.logo
  const profil = profils.find((p) => p.id === marque)
  // La page du compte sur le réseau, d'après son pseudo dans donnees/comptes.json.
  const { donnees: infosCompte } = useDonnees<{ lien: string | null }>(`/api/reseaux/${plateforme}/stats?marque=${encodeURIComponent(marque)}`, 120_000)

  // Le relevé de ce réseau est fini : son bilan, puis toute la page relue. Quand il demande quelque chose (une connexion),
  // l'avis sous l'en-tête porte le détail et la commande, le message reste court.
  const surFin = useCallback((r: Releve) => {
    const resume = r.resume
    const aucune = plateforme === 'instagram' ? 'pas de nouveaux reels' : 'pas de nouvelles vidéos'
    setMessage(resume?.issue === 'connexion'
      ? (resume.connexion === 'captcha'
        ? `${R.nom} a demandé une vérification : le relevé s’est arrêté. La marche à suivre est en haut de la page.`
        : `${R.nom} attend ta connexion : ${aucune} sans session. La commande à lancer une fois est en haut de la page.`)
      : r.message ?? `Relevé ${R.nom} fini.`)
    setAvis(resume?.issue === 'ok' ? null : r)
    charger()
    setVersion((v) => v + 1)
  }, [charger, R.nom, plateforme])
  const { releve, occupe, lancer } = useReleve(plateforme, surFin)

  async function actualiser() {
    try {
      const r = await lancer(marque)
      setAvis(null)
      setMessage(r.deja
        ? `Un relevé ${R.nom} tourne déjà${r.marque && r.marque !== marque ? ` pour ${nomProfil(r.marque)}` : ''} : je te dis quand il a fini.`
        : `Relevé ${R.nom} lancé pour ${profil?.nom ?? 'cette marque'} : ça prend quelques minutes, je te dis quand c’est fini.`)
    } catch (e) {
      // Un serveur Hermes lancé avant cette version ne connaît pas encore la route.
      const m = (e as Error).message
      setMessage(m === 'introuvable' ? 'Ce serveur Hermes ne sait pas encore lancer un relevé : relance Hermes (Hermes.cmd), puis réessaie.' : m)
    }
  }

  // La fraîcheur : le dernier relevé complet ; un relevé fini depuis sans avoir tout lu (pas de session, une erreur) le dit.
  function fraicheur() {
    if (occupe) return <span className="fraicheur en-cours" title={releve?.derniereLigne ?? undefined}><i />relevé en cours…</span>
    const scan = donnees?.dernierScan ?? null
    const essai = releve && (releve.statut === 'fini' || releve.statut === 'erreur') && releve.fin ? releve : null
    const issue = essai?.resume?.issue ?? (essai?.statut === 'erreur' ? 'erreur' : null)
    if (essai?.fin && issue && issue !== 'ok' && (!scan || Date.parse(essai.fin) > Date.parse(scan))) {
      if (issue === 'vide') return <span className="fraicheur eteinte" title={essai.message}><i />aucun compte à relever</span>
      return (
        <span className={`fraicheur ${issue === 'erreur' ? 'echec' : 'partiel'}`} title={essai.message}>
          <i />{issue === 'erreur' ? 'relevé échoué' : 'relevé partiel'} {ilYa(essai.fin)}
        </span>
      )
    }
    return scan ? <span className="fraicheur"><i />relevé {ilYa(scan)}</span> : <span className="fraicheur eteinte"><i />pas encore relevé</span>
  }

  const enCours = releve?.statut === 'en-cours' ? releve : null
  return (
    <>
      <header className="entete entete-reseau">
        <div className="entete-titre">
          <Logo size={28} />
          <h1>{R.nom}</h1>
          {profil ? <span className="profil-reseau" style={{ color: profil.couleur }}><Sparkles size={16} />{profil.nom}</span> : null}
          {infosCompte?.lien ? (
            <a className="lien-compte" href={infosCompte.lien} target="_blank" rel="noreferrer noopener" title={`Ouvrir la page ${R.nom} de ${profil?.nom ?? 'cette marque'}`}>
              Voir la page {R.nom}<ExternalLink size={14} />
            </a>
          ) : null}
        </div>
        <div className="entete-droite">
          {fraicheur()}
          <button
            type="button" className="bouton-icone bouton-releve" aria-label="Actualiser" aria-busy={occupe}
            title={occupe ? `Relevé ${R.nom} en cours : je te dis quand il a fini` : 'Lancer un relevé maintenant'}
            onClick={actualiser} disabled={occupe}
          >
            <RefreshCw size={17} className={occupe ? 'tourne' : undefined} />
          </button>
        </div>
        <nav className="onglets-reseau">
          {onglets.map((o) => {
            const I = o.icone
            return (
              <a key={o.id} href={`#${base}/${o.id}`} aria-current={onglet === o.id ? 'page' : undefined}>
                <I size={17} />{o.nom}
              </a>
            )
          })}
        </nav>
      </header>
      <div className="contenu">
        {enCours ? (
          <div className="avis-releve avis-en-cours" role="status">
            <LoaderCircle size={17} className="avis-icone tourne" />
            <div className="avis-texte">
              <b>Relevé {R.nom} en cours{enCours.marque && enCours.marque !== marque ? ` pour ${nomProfil(enCours.marque)}` : ''}, lancé {ilYa(enCours.debut)}</b>
              {enCours.derniereLigne ? <small>{enCours.derniereLigne}</small> : null}
            </div>
          </div>
        ) : avis ? (
          <AvisReleve r={avis} nom={R.nom} base={base} fermer={() => setAvis(null)} notifier={setMessage} />
        ) : null}
        {onglet === 'stats' ? <MesStats plateforme={plateforme} marque={marque} version={version} /> : null}
        {onglet === 'inspirations' && erreur ? <Vide titre={erreur} /> : null}
        {onglet === 'inspirations' && donnees ? (
          <Concurrents key={`${marque}-${adresse}`} plateforme={plateforme} marque={marque} veille={donnees} setVeille={setDonnees} notifier={setMessage} version={version} />
        ) : null}
        {onglet === 'dernieres' ? <DernieresVideos key={`${marque}-${adresse}`} plateforme={plateforme} marque={marque} notifier={setMessage} surChangement={charger} version={version} base={base} /> : null}
      </div>
      {message ? <div className="toast" role="status">{message}</div> : null}
    </>
  )
}
