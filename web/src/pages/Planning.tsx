import { useCallback, useEffect, useMemo, useState } from 'react'
import { Archive, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Columns3, LayoutGrid, Plus, Rows3, StretchVertical } from 'lucide-react'
import { Bouton, EnTete, Sante, Vide } from '../components/commun'
import type { Section } from '../navigation'
import { ajouterJours, ajouterMois, dateLongue, hhmm, instant, jourMois, lundi, nomMois, parties, plage, fuseauValide } from '../temps'
import CartePost from './planning/CartePost'
import Comptes, { type Compteurs } from './planning/Comptes'
import Fuseau from './planning/Fuseau'
import Grille, { surDepot, type PostVisible } from './planning/Grille'
import NouveauPost from './planning/NouveauPost'
import { Banque, Liste, Mois } from './planning/Vues'
import type { Compte, Planning as Donnees, Publication, Vue } from './planning/types'
import './planning.css'

const VUES: { id: Vue; nom: string }[] = [
  { id: 'liste', nom: 'Liste' },
  { id: 'jour', nom: 'Jour' },
  { id: '3jours', nom: '3 jours' },
  { id: 'semaine', nom: 'Semaine' },
  { id: 'mois', nom: 'Mois' },
]
const HAUTEURS = [40, 58, 84]

// Préférences de l'écran : confort seulement, la page marche sans.
function memoire<T>(cle: string, defaut: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const brut = localStorage.getItem(`hermes.planning.${cle}`)
      return brut === null ? defaut : (JSON.parse(brut) as T)
    } catch {
      return defaut
    }
  })
  const ecrire = useCallback((x: T) => {
    setV(x)
    try {
      localStorage.setItem(`hermes.planning.${cle}`, JSON.stringify(x))
    } catch { /* stockage indisponible */ }
  }, [cle])
  return [v, ecrire]
}

function joursDeLaVue(vue: Vue, ancre: string) {
  if (vue === 'jour') return [ancre]
  if (vue === '3jours') return plage(ancre, 3)
  if (vue === 'semaine') return plage(lundi(ancre), 7)
  if (vue === 'liste') return plage(ancre, 14)
  if (vue === 'mois') {
    const debut = lundi(ancre.slice(0, 8) + '01')
    const fin = ajouterJours(ajouterMois(ancre, 1), -1)
    const n = Math.round((Date.parse(fin) - Date.parse(debut)) / 864e5) + 1
    return plage(debut, Math.ceil(n / 7) * 7)
  }
  return []
}

function decaler(vue: Vue, ancre: string, sens: number) {
  if (vue === 'mois') return ajouterMois(ancre, sens)
  const pas = { jour: 1, '3jours': 3, semaine: 7, liste: 14, banque: 7 }[vue]
  return ajouterJours(ancre, pas * sens)
}

function libellePlage(vue: Vue, jours: string[]) {
  if (vue === 'jour') return dateLongue(jours[0])
  if (vue === 'mois') return nomMois(jours[10])
  const a = jours[0], b = jours[jours.length - 1]
  return `${jourMois(a)} au ${jourMois(b)} ${b.slice(0, 4)}`
}

export default function Planning({ section }: { section: Section }) {
  const [donnees, setDonnees] = useState<Donnees | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [nouveau, setNouveau] = useState(false)
  // Sur téléphone, comptes et banque se replient pour laisser le calendrier en premier.
  const [panneauOuvert, setPanneauOuvert] = useState(false)
  const [vue, setVue] = memoire<Vue>('vue', 'semaine')
  const [fuseauBrut, setFuseau] = memoire('fuseau', 'Europe/Paris')
  const fuseau = fuseauValide(fuseauBrut) ? fuseauBrut : 'Europe/Paris'
  const [compact, setCompact] = memoire('compact', false)
  const [zoom, setZoom] = memoire('zoom', 1)
  const [regroupement, setRegroupement] = memoire<'marque' | 'reseau'>('regroupement', 'marque')
  const [exclus, setExclus] = memoire<string[]>('exclus', [])
  const [maintenant, setMaintenant] = useState(Date.now())
  const aujourdhui = parties(maintenant, fuseau).jour
  const [ancre, setAncre] = useState<string | null>(null)
  const ancreEffective = ancre ?? aujourdhui

  const charger = useCallback(async () => {
    try {
      const r = await fetch('/api/planning')
      if (!r.ok) throw new Error()
      setDonnees(await r.json())
      setErreur(null)
    } catch {
      setErreur('Le serveur Hermes ne répond pas.')
    }
  }, [])
  useEffect(() => {
    charger()
    const t = setInterval(() => {
      setMaintenant(Date.now())
      charger()
    }, 30_000)
    return () => clearInterval(t)
  }, [charger])
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(null), 5000)
    return () => clearTimeout(t)
  }, [message])

  const marques = donnees?.marques ?? []
  const comptes = useMemo(() => new Map(marques.flatMap((m) => m.comptes.map((c) => [c.cle, c] as [string, Compte]))), [marques])
  const selection = useMemo(() => new Set([...comptes.keys()].filter((c) => !exclus.includes(c))), [comptes, exclus])
  const setSelection = (s: Set<string>) => setExclus([...comptes.keys()].filter((c) => !s.has(c)))

  const jours = joursDeLaVue(vue, ancreEffective)
  const publications = donnees?.publications ?? []
  const visibles: PostVisible[] = useMemo(
    () => publications
      .map((post) => ({ post, comptes: [...comptes.values()].filter((c) => selection.has(c.cle) && post.cibles.some((x) => x.compte === c.cle)) }))
      .filter((x) => x.comptes.length),
    [publications, comptes, selection],
  )
  const jourDe = useCallback((p: Publication) => (p.quand ? parties(p.quand, fuseau).jour : null), [fuseau])
  const postsParJour = useMemo(() => {
    const m = new Map<string, PostVisible[]>()
    for (const x of visibles) {
      const j = jourDe(x.post)
      if (j) m.set(j, [...(m.get(j) ?? []), x])
    }
    return m
  }, [visibles, jourDe])

  // Caps : on compte tous les posts, filtres ou pas, car le maximum vaut pour le compte.
  const parCompteEtJour = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of publications) {
      const j = jourDe(p)
      if (j) for (const c of p.cibles) m.set(`${c.compte}|${j}`, (m.get(`${c.compte}|${j}`) ?? 0) + 1)
    }
    return m
  }, [publications, jourDe])
  const joursDepasses = new Set(jours.filter((j) => [...selection].some((c) => (parCompteEtJour.get(`${c}|${j}`) ?? 0) > (comptes.get(c)?.cap ?? 3))))
  const compteurs = new Map<string, Compteurs>(
    [...comptes.keys()].map((c) => [c, {
      total: publications.filter((p) => p.cibles.some((x) => x.compte === c)).length,
      maxJour: Math.max(0, ...jours.map((j) => parCompteEtJour.get(`${c}|${j}`) ?? 0)),
    }]),
  )
  const banque = visibles.filter((x) => !x.post.quand)

  async function deplacer(id: string, quand: string | null) {
    const avant = donnees
    if (!avant) return
    const post = avant.publications.find((p) => p.id === id)
    if (!post || post.quand === quand) return
    setDonnees({ ...avant, publications: avant.publications.map((p) => (p.id === id ? { ...p, quand } : p)) })
    try {
      const r = await fetch(`/api/publications/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ quand }),
      })
      if (!r.ok) throw new Error((await r.json()).erreur ?? 'Déplacement impossible')
      setMessage(quand ? `« ${post.titre} » passe au ${dateLongue(parties(quand, fuseau).jour)} à ${hhmm(parties(quand, fuseau).heure, parties(quand, fuseau).minute)}.` : `« ${post.titre} » retourne dans la banque.`)
      charger()
    } catch (x) {
      setDonnees(avant)
      setMessage((x as Error).message)
    }
  }
  const deposer = (id: string, jour: string, heure: number | null) => {
    const post = publications.find((p) => p.id === id)
    if (!post) return
    const p = post.quand ? parties(post.quand, fuseau) : { heure: 12, minute: 0 }
    deplacer(id, instant(jour, heure ?? p.heure, post.quand ? p.minute : 0, fuseau))
  }

  const now = parties(maintenant, fuseau)
  const pastilleMaintenant = (
    <button type="button" className={jours.includes(aujourdhui) || vue === 'banque' ? 'pastille-maintenant' : 'pastille-maintenant hors'} onClick={() => setAncre(null)}>
      <i />
      {dateLongue(aujourdhui)} · {hhmm(now.heure, now.minute)}
      {jours.includes(aujourdhui) || vue === 'banque' ? '' : ' · hors de la vue'}
    </button>
  )
  const publieur = donnees?.publieur
  const santePublieur = publieur?.sante ?? 'inactif'

  return (
    <>
      <EnTete
        icone={section.icone}
        teinte={section.teinte}
        titre="Planning"
        droite={
          <>
            <Sante etat={santePublieur}>{santePublieur === 'ok' ? 'Publieur OK' : santePublieur === 'erreur' ? 'Publieur en erreur' : santePublieur === 'alerte' ? 'Publieur à surveiller' : 'Publieur à l’arrêt'}</Sante>
            <Fuseau valeur={fuseau} onChange={setFuseau} />
            <Bouton icone={Plus} principal onClick={() => setNouveau(true)}>Nouveau post</Bouton>
          </>
        }
      />
      <div className="contenu planning">
        <div className="planning-barre">
          <div className="bascule">
            {VUES.map((v) => (
              <button key={v.id} type="button" aria-pressed={vue === v.id} onClick={() => setVue(v.id)}>{v.nom}</button>
            ))}
            <button type="button" aria-pressed={vue === 'banque'} onClick={() => setVue('banque')} {...surDepot((id) => deplacer(id, null))} title="Glisse un post ici pour le retirer du calendrier">
              <Archive size={16} />Banque
            </button>
          </div>
          {vue === 'banque' ? null : (
            <div className="navigation-dates">
              <button type="button" className="bouton-icone" aria-label="Reculer plus" onClick={() => setAncre(decaler(vue, decaler(vue, decaler(vue, decaler(vue, ancreEffective, -1), -1), -1), -1))}><ChevronsLeft size={18} /></button>
              <button type="button" className="bouton-icone" aria-label="Reculer" onClick={() => setAncre(decaler(vue, ancreEffective, -1))}><ChevronLeft size={18} /></button>
              <button type="button" className="bouton" onClick={() => setAncre(null)}>Aujourd’hui</button>
              <button type="button" className="bouton-icone" aria-label="Avancer" onClick={() => setAncre(decaler(vue, ancreEffective, 1))}><ChevronRight size={18} /></button>
              <button type="button" className="bouton-icone" aria-label="Avancer plus" onClick={() => setAncre(decaler(vue, decaler(vue, decaler(vue, decaler(vue, ancreEffective, 1), 1), 1), 1))}><ChevronsRight size={18} /></button>
              <b className="plage">{libellePlage(vue, jours)}</b>
            </div>
          )}
        </div>
        <div className="planning-barre secondaire">
          {pastilleMaintenant}
          <div className="planning-reglages">
            {['jour', '3jours', 'semaine'].includes(vue) ? (
              <div className="bascule icones" aria-label="Hauteur des heures">
                {[Rows3, StretchVertical, Columns3].map((I, i) => (
                  <button key={i} type="button" aria-pressed={zoom === i} title={['Serré', 'Normal', 'Aéré'][i]} onClick={() => setZoom(i)}><I size={16} /></button>
                ))}
              </div>
            ) : null}
            <div className="bascule">
              <button type="button" aria-pressed={compact} onClick={() => setCompact(true)}><Rows3 size={16} />Compact</button>
              <button type="button" aria-pressed={!compact} onClick={() => setCompact(false)}><LayoutGrid size={16} />Cartes</button>
            </div>
          </div>
        </div>
        {erreur ? <Vide titre={erreur}>Lance-le avec « Hermes.cmd » puis recharge la page.</Vide> : null}
        {donnees ? (
          <div className="planning-corps">
            <button type="button" className="bouton ouvrir-panneau" aria-expanded={panneauOuvert} onClick={() => setPanneauOuvert(!panneauOuvert)}>
              Comptes {selection.size}/{comptes.size} · Banque {banque.length}
              <ChevronDown size={16} className="chevron" />
            </button>
            <div className={panneauOuvert ? 'colonne-gauche ouverte' : 'colonne-gauche'}>
              <Comptes marques={marques} selection={selection} setSelection={setSelection} regroupement={regroupement} setRegroupement={setRegroupement} compteurs={compteurs} />
              {vue !== 'banque' ? (
                <div className="carte bloc-banque" {...surDepot((id) => deplacer(id, null))}>
                  <div className="comptes-tete"><Archive size={16} /><b>Banque</b><span className="jeton">{banque.length}</span></div>
                  {banque.length ? (
                    banque.slice(0, 8).map((x) => <CartePost key={x.post.id} post={x.post} comptes={x.comptes} fuseau={fuseau} compact />)
                  ) : (
                    <small className="aide">Aucune vidéo en attente de date.</small>
                  )}
                  {banque.length > 8 ? <button type="button" className="plus" onClick={() => setVue('banque')}>Voir les {banque.length}</button> : null}
                </div>
              ) : null}
            </div>
            <div className="planning-vue">
              {vue === 'jour' || vue === '3jours' || vue === 'semaine' ? (
                <Grille jours={jours} postsParJour={postsParJour} fuseau={fuseau} maintenant={maintenant} compact={compact} hauteur={HAUTEURS[zoom] ?? HAUTEURS[1]} aujourdhui={aujourdhui} joursDepasses={joursDepasses} onDeposer={deposer} />
              ) : vue === 'mois' ? (
                <Mois jours={jours} mois={ancreEffective.slice(0, 7)} postsParJour={postsParJour} fuseau={fuseau} compact={compact} aujourdhui={aujourdhui} joursDepasses={joursDepasses} onDeposer={(id, j) => deposer(id, j, null)} ouvrirJour={(j) => { setAncre(j); setVue('jour') }} />
              ) : vue === 'liste' ? (
                <Liste jours={jours} postsParJour={postsParJour} fuseau={fuseau} compact={compact} aujourdhui={aujourdhui} />
              ) : (
                <Banque posts={banque} fuseau={fuseau} compact={compact} />
              )}
            </div>
          </div>
        ) : null}
        {message ? <div className="toast" role="status">{message}</div> : null}
      </div>
      {nouveau && donnees ? (
        <NouveauPost marques={marques} fuseau={fuseau} maintenant={maintenant} fermer={() => setNouveau(false)} cree={() => { setNouveau(false); charger() }} />
      ) : null}
    </>
  )
}
