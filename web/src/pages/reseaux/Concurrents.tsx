import { useCallback, useMemo, useState, type FormEvent } from 'react'
import { ChevronDown, Clock, EyeOff, Flame, LayoutGrid, Plus, ScrollText, Send, Sparkles, Table, Users, Wand2, X } from 'lucide-react'
import { api } from '../../api'
import { Vide, compact, ilYa, nombre } from '../../components/commun'
import type { Travail } from '../../travaux'
import FenetreRefaire from './FenetreRefaire'
import Fouille from './Fouille'
import ListeVideos, { type Vue } from './ListeVideos'
import { rafraichirRemakes, useFinRemake, useRemakes } from './remakes'
import { NOM_PUBLICATION, PROFIL, court, engagementDe, nicheDe, profilsDe, type PlateformeVeille, type PublicationVeille, type Veille } from './types'

// Visuel | Tableau vaut aussi pour les Dernières vidéos (même clé) ; Transcrit n'existe qu'ici, retenu à part
// pour que les Dernières vidéos gardent Visuel ou Tableau.
const CLE_VUE = 'hermes.reseaux.vue'
const CLE_TRANSCRIT = 'hermes.reseaux.transcrit'
type Affichage = Vue | 'transcrit'
function lireAffichage(): Affichage {
  try {
    if (localStorage.getItem(CLE_TRANSCRIT) === 'oui') return 'transcrit'
    return localStorage.getItem(CLE_VUE) === 'tableau' ? 'tableau' : 'visuel'
  } catch {
    return 'visuel'
  }
}
const NOMS_RESEAUX: Record<PlateformeVeille, string> = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' }
const JOURS = [7, 30, 90] as const
const TRIS = [
  { id: 'ratio', nom: 'Meilleur ratio' },
  { id: 'vues', nom: 'Plus de vues' },
  { id: 'engagement', nom: 'Plus d’engagement' },
  { id: 'recents', nom: 'Plus récents' },
] as const
const dateCourte = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
const dateScan = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

function KpiIcone({ icone: I, libelle, valeur, aide }: { icone: typeof Users; libelle: string; valeur: string; aide: string }) {
  return (
    <div className="kpi">
      <span className="kpi-libelle"><I size={15} />{libelle}</span>
      <b className="kpi-valeur">{valeur}</b>
      <span className="kpi-aide">{aide}</span>
    </div>
  )
}

export default function Concurrents({ plateforme, marque, veille, setVeille, notifier, version = 0 }: {
  plateforme: PlateformeVeille
  marque: string
  veille: Veille
  setVeille: (v: Veille) => void
  notifier: (m: string) => void
  // Monte quand la page a fini un relevé : la veille arrive relue du parent, la fouille se relit elle-même.
  version?: number
}) {
  const nom = NOM_PUBLICATION[plateforme]
  const [niche, setNiche] = useState(true)
  const [nonScriptes, setNonScriptes] = useState(true)
  // Les vidéos mises de côté (« Pas pour moi ») : cachées partout, visibles seulement dans leur liste, pour en remettre une.
  const [voirDeCote, setVoirDeCote] = useState(false)
  const [jours, setJours] = useState<(typeof JOURS)[number]>(30)
  const [tri, setTri] = useState<(typeof TRIS)[number]['id']>('ratio')
  const [affichage, setAffichageEtat] = useState<Affichage>(lireAffichage)
  const setAffichage = (a: Affichage) => {
    setAffichageEtat(a)
    try {
      if (a === 'transcrit') localStorage.setItem(CLE_TRANSCRIT, 'oui')
      else {
        localStorage.removeItem(CLE_TRANSCRIT)
        localStorage.setItem(CLE_VUE, a)
      }
    } catch {
      // Sans stockage, la bascule vaut pour la visite.
    }
  }
  const vue: Vue = affichage === 'tableau' ? 'tableau' : 'visuel'
  const [nouveau, setNouveau] = useState('')
  const [retirer, setRetirer] = useState<string | null>(null)
  const pole = marque
  const [ouvert, setOuvert] = useState<string | null>(null)
  const [triCompte, setTriCompte] = useState<'vues' | 'recents'>('vues')
  const [marqueNouveau, setMarqueNouveau] = useState(marque)
  // Fenêtre Refaire ouverte sur cette vidéo. Les remakes (en cours, en file, faits) sont partagés par toutes les cartes (remakes.ts).
  const [fenetre, setFenetre] = useState<PublicationVeille | null>(null)
  const remakes = useRemakes()
  // Un remake qui vient de finir a créé son projet : la veille relue montre l'étape du projet sur la carte.
  const relireVeille = useCallback(async () => {
    try {
      setVeille(await api<Veille>(`/api/reseaux/${plateforme}/veille?marque=${encodeURIComponent(pole)}`))
    } catch {
      // La carte se mettra à jour au prochain chargement.
    }
  }, [plateforme, pole, setVeille])
  useFinRemake(() => relireVeille())
  const surStatut = useCallback((t: Travail) => {
    rafraichirRemakes()
    if (t.statut === 'fini') relireVeille()
  }, [relireVeille])

  const maintenant = Date.parse(veille.maintenant)
  const marques = veille.marques ?? []
  const comptesDuPole = veille.comptes.filter((c) => c.marque === pole || c.secondaire === pole)
  // Le profil d'une publication se lit sur son compte : un vieux serveur n'envoie pas toujours p.marque.
  const deProfil = profilsDe(veille.comptes)
  const pubsDuPole = veille.publications.filter((p) => deProfil(p, pole))
  const outliers = pubsDuPole.filter((p) => p.outlier)
  // La niche se lit sur le sujet de chaque vidéo (les sujets de ta niche, Réglages) ; sans sujets, sur la bascule du compte.
  const dansNiche = nicheDe(veille, pole)
  // À refaire maintenant : intemporelle, dans la niche, plus forte que son compte ou envoyée par toi, pas encore faite.
  const aRefaire = pubsDuPole
    .filter((p) => p.intemporel === true && dansNiche(p) && (p.outlier || p.inspiration) && !p.scripte && !remakes.faits.has(p.id) && !p.masque)
    .sort((a, b) => b.vues - a.vues)
  const envoyees = pubsDuPole.filter((p) => p.inspiration && !p.masque).sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1))
  const deCote = pubsDuPole.filter((p) => p.masque).sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  const dansLaPeriode = outliers.filter((p) => maintenant - Date.parse(p.date) <= jours * 86_400_000)
  const etape1 = dansLaPeriode.filter((p) => !niche || dansNiche(p))
  const etape2 = etape1.filter((p) => !nonScriptes || !p.scripte)
  const visibles = useMemo(() => {
    const liste = etape2.filter((p) => !p.masque)
    const engagement = (p: PublicationVeille) => engagementDe(p) ?? 0
    const cle = { ratio: (p: PublicationVeille) => p.ratio ?? 0, vues: (p: PublicationVeille) => p.vues, engagement, recents: (p: PublicationVeille) => Date.parse(p.date) }[tri]
    return [...liste].sort((a, b) => cle(b) - cle(a))
  }, [etape2, tri])

  // Transcrit : les vidéos sur lesquelles tu as cliqué Refaire (scriptes.json, un projet qui les refait, un remake fini),
  // celles qui ont « Voir le script », et celles dont le remake tourne ou attend sa place. Ce qui tourne d'abord, puis la
  // file dans son ordre, puis la plus récemment refaite (date du remake fini, sinon celle du projet).
  const ordreRemake = (p: PublicationVeille) => (remakes.enCours.has(p.id) ? 0 : remakes.enFile.has(p.id) ? 1 : 2)
  const refaiteLe = (p: PublicationVeille) => Date.parse(remakes.dates.get(p.id) ?? p.refaitLe ?? '') || 0
  const transcrites = pubsDuPole
    .filter((p) => p.scripte || remakes.faits.has(p.id) || remakes.enCours.has(p.id) || remakes.enFile.has(p.id))
    .sort((a, b) => ordreRemake(a) - ordreRemake(b)
      || (remakes.enFile.get(a.id) ?? 0) - (remakes.enFile.get(b.id) ?? 0)
      || refaiteLe(b) - refaiteLe(a))
  // Les reels (Instagram) sont au masculin, les vidéos au féminin.
  const feminin = plateforme !== 'instagram'

  const scannes = comptesDuPole.filter((c) => c.scanne).length
  const scriptes = pubsDuPole.filter((p) => p.scripte).length
  const nouveaux = pubsDuPole.filter((p) => p.nouveau).length

  async function copier(p: PublicationVeille) {
    if (!p.url) return
    try {
      await navigator.clipboard.writeText(p.url)
      notifier('Lien copié. Colle-le à Claude avec /remake pour en faire ta version.')
    } catch {
      notifier(p.url)
    }
  }
  // La fenêtre Refaire lance « /remake <lien> <profil> » en arrière-plan (ou retrouve celui qui tourne).
  function refaire(p: PublicationVeille) {
    if (p.url) setFenetre(p)
  }
  // « Pas pour moi » : la vidéo quitte les propositions pour toujours (masques.json) ; « Remettre » l'y fait revenir.
  async function masquer(p: PublicationVeille) {
    try {
      await api(`/api/reseaux/${plateforme}/publications/${encodeURIComponent(p.id)}`, 'PATCH', { masque: !p.masque })
      setVeille({ ...veille, publications: veille.publications.map((x) => (x.id === p.id ? { ...x, masque: !p.masque } : x)) })
      notifier(p.masque ? 'Remise dans tes propositions.' : 'Mise de côté : elle ne te sera plus proposée. « Voir les vidéos mises de côté » la remet.')
    } catch (e) {
      notifier((e as Error).message)
    }
  }
  async function ajouter(e: FormEvent) {
    e.preventDefault()
    try {
      const c = await api<{ handle: string }>(`/api/reseaux/${plateforme}/comptes`, 'POST', { handle: nouveau, niche: true, marque: marqueNouveau })
      setVeille({ ...veille, comptes: [...veille.comptes, { handle: c.handle, nom: null, marque: marqueNouveau, secondaire: null, abonnes: null, niche: true, note: '', aVerifier: false, mediane90j: null, publications90j: 0, scanne: false }] })
      setNouveau('')
      notifier(`@${c.handle} rejoint tes inspirations ; ses vidéos arriveront au prochain relevé.`)
    } catch (x) {
      notifier((x as Error).message)
    }
  }
  async function modifier(handle: string, corps: { niche?: boolean; retirer?: boolean; marque?: string }) {
    try {
      await api(`/api/reseaux/${plateforme}/comptes/${encodeURIComponent(handle)}`, 'PATCH', corps)
      setVeille({
        ...veille,
        comptes: corps.retirer ? veille.comptes.filter((c) => c.handle !== handle) : veille.comptes.map((c) => (c.handle === handle ? { ...c, ...corps } : c)),
      })
      setRetirer(null)
    } catch (x) {
      notifier((x as Error).message)
    }
  }

  // Ajouter un compte à suivre : un pseudo ou le lien de son profil.
  const formulaire = (
    <form className="ajout-compte" onSubmit={ajouter}>
      <input className="champ" placeholder="@pseudo ou lien du profil" value={nouveau} onChange={(e) => setNouveau(e.target.value)} />
      {marques.length > 1 ? (
        <select className="champ choix-pole" value={marqueNouveau} onChange={(e) => setMarqueNouveau(e.target.value)} aria-label="Marque du compte">
          {marques.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
        </select>
      ) : null}
      <button type="submit" className="bouton" disabled={!nouveau.trim()}><Plus size={16} />Surveiller</button>
    </form>
  )

  return (
    <>
      <div className="tete-inspirations">
        <div>
          <h2>Inspirations {NOMS_RESEAUX[plateforme]}</h2>
          <p className="aide">Ce que publient les comptes que tu suis pour cette marque, relevé deux fois par jour. Un outlier bat la médiane de son propre compte : c’est là que sont les idées.</p>
        </div>
        <div className="bascule bascule-vue" role="group" aria-label="Affichage">
          <button type="button" aria-pressed={affichage === 'visuel'} onClick={() => setAffichage('visuel')}><LayoutGrid size={16} />Visuel</button>
          <button type="button" aria-pressed={affichage === 'tableau'} onClick={() => setAffichage('tableau')}><Table size={16} />Tableau</button>
          <button type="button" className="bouton-transcrit" aria-pressed={affichage === 'transcrit'} onClick={() => setAffichage('transcrit')} title="Seulement ce sur quoi tu as cliqué « Refaire », pour retrouver ton script">
            <ScrollText size={16} />Transcrit <small className="compteur-transcrit">{transcrites.length}</small>
          </button>
        </div>
      </div>
      <div className="kpis">
        <KpiIcone icone={Users} libelle="Inspirations" valeur={`${scannes}/${comptesDuPole.length}`} aide={`${nombre(pubsDuPole.length)} ${nom.des} ${plateforme === 'instagram' ? 'scannés' : 'scannées'}`} />
        <KpiIcone icone={Flame} libelle="Outliers" valeur={nombre(outliers.length)} aide={`×${veille.seuils.ratio} la médiane et ${compact(veille.seuils.vues)} vues`} />
        <KpiIcone icone={Sparkles} libelle="Nouveaux depuis le scan" valeur={nombre(nouveaux)} aide={`${scriptes} déjà scripté${scriptes > 1 ? 's' : ''}`} />
        <KpiIcone icone={Clock} libelle="Dernier scan" valeur={veille.dernierScan ? ilYa(veille.dernierScan, maintenant).replace('il y a ', '') : 'jamais'} aide={veille.dernierScan ? dateScan.format(new Date(veille.dernierScan)) : 'La veille n’a pas encore tourné'} />
      </div>

      {!comptesDuPole.length && affichage !== 'transcrit' ? (
        <section className="carte bloc-comptes bloc-depart">
          <div className="bloc-tete">
            <div>
              <h2><Users size={17} className="icone-envoyees" />Commence par suivre des comptes</h2>
              <p className="aide">
                Choisis des comptes {NOMS_RESEAUX[plateforme]} de ta niche qui publient souvent. La veille relève leurs {nom.des} deux fois par jour et
                repère {feminin ? 'celles' : 'ceux'} qui battent la médiane de leur compte. Colle un pseudo ou un lien ci-dessous, ou demande à Claude
                de t’en proposer avec le skill <code>/niche</code> dans le chat.
              </p>
            </div>
            {formulaire}
          </div>
        </section>
      ) : null}

      {affichage === 'transcrit' ? (
        <section className="carte bloc-transcrites">
          <div className="bloc-tete">
            <div>
              <h2><ScrollText size={17} className="icone-envoyees" />{nom.des[0].toUpperCase() + nom.des.slice(1)} {feminin ? 'transcrites' : 'transcrits'}</h2>
              <p className="aide">Tout ce sur quoi tu as cliqué « Refaire » pour cette marque, du plus récent au plus ancien. « Voir le script » ouvre ta version sans rien relancer ; « En cours… » suit Claude pendant qu’il l’écrit.</p>
            </div>
          </div>
          {transcrites.length ? (
            <ListeVideos key="transcrites" videos={transcrites} vue="visuel" maintenant={maintenant} nomDes={nom.des} onCopier={copier} onMasquer={masquer} onRefaire={refaire} />
          ) : (
            <Vide titre={`${feminin ? 'Aucune' : 'Aucun'} ${nom.un} ${feminin ? 'transcrite' : 'transcrit'} pour cette marque`}>
              Quand tu cliques « Refaire », Claude transcrit l’original et écrit ta version : tu la retrouves ici avec « Voir le script », sans fouiller toute la liste.
            </Vide>
          )}
        </section>
      ) : (
        <>
          <section className="carte bloc-a-refaire">
            <div className="bloc-tete">
              <div>
                <h2><Wand2 size={17} className="icone-envoyees" />À refaire maintenant</h2>
                <p className="aide">Ta niche, sans actu qui vieillit : ce qui bat la médiane de son compte ou que tu m’as envoyé, pas encore refait. Le plus vu d’abord ; « Refaire » lance Claude.</p>
              </div>
            </div>
            {aRefaire.length ? (
              <ListeVideos key={`a-refaire-${vue}`} videos={aRefaire} vue={vue} maintenant={maintenant} nomDes={nom.des} parPage={8} plus="Voir plus" onCopier={copier} onMasquer={masquer} onRefaire={refaire} />
            ) : (
              <Vide titre="Rien à refaire pour l’instant">Ce qui bat la médiane de son compte dans ta niche, sans actu datée, arrivera ici après le prochain relevé.</Vide>
            )}
          </section>

          <section className="carte bloc-envoyees">
            <div className="bloc-tete">
              <div>
                <h2><Send size={17} className="icone-envoyees" />Les vidéos que tu m’as envoyées</h2>
                <p className="aide">Celles que tu m’as partagées pour cette marque, la plus forte face à la médiane de son compte d’abord.</p>
              </div>
            </div>
            {envoyees.length ? (
              <ListeVideos key={`envoyees-${vue}`} videos={envoyees} vue={vue} maintenant={maintenant} nomDes={nom.des} onCopier={copier} onMasquer={masquer} onRefaire={refaire} />
            ) : (
              <Vide titre="Aucune vidéo envoyée pour cette marque">Envoie-moi le lien d’une vidéo qui t’inspire : elle apparaîtra ici avec ses chiffres.</Vide>
            )}
          </section>

          <section className="carte bloc-outliers">
            <div className="bloc-tete">
              <div>
                <h2>Outliers</h2>
                <p className="aide">{nom.des[0].toUpperCase() + nom.des.slice(1)} qui font au moins ×{veille.seuils.ratio} la médiane de leur compte, le meilleur ratio d’abord. Prends l’idée, pas la vidéo.</p>
              </div>
              <select className="champ tri" value={tri} onChange={(e) => setTri(e.target.value as typeof tri)} aria-label="Trier">
                {TRIS.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}
              </select>
            </div>
            <div className="filtres">
              <div className="bascule">
                <button type="button" aria-pressed={niche} onClick={() => setNiche(true)}>Ma niche <small>{dansLaPeriode.filter(dansNiche).length}</small></button>
                <button type="button" aria-pressed={!niche} onClick={() => setNiche(false)}>Tous <small>{dansLaPeriode.length}</small></button>
              </div>
              <div className="bascule">
                <button type="button" aria-pressed={nonScriptes} onClick={() => setNonScriptes(true)}>Pas scriptés <small>{etape1.filter((p) => !p.scripte).length}</small></button>
                <button type="button" aria-pressed={!nonScriptes} onClick={() => setNonScriptes(false)}>Tous <small>{etape1.length}</small></button>
              </div>
              <div className="bascule">
                {JOURS.map((j) => <button key={j} type="button" aria-pressed={jours === j} onClick={() => setJours(j)}>{j} j</button>)}
              </div>
            </div>
            {visibles.length ? (
              <ListeVideos key={`outliers-${vue}-${niche}-${nonScriptes}-${jours}-${tri}`} videos={visibles} vue={vue} maintenant={maintenant} nomDes={nom.des} onCopier={copier} onMasquer={masquer} onRefaire={refaire} />
            ) : (
              <Vide titre={veille.publications.length ? 'Aucun outlier avec ces filtres' : 'La veille n’a encore rien scanné'}>
                {veille.publications.length ? 'Élargis la période ou passe sur « Tous ».' : `Les ${nom.des} des comptes surveillés arriveront ici deux fois par jour.`}
              </Vide>
            )}
          </section>

          {/* Instagram et TikTok : les vidéos en français trouvées par les recherches de la veille, hors des comptes suivis. */}
          {plateforme !== 'youtube' ? (
            <Fouille
              key={`fouille-${pole}`} plateforme={plateforme} marque={pole} vue={vue} version={version} notifier={notifier} onCopier={copier} onRefaire={refaire}
              surSuivi={(c) => setVeille({ ...veille, comptes: veille.comptes.some((x) => x.handle === c.handle) ? veille.comptes : [...veille.comptes, c] })}
            />
          ) : null}

          <div className="lien-de-cote">
            <button type="button" className="lien-discret" aria-expanded={voirDeCote} aria-controls="videos-de-cote" onClick={() => setVoirDeCote(!voirDeCote)}>
              <EyeOff size={14} aria-hidden="true" />
              {voirDeCote ? 'Cacher les vidéos mises de côté' : `Voir les vidéos mises de côté (${deCote.length})`}
            </button>
          </div>
          {voirDeCote ? (
            <section className="carte bloc-de-cote" id="videos-de-cote">
              <div className="bloc-tete">
                <div>
                  <h2>Mises de côté</h2>
                  <p className="aide">Les vidéos que tu as écartées avec « Pas pour moi ». Elles ne te sont plus proposées ; « Remettre » en fait revenir une.</p>
                </div>
              </div>
              {deCote.length ? (
                <ListeVideos key={`de-cote-${vue}`} videos={deCote} vue={vue} maintenant={maintenant} nomDes={nom.des} onCopier={copier} onMasquer={masquer} onRefaire={refaire} />
              ) : (
                <Vide titre="Rien de côté">Quand une vidéo ne te parle pas, « Pas pour moi » la retire de tes propositions et la range ici.</Vide>
              )}
            </section>
          ) : null}

          {comptesDuPole.length ? (
          <section className="carte bloc-comptes">
            <div className="bloc-tete">
              <div>
                <h2>Comptes d’inspiration</h2>
                <p className="aide">Ceux que tu suis pour cette marque. Ouvre un compte pour voir ses {nom.des} de la plus vue à la moins vue. La médiane sur 90 jours sert de base au ratio.</p>
              </div>
              {formulaire}
            </div>
            <div className="liste-comptes">
              {[...comptesDuPole].sort((a, b) => a.handle.replace(/^\W+/, '').localeCompare(b.handle.replace(/^\W+/, ''))).map((c) => {
                const videos = veille.publications.filter((p) => p.compte === c.handle).sort((a, b) => (triCompte === 'vues' ? b.vues - a.vues : Date.parse(b.date) - Date.parse(a.date)))
                const couleur = marques.find((m) => m.id === c.marque)?.couleur
                const estOuvert = ouvert === c.handle
                return (
                  <div key={c.handle} className={`compte-bloc${estOuvert ? ' ouvert' : ''}`}>
                    <div className="compte-surveille">
                      <span className="initiale" style={couleur ? { borderColor: couleur, color: couleur } : undefined}>{c.handle.replace(/^\W+/, '')[0]?.toUpperCase()}</span>
                      <a href={PROFIL[plateforme](c.handle)} target="_blank" rel="noreferrer noopener" title={c.note || undefined}>@{c.handle}</a>
                      {c.aVerifier ? <span className="jeton-orange" title="Pseudo à confirmer sur le réseau">à vérifier</span> : null}
                      {c.secondaire && c.secondaire !== c.marque ? (() => {
                        const m = marques.find((x) => x.id === c.secondaire)
                        return <i className="pastille-secondaire" style={{ background: m?.couleur }} title={`Sert aussi ${m?.nom ?? c.secondaire}`} aria-label={`Sert aussi ${m?.nom ?? c.secondaire}`} />
                      })() : null}
                      <span className="espace" />
                      <span className="compte-chiffres">
                        {c.abonnes !== null ? <small className="abonnes">{court(c.abonnes)} abonnés</small> : null}
                        <small>{c.mediane90j ? `médiane ${compact(c.mediane90j)}` : c.scanne ? '' : 'pas encore scanné'}</small>
                      </span>
                      {marques.length > 1 ? (
                        <select className="champ choix-pole petite" value={c.marque} onChange={(e) => modifier(c.handle, { marque: e.target.value })} aria-label={`Marque de @${c.handle}`}>
                          {marques.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
                        </select>
                      ) : null}
                      <button type="button" className="puce petite" aria-pressed={c.niche} onClick={() => modifier(c.handle, { niche: !c.niche })} title="Dans ta niche ou non">
                        {c.niche ? 'niche' : 'hors niche'}
                      </button>
                      {videos.length ? (
                        <button type="button" className="outil" aria-expanded={estOuvert} aria-label={`Les ${nom.des} de @${c.handle} par vues`} onClick={() => setOuvert(estOuvert ? null : c.handle)}><ChevronDown size={15} /></button>
                      ) : null}
                      {retirer === c.handle ? (
                        <>
                          <button type="button" className="puce petite danger" onClick={() => modifier(c.handle, { retirer: true })}>Retirer</button>
                          <button type="button" className="puce petite" onClick={() => setRetirer(null)}>Non</button>
                        </>
                      ) : (
                        <button type="button" className="outil" aria-label={`Ne plus surveiller @${c.handle}`} onClick={() => setRetirer(c.handle)}><X size={15} /></button>
                      )}
                    </div>
                    {estOuvert ? (
                      <div className="top-tete">
                        {c.note ? <p className="aide">{c.note}</p> : <span />}
                        <div className="bascule">
                          <button type="button" aria-pressed={triCompte === 'vues'} onClick={() => setTriCompte('vues')}>Plus vues</button>
                          <button type="button" aria-pressed={triCompte === 'recents'} onClick={() => setTriCompte('recents')}>Plus récentes</button>
                        </div>
                      </div>
                    ) : null}
                    {estOuvert ? (
                      <ol className="top-compte">
                        {videos.map((p, k) => (
                          <li key={p.id}>
                            <span className="rang">{k + 1}</span>
                            <b>{compact(p.vues)}</b>
                            <span className="top-legende">
                              {p.inspiration ? <Send size={12} className="marque-envoyee" aria-label="Vidéo que tu as envoyée" /> : null}
                              {p.url ? <a href={p.url} target="_blank" rel="noreferrer noopener">{p.legende || nom.un}</a> : <span>{p.legende}</span>}
                            </span>
                            <small>{dateCourte.format(new Date(p.date))}</small>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>
          ) : null}
        </>
      )}
      {fenetre ? <FenetreRefaire p={fenetre} profil={pole} fermer={() => { setFenetre(null); rafraichirRemakes() }} surStatut={surStatut} /> : null}
    </>
  )
}
