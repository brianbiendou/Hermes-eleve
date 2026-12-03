import { Check, Minus, Sparkles } from 'lucide-react'
import { PLATEFORMES, logo, nomPlateforme, type Compte, type Marque } from './types'

export interface Compteurs { total: number; maxJour: number }

function Case({ etat, onClick, label }: { etat: 'oui' | 'non' | 'partiel'; onClick: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={etat === 'partiel' ? 'mixed' : etat === 'oui'} aria-label={label} className={`case case-${etat}`} onClick={onClick}>
      {etat === 'oui' ? <Check size={13} strokeWidth={3} /> : etat === 'partiel' ? <Minus size={13} strokeWidth={3} /> : null}
    </button>
  )
}

function etatDe(cles: string[], selection: Set<string>) {
  const n = cles.filter((c) => selection.has(c)).length
  return n === 0 ? 'non' : n === cles.length ? 'oui' : 'partiel'
}

export default function Comptes({ marques, selection, setSelection, regroupement, setRegroupement, compteurs }: {
  marques: Marque[]
  selection: Set<string>
  setSelection: (s: Set<string>) => void
  regroupement: 'marque' | 'reseau'
  setRegroupement: (r: 'marque' | 'reseau') => void
  compteurs: Map<string, Compteurs>
}) {
  const tous = marques.flatMap((m) => m.comptes.map((c) => ({ ...c, marque: m })))
  const cap = Math.max(0, ...tous.map((c) => c.cap))
  const basculer = (cles: string[]) => {
    const s = new Set(selection)
    const tousDedans = cles.every((c) => s.has(c))
    for (const c of cles) tousDedans ? s.delete(c) : s.add(c)
    setSelection(s)
  }
  const ligne = (c: Compte & { marque: Marque }, libelle: string) => {
    const L = logo(c.plateforme)
    const n = compteurs.get(c.cle) ?? { total: 0, maxJour: 0 }
    return (
      <div key={c.cle} className={selection.has(c.cle) ? 'compte' : 'compte eteint'}>
        <Case etat={selection.has(c.cle) ? 'oui' : 'non'} onClick={() => basculer([c.cle])} label={`${c.marque.nom} ${nomPlateforme(c.plateforme)}`} />
        <L size={19} className="compte-logo" />
        <span className="compte-nom">
          <b>
            {libelle}
            <i className={c.connecte ? 'connexion oui' : 'connexion'} title={c.connecte ? `Connecté : publie tout seul${c.via === 'buffer' ? ' par Buffer' : ''}` : 'Pas encore connecté'} />
          </b>
          <small>{c.handle ? (/\s/.test(c.handle) ? c.handle : `@${c.handle}`) : c.connecte ? 'connecté' : 'compte à connecter'}</small>
        </span>
        <span className="compte-chiffres">
          <b>{n.total}</b>
          <small className={n.maxJour > c.cap ? 'ton-rouge' : undefined} title="Posts du jour le plus chargé de la vue, sur le maximum par jour">
            {n.maxJour}/{c.cap}
          </small>
        </span>
      </div>
    )
  }
  const groupes = regroupement === 'marque'
    ? marques.map((m) => ({ id: m.id, titre: m.nom, couleur: m.couleur, comptes: tous.filter((c) => c.marque.id === m.id), libelle: (c: Compte) => nomPlateforme(c.plateforme) }))
    : PLATEFORMES.map((p) => ({ id: p.id, titre: p.nom, couleur: '', logo: p.logo, comptes: tous.filter((c) => c.plateforme === p.id), libelle: (c: Compte & { marque: Marque }) => c.marque.nom }))
        .filter((g) => g.comptes.length)

  return (
    <aside className="panneau-comptes carte">
      <div className="comptes-tete">
        <b>Comptes</b>
        <span className="jeton">{tous.filter((c) => selection.has(c.cle)).length}/{tous.length}</span>
        <span className="jeton">max {cap}/j</span>
      </div>
      <div className="bascule petite">
        <button type="button" aria-pressed={regroupement === 'marque'} onClick={() => setRegroupement('marque')}>Marque</button>
        <button type="button" aria-pressed={regroupement === 'reseau'} onClick={() => setRegroupement('reseau')}>Réseau</button>
      </div>
      <div className="filtres-reseaux">
        <button type="button" className="puce" aria-pressed={selection.size === tous.length} onClick={() => setSelection(new Set(tous.map((c) => c.cle)))}>Tous</button>
        <button type="button" className="puce" aria-pressed={selection.size === 0} onClick={() => setSelection(new Set())}>Aucun</button>
        {PLATEFORMES.map((p) => {
          const cles = tous.filter((c) => c.plateforme === p.id).map((c) => c.cle)
          if (!cles.length) return null
          const L = p.logo
          return (
            <button key={p.id} type="button" className="puce-icone" aria-pressed={etatDe(cles, selection) === 'oui'} title={p.nom} onClick={() => basculer(cles)}>
              <L size={17} />
            </button>
          )
        })}
      </div>
      <div className="comptes-liste">
        {groupes.map((g) => {
          const cles = g.comptes.map((c) => c.cle)
          const total = cles.reduce((s, c) => s + (compteurs.get(c)?.total ?? 0), 0)
          const L = 'logo' in g ? g.logo : null
          return (
            <div key={g.id} className="groupe-comptes">
              <div className="compte marque-ligne">
                <Case etat={etatDe(cles, selection)} onClick={() => basculer(cles)} label={g.titre} />
                {/* Le même logo que la marque dans la barre de navigation, dans sa couleur. */}
                {L ? <L size={22} className="compte-logo" /> : <Sparkles size={22} className="compte-logo" style={{ color: g.couleur }} />}
                <span className="compte-nom">
                  <b>{g.titre}</b>
                  <small>{g.comptes.length} compte{g.comptes.length > 1 ? 's' : ''}</small>
                </span>
                <span className="compte-chiffres"><b>{total}</b></span>
              </div>
              {g.comptes.map((c) => ligne(c, g.libelle(c)))}
            </div>
          )
        })}
      </div>
    </aside>
  )
}
