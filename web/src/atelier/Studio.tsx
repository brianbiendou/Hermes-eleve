// Studio : revue des vidéos montées par Claude (versions, retours horodatés, dessin, transcription).
import { ArrowLeft, CalendarCheck, ChartGantt, Clapperboard, Copy, LoaderCircle, Send, Sparkles, TriangleAlert, Video, X } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { api, formatDuree, media, type Commentaire, type Projet, type Version } from './api'
import { copier, Entete, PucePole, PuceStatut, Telecharger, Vide } from './components/commun'
import { aller, useEtat, usePreference, useProjet, useProjetsDuFiltre } from './etat'
import { Commandes, Scene } from './studio/Lecteur'
import Compositeur, { BROUILLON_VIDE, type Brouillon, type Passage } from './studio/Compositeur'
import FenetreProgrammer from './studio/FenetreProgrammer'
import PanneauRush from './studio/PanneauRush'
import { exporterImage, useDessin } from './studio/dessin'
import Navigation, { lienStudio, trierVideos } from './studio/Navigation'
import { cibleDeSaisie, construirePrompt, dateVersion, formatImage, formatPrecis, pluriel, versionSuivante } from './studio/outils'
import PanneauRetours, { type FiltreRetours, type RecapPrecedente } from './studio/PanneauRetours'
import ToutesVideos from './studio/ToutesVideos'
import Transcription from './studio/Transcription'
import { useLecteur, useTempsDerive } from './studio/useLecteur'

export default function Studio({ slug, version }: { slug?: string; version?: string }) {
  if (!slug) return <AccueilStudio />
  return <StudioProjet key={slug} slug={slug} version={version} />
}

// ---------- Aucun projet choisi : les vidéos à revoir ----------
function AccueilStudio() {
  const { etat } = useEtat()
  const projets = useProjetsDuFiltre()
  const montees = trierVideos(projets.filter((p) => p.versions.length > 0))
  const enMontage = projets.filter((p) => p.statut === 'montage' && p.versions.length === 0)

  return (
    <div className="page-int st-accueil">
      <a href="#/contenu/projets" className="bouton petit fantome st-retour-lien">
        <ArrowLeft size={14} /> Projets
      </a>
      <Entete titre="Studio" sous="Toutes les vidéos montées par Claude, lues sur ton PC. Celles à revoir d’abord : ouvre-en une pour lui laisser tes retours." />
      {!etat ? (
        <p className="discret">Chargement…</p>
      ) : montees.length === 0 ? null : (
        <section className="pile">
        <h2>À revoir dans le Studio</h2>
        <div className="liste">
          {montees.map((p) => (
            <a key={p.slug} href={lienStudio(p.slug)} className="ligne-liste st-ligne-video">
              <div className="principal">
                <b>{p.titre}</b>
                <span className="discret" style={{ fontSize: 12 }}>
                  {pluriel(p.versions.length, 'version', 'versions')}, dernière {p.versions.at(-1)}
                  {p.commentairesOuverts ? ` · ${pluriel(p.commentairesOuverts, 'retour ouvert', 'retours ouverts')}` : ''}
                </span>
              </div>
              <PucePole id={p.pole} />
              <PuceStatut statut={p.statut} />
            </a>
          ))}
        </div>
        </section>
      )}
      {enMontage.length > 0 && (
        <section className="pile">
          <h2>En cours de montage</h2>
          <div className="liste">
            {enMontage.map((p) => (
              <a key={p.slug} href={`#/contenu/projets/${encodeURIComponent(p.slug)}/montage`} className="ligne-liste st-ligne-video">
                <LoaderCircle size={15} className="st-tourne" color="var(--alerte)" />
                <div className="principal">
                  <b>{p.titre}</b>
                  <span className="discret" style={{ fontSize: 12 }}>
                    Claude monte la vidéo, elle apparaîtra dans le Studio dès qu’elle est rendue.
                  </span>
                </div>
                <PucePole id={p.pole} />
              </a>
            ))}
          </div>
        </section>
      )}
      <ToutesVideos />
    </div>
  )
}

function PageSimple({ href, nom, children }: { href: string; nom: string; children: ReactNode }) {
  return (
    <div className="page-int st-accueil">
      <a href={href} className="bouton petit fantome st-retour-lien">
        <ArrowLeft size={14} /> {nom}
      </a>
      {children}
    </div>
  )
}

// ---------- Un projet : chargement, version affichée, arrivée d'une nouvelle version ----------
const cleVersion = (v: Version) => `${v.nom}:${v.taille ?? 0}:${v.date ?? ''}`

function StudioProjet({ slug, version }: { slug: string; version?: string }) {
  const { projet, erreur, recharger } = useProjet(slug)
  const [recherche, setRecherche] = useState('')
  // Dernière version connue à l'ouverture : elle reste affichée par défaut même si Claude en livre une autre.
  const [initiale, setInitiale] = useState<string | null>(null)
  const [stable, setStable] = useState<string | null>(null)
  const [vue, setVue] = useState<string | null>(null)
  const suivi = useRef<{ cle: string; depuis: number } | null>(null)

  const derniere = projet?.versionsDetail.at(-1) ?? null
  if (projet && initiale === null) setInitiale(derniere?.nom ?? '')
  const nomAffiche = version ?? (initiale || derniere?.nom)
  const numeroInitial = initiale ? Number(initiale.slice(1)) : 0
  const candidate = derniere && initiale !== null && derniere.numero > numeroInitial ? derniere : null
  if (candidate && candidate.nom === nomAffiche && vue !== candidate.nom) setVue(candidate.nom)

  // Une version n'est annoncée qu'une fois son fichier stable (Claude peut encore être en train de l'écrire).
  const cleCandidate = candidate ? cleVersion(candidate) : null
  const nonVide = Boolean(candidate?.taille)
  const dejaVue = vue !== null && vue === candidate?.nom
  useEffect(() => {
    if (!cleCandidate || dejaVue) return
    if (suivi.current?.cle !== cleCandidate) suivi.current = { cle: cleCandidate, depuis: Date.now() }
    const reste = 2000 - (Date.now() - suivi.current.depuis)
    if (reste <= 0 && nonVide) {
      setStable(cleCandidate)
      return
    }
    // Pas d'écriture depuis 2 s ? On relit le projet pour le vérifier.
    const id = window.setTimeout(recharger, reste > 0 ? reste + 500 : 3000)
    return () => clearTimeout(id)
  }, [cleCandidate, dejaVue, nonVide, projet, recharger])

  const nouvelle = candidate && stable === cleCandidate && vue !== candidate.nom && candidate.nom !== nomAffiche ? candidate.nom : null

  if (!projet) {
    if (erreur)
      return (
        <PageSimple href="#/contenu/studio" nom="Studio">
          <p className="erreur" role="alert">
            Impossible d’ouvrir ce projet : {erreur}
          </p>
          <button type="button" className="bouton" style={{ justifySelf: 'start' }} onClick={recharger}>
            Réessayer
          </button>
        </PageSimple>
      )
    return (
      <PageSimple href="#/contenu/studio" nom="Studio">
        <p className="discret">Chargement du projet…</p>
      </PageSimple>
    )
  }

  if (!projet.versionsDetail.length) {
    return (
      <PageSimple href={`#/contenu/projets/${encodeURIComponent(slug)}`} nom={projet.titre}>
        <Entete titre={projet.titre} sous="Studio" />
        <Vide>
          <Clapperboard size={22} color="var(--texte-2)" />
          <p>Claude n’a pas encore livré de version. Lance le montage depuis le Recorder ou le projet.</p>
          <div className="rangee">
            <a href={`#/contenu/recorder/${encodeURIComponent(slug)}`} className="bouton">
              <Video size={14} /> Recorder
            </a>
            <a href={`#/contenu/projets/${encodeURIComponent(slug)}/montage`} className="bouton principal">
              <Clapperboard size={14} /> Ouvrir le projet
            </a>
          </div>
        </Vide>
      </PageSimple>
    )
  }

  const v = projet.versionsDetail.find((x) => x.nom === nomAffiche)
  if (!v) {
    const d = projet.versionsDetail.at(-1)!
    return (
      <PageSimple href={`#/contenu/projets/${encodeURIComponent(slug)}`} nom={projet.titre}>
        <p className="erreur" role="alert">
          La version {nomAffiche} n’existe pas pour ce projet.
        </p>
        <a href={lienStudio(slug, d.nom)} className="bouton" style={{ justifySelf: 'start' }}>
          Voir la {d.nom}
        </a>
      </PageSimple>
    )
  }

  return (
    <VueVersion
      key={v.nom}
      projet={projet}
      version={v}
      erreurChargement={erreur}
      recharger={recharger}
      nouvelle={nouvelle}
      onFermerNouvelle={() => setVue(nouvelle)}
      recherche={recherche}
      setRecherche={setRecherche}
    />
  )
}

// ---------- La revue d'une version ----------
function VueVersion({
  projet,
  version,
  erreurChargement,
  recharger,
  nouvelle,
  onFermerNouvelle,
  recherche,
  setRecherche,
}: {
  projet: Projet
  version: Version
  erreurChargement: string | null
  recharger: () => void
  nouvelle: string | null
  onFermerNouvelle: () => void
  recherche: string
  setRecherche: (s: string) => void
}) {
  const { toast } = useEtat()
  const lecteur = useLecteur()
  const dessin = useDessin()
  const [brouillon, setBrouillon] = useState<Brouillon>(BROUILLON_VIDE)
  const [envoi, setEnvoi] = useState(false)
  const [erreurAjout, setErreurAjout] = useState<string | null>(null)
  const [envoiClaude, setEnvoiClaude] = useState(false)
  const [onglet, setOnglet] = usePreference<'retours' | 'transcription'>('studio.onglet', 'retours')
  const [filtre, setFiltre] = usePreference<FiltreRetours>('studio.filtre', 'ouverts')
  const [choisi, setChoisi] = useState<string | null>(null)
  const [occupes, setOccupes] = useState<ReadonlySet<string>>(new Set())
  // Fenêtre ouverte au-dessus du Studio : ses raccourcis clavier se taisent.
  const [fenetre, setFenetre] = useState<'programmer' | 'rush' | null>(null)
  const refTexte = useRef<HTMLTextAreaElement>(null)

  const slug = projet.slug
  const commentaires = projet.revues[version.nom]?.commentaires ?? []
  const ouverts = commentaires.filter((c) => c.statut === 'ouvert').length
  const src = media(version.fichier) + (version.date ? `?v=${encodeURIComponent(version.date)}` : '')
  const ratioDefaut = projet.format === 'long' ? 16 / 9 : 9 / 16
  const format = lecteur.dimensions ? formatImage(lecteur.dimensions.largeur, lecteur.dimensions.hauteur) : projet.format === 'long' ? '16:9' : '9:16'
  const index = projet.versionsDetail.findIndex((x) => x.nom === version.nom)
  const avant = index > 0 ? projet.versionsDetail[index - 1] : null
  const precedente: RecapPrecedente | null = avant
    ? {
        nom: avant.nom,
        total: projet.revues[avant.nom]?.commentaires.length ?? 0,
        resolus: projet.revues[avant.nom]?.commentaires.filter((c) => c.statut === 'resolu').length ?? 0,
      }
    : null

  // Lancer la lecture ou quitter l'image dessinée referme le mode Dessin : le tracé reste attaché à son image.
  const { actif: dessinActif, setActif: setDessinActif } = dessin
  const loinDuDessin = useTempsDerive(lecteur.horloge, (t) => dessin.ancre != null && Math.abs(t - dessin.ancre) >= 0.04)
  useEffect(() => {
    if (dessinActif && (lecteur.enLecture || loinDuDessin)) setDessinActif(false)
  }, [lecteur.enLecture, loinDuDessin, dessinActif, setDessinActif])

  const basculerDessin = useCallback(() => {
    if (dessin.actif) {
      dessin.setActif(false)
      return
    }
    lecteur.pause()
    if (dessin.traits.length && dessin.ancre != null && Math.abs(lecteur.horloge.lire() - dessin.ancre) > 0.04) lecteur.allerA(dessin.ancre)
    dessin.setActif(true)
  }, [dessin, lecteur])

  const revoirDessin = () => {
    if (dessin.ancre == null) return
    lecteur.pause()
    lecteur.allerA(dessin.ancre)
  }

  const ecrire = () => {
    lecteur.pause()
    refTexte.current?.focus()
  }

  const ajouter = async () => {
    const texte = brouillon.texte.trim()
    if (envoi || (!texte && !brouillon.filtre && !dessin.traits.length)) return
    setEnvoi(true)
    setErreurAjout(null)
    try {
      let t = brouillon.passage?.t ?? lecteur.horloge.lire()
      let image: string | undefined
      if (dessin.traits.length) {
        const ancre = dessin.ancre ?? t
        const video = lecteur.video()
        if (!video) throw new Error('Le lecteur n’est pas prêt')
        await lecteur.positionnerEtAttendre(ancre)
        image = await exporterImage(video, dessin.traits)
        if (!brouillon.passage) t = ancre
      }
      await api.ajouterCommentaire(slug, version.nom, {
        t: Math.round(t * 1000) / 1000,
        ...(brouillon.passage ? { fin: brouillon.passage.fin, mots: brouillon.passage.mots } : {}),
        texte,
        ...(image ? { dessin: image } : {}),
        ...(brouillon.filtre ? { filtre: brouillon.filtre } : {}),
      })
      setBrouillon(BROUILLON_VIDE)
      dessin.effacer()
      dessin.setActif(false)
      if (filtre === 'resolus') setFiltre('ouverts')
      toast(`Retour ajouté à ${formatPrecis(t)}`)
      recharger()
    } catch (e) {
      setErreurAjout(`Le retour n’a pas été ajouté : ${(e as Error).message}`)
    } finally {
      setEnvoi(false)
    }
  }

  const marquer = (id: string, oui: boolean) =>
    setOccupes((s) => {
      const n = new Set(s)
      if (oui) n.add(id)
      else n.delete(id)
      return n
    })

  const changerStatut = async (c: Commentaire, statut: Commentaire['statut']) => {
    marquer(c.id, true)
    try {
      await api.majCommentaire(slug, version.nom, c.id, { statut })
      recharger()
    } catch (e) {
      toast(`Modification impossible : ${(e as Error).message}`)
    } finally {
      marquer(c.id, false)
    }
  }

  const supprimer = async (c: Commentaire) => {
    marquer(c.id, true)
    try {
      await api.supprimerCommentaire(slug, version.nom, c.id)
      toast('Retour supprimé')
      recharger()
    } catch (e) {
      toast(`Suppression impossible : ${(e as Error).message}`)
    } finally {
      marquer(c.id, false)
    }
  }

  const allerAuRetour = useCallback(
    (c: Commentaire) => {
      lecteur.pause()
      lecteur.allerA(c.t)
      setChoisi(c.id)
    },
    [lecteur],
  )

  const surRepere = useCallback(
    (c: Commentaire) => {
      allerAuRetour(c)
      setOnglet('retours')
      if ((filtre === 'ouverts' && c.statut !== 'ouvert') || (filtre === 'resolus' && c.statut !== 'resolu')) setFiltre('tous')
    },
    [allerAuRetour, filtre, setFiltre, setOnglet],
  )

  const commenterPassage = (p: Passage) => {
    setBrouillon((b) => ({ ...b, passage: p }))
    lecteur.pause()
    lecteur.allerA(p.t)
    refTexte.current?.focus()
  }

  const envoyerAClaude = async () => {
    setEnvoiClaude(true)
    try {
      await api.envoyerAClaude(`/revue ${slug} ${version.nom}`)
      toast(`Retours envoyés à Claude, il prépare la ${versionSuivante(projet)}`)
    } catch (e) {
      toast(`Envoi impossible : ${(e as Error).message}`)
    } finally {
      setEnvoiClaude(false)
    }
  }

  const copierPrompt = async () => {
    const ok = await copier(construirePrompt(projet, version, commentaires))
    toast(ok ? 'Prompt copié, tu peux le coller dans Claude' : 'Le navigateur a refusé la copie')
  }

  // Raccourcis clavier, muets quand tu écris dans un champ ou dans le terminal.
  const surTouche = useEffectEvent((e: KeyboardEvent) => {
    if (fenetre || e.defaultPrevented || e.altKey || e.metaKey || cibleDeSaisie(e.target)) return
    if (e.ctrlKey) {
      if (dessin.actif && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        dessin.annuler()
      }
      return
    }
    const cible = e.target instanceof HTMLElement ? e.target : null
    switch (e.key) {
      case ' ': {
        // Au clavier (focus visible), Espace garde son rôle sur les boutons et les liens.
        if (cible?.matches('button, a[href]') && cible.matches(':focus-visible')) return
        e.preventDefault()
        if (cible?.matches('button, a[href]')) cible.blur()
        if (!e.repeat) lecteur.basculer()
        return
      }
      case ',':
        e.preventDefault()
        lecteur.image(-1)
        return
      case '.':
        e.preventDefault()
        lecteur.image(1)
        return
      case 'ArrowLeft':
      case 'ArrowRight':
        e.preventDefault()
        lecteur.decaler((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1))
        return
      case 'd':
      case 'D':
        if (!e.repeat) basculerDessin()
        return
      case 'c':
      case 'C':
        e.preventDefault()
        ecrire()
        return
      case 'm':
      case 'M':
        lecteur.basculerSon()
        return
      case 'Escape':
        if (dessin.actif) dessin.setActif(false)
        else setChoisi(null)
        return
    }
  })
  useEffect(() => {
    const f = (e: KeyboardEvent) => surTouche(e)
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [])

  return (
    <div className="st-studio">
      <header className="st-entete">
        <a href={`#/contenu/projets/${encodeURIComponent(slug)}`} className="bouton petit fantome" title="Retour au projet">
          <ArrowLeft size={14} /> Projet
        </a>
        <div className="st-titres">
          <h1 title={projet.titre}>{projet.titre}</h1>
          <div className="st-meta">
            <span className="st-badge-version">{version.nom}</span>
            <span>{format}</span>
            <span className="mono">{lecteur.duree ? formatDuree(lecteur.duree) : '…'}</span>
            {version.date && <span>Version du {dateVersion(version.date)}</span>}
          </div>
        </div>
        <select
          id="studio-version"
          className="champ st-choix-version"
          value={version.nom}
          aria-label="Version affichée"
          onChange={(e) => aller('studio', slug, e.target.value)}
        >
          {[...projet.versionsDetail].reverse().map((x) => (
            <option key={x.nom} value={x.nom}>
              {x.nom} · {dateVersion(x.date)}
            </option>
          ))}
        </select>
        <div className="rangee st-serre">
          <Telecharger chemin={version.fichier} nom={`${slug}-${version.nom}.mp4`} petit={false} />
          <button
            type="button"
            className="bouton"
            onClick={() => {
              lecteur.pause()
              setFenetre('rush')
            }}
            title="La timeline du montage : actions, pistes, mots, retraits, aperçu et rendu"
          >
            <ChartGantt size={14} /> <span className="st-libelle-long">Voir le rush</span><span className="st-libelle-court">Rush</span>
          </button>
          <button type="button" className="bouton" onClick={copierPrompt} disabled={!ouverts} title={ouverts ? 'Copier les retours ouverts sous forme de prompt' : 'Aucun retour ouvert'}>
            <Copy size={14} /> Copier le prompt
          </button>
          <button
            type="button"
            className="bouton principal"
            onClick={envoyerAClaude}
            disabled={!ouverts || envoiClaude}
            title={ouverts ? `Claude applique les retours et rend la ${versionSuivante(projet)}` : 'Aucun retour ouvert sur cette version'}
          >
            {envoiClaude ? <LoaderCircle size={14} className="st-tourne" /> : <Send size={14} />} Envoyer à Claude ({ouverts})
          </button>
          <button
            type="button"
            className="bouton"
            onClick={() => setFenetre('programmer')}
            disabled={ouverts > 0}
            title={ouverts ? 'Des retours sont encore ouverts sur cette version' : `Choisis tes réseaux et le moment : Claude prépare légendes et hashtags, puis programme la ${version.nom}`}
          >
            <CalendarCheck size={14} /> Programmer
          </button>
        </div>
      </header>

      {nouvelle && (
        <div className="st-bandeau" role="status">
          <Sparkles size={15} color="var(--cyan)" />
          <span>
            <b>{nouvelle} est prête.</b> <span className="second">Claude a livré une nouvelle version.</span>
          </span>
          <span className="st-espace" />
          <button type="button" className="bouton petit principal" onClick={() => aller('studio', slug, nouvelle)}>
            Voir la {nouvelle}
          </button>
          <button type="button" className="bouton petit fantome icone" aria-label="Masquer l’annonce" onClick={onFermerNouvelle}>
            <X size={14} />
          </button>
        </div>
      )}
      {erreurChargement && (
        <div className="st-bandeau erreur-bandeau" role="alert">
          <TriangleAlert size={15} color="var(--alerte)" />
          <span>Mise à jour impossible : {erreurChargement}</span>
          <span className="st-espace" />
          <button type="button" className="bouton petit" onClick={recharger}>
            Réessayer
          </button>
        </div>
      )}

      <div className="st-corps">
        <Navigation projet={projet} version={version} nouvelle={nouvelle} recherche={recherche} setRecherche={setRecherche} />

        <section className="st-centre" aria-label="Lecteur et saisie des retours">
          <Scene
            lecteur={lecteur}
            src={src}
            ratioDefaut={ratioDefaut}
            dessin={dessin}
            surImage={<Telecharger chemin={version.fichier} nom={`${slug}-${version.nom}.mp4`} />}
          />
          <Commandes lecteur={lecteur} commentaires={commentaires} dessin={dessin} onBasculerDessin={basculerDessin} onRepere={surRepere} />
          <Compositeur
            horloge={lecteur.horloge}
            brouillon={brouillon}
            setBrouillon={setBrouillon}
            dessin={dessin}
            envoi={envoi}
            erreur={erreurAjout}
            refTexte={refTexte}
            onAjouter={ajouter}
            onSaisie={() => {
              if (lecteur.enLecture) lecteur.pause()
            }}
            onRevoirDessin={revoirDessin}
          />
        </section>

        <aside className="st-droite" aria-label="Retours et transcription">
          <div className="onglets st-onglets" role="tablist">
            <button type="button" role="tab" id="st-onglet-retours" aria-controls="st-panneau-retours" aria-selected={onglet === 'retours'} onClick={() => setOnglet('retours')}>
              Retours {commentaires.length > 0 && <span className="mono discret">{ouverts}</span>}
            </button>
            <button
              type="button"
              role="tab"
              id="st-onglet-transcription"
              aria-controls="st-panneau-transcription"
              aria-selected={onglet === 'transcription'}
              onClick={() => setOnglet('transcription')}
            >
              Transcription
            </button>
          </div>
          <div role="tabpanel" id="st-panneau-retours" aria-labelledby="st-onglet-retours" className="st-onglet-contenu" hidden={onglet !== 'retours'}>
            <PanneauRetours
              commentaires={commentaires}
              horloge={lecteur.horloge}
              filtre={filtre}
              setFiltre={setFiltre}
              choisi={choisi}
              occupes={occupes}
              precedente={precedente}
              onAller={allerAuRetour}
              onStatut={changerStatut}
              onSupprimer={supprimer}
            />
          </div>
          <div role="tabpanel" id="st-panneau-transcription" aria-labelledby="st-onglet-transcription" className="st-onglet-contenu" hidden={onglet !== 'transcription'}>
            <Transcription
              version={version}
              horloge={lecteur.horloge}
              commentaires={commentaires}
              visible={onglet === 'transcription'}
              onAller={lecteur.allerA}
              onCommenter={commenterPassage}
            />
          </div>
        </aside>
      </div>
      {fenetre === 'programmer' && <FenetreProgrammer projet={projet} version={version} onFermer={() => setFenetre(null)} />}
      {fenetre === 'rush' && <PanneauRush slug={slug} titre={projet.titre} version={version.nom} onFermer={() => setFenetre(null)} />}
    </div>
  )
}
