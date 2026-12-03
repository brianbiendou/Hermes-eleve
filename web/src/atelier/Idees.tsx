import { ExternalLink, FileText, Search, X } from 'lucide-react'
import { useState } from 'react'
import { api, type Idee } from './api'
import Markdown from './components/Markdown'
import { dateCourte, Entete, PucePole, Vide } from './components/commun'
import { aller, dansLeFiltre, TOUTES, useEtat } from './etat'

const FILTRES = [
  { id: 'nouvelle', nom: 'Nouvelles' },
  { id: 'retenue', nom: 'Retenues' },
  { id: 'projet', nom: 'En projet' },
  { id: 'ecartee', nom: 'Écartées' },
  { id: 'toutes', nom: 'Toutes' },
] as const

const nombre = (n?: number) =>
  n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.0', '')} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n)

function CarteIdee({ idee }: { idee: Idee }) {
  const { etat, toast } = useEtat()
  const [occupe, setOccupe] = useState(false)

  const creer = async () => {
    setOccupe(true)
    try {
      // Une idée sans marque connue va à ta première marque.
      const pole = etat?.poles.some((p) => p.id === idee.pole) ? idee.pole : etat?.poles[0]?.id ?? idee.pole
      const { slug } = await api.creerProjet({ titre: idee.titre, pole, format: idee.format, hook: idee.hook, idee: idee.slug })
      await api.envoyerAClaude(`/script ${slug}`)
      toast('Projet créé, Claude écrit le script')
      aller('projets', slug, 'script')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setOccupe(false)
    }
  }
  const statut = (s: Idee['statut']) => api.majIdee(idee.slug, { statut: s }).catch((e) => toast(e.message))

  return (
    <article className="carte idee">
      <div className="haut">
        <span className="rangee">
          <PucePole id={idee.pole} />
          <span className="puce">{idee.format === 'long' ? 'YouTube long' : idee.format === 'post' ? 'Post' : 'Vertical'}</span>
        </span>
        <span className="discret mono">{dateCourte(idee.creeLe)}</span>
      </div>
      <h3>{idee.titre}</h3>
      {idee.hook && <blockquote className="hook">« {idee.hook} »</blockquote>}
      {idee.angle && <p className="second">{idee.angle}</p>}
      {idee.pourquoi && (
        <div className="pourquoi">
          <span className="etiquette-mini">Pourquoi ça marche</span>
          <p>{idee.pourquoi}</p>
        </div>
      )}
      {Array.isArray(idee.structure) && idee.structure.length ? (
        <details>
          <summary className="second">Structure proposée ({idee.structure.length} temps)</summary>
          <ol>{idee.structure.map((s, i) => <li key={i}>{s}</li>)}</ol>
        </details>
      ) : null}
      {Array.isArray(idee.conseils) && idee.conseils.length ? (
        <div className="pourquoi">
          <span className="etiquette-mini">Pour la tourner</span>
          <ul className="conseils">{idee.conseils.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </div>
      ) : null}
      {Array.isArray(idee.sources) && idee.sources.length ? (
        <div className="sources">
          {idee.sources.map((s, i) => (
            <a key={i} href={s.url} target="_blank" rel="noreferrer" className="source">
              <ExternalLink size={12} />
              <span>{s.compte ?? s.plateforme ?? 'source'}</span>
              {s.vues != null && <span className="mono">{nombre(s.vues)} vues</span>}
              {s.date && <span className="discret">{dateCourte(s.date)}</span>}
            </a>
          ))}
        </div>
      ) : null}
      {idee._erreur && <p className="erreur">{idee._erreur}</p>}
      <div className="rangee" style={{ marginTop: 4 }}>
        {idee.statut === 'projet' && idee.projet ? (
          <a className="bouton petit" href={`#/contenu/projets/${idee.projet}`}>Voir le projet</a>
        ) : (
          <>
            <button className="bouton petit principal" disabled={occupe} onClick={creer}>
              {occupe ? 'Création…' : 'Créer le projet et le script'}
            </button>
            {idee.statut !== 'retenue' && <button className="bouton petit" onClick={() => statut('retenue')}>Garder pour plus tard</button>}
            {idee.statut !== 'ecartee' ? (
              <button className="bouton petit fantome" onClick={() => statut('ecartee')}>Écarter</button>
            ) : (
              <button className="bouton petit fantome" onClick={() => statut('nouvelle')}>Remettre</button>
            )}
          </>
        )}
      </div>
    </article>
  )
}

export default function Idees() {
  const { etat, marque, toast } = useEtat()
  const [filtre, setFiltre] = useState<(typeof FILTRES)[number]['id']>('nouvelle')
  const [sujet, setSujet] = useState('')
  const [rapport, setRapport] = useState<{ titre: string; texte: string } | null>(null)
  if (!etat) return <div className="page-int discret">Chargement…</div>

  const duPlan = etat.idees.filter((i) => dansLeFiltre(i, marque))
  const visibles = filtre === 'toutes' ? duPlan : duPlan.filter((i) => i.statut === filtre)

  const chercher = async () => {
    // Avec plusieurs marques, la marque choisie dans le filtre part avec la demande.
    const pour = marque !== TOUTES && etat.poles.length > 1 ? ` ${marque}` : ''
    await api.envoyerAClaude(`/idees${pour}${sujet.trim() ? ` ${sujet.trim()}` : ''}`)
    toast('Claude cherche ce qui buzze, les idées arrivent ici')
    setSujet('')
  }
  const ouvrirRapport = async (fichier: string, titre: string) => {
    const texte = await api.texte(fichier)
    setRapport({ titre, texte: texte ?? 'Rapport introuvable.' })
  }

  return (
    <div className="page-int">
      <Entete titre="Idées et buzz" sous="Ce qui a percé dans ta niche, adapté à ta sauce.">
        <input
          className="champ"
          style={{ width: 280 }}
          placeholder="Sujet à creuser (facultatif)"
          value={sujet}
          onChange={(e) => setSujet(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && chercher()}
        />
        <button className="bouton principal" onClick={chercher}>
          <Search size={15} /> Chercher le buzz
        </button>
      </Entete>

      <div className="onglets" role="tablist">
        {FILTRES.map((f) => (
          <button key={f.id} role="tab" aria-selected={filtre === f.id} onClick={() => setFiltre(f.id)}>
            {f.nom} <span className="discret mono">{f.id === 'toutes' ? duPlan.length : duPlan.filter((i) => i.statut === f.id).length}</span>
          </button>
        ))}
      </div>

      <div className="deux-colonnes">
        <div className="pile">
          {visibles.length === 0 ? (
            <Vide>
              <p>Aucune idée ici.</p>
              <p className="discret">« Chercher le buzz » lance Claude : il regarde ce qui a marché ces dernières 24 à 72 h et propose des idées.</p>
            </Vide>
          ) : (
            visibles.map((i) => <CarteIdee key={i.slug} idee={i} />)
          )}
        </div>
        <aside className="pile">
          <h2>Rapports de veille</h2>
          {etat.veille.length === 0 ? (
            <p className="discret">Les analyses détaillées de Claude apparaîtront ici.</p>
          ) : (
            <div className="liste">
              {etat.veille.map((v) => (
                <button key={v.fichier} className="ligne-liste bouton-ligne" onClick={() => ouvrirRapport(v.fichier, v.titre)}>
                  <FileText size={15} />
                  <span className="principal">
                    <span>{v.titre}</span>
                    <span className="discret mono">{v.date}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>

      {rapport && (
        <div className="voile" onClick={() => setRapport(null)}>
          <div className="fenetre" role="dialog" aria-label={rapport.titre} onClick={(e) => e.stopPropagation()}>
            <div className="haut">
              <h2>{rapport.titre}</h2>
              <button className="bouton petit icone fantome" onClick={() => setRapport(null)} aria-label="Fermer">
                <X size={15} />
              </button>
            </div>
            <Markdown texte={rapport.texte} />
          </div>
        </div>
      )}
    </div>
  )
}
