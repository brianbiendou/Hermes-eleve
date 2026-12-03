import { useEffect, useMemo, type ComponentType } from 'react'
import Barre from './components/Barre'
import { EnTete, Vide } from './components/commun'
import OngletsSection from './components/OngletsSection'
import { construireNavigation, resoudre, useChemin, type Entree, type Section } from './navigation'
import { useProfils } from './profils'
import AtelierApp from './atelier/AtelierApp'
import GardeErreur from './atelier/components/GardeErreur'
import TerminalClaude from './atelier/components/Terminal'
import { EtatProvider } from './atelier/etat'
import Accueil from './pages/Accueil'
import Planning from './pages/Planning'
import Reglages from './pages/Reglages'
import Reseau from './pages/reseaux/Reseau'
import StatsReseaux from './pages/stats/Reseaux'
import './pages/reseaux.css'
import './pages/stats.css'

// Pages d'une section à onglets : l'en-tête et les onglets sont communs, seul le contenu change.
const CONTENUS: Record<string, ComponentType<{ chemin: string }>> = {
  '/stats/reseaux': StatsReseaux,
}

function Page({ section, entree, chemin }: { section: Section; entree: Entree; chemin: string }) {
  if (entree.chemin === '/') return <Accueil />
  if (entree.chemin === '/planning') return <Planning section={section} />
  if (entree.chemin === '/reglages') return <Reglages section={section} />
  if (section.chemin === '/contenu') return <AtelierApp section={section} actif={entree.chemin} />
  // Une page par marque et par réseau : /reseaux/<marque>/<réseau>/<onglet>.
  if (section.chemin.startsWith('/reseaux/')) {
    const [, , marque, plateforme] = entree.chemin.split('/')
    return <Reseau marque={marque} plateforme={plateforme} chemin={chemin} />
  }
  const enfants = section.enfants
  const Contenu = CONTENUS[entree.chemin]
  return (
    <>
      <EnTete
        icone={enfants ? section.icone : entree.icone}
        teinte={section.teinte}
        titre={enfants ? section.nom : entree.nom}
        onglets={enfants ? <OngletsSection section={section} actif={entree.chemin} /> : undefined}
      />
      <div className="contenu">
        {Contenu ? <Contenu chemin={chemin} /> : <Vide titre="Page introuvable" />}
      </div>
    </>
  )
}

export default function App() {
  const chemin = useChemin()
  const profils = useProfils()
  const navigation = useMemo(() => construireNavigation(profils), [profils])
  const { section, entree } = resoudre(chemin, navigation)
  useEffect(() => {
    document.title = [entree.nom, section.enfants && section.nom !== entree.nom ? section.nom : null, 'Hermes'].filter(Boolean).join(' · ')
  }, [section, entree])
  // Recorder et Studio prennent tout l'écran : ce sont des outils de tournage et de revue.
  const plein = /^\/contenu\/(recorder(\/|$)|studio\/.)/.test(chemin)
  return (
    <EtatProvider>
      <div className={plein ? 'coquille plein' : 'coquille'}>
        <Barre chemin={chemin} navigation={navigation} />
        <main className="page">
          <Page key={entree.chemin} section={section} entree={entree} chemin={chemin} />
        </main>
        {/* Le chat : la session Claude Code du terminal, dans le dossier de Hermes, sur toutes les pages. */}
        <div className="zone-atelier zone-chat">
          <GardeErreur cle="terminal">
            <TerminalClaude />
          </GardeErreur>
        </div>
      </div>
    </EtatProvider>
  )
}
