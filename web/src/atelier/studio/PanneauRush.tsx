// « Voir le rush » : demi-panneau à droite (plein écran sur téléphone) qui montre comment Claude a monté la vidéo.
// En haut la vidéo et la liste des actions horodatées, en bas la timeline par pistes. Tu choisis des éléments ou
// des mots, les retire (barrés, réversibles), lance un aperçu 1080p, le rendu final, ou demande un changement à Claude.
import { Archive, Eye, LoaderCircle, Pause, Play, Rocket, RotateCcw, Send, Trash2, TriangleAlert, Undo2, WandSparkles, X } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type KeyboardEvent as ToucheReact } from 'react'
import Avancement from '../../components/Avancement'
import { annulerTravail, travailActif, useTravail, type Travail } from '../../travaux'
import { usePreference, useEtat } from '../etat'
import { cibleDeSaisie } from './outils'
import {
  chrono,
  demanderIA,
  ecrireRetraits,
  lancerRendu,
  lireRush,
  normaliserRush,
  PISTES,
  pluriel,
  secondes,
  urlMedia,
  type ActionRush,
  type ElementRush,
  type PisteRush,
  type ReponseRush,
  type Retraits,
  type Rush,
} from './rush'
import TexteRush from './TexteRush'
import TimelineRush from './TimelineRush'
import { useLecteur, useTempsDerive, type Horloge } from './useLecteur'
import './rush.css'

const COMPTES: Record<PisteRush, [string, string]> = {
  video: ['plan', 'plans'],
  motion: ['animation', 'animations'],
  texte: ['texte', 'textes'],
  bruits: ['bruit', 'bruits'],
  musique: ['musique', 'musiques'],
}

const basculer = <T,>(s: ReadonlySet<T>, v: T) => {
  const n = new Set(s)
  if (n.has(v)) n.delete(v)
  else n.add(v)
  return n
}
const unir = <T,>(a: T[], b: Iterable<T>) => [...new Set([...a, ...b])]

function useTelephone() {
  const requete = '(max-width: 760px)'
  const [oui, setOui] = useState(() => window.matchMedia?.(requete).matches ?? false)
  useEffect(() => {
    const m = window.matchMedia?.(requete)
    if (!m) return
    const f = () => setOui(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return oui
}

export default function PanneauRush({ slug, titre, version, onFermer }: {
  slug: string
  titre: string
  version?: string | null
  onFermer: () => void
}) {
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const [reponse, setReponse] = useState<ReponseRush | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [rev, setRev] = useState(0)

  const charger = useCallback(async () => {
    try {
      setReponse(await lireRush(slug))
      setErreur(null)
      setRev((r) => r + 1)
    } catch (e) {
      setErreur((e as Error).message)
    }
  }, [slug])
  useEffect(() => {
    charger()
  }, [charger])
  const rush = useMemo(() => (reponse ? normaliserRush(reponse) : null), [reponse])

  // Focus dans le panneau à l'ouverture, rendu à l'élément d'avant à la fermeture ; Tab boucle dedans.
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null
    ref.current?.focus()
    return () => avant?.focus?.()
  }, [])
  const garderFocus = (e: ToucheReact) => {
    if (e.key !== 'Tab' || !ref.current) return
    const elements = [...ref.current.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]), a[href], input:not([disabled]), textarea, [tabindex="0"]')]
    if (!elements.length) return
    if (e.shiftKey && (document.activeElement === elements[0] || document.activeElement === ref.current)) {
      e.preventDefault()
      elements.at(-1)!.focus()
    } else if (!e.shiftKey && document.activeElement === elements.at(-1)) {
      e.preventDefault()
      elements[0].focus()
    }
  }
  // Échap ferme (si rien n'est choisi), avant que les raccourcis de la page ne le voient.
  const echap = useRef<() => boolean>(() => false)
  const fermer = useEffectEvent(() => {
    if (!echap.current()) onFermer()
  })
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      fermer()
    }
    window.addEventListener('keydown', f, true)
    return () => window.removeEventListener('keydown', f, true)
  }, [])

  const fichier = rush?.version ?? version
  return (
    <>
      <div className="rush-voile" onMouseDown={onFermer} aria-hidden="true" />
      <div ref={ref} className="rush" role="dialog" aria-modal="true" aria-labelledby={`${id}-titre`} tabIndex={-1} onKeyDown={garderFocus}>
        <header className="rush-tete">
          <span className="rush-fichier mono">{fichier ? `${fichier}.mp4` : 'rush'}</span>
          <h2 id={`${id}-titre`} title={titre}>
            <span className="discret">Rush · </span>
            {titre}
          </h2>
          <span className="rush-espace" />
          <button type="button" className="bouton petit fantome icone" aria-label="Fermer le rush" title="Fermer (Échap)" onClick={onFermer}>
            <X size={15} />
          </button>
        </header>
        {erreur && !reponse ? (
          <div className="rush-etat" role="alert">
            <TriangleAlert size={22} color="var(--alerte)" />
            <h3>Le rush ne se lit pas</h3>
            <p className="second">{erreur}</p>
            <button type="button" className="bouton" onClick={charger}>
              <RotateCcw size={14} /> Réessayer
            </button>
          </div>
        ) : !reponse ? (
          <div className="rush-etat discret" role="status">
            <LoaderCircle size={18} className="st-tourne" /> Lecture du montage…
          </div>
        ) : !rush ? (
          <div className="rush-etat rush-indispo">
            <Archive size={24} color="var(--texte-2)" />
            <h3>Le montage de cette vidéo n’est plus sur le PC</h3>
            <p className="second">
              {reponse.raison || 'La vidéo est programmée : Hermes a supprimé son dossier de montage pour libérer de la place, et le rush ne se revoit que tant qu’il existe.'}
            </p>
            <p className="discret">La vidéo finale, elle, se lit toujours dans le Studio.</p>
            <button type="button" className="bouton" onClick={onFermer}>
              Fermer
            </button>
          </div>
        ) : (
          <Atelier key={slug} slug={slug} rush={rush} rev={rev} recharger={charger} echap={echap} />
        )}
      </div>
    </>
  )
}

function TempsBadge({ horloge }: { horloge: Horloge }) {
  const t = useTempsDerive(horloge, chrono)
  return <span className="rush-temps mono">{t}</span>
}

function ListeActions({ actions, horloge, elementsRetires, choisis, onAction }: {
  actions: ActionRush[]
  horloge: Horloge
  elementsRetires: ReadonlySet<string>
  choisis: ReadonlySet<string>
  onAction: (a: ActionRush, ajouter: boolean) => void
}) {
  const refListe = useRef<HTMLOListElement>(null)
  const interaction = useRef(0)
  const active = useTempsDerive(horloge, (t) => {
    let k = -1
    for (let i = 0; i < actions.length && actions[i].t <= t + 1e-3; i++) k = i
    return k
  })
  useEffect(() => {
    const liste = refListe.current
    const el = active >= 0 ? liste?.children[active] : null
    if (!liste || !(el instanceof HTMLElement) || Date.now() - interaction.current < 3000) return
    if (el.offsetTop < liste.scrollTop || el.offsetTop + el.offsetHeight > liste.scrollTop + liste.clientHeight) liste.scrollTop = Math.max(0, el.offsetTop - liste.clientHeight * 0.3)
  }, [active])
  if (!actions.length) return <p className="rush-vide-liste discret">Claude n’a pas décrit ses actions pour ce montage.</p>
  return (
    <ol className="rush-actions" ref={refListe} onWheel={() => (interaction.current = Date.now())}>
      {actions.map((a, k) => (
        <li key={`${a.t}-${k}`}>
          <button
            type="button"
            className={`rush-action${k === active ? ' active' : ''}${a.element && elementsRetires.has(a.element) ? ' retire' : ''}${a.element && choisis.has(a.element) ? ' choisi' : ''}`}
            aria-current={k === active ? 'true' : undefined}
            onClick={(e) => {
              interaction.current = Date.now()
              onAction(a, e.shiftKey || e.ctrlKey || e.metaKey)
            }}
          >
            <span className="rush-action-t mono">{secondes(a.t)}</span>
            <span className="rush-action-texte">{a.texte}</span>
          </button>
        </li>
      ))}
    </ol>
  )
}

function Atelier({ slug, rush, rev, recharger, echap }: {
  slug: string
  rush: Rush
  rev: number
  recharger: () => Promise<void>
  echap: { current: () => boolean }
}) {
  const { toast } = useEtat()
  const lecteur = useLecteur()
  const { allerA, horloge } = lecteur
  const telephone = useTelephone()
  const [onglet, setOnglet] = usePreference<'actions' | 'texte'>('rush.onglet', 'actions')
  const [retraits, setRetraits] = useState<Retraits>(rush.retraits)
  const [sauvegarde, setSauvegarde] = useState<'ok' | 'en-cours' | 'erreur'>('ok')
  const aSauver = useRef(false)
  const [selEl, setSelEl] = useState<ReadonlySet<string>>(new Set())
  const [selMots, setSelMots] = useState<ReadonlySet<number>>(new Set())
  const [vue, setVue] = useState<'avant' | 'apercu'>('avant')
  const [ia, setIa] = useState(false)
  const [consigne, setConsigne] = useState('')
  const [lancement, setLancement] = useState<'apercu' | 'final' | 'ia' | null>(null)
  const [idTravail, setIdTravail] = useState<string | null>(rush.travail)
  const suivi = useTravail(idTravail)
  // Un rendu ou Claude travaille sur ce montage : rien d'autre ne part, et les retraits attendent la fin.
  const occupe = travailActif(suivi.travail) || lancement !== null
  // L'aperçu rendu ne suit plus les retraits dès qu'ils changent (le serveur ne le rend plus non plus).
  const [apercuPerime, setApercuPerime] = useState(false)
  const refConsigne = useRef<HTMLTextAreaElement>(null)

  const elements = useMemo(() => new Map(PISTES.flatMap((p) => rush.pistes[p].map((e) => [e.id, { e, p }] as const))), [rush])
  const motsParId = useMemo(() => new Map(rush.mots.map((m) => [m.i, m])), [rush])
  const elRetires = useMemo(() => new Set(retraits.elements), [retraits])
  const motsRetires = useMemo(() => new Set(retraits.mots), [retraits])

  // Retraits rangés sur le disque peu après chaque changement (montage/retraits.json, côté serveur).
  const modifier = (f: (r: Retraits) => Retraits) => {
    if (occupe) {
      toast('Un rendu ou Claude travaille sur ce montage : attends la fin pour changer tes retraits')
      return
    }
    aSauver.current = true
    setRetraits(f)
    setApercuPerime(true)
    setVue('avant')
  }
  useEffect(() => setApercuPerime(false), [rush.apercu])
  useEffect(() => {
    if (!aSauver.current) return
    setSauvegarde('en-cours')
    const t = window.setTimeout(async () => {
      try {
        await ecrireRetraits(slug, retraits)
        aSauver.current = false
        setSauvegarde('ok')
      } catch (e) {
        setSauvegarde('erreur')
        toast(`Retraits non enregistrés : ${(e as Error).message}`)
      }
    }, 350)
    return () => clearTimeout(t)
  }, [retraits, slug, toast])
  const sauverMaintenant = async () => {
    if (!aSauver.current) return
    await ecrireRetraits(slug, retraits)
    aSauver.current = false
    setSauvegarde('ok')
  }
  // Timeline relue (après un rendu ou une demande à Claude) : les retraits et la sélection suivent ce qui existe encore.
  useEffect(() => {
    if (!aSauver.current) setRetraits(rush.retraits)
    const ids = new Set(PISTES.flatMap((p) => rush.pistes[p].map((e) => e.id)))
    const mots = new Set(rush.mots.map((m) => m.i))
    setSelEl((s) => ([...s].every((i) => ids.has(i)) ? s : new Set([...s].filter((i) => ids.has(i)))))
    setSelMots((s) => ([...s].every((i) => mots.has(i)) ? s : new Set([...s].filter((i) => mots.has(i)))))
  }, [rush])

  // Panneau fermé juste après un changement : il part quand même.
  const derniers = useRef(retraits)
  derniers.current = retraits
  useEffect(
    () => () => {
      if (aSauver.current) ecrireRetraits(slug, derniers.current).catch(() => {})
    },
    [slug],
  )

  // ---------- Aller à un instant de la timeline ----------
  // Les temps de la timeline sont ceux du montage d'avant : depuis l'aperçu, on revient d'abord sur « Avant ».
  const vueRef = useRef(vue)
  vueRef.current = vue
  const enAttente = useRef<number | null>(null)
  const aller = useCallback(
    (t: number) => {
      if (vueRef.current === 'apercu') {
        enAttente.current = t
        setVue('avant')
      } else allerA(t)
    },
    [allerA],
  )
  useEffect(() => {
    if (vue !== 'avant' || !lecteur.pret || enAttente.current == null) return
    allerA(enAttente.current)
    enAttente.current = null
  }, [vue, lecteur.pret, allerA])

  // ---------- Sélection ----------
  const cliquerElement = useCallback(
    (e: ElementRush, ajouter: boolean) => {
      aller(e.debut + 0.001)
      if (ajouter) setSelEl((s) => basculer(s, e.id))
      else {
        setSelEl(new Set([e.id]))
        setSelMots(new Set())
      }
    },
    [aller],
  )
  const cliquerAction = (a: ActionRush, ajouter: boolean) => {
    aller(a.t + 0.001)
    if (!a.element || !elements.has(a.element)) return
    if (ajouter) setSelEl((s) => basculer(s, a.element!))
    else {
      setSelEl(new Set([a.element]))
      setSelMots(new Set())
    }
  }
  const choisirMots = useCallback((ids: number[], mode: 'remplacer' | 'ajouter' | 'basculer') => {
    if (mode === 'remplacer') {
      setSelMots(new Set(ids))
      setSelEl(new Set())
    } else if (mode === 'ajouter') setSelMots((s) => new Set([...s, ...ids]))
    else setSelMots((s) => ids.reduce((acc, i) => basculer(acc, i), s))
  }, [])
  const viderSelection = () => {
    setSelEl(new Set())
    setSelMots(new Set())
  }
  echap.current = () => {
    if (ia) {
      setIa(false)
      return true
    }
    if (selEl.size || selMots.size) {
      viderSelection()
      return true
    }
    return false
  }

  const choisis = [...selEl].map((i) => elements.get(i)).filter((x) => x != null)
  const figes = choisis.filter((x) => !x.e.retirable)
  const aRetirer = choisis.filter((x) => x.e.retirable && !elRetires.has(x.e.id)).length + [...selMots].filter((i) => !motsRetires.has(i)).length
  const aRemettre = choisis.filter((x) => elRetires.has(x.e.id)).length + [...selMots].filter((i) => motsRetires.has(i)).length
  const nbRetraits = retraits.elements.length + retraits.mots.length

  const retirer = () => {
    if (!aRetirer) {
      if (figes.length) toast(`${figes[0].e.label} ne peut pas être retiré${figes[0].e.raison ? ` : ${figes[0].e.raison}` : ''}`)
      return
    }
    const ids = choisis.filter((x) => x.e.retirable).map((x) => x.e.id)
    modifier((r) => ({ elements: unir(r.elements, ids), mots: unir(r.mots, selMots).sort((a, b) => a - b) }))
    if (figes.length) toast(`${pluriel(figes.length, 'élément gardé', 'éléments gardés')} : ${figes[0].e.raison || 'il ne se retire pas'}`)
  }
  const remettre = () => modifier((r) => ({ elements: r.elements.filter((i) => !selEl.has(i)), mots: r.mots.filter((i) => !selMots.has(i)) }))
  const toutRemettre = () => modifier(() => ({ elements: [], mots: [] }))

  // ---------- Travaux : aperçu, rendu final, demande à Claude ----------
  // Les travaux lancés (ou trouvés en cours) depuis ce panneau : leur fin est annoncée une fois, même rapide.
  const attendus = useRef(new Set<string>(rush.travail ? [rush.travail] : []))
  const suivre = (t: Travail) => {
    attendus.current.add(t.id)
    if (t.id === idTravail) suivi.setTravail(t)
    else setIdTravail(t.id)
  }
  const rendre = async (qualite: 'apercu' | 'final') => {
    setLancement(qualite)
    try {
      await sauverMaintenant()
      suivre(await lancerRendu(slug, qualite))
    } catch (e) {
      toast(`${qualite === 'final' ? 'Rendu final' : 'Aperçu'} impossible : ${(e as Error).message}`)
    } finally {
      setLancement(null)
    }
  }
  const envoyerIA = async () => {
    const texte = consigne.trim()
    if (!texte && !selEl.size && !selMots.size) return
    setLancement('ia')
    try {
      await sauverMaintenant()
      suivre(await demanderIA(slug, { elements: [...selEl], mots: [...selMots].sort((a, b) => a - b), consigne: texte }))
      setIa(false)
      setConsigne('')
      toast('Demande envoyée à Claude')
    } catch (e) {
      toast(`Demande impossible : ${(e as Error).message}`)
    } finally {
      setLancement(null)
    }
  }
  useEffect(() => {
    if (ia) refConsigne.current?.focus()
  }, [ia])

  // Un travail qui se termine pendant que le panneau est ouvert : l'aperçu s'affiche, la nouvelle version est annoncée.
  useEffect(() => {
    const t = suivi.travail
    if (!t || travailActif(t) || !attendus.current.has(t.id)) return
    attendus.current.delete(t.id)
    if (t.statut !== 'fini') return
    const qualite = (t.contexte?.qualite ?? t.resultat?.qualite) as string | undefined
    if (qualite === 'apercu') {
      recharger().then(() => setVue('apercu'))
      toast('Aperçu prêt : compare-le à la vidéo d’avant dans le lecteur')
    } else if (qualite === 'final') {
      const v = typeof t.resultat?.version === 'string' ? t.resultat.version : null
      toast(v ? `La ${v} est prête dans le Studio` : 'Rendu final terminé')
      recharger()
    } else {
      toast(`Claude a fini ta demande${t.type === 'revue' ? ' : la nouvelle version est dans le Studio' : ''}`)
      recharger()
    }
  }, [suivi.travail, recharger, toast])

  // ---------- Lecteur ----------
  const srcAvant = urlMedia(rush.video)
  const srcApercu = rush.apercu && !apercuPerime ? `${urlMedia(rush.apercu)}${rush.apercu.includes('?') ? '&' : '?'}r=${rev}` : null
  const surApercu = vue === 'apercu' && srcApercu
  const ratio = lecteur.dimensions ? `${lecteur.dimensions.largeur} / ${lecteur.dimensions.hauteur}` : '9 / 16'

  // Raccourcis du panneau : Espace lit ou met en pause, flèches ±1 s (Maj : 5 s), Suppr retire ou remet.
  // Les raccourcis de la page se taisent pendant que le panneau est ouvert (le Studio le sait).
  const surTouche = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || cibleDeSaisie(e.target)) return
    const cible = e.target instanceof HTMLElement ? e.target : null
    if (cible && cible !== document.body && !cible.closest('.rush')) return
    if (e.key === ' ') {
      if (cible?.matches('button') && cible.matches(':focus-visible')) return
      e.preventDefault()
      if (cible?.matches('button')) cible.blur()
      if (!e.repeat) lecteur.basculer()
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      lecteur.decaler((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1))
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      if (aRetirer) retirer()
      else if (aRemettre) remettre()
    }
  })
  useEffect(() => {
    const f = (e: KeyboardEvent) => surTouche(e)
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [])

  // ---------- Résumé ----------
  const compte = PISTES.filter((p) => rush.pistes[p].length)
    .map((p) => pluriel(rush.pistes[p].length, ...COMPTES[p]))
    .join(', ')
  const detailRetraits = [
    retraits.elements.length ? pluriel(retraits.elements.length, 'élément', 'éléments') : null,
    retraits.mots.length ? pluriel(retraits.mots.length, 'mot', 'mots') : null,
  ]
    .filter(Boolean)
    .join(' et ')
  const choixTexte = [
    choisis.length ? pluriel(choisis.length, 'élément', 'éléments') : null,
    selMots.size ? pluriel(selMots.size, 'mot', 'mots') : null,
  ]
    .filter(Boolean)
    .join(' et ')
  const extraitMots = selMots.size
    ? [...selMots]
        .sort((a, b) => a - b)
        .slice(0, 12)
        .map((i) => motsParId.get(i)?.mot ?? '')
        .join(' ')
    : ''

  return (
    <div className="rush-corps">
      {rush.avertissement ? (
        <p className="rush-avertissement" role="status">
          <TriangleAlert size={14} /> {rush.avertissement}
        </p>
      ) : null}
      <div className="rush-haut">
        <div className="rush-lecteur">
          <div className="rush-ecran" style={{ aspectRatio: ratio }}>
            <video
              key={surApercu ? 'apercu' : 'avant'}
              ref={lecteur.refVideo}
              src={surApercu ? srcApercu! : srcAvant}
              playsInline
              preload="auto"
              onClick={lecteur.basculer}
            />
            <TempsBadge horloge={horloge} />
            {surApercu ? <span className="rush-marque-apercu">Aperçu</span> : null}
            {lecteur.erreur ? <span className="rush-ecran-erreur">Vidéo illisible</span> : null}
          </div>
          <div className="rush-commandes">
            <button type="button" className="bouton petit icone" onClick={lecteur.basculer} aria-label={lecteur.enLecture ? 'Pause' : 'Lecture'} title="Lecture ou pause (Espace)">
              {lecteur.enLecture ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <span className="mono discret">{secondes(rush.duree)}</span>
            {srcApercu ? (
              <div className="rush-bascule" role="group" aria-label="Vidéo affichée">
                <button type="button" aria-pressed={vue === 'avant'} onClick={() => setVue('avant')}>
                  Avant
                </button>
                <button type="button" aria-pressed={vue === 'apercu'} onClick={() => setVue('apercu')}>
                  Aperçu
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="rush-cote">
          <div className="onglets rush-onglets" role="tablist">
            <button type="button" role="tab" aria-selected={onglet === 'actions'} onClick={() => setOnglet('actions')}>
              Actions <span className="mono discret">{rush.actions.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={onglet === 'texte'} onClick={() => setOnglet('texte')}>
              Texte <span className="mono discret">{rush.mots.length}</span>
            </button>
          </div>
          <div role="tabpanel" className="rush-onglet-contenu">
            {onglet === 'actions' ? (
              <ListeActions actions={rush.actions} horloge={horloge} elementsRetires={elRetires} choisis={selEl} onAction={cliquerAction} />
            ) : (
              <TexteRush mots={rush.mots} horloge={horloge} retires={motsRetires} choisis={selMots} onAller={(t) => aller(t + 0.001)} onChoisir={choisirMots} />
            )}
          </div>
        </div>
      </div>

      <TimelineRush
        slug={slug}
        rush={rush}
        horloge={horloge}
        choisis={selEl}
        retires={elRetires}
        onAller={aller}
        onClic={cliquerElement}
        compacte={telephone}
        apercu={Boolean(surApercu)}
      />

      <div className="rush-barre" role="toolbar" aria-label="Retraits et rendus">
        <div className="rush-selection">
          {choixTexte ? (
            <>
              <span className="rush-choix" title={extraitMots ? `« ${extraitMots}${selMots.size > 12 ? '…' : ''} »` : undefined}>
                <b>{choixTexte}</b> {pluriel(choisis.length + selMots.size, 'choisi', 'choisis').replace(/^\d+ /, '')}
                {figes.length ? <span className="discret"> · {figes.length > 1 ? `${figes.length} ne se retirent pas` : '1 ne se retire pas'}</span> : null}
              </span>
              <button type="button" className="bouton petit" onClick={retirer} disabled={occupe || (!aRetirer && !figes.length)} title={occupe ? 'Attends la fin du travail en cours' : 'Retirer la sélection (Suppr)'}>
                <Trash2 size={13} /> Retirer
              </button>
              <button type="button" className="bouton petit" onClick={remettre} disabled={occupe || !aRemettre} title="Garder de nouveau la sélection">
                <Undo2 size={13} /> Remettre
              </button>
              <button type="button" className="bouton petit fantome" onClick={viderSelection}>
                Annuler
              </button>
            </>
          ) : (
            <span className="discret rush-astuce-barre">Clique un élément ou une action pour y aller ; Maj+clic pour en choisir plusieurs.</span>
          )}
        </div>
        <div className="rush-rendus">
          <span className={`rush-compteur${nbRetraits ? ' plein' : ''}`} aria-live="polite">
            {nbRetraits ? `${detailRetraits} ${nbRetraits > 1 ? 'retirés' : 'retiré'}` : 'Aucun retrait'}
            {sauvegarde === 'en-cours' ? <LoaderCircle size={12} className="st-tourne" aria-label="Enregistrement" /> : null}
            {sauvegarde === 'erreur' ? <TriangleAlert size={12} color="var(--alerte)" aria-label="Non enregistré" /> : null}
          </span>
          {nbRetraits ? (
            <button type="button" className="bouton petit fantome" onClick={toutRemettre} disabled={occupe} title="Remettre tous les éléments et tous les mots">
              Tout remettre
            </button>
          ) : null}
          <button type="button" className="bouton petit" onClick={() => rendre('apercu')} disabled={occupe} title="Rendu rapide en 1080p de la vidéo sans tes retraits">
            {lancement === 'apercu' ? <LoaderCircle size={13} className="st-tourne" /> : <Eye size={13} />} Aperçu rapide
          </button>
          <button type="button" className="bouton petit" onClick={() => rendre('final')} disabled={occupe} title="Rendu final : une nouvelle version dans le Studio">
            {lancement === 'final' ? <LoaderCircle size={13} className="st-tourne" /> : <Rocket size={13} />} Rendu final
          </button>
          <button type="button" className={`bouton petit${ia ? ' principal' : ''}`} onClick={() => setIa((x) => !x)} disabled={occupe && !ia} aria-expanded={ia}>
            <WandSparkles size={13} /> Demander à l’IA
          </button>
        </div>
      </div>

      {ia ? (
        <form
          className="rush-ia"
          onSubmit={(e) => {
            e.preventDefault()
            envoyerIA()
          }}
        >
          <label htmlFor="rush-consigne" className="rush-ia-tete">
            <WandSparkles size={14} />
            <span>
              Ce que Claude doit changer{' '}
              <span className="discret">{choixTexte ? `sur ta sélection (${choixTexte})` : 'sur toute la vidéo'}</span>
            </span>
          </label>
          <textarea
            id="rush-consigne"
            ref={refConsigne}
            className="champ"
            rows={2}
            value={consigne}
            placeholder="Par exemple : le titre arrive trop tard, fais-le apparaître sur le premier mot."
            onChange={(e) => setConsigne(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                envoyerIA()
              }
            }}
          />
          <div className="rush-ia-pied">
            <span className="discret">Ctrl+Entrée pour envoyer</span>
            <button type="button" className="bouton petit fantome" onClick={() => setIa(false)}>
              Annuler
            </button>
            <button type="submit" className="bouton petit principal" disabled={(!consigne.trim() && !choixTexte) || lancement === 'ia'}>
              {lancement === 'ia' ? <LoaderCircle size={13} className="st-tourne" /> : <Send size={13} />} Envoyer à Claude
            </button>
          </div>
        </form>
      ) : null}

      {suivi.travail && (travailActif(suivi.travail) || suivi.travail.statut !== 'fini' || Date.parse(suivi.travail.fin ?? '') > Date.now() - 5 * 60_000) ? (
        <section className="rush-suivi" aria-label="Travail en cours">
          <h3>{suivi.travail.titre}</h3>
          <Avancement
            travail={suivi.travail}
            onAnnuler={() => annulerTravail(suivi.travail!.id).then(suivi.setTravail, (e: Error) => toast(e.message))}
            onRelancer={
              suivi.travail.contexte?.qualite === 'apercu' || suivi.travail.contexte?.qualite === 'final'
                ? () => rendre(suivi.travail!.contexte!.qualite as 'apercu' | 'final')
                : undefined
            }
          />
        </section>
      ) : null}

      <footer className="rush-pied">
        <span>
          Monté par Claude : {compte}, {pluriel(rush.actions.length, 'action', 'actions')}.{' '}
          {surApercu ? (
            <b>Tu regardes l’aperçu sans tes retraits ; la timeline montre le montage d’avant.</b>
          ) : nbRetraits ? (
            <b>
              Tu retires {detailRetraits}
              {srcApercu ? '' : ' : lance l’aperçu pour voir le résultat'}.
            </b>
          ) : (
            <b>Toi, tu n’as touché à rien.</b>
          )}
        </span>
      </footer>
    </div>
  )
}
