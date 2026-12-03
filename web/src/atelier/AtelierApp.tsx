// L'atelier de production dans Hermes : les pages reprises de l'orchestrateur, sous #/contenu/.
// Recorder et Studio prennent tout l'écran ; les autres pages gardent l'en-tête de la section Contenu.
import type { ReactNode } from 'react'
import { EnTete } from '../components/commun'
import OngletsSection from '../components/OngletsSection'
import type { Section } from '../navigation'
import GardeErreur from './components/GardeErreur'
import { TOUTES, useEtat, useRoute } from './etat'
import Idees from './Idees'
import ProjetPage from './Projet'
import Projets from './Projets'
import Recorder from './Recorder'
import Studio from './Studio'
import './atelier.css'

// Avec plusieurs marques, le filtre choisit celle dont on voit les idées, projets, Recorder et Studio (ou toutes).
// Une seule marque : pas de filtre.
function ChoixMarque() {
  const { etat, marque, setMarque } = useEtat()
  const poles = etat?.poles ?? []
  if (poles.length < 2) return null
  const choix = [{ id: TOUTES, nom: 'Toutes', couleur: 'var(--texte-2)' }, ...poles.map((p) => ({ id: p.id, nom: p.nom, couleur: p.couleur }))]
  return (
    <div className="plans-atelier" role="group" aria-label="Marque">
      {choix.map((p) => (
        <button key={p.id} type="button" aria-pressed={marque === p.id} style={{ ['--c' as string]: p.couleur }} onClick={() => setMarque(p.id)}>{p.nom}</button>
      ))}
    </div>
  )
}

function Contenu({ section, actif }: { section: Section; actif: string }) {
  const [page = 'projets', a, b] = useRoute()
  const { erreur } = useEtat()
  // Le Recorder et une vidéo ouverte dans le Studio prennent tout l'écran ; la liste du Studio garde la coquille.
  const plein = page === 'recorder' || (page === 'studio' && !!a)

  let vue: ReactNode
  switch (page) {
    case 'idees':
      vue = <Idees />
      break
    case 'recorder':
      vue = <Recorder key={a ?? 'aucun'} slug={a} />
      break
    case 'studio':
      vue = <Studio slug={a} version={b} />
      break
    default:
      vue = a ? <ProjetPage slug={a} onglet={b} /> : <Projets />
  }

  const corps = (
    <div className={plein ? 'zone-atelier plein' : 'zone-atelier'}>
      {erreur ? <div className="page-int"><p className="erreur">Le serveur Hermes ne répond pas : {erreur}. Lance « Hermes.cmd ».</p></div> : null}
      <GardeErreur cle={location.hash}>{vue}</GardeErreur>
    </div>
  )
  if (plein) return corps
  return (
    <>
      <EnTete icone={section.icone} teinte={section.teinte} titre={section.nom} onglets={<OngletsSection section={section} actif={actif} />} droite={<span className="zone-atelier"><ChoixMarque /></span>} />
      {corps}
    </>
  )
}

// L'état de l'atelier (EtatProvider) est fourni par App : le chat le partage sur toutes les pages.
export default function AtelierApp({ section, actif }: { section: Section; actif: string }) {
  return <Contenu section={section} actif={actif} />
}
