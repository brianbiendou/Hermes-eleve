import { Archive } from 'lucide-react'
import { Vide } from '../../components/commun'
import { dateLongue, jourDeSemaine, nomCourt, plage } from '../../temps'
import CartePost from './CartePost'
import { EnTeteJour, surDepot, type PostVisible } from './Grille'

const MAX_PAR_CASE = 3

export function Mois({ jours, mois, postsParJour, fuseau, compact, aujourdhui, joursDepasses, onDeposer, ouvrirJour }: {
  jours: string[]
  mois: string
  postsParJour: Map<string, PostVisible[]>
  fuseau: string
  compact: boolean
  aujourdhui: string
  joursDepasses: Set<string>
  onDeposer: (id: string, jour: string) => void
  ouvrirJour: (jour: string) => void
}) {
  return (
    <div className="mois carte">
      <div className="mois-tete">
        {plage(jours[0], 7).map((j) => <span key={j}>{nomCourt(j)}</span>)}
      </div>
      <div className="mois-grille">
        {jours.map((j) => {
          const posts = postsParJour.get(j) ?? []
          return (
            <div key={j} className={`mois-case${j.slice(0, 7) !== mois ? ' hors-mois' : ''}${jourDeSemaine(j) >= 5 ? ' weekend' : ''}`} {...surDepot((id) => onDeposer(id, j))}>
              <button type="button" className="mois-jour" onClick={() => ouvrirJour(j)}>
                <EnTeteJour jour={j} posts={posts} aujourdhui={j === aujourdhui} depasse={joursDepasses.has(j)} etiquette={false} />
              </button>
              {posts.slice(0, MAX_PAR_CASE).map((x) => (
                <CartePost key={x.post.id} post={x.post} comptes={x.comptes} fuseau={fuseau} compact={compact} />
              ))}
              {posts.length > MAX_PAR_CASE ? (
                <button type="button" className="plus" onClick={() => ouvrirJour(j)}>+{posts.length - MAX_PAR_CASE}</button>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function Liste({ jours, postsParJour, fuseau, compact, aujourdhui }: {
  jours: string[]
  postsParJour: Map<string, PostVisible[]>
  fuseau: string
  compact: boolean
  aujourdhui: string
}) {
  const avecPosts = jours.filter((j) => postsParJour.get(j)?.length)
  if (!avecPosts.length) return <Vide titre="Rien de prévu sur ces deux semaines">Crée un post ou glisse une vidéo de la banque.</Vide>
  return (
    <div className="liste">
      {avecPosts.map((j) => (
        <section key={j} className="liste-jour">
          <h3>
            {j === aujourdhui ? <em>Aujourd’hui</em> : null}
            {dateLongue(j)}
            <span className="jeton">{postsParJour.get(j)!.length}</span>
          </h3>
          <div className="liste-posts">
            {postsParJour.get(j)!.map((x) => (
              <CartePost key={x.post.id} post={x.post} comptes={x.comptes} fuseau={fuseau} compact={compact} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function Banque({ posts, fuseau, compact }: { posts: PostVisible[]; fuseau: string; compact: boolean }) {
  if (!posts.length) {
    return (
      <Vide titre="La banque est vide">
        Les vidéos prêtes sans date arrivent ici. Glisse un post sur « Banque » pour le retirer du calendrier.
      </Vide>
    )
  }
  return (
    <div className="banque">
      <p className="banque-aide"><Archive size={16} />{posts.length} vidéo{posts.length > 1 ? 's' : ''} prête{posts.length > 1 ? 's' : ''}, sans date. Pour les programmer, ouvre une vue Jour, 3 jours ou Semaine et glisse-les depuis le bloc Banque, à gauche.</p>
      <div className="liste-posts">
        {posts.map((x) => (
          <CartePost key={x.post.id} post={x.post} comptes={x.comptes} fuseau={fuseau} compact={compact} />
        ))}
      </div>
    </div>
  )
}
