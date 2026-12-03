import { ArrowDown, ArrowUp, BetweenHorizontalEnd, BetweenHorizontalStart, LoaderCircle, Save, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { Touche, useConfirmation } from './elements'

type Ligne = { id: number; texte: string }
let prochainId = 1
const nouvelle = (texte = ''): Ligne => ({ id: prochainId++, texte })
// Une phrase par ligne : pas de retour à la ligne à l'intérieur d'une phrase.
const aplatir = (t: string) => t.replace(/\s*\r?\n\s*/g, ' ')
const propres = (lignes: Ligne[]) => lignes.map((l) => aplatir(l.texte).trim()).filter(Boolean)

// Le texte à dire du téléprompteur, ligne par ligne : corriger, ajouter, supprimer, déplacer.
// Seule la section « Texte à dire » de script.md est réécrite, le reste du fichier ne bouge pas.
export default function EditeurTexte({
  initiales,
  courante,
  onEnregistrer,
  onFermer,
}: {
  initiales: string[]
  courante: number // ligne lue au moment d'ouvrir : le curseur s'y place
  onEnregistrer: (lignes: string[]) => Promise<boolean>
  onFermer: () => void
}) {
  const [lignes, setLignes] = useState<Ligne[]>(() => (initiales.length ? initiales.map((t) => nouvelle(t)) : [nouvelle()]))
  const [envoi, setEnvoi] = useState(false)
  const champs = useRef(new Map<number, HTMLTextAreaElement>())
  // Focus à poser après un rendu (nouvelle ligne, fusion, déplacement) : id de la ligne et position du curseur.
  const focus = useRef<{ id: number; curseur: number } | null>({ id: -1, curseur: -1 })
  const abandon = useConfirmation()

  const modifie = propres(lignes).join('\n') !== initiales.join('\n')
  const nbPhrases = propres(lignes).length

  useLayoutEffect(() => {
    const f = focus.current
    if (!f) return
    focus.current = null
    const el = f.id === -1 ? [...champs.current.values()][Math.min(courante, champs.current.size - 1)] : champs.current.get(f.id)
    if (!el) return
    el.focus()
    const c = f.curseur < 0 ? el.value.length : Math.min(f.curseur, el.value.length)
    el.setSelectionRange(c, c)
  })

  const viser = (id: number, curseur: number) => {
    focus.current = { id, curseur }
  }
  const changer = (i: number, texte: string) => setLignes((ls) => ls.map((l, k) => (k === i ? { ...l, texte } : l)))
  const inserer = (i: number, textes: string[] = [''], curseur = 0) => {
    const ajout = textes.map((t) => nouvelle(t))
    setLignes((ls) => [...ls.slice(0, i), ...ajout, ...ls.slice(i)])
    viser(ajout.at(-1)!.id, curseur)
  }
  const supprimer = (i: number) => {
    setLignes((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : [nouvelle()]))
    const voisine = lignes[i + 1] ?? lignes[i - 1]
    if (voisine) viser(voisine.id, -1)
  }
  const deplacer = (i: number, sens: -1 | 1) => {
    const j = i + sens
    if (j < 0 || j >= lignes.length) return
    setLignes((ls) => {
      const copie = [...ls]
      ;[copie[i], copie[j]] = [copie[j], copie[i]]
      return copie
    })
    viser(lignes[i].id, champs.current.get(lignes[i].id)?.selectionStart ?? -1)
  }

  const enregistrer = useCallback(async () => {
    if (envoi) return
    if (!modifie) {
      onFermer()
      return
    }
    setEnvoi(true)
    const ok = await onEnregistrer(propres(lignes))
    setEnvoi(false)
    if (ok) onFermer()
  }, [envoi, modifie, lignes, onEnregistrer, onFermer])

  const annuler = useCallback(() => {
    if (modifie && !abandon.arme) return abandon.armer()
    onFermer()
  }, [modifie, abandon, onFermer])

  // Ctrl+S et Échap marchent aussi quand le focus est sur un bouton de l'éditeur.
  const raccourcis = useRef({ enregistrer, annuler })
  raccourcis.current = { enregistrer, annuler }
  useEffect(() => {
    const bas = (e: globalThis.KeyboardEvent) => {
      // Le terminal intégré garde ses touches (Échap interrompt Claude).
      if (e.target instanceof Element && e.target.closest('.xterm')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void raccourcis.current.enregistrer()
      } else if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        raccourcis.current.annuler()
      }
    }
    window.addEventListener('keydown', bas)
    return () => window.removeEventListener('keydown', bas)
  }, [])

  const clavier = (e: KeyboardEvent<HTMLTextAreaElement>, i: number) => {
    const el = e.currentTarget
    const { selectionStart: debut, selectionEnd: fin, value } = el
    const vide = debut === fin
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      // Entrée coupe la phrase au curseur : la suite part sur une nouvelle ligne.
      e.preventDefault()
      changer(i, value.slice(0, debut).trimEnd())
      inserer(i + 1, [value.slice(fin).trimStart()])
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      deplacer(i, e.key === 'ArrowUp' ? -1 : 1)
    } else if (e.key === 'Backspace' && vide && debut === 0 && i > 0) {
      // Retour arrière en début de ligne : fusion avec la phrase d'avant.
      e.preventDefault()
      const prec = lignes[i - 1]
      const joint = prec.texte && value ? `${prec.texte.trimEnd()} ` : prec.texte
      setLignes((ls) => ls.filter((_, k) => k !== i).map((l, k) => (k === i - 1 ? { ...l, texte: joint + value } : l)))
      viser(prec.id, joint.length)
    } else if (e.key === 'Delete' && vide && debut === value.length && i < lignes.length - 1) {
      e.preventDefault()
      const suiv = lignes[i + 1]
      const joint = value && suiv.texte ? `${value.trimEnd()} ` : value
      setLignes((ls) => ls.filter((_, k) => k !== i + 1).map((l, k) => (k === i ? { ...l, texte: joint + suiv.texte } : l)))
      viser(lignes[i].id, joint.length)
    } else if (e.key === 'ArrowUp' && vide && debut === 0 && i > 0) {
      e.preventDefault()
      viser(lignes[i - 1].id, -1)
      setLignes((ls) => [...ls])
    } else if (e.key === 'ArrowDown' && vide && debut === value.length && i < lignes.length - 1) {
      e.preventDefault()
      viser(lignes[i + 1].id, 0)
      setLignes((ls) => [...ls])
    }
  }

  // Coller plusieurs lignes : une phrase par ligne collée.
  const coller = (e: ClipboardEvent<HTMLTextAreaElement>, i: number) => {
    const texte = e.clipboardData.getData('text/plain')
    if (!/\r?\n/.test(texte.trim())) return
    e.preventDefault()
    const el = e.currentTarget
    const morceaux = texte.split(/\r?\n/).map((t) => t.trim()).filter(Boolean)
    const avant = el.value.slice(0, el.selectionStart)
    const apres = el.value.slice(el.selectionEnd)
    const premier = `${avant}${morceaux[0] ?? ''}`
    const reste = morceaux.slice(1)
    if (!reste.length) return changer(i, premier + apres)
    reste[reste.length - 1] += apres
    changer(i, premier)
    inserer(i + 1, reste, reste[reste.length - 1].length - apres.length)
  }

  return (
    <div className="rc-edition" aria-label="Modifier le texte à dire">
      <div className="rc-edition-tete">
        <div>
          <b>Modifier le texte à dire</b>
          <p className="rc-aide">
            Une phrase par ligne. <Touche>Entrée</Touche> coupe la phrase, <Touche>Retour arrière</Touche> en début de ligne la fusionne avec la précédente,{' '}
            <Touche>Alt+↑</Touche> <Touche>Alt+↓</Touche> la déplacent.
          </p>
        </div>
      </div>

      <ol className="rc-edition-lignes">
        {lignes.map((l, i) => (
          <li key={l.id} className="rc-edition-ligne">
            <span className="rc-num" aria-hidden="true">
              {String(i + 1).padStart(2, '0')}
            </span>
            <textarea
              ref={(el) => {
                if (el) champs.current.set(l.id, el)
                else champs.current.delete(l.id)
              }}
              className="rc-edition-champ"
              rows={1}
              value={l.texte}
              placeholder="Nouvelle phrase"
              aria-label={`Phrase ${i + 1}`}
              spellCheck
              lang="fr"
              disabled={envoi}
              onChange={(e) => changer(i, aplatir(e.target.value))}
              onKeyDown={(e) => clavier(e, i)}
              onPaste={(e) => coller(e, i)}
            />
            <div className="rc-edition-actions">
              <button type="button" className="rc-edition-bouton" onClick={() => inserer(i)} disabled={envoi} title="Ajouter une phrase avant" aria-label={`Ajouter une phrase avant la phrase ${i + 1}`}>
                <BetweenHorizontalStart size={14} aria-hidden="true" />
              </button>
              <button type="button" className="rc-edition-bouton" onClick={() => inserer(i + 1)} disabled={envoi} title="Ajouter une phrase après" aria-label={`Ajouter une phrase après la phrase ${i + 1}`}>
                <BetweenHorizontalEnd size={14} aria-hidden="true" />
              </button>
              <button type="button" className="rc-edition-bouton" onClick={() => deplacer(i, -1)} disabled={envoi || i === 0} title="Monter (Alt+↑)" aria-label={`Monter la phrase ${i + 1}`}>
                <ArrowUp size={14} aria-hidden="true" />
              </button>
              <button type="button" className="rc-edition-bouton" onClick={() => deplacer(i, 1)} disabled={envoi || i === lignes.length - 1} title="Descendre (Alt+↓)" aria-label={`Descendre la phrase ${i + 1}`}>
                <ArrowDown size={14} aria-hidden="true" />
              </button>
              <button type="button" className="rc-edition-bouton" data-danger onClick={() => supprimer(i)} disabled={envoi} title="Supprimer la phrase" aria-label={`Supprimer la phrase ${i + 1}`}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          </li>
        ))}
      </ol>

      <div className="rc-edition-bas">
        <span className="rc-aide mono">
          {nbPhrases} phrase{nbPhrases > 1 ? 's' : ''}
          {modifie ? ' · modifié' : ''}
        </span>
        <span className="rc-espace" />
        <button type="button" className={`bouton petit ${abandon.arme ? 'rc-danger' : 'fantome'}`} onClick={annuler} disabled={envoi}>
          <X size={14} aria-hidden="true" /> {abandon.arme ? 'Abandonner les changements' : 'Annuler'} <Touche>Échap</Touche>
        </button>
        <button type="button" className="bouton petit principal" onClick={() => void enregistrer()} disabled={envoi}>
          {envoi ? <LoaderCircle size={14} className="rc-tourne" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />} Enregistrer <Touche>Ctrl+S</Touche>
        </button>
      </div>
    </div>
  )
}
