import { Component, type ReactNode } from 'react'

// Une page qui plante (fichier mal formé écrit pendant une modification…) affiche ce message au
// lieu d'effacer toute l'interface : le menu et le panneau Claude restent utilisables.
export default class GardeErreur extends Component<{ cle: string; children: ReactNode }, { erreur: Error | null; cle: string }> {
  state = { erreur: null as Error | null, cle: this.props.cle }

  static getDerivedStateFromError(erreur: Error) {
    return { erreur }
  }

  // Changer de page efface l'erreur.
  static getDerivedStateFromProps(props: { cle: string }, state: { cle: string }) {
    return props.cle !== state.cle ? { erreur: null, cle: props.cle } : null
  }

  render() {
    if (!this.state.erreur) return this.props.children
    return (
      <div className="page-int">
        <div className="vide" role="alert">
          <p>Cette page n’a pas pu s’afficher.</p>
          <p className="discret mono" style={{ fontSize: 12 }}>{this.state.erreur.message}</p>
          <p className="discret">Souvent un fichier en cours d’écriture par Claude. Les autres pages et le panneau Claude fonctionnent.</p>
          <button className="bouton" onClick={() => this.setState({ erreur: null })}>
            Réessayer
          </button>
        </div>
      </div>
    )
  }
}
