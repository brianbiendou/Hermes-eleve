import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal as XTerm } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { ArrowUp, ClipboardPaste, ImagePlus, MessageCircle, Mic, PanelRightClose, RotateCcw, SquarePen, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useEtat, usePreference } from '../etat'

// Panneau Claude Code à droite de l'écran, façon Copilot : la sortie de Claude en haut,
// la zone de message en bas avec les images jointes en pastilles (comme Claude Code dans VS Code).

interface PieceJointe {
  chemin: string // fichier dans contenu/.captures
  nom: string
  url: string
  largeur?: number
  hauteur?: number
}

const nomFichier = (chemin: string) => chemin.split(/[\\/]/).pop() ?? chemin
const urlCapture = (chemin: string) => `/api/captures/${encodeURIComponent(nomFichier(chemin))}`

export default function TerminalClaude() {
  const { toast } = useEtat()
  const [ouvert, setOuvert] = usePreference('terminal.ouvert', false)
  // Une fois ouvert, le panneau garde son terminal pour toujours (replié, il est seulement caché) : le replier,
  // le rouvrir ou changer de page ne recrée jamais la session affichée. Avant la première ouverture, rien n'est lancé.
  const [monte, setMonte] = useState(ouvert)
  useEffect(() => {
    if (ouvert) setMonte(true)
  }, [ouvert])
  const cache = ouvert ? undefined : { display: 'none' }
  const [largeur, setLargeur] = usePreference('terminal.largeur', 460)
  // Un bouton « … avec Claude » ailleurs dans Hermes ouvre le chat pour qu'on voie Claude travailler ; Ctrl+K le bascule.
  useEffect(() => {
    const ouvrir = () => setOuvert(true)
    const clavier = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOuvert(!ouvert)
      }
    }
    window.addEventListener('hermes:ouvrir-chat', ouvrir)
    window.addEventListener('keydown', clavier)
    return () => {
      window.removeEventListener('hermes:ouvrir-chat', ouvrir)
      window.removeEventListener('keydown', clavier)
    }
  }, [ouvert, setOuvert])
  const [actif, setActif] = useState(false)
  const [depot, setDepot] = useState(false)
  const [pieces, setPieces] = useState<PieceJointe[]>([])
  const [texte, setTexte] = useState('')
  const [envoi, setEnvoi] = useState(false)
  const hote = useRef<HTMLDivElement>(null)
  const term = useRef<XTerm | null>(null)
  const ajust = useRef<FitAddon | null>(null)
  const ws = useRef<WebSocket | null>(null)
  const fichierRef = useRef<HTMLInputElement>(null)
  const saisieRef = useRef<HTMLTextAreaElement>(null)

  const envoyer = useCallback((msg: object) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(msg))
  }, [])

  // ---------- Pièces jointes ----------
  const ajouterPiece = useCallback((chemin: string, url = urlCapture(chemin), nom = 'image.png') => {
    const img = new Image()
    img.onload = () => setPieces((p) => p.map((x) => (x.chemin === chemin ? { ...x, largeur: img.naturalWidth, hauteur: img.naturalHeight } : x)))
    img.src = url
    setPieces((p) => (p.some((x) => x.chemin === chemin) ? p : [...p, { chemin, nom, url }]))
    saisieRef.current?.focus()
  }, [])

  const joindreFichiers = useCallback(
    async (fichiers: File[]) => {
      for (const f of fichiers) {
        try {
          const { chemin } = await api.envoyerCapture(f)
          ajouterPiece(chemin, URL.createObjectURL(f), f.name && f.name !== 'image.png' ? f.name : 'image.png')
        } catch (e) {
          toast((e as Error).message)
        }
      }
    },
    [ajouterPiece, toast],
  )

  const collerPressePapiers = useCallback(async () => {
    try {
      ajouterPiece((await api.capturePressePapiers()).chemin)
    } catch (e) {
      toast((e as Error).message)
    }
  }, [ajouterPiece, toast])

  const retirer = (chemin: string) =>
    setPieces((p) => {
      const x = p.find((y) => y.chemin === chemin)
      if (x?.url.startsWith('blob:')) URL.revokeObjectURL(x.url)
      return p.filter((y) => y.chemin !== chemin)
    })

  const envoyerMessage = async () => {
    if (envoi || (!texte.trim() && !pieces.length)) return
    setEnvoi(true)
    try {
      await api.envoyerMessage(
        pieces.map((p) => p.chemin),
        texte,
      )
      for (const p of pieces) if (p.url.startsWith('blob:')) URL.revokeObjectURL(p.url)
      setPieces([])
      setTexte('')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setEnvoi(false)
      saisieRef.current?.focus()
    }
  }

  // Images d'un collage ou d'un dépôt : `items` couvre les captures Windows, `files` les fichiers.
  const imagesDe = (d: DataTransfer | null) => {
    const toutes = [
      ...[...(d?.files ?? [])],
      ...[...(d?.items ?? [])].filter((i) => i.kind === 'file').map((i) => i.getAsFile()),
    ].filter((f): f is File => Boolean(f && f.type.startsWith('image/')))
    return toutes.filter((f, i) => toutes.findIndex((g) => g.size === f.size && g.type === f.type) === i)
  }

  // ---------- Terminal ----------
  useEffect(() => {
    if (!monte || !hote.current) return
    const t = new XTerm({
      fontFamily: "'Geist Mono Variable', Consolas, monospace",
      fontSize: 12.5,
      lineHeight: 1.2,
      cursorBlink: true,
      allowProposedApi: true,
      scrollback: 8000,
      theme: { background: '#07080a', foreground: '#e8ebf0', cursor: '#e8ebf0', selectionBackground: '#3b4658', black: '#0a0c0f', brightBlack: '#6f7886' },
    })
    const fit = new FitAddon()
    t.loadAddon(fit)
    t.loadAddon(new WebLinksAddon())
    t.open(hote.current)
    term.current = t
    ajust.current = fit
    // Ctrl+C copie quand du texte est sélectionné, sinon interrompt comme d'habitude.
    t.attachCustomKeyEventHandler((e) => {
      if (e.type === 'keydown' && e.ctrlKey && e.key.toLowerCase() === 'c' && t.hasSelection()) {
        navigator.clipboard.writeText(t.getSelection()).catch(() => {})
        return false
      }
      return true
    })

    let ferme = false
    const connecter = () => {
      const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/terminal`)
      ws.current = s
      s.onopen = () => {
        try {
          fit.fit()
        } catch {
          /* panneau replié */
        }
        s.send(JSON.stringify({ type: 'taille', cols: t.cols, rows: t.rows }))
      }
      s.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if (msg.type === 'rejeu') {
          t.reset()
          t.write(msg.data)
          setActif(Boolean(msg.etat?.actif))
        } else if (msg.type === 'sortie') t.write(msg.data)
        else if (msg.type === 'demarre') {
          t.reset()
          setActif(true)
        } else if (msg.type === 'fin') {
          setActif(false)
          t.write('\r\n\x1b[90m[Session terminée. Clique sur Nouvelle session.]\x1b[0m\r\n')
        }
      }
      s.onclose = () => {
        setActif(false)
        if (!ferme) setTimeout(connecter, 1500)
      }
    }
    connecter()
    const d = t.onData((data) => envoyer({ type: 'entree', data }))
    return () => {
      ferme = true
      d.dispose()
      ws.current?.close()
      t.dispose()
    }
  }, [envoyer, monte])

  // Colonnes du terminal ajustées au panneau. Claude Code redessine tout à chaque changement de
  // taille : on attend la fin du geste pour ne lui envoyer qu'une seule taille.
  useEffect(() => {
    const el = hote.current
    if (!el) return
    let minuteur: number | undefined
    let derniere = ''
    const ro = new ResizeObserver(() => {
      window.clearTimeout(minuteur)
      minuteur = window.setTimeout(() => {
        if (!ouvert || !ajust.current || !term.current) return
        try {
          ajust.current.fit()
          const cle = `${term.current.cols}x${term.current.rows}`
          if (cle === derniere) return
          derniere = cle
          envoyer({ type: 'taille', cols: term.current.cols, rows: term.current.rows })
        } catch {
          /* replié */
        }
      }, 180)
    })
    ro.observe(el)
    return () => {
      window.clearTimeout(minuteur)
      ro.disconnect()
    }
  }, [ouvert, envoyer])

  // Ctrl+V d'une image dans le terminal : elle rejoint la zone de message, comme dans VS Code.
  useEffect(() => {
    const el = hote.current
    if (!el) return
    const surCollage = (e: ClipboardEvent) => {
      const images = imagesDe(e.clipboardData)
      if (images.length) {
        e.preventDefault()
        e.stopPropagation()
        joindreFichiers(images)
      } else if (!e.clipboardData?.getData('text/plain')) {
        e.preventDefault()
        e.stopPropagation()
        collerPressePapiers()
      }
    }
    el.addEventListener('paste', surCollage, true)
    return () => el.removeEventListener('paste', surCollage, true)
  }, [joindreFichiers, collerPressePapiers])

  const commencerRedim = (e: React.PointerEvent) => {
    const x0 = e.clientX
    const l0 = largeur
    const bouger = (ev: PointerEvent) => setLargeur(Math.max(340, Math.min(Math.round(window.innerWidth * 0.7), l0 + (x0 - ev.clientX))))
    const fin = () => {
      window.removeEventListener('pointermove', bouger)
      window.removeEventListener('pointerup', fin)
    }
    window.addEventListener('pointermove', bouger)
    window.addEventListener('pointerup', fin)
  }

  const relancer = (mode: 'claude' | 'reprendre') => {
    envoyer({ type: 'relancer', mode, cols: term.current?.cols, rows: term.current?.rows })
    saisieRef.current?.focus()
  }

  return (
    <aside className={`panneau-claude${ouvert ? '' : ' replie'}`} style={{ width: ouvert ? largeur : undefined }} aria-label="Claude Code">
      {ouvert && <div className="poignee-largeur" onPointerDown={commencerRedim} aria-hidden />}
      {!ouvert && (
        // Le bouton « Chat » de Hermes : flottant, sur toutes les pages.
        <button className="chat-flottant" onClick={() => setOuvert(true)} aria-label="Ouvrir le chat avec Claude" title="Parler à Claude (Ctrl+K)">
          <MessageCircle size={18} />
          Chat
        </button>
      )}
      {monte && (
        <>
          <div className="tete" style={cache}>
            <b>Claude Code</b>
            <span className={`etat-claude${actif ? ' actif' : ''}`} title={actif ? 'Session active' : 'Session arrêtée'} />
            <span style={{ flex: 1 }} />
            <button className="bouton petit icone fantome" onClick={() => relancer('reprendre')} title="Reprendre la dernière conversation" aria-label="Reprendre la dernière conversation">
              <RotateCcw size={14} />
            </button>
            <button className="bouton petit icone fantome" onClick={() => relancer('claude')} title="Nouvelle session" aria-label="Nouvelle session">
              <SquarePen size={14} />
            </button>
            <button className="bouton petit icone fantome" onClick={() => setOuvert(false)} aria-label="Replier le panneau" title="Replier">
              <PanelRightClose size={15} />
            </button>
          </div>
          <div
            style={cache}
            className={`corps${depot ? ' depot' : ''}`}
            onDragOver={(e) => {
              if ([...e.dataTransfer.items].some((i) => i.type.startsWith('image/'))) {
                e.preventDefault()
                setDepot(true)
              }
            }}
            onDragLeave={() => setDepot(false)}
            onDrop={(e) => {
              setDepot(false)
              const images = imagesDe(e.dataTransfer)
              if (images.length) {
                e.preventDefault()
                joindreFichiers(images)
              }
            }}
          >
            <div ref={hote} style={{ height: '100%' }} />
          </div>
          <div className="compositeur" style={cache}>
            {pieces.length > 0 && (
              <div className="pieces">
                {pieces.map((p) => (
                  <span key={p.chemin} className="piece" title={nomFichier(p.chemin)}>
                    <img src={p.url} alt="" />
                    <span className="piece-nom">{p.nom}</span>
                    {p.largeur && (
                      <span className="piece-taille">
                        {p.largeur}×{p.hauteur}
                      </span>
                    )}
                    <button className="piece-retirer" onClick={() => retirer(p.chemin)} aria-label={`Retirer ${p.nom}`}>
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <textarea
              ref={saisieRef}
              id="message-claude"
              className="saisie-claude"
              rows={2}
              placeholder="Écris à Claude… (Entrée pour envoyer, Maj+Entrée pour aller à la ligne)"
              value={texte}
              onChange={(e) => setTexte(e.target.value)}
              onPaste={(e) => {
                const images = imagesDe(e.clipboardData)
                if (images.length) {
                  e.preventDefault()
                  joindreFichiers(images)
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  envoyerMessage()
                }
              }}
            />
            <div className="compositeur-actions">
              <button className="bouton petit icone fantome" onClick={() => fichierRef.current?.click()} title="Joindre une image du disque" aria-label="Joindre une image du disque">
                <ImagePlus size={15} />
              </button>
              <ChoixPressePapiers coller={collerPressePapiers} ajouter={ajouterPiece} />
              <BarreStatut envoyerCommande={(c) => api.envoyerAClaude(c)} />
              <span style={{ flex: 1 }} />
              <BoutonMicro ajouter={(t) => setTexte((x) => (x.trim() ? `${x.trimEnd()} ${t}` : t))} />
              <button className="bouton petit icone envoyer" onClick={envoyerMessage} disabled={envoi || (!texte.trim() && !pieces.length)} aria-label="Envoyer à Claude" title="Envoyer (Entrée)">
                <ArrowUp size={15} />
              </button>
            </div>
            <input
              ref={fichierRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                joindreFichiers([...(e.target.files ?? [])])
                e.target.value = ''
              }}
            />
          </div>
        </>
      )}
    </aside>
  )
}

// Les dernières images du presse-papiers Windows (historique Win+V), au choix.
function ChoixPressePapiers({ coller, ajouter }: { coller: () => void; ajouter: (chemin: string) => void }) {
  const { toast } = useEtat()
  const [ouvert, setOuvert] = useState(false)
  const [etat, setEtat] = useState<{ etat: string; message?: string; images: { n: number; url: string }[] } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ouvert) return
    setEtat(null)
    api
      .historiquePressePapiers()
      .then(setEtat)
      .catch((e) => setEtat({ etat: 'erreur', message: e.message, images: [] }))
    const fermer = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOuvert(false)
    }
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setOuvert(false)
    document.addEventListener('mousedown', fermer)
    document.addEventListener('keydown', echap)
    return () => {
      document.removeEventListener('mousedown', fermer)
      document.removeEventListener('keydown', echap)
    }
  }, [ouvert])
  const choisir = async (n: number) => {
    setOuvert(false)
    try {
      ajouter((await api.collerDepuisHistorique(n)).chemin)
    } catch (e) {
      toast((e as Error).message)
    }
  }
  return (
    <div className="menu" ref={ref}>
      <button className="bouton petit icone fantome" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)} title="Coller une image de ton presse-papiers (historique Win+V)" aria-label="Coller une image du presse-papiers">
        <ClipboardPaste size={15} />
      </button>
      {ouvert && (
        <div className="menu-liste presse-papiers" role="menu">
          <p className="menu-titre">Presse-papiers</p>
          {!etat && <p className="menu-aide">Lecture de l’historique…</p>}
          {etat?.etat === 'desactive' && <p className="menu-aide">L’historique Windows est désactivé. Appuie sur Win+V pour l’activer ; en attendant, seule la dernière image est disponible.</p>}
          {etat?.etat === 'erreur' && <p className="menu-aide">Historique illisible ({etat.message}). La dernière image reste disponible.</p>}
          {etat?.etat === 'ok' && etat.images.length === 0 && <p className="menu-aide">Aucune image dans l’historique.</p>}
          {etat?.images.length ? (
            <div className="grille-presse-papiers">
              {etat.images.map((im) => (
                <button key={im.n} role="menuitem" className="vignette-presse-papiers" onClick={() => choisir(im.n)} title={im.n === 0 ? 'La plus récente' : `Copiée avant (${im.n + 1}e)`}>
                  <img src={im.url} alt={im.n === 0 ? 'Image la plus récente' : `Image ${im.n + 1}`} />
                  {im.n === 0 && <span>Dernière</span>}
                </button>
              ))}
            </div>
          ) : null}
          {etat && etat.etat !== 'ok' && (
            <button
              className="menu-item"
              onClick={() => {
                setOuvert(false)
                coller()
              }}
            >
              Coller la dernière image copiée
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// Modèle, effort et limite de session (5 h), transmis par la barre d'état de Claude Code.
type Statut = Awaited<ReturnType<typeof api.statutClaude>>
const heure = (s: number) => new Date(s * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const jour = (s: number) => new Date(s * 1000).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

function BarreStatut({ envoyerCommande }: { envoyerCommande: (c: string) => void }) {
  const [statut, setStatut] = useState<Statut | null>(null)
  useEffect(() => {
    let vivant = true
    const lire = () => api.statutClaude().then((s) => vivant && setStatut(s)).catch(() => {})
    lire()
    const id = window.setInterval(lire, 8000)
    return () => {
      vivant = false
      window.clearInterval(id)
    }
  }, [])
  const session = statut?.cinqHeures?.used_percentage
  const niveau = session == null ? 'inconnu' : session >= 90 ? 'critique' : session >= 70 ? 'alerte' : 'ok'
  return (
    <div className="statut-claude">
      <button className="statut-modele" onClick={() => envoyerCommande('/model')} title="Changer de modèle (/model)">
        {statut?.modele ?? 'Modèle'}
      </button>
      {statut?.effort && (
        <button className="statut-effort" onClick={() => envoyerCommande('/effort')} title="Changer l’effort (/effort)">
          {statut.effort}
        </button>
      )}
      <span
        className="statut-session"
        data-niveau={niveau}
        title={
          session == null
            ? 'Limite de session : s’affiche après la première réponse de Claude'
            : `Session (5 h) : ${Math.round(session)} % utilisés, remise à zéro à ${heure(statut!.cinqHeures!.resets_at)}` +
              (statut?.septJours ? `\nSemaine : ${Math.round(statut.septJours.used_percentage)} %, remise à zéro ${jour(statut.septJours.resets_at)}` : '')
        }
      >
        <span className="statut-jauge" aria-hidden="true">
          <span style={{ width: `${Math.min(100, session ?? 0)}%` }} />
        </span>
        <span className="mono">{session == null ? '…' : `${Math.round(session)} %`}</span>
      </span>
    </div>
  )
}

// Dictée : la Web Speech API de Chrome transcrit en français et ajoute le texte au message.
interface ReconnaissanceVocale extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
}
type FabriqueVocale = new () => ReconnaissanceVocale

function BoutonMicro({ ajouter }: { ajouter: (texte: string) => void }) {
  const { toast } = useEtat()
  const [ecoute, setEcoute] = useState(false)
  const reco = useRef<ReconnaissanceVocale | null>(null)
  const voulu = useRef(false)
  const ajouterRef = useRef(ajouter)
  ajouterRef.current = ajouter
  const Fabrique = (window as unknown as { SpeechRecognition?: FabriqueVocale; webkitSpeechRecognition?: FabriqueVocale }).SpeechRecognition ??
    (window as unknown as { webkitSpeechRecognition?: FabriqueVocale }).webkitSpeechRecognition

  useEffect(() => () => {
    voulu.current = false
    reco.current?.stop()
  }, [])

  const basculer = () => {
    if (!Fabrique) {
      toast('La dictée demande Chrome')
      return
    }
    if (ecoute) {
      voulu.current = false
      reco.current?.stop()
      setEcoute(false)
      return
    }
    const r = new Fabrique()
    r.lang = 'fr-FR'
    r.continuous = true
    r.interimResults = false
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]
        if (res.isFinal) ajouterRef.current(res[0].transcript.trim())
      }
    }
    r.onerror = (e) => {
      if (e.error === 'not-allowed') {
        voulu.current = false
        toast('Autorise le micro dans Chrome pour dicter')
      }
    }
    // Chrome coupe l'écoute après un silence : on relance tant que le bouton est actif.
    r.onend = () => {
      if (voulu.current) r.start()
      else setEcoute(false)
    }
    reco.current = r
    voulu.current = true
    r.start()
    setEcoute(true)
  }

  return (
    <button className={`bouton petit icone fantome micro${ecoute ? ' ecoute' : ''}`} onClick={basculer} aria-pressed={ecoute} aria-label={ecoute ? 'Arrêter la dictée' : 'Dicter le message'} title={ecoute ? 'Arrêter la dictée' : 'Dicter (le texte s’ajoute au message)'}>
      <Mic size={15} />
    </button>
  )
}
