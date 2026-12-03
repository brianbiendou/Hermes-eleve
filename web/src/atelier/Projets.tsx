import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { api, LIBELLES_STATUT, type Statut } from './api'
import { Entete, PucePole } from './components/commun'
import { aller, useEtat, useProjetsDuFiltre } from './etat'

const COLONNES: Statut[] = ['script', 'tournage', 'montage', 'revue', 'publication', 'publie']

function NouveauProjet({ fermer }: { fermer: () => void }) {
  const { etat, polesDuFiltre, toast } = useEtat()
  const [titre, setTitre] = useState('')
  const [pole, setPole] = useState(polesDuFiltre[0]?.id ?? etat?.poles[0]?.id ?? '')
  const [format, setFormat] = useState('vertical')
  const [hook, setHook] = useState('')
  const [occupe, setOccupe] = useState(false)

  const creer = async (avecClaude: boolean) => {
    if (!titre.trim()) return
    setOccupe(true)
    try {
      const marque = pole || etat?.poles[0]?.id
      if (!marque) throw new Error('Aucune marque : crée-la d’abord dans les Réglages.')
      const { slug } = await api.creerProjet({ titre, pole: marque, type: 'reseaux', format, hook })
      if (avecClaude) await api.envoyerAClaude(`/script ${slug}`)
      toast(avecClaude ? 'Projet créé, Claude écrit le script' : 'Projet créé')
      aller('projets', slug, 'script')
    } catch (e) {
      toast((e as Error).message)
      setOccupe(false)
    }
  }

  return (
    <div className="voile" onClick={fermer}>
      <form
        className="fenetre etroite"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          creer(true)
        }}
      >
        <div className="haut">
          <h2>Nouveau projet</h2>
          <button type="button" className="bouton petit icone fantome" onClick={fermer} aria-label="Fermer">
            <X size={15} />
          </button>
        </div>
        <label className="etiquette">
          Titre de travail
          <input id="np-titre" className="champ" autoFocus value={titre} onChange={(e) => setTitre(e.target.value)} placeholder="Ex. 3 outils gratuits qui m’ont fait gagner 2 h par jour" />
        </label>
        <label className="etiquette">
          Hook (facultatif)
          <input id="np-hook" className="champ" value={hook} onChange={(e) => setHook(e.target.value)} placeholder="La phrase des 2 premières secondes" />
        </label>
        <div className="rangee" style={{ alignItems: 'stretch' }}>
          {(etat?.poles ?? []).length > 1 ? (
            <label className="etiquette" style={{ flex: 1 }}>
              Marque
              <select id="np-pole" className="champ" value={pole} onChange={(e) => setPole(e.target.value)}>
                {(etat?.poles ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.nom}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="etiquette" style={{ flex: 1 }}>
            Format
            <select id="np-format" className="champ" value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="vertical">Vertical (TikTok, Reels, Shorts)</option>
              <option value="long">YouTube long</option>
              <option value="post">Post texte (LinkedIn, X)</option>
            </select>
          </label>
        </div>
        <div className="rangee" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="bouton" disabled={occupe || !titre.trim()} onClick={() => creer(false)}>
            Créer sans script
          </button>
          <button type="submit" className="bouton principal" disabled={occupe || !titre.trim()}>
            Créer et faire écrire le script
          </button>
        </div>
      </form>
    </div>
  )
}

export default function Projets() {
  const { etat } = useEtat()
  const projets = useProjetsDuFiltre()
  const [creation, setCreation] = useState(false)
  if (!etat) return <div className="page-int discret">Chargement…</div>

  return (
    <div className="page-int large">
      <Entete titre="Projets" sous="Une vidéo = un dossier dans contenu/projets, du script jusqu’au dossier de publication.">
        <button className="bouton principal" onClick={() => setCreation(true)}>
          <Plus size={15} /> Nouveau projet
        </button>
      </Entete>
      <div className="colonnes">
        {COLONNES.map((s) => {
          const items = projets.filter((p) => (s === 'script' ? p.statut === 'script' || p.statut === 'idee' : p.statut === s))
          return (
            <section key={s} className="colonne" aria-label={LIBELLES_STATUT[s]}>
              <div className="haut">
                <h3>{LIBELLES_STATUT[s]}</h3>
                <span className="discret mono">{items.length}</span>
              </div>
              {items.map((p) => (
                <a key={p.slug} href={`#/contenu/projets/${p.slug}`} className="carte cliquable mini" style={{ textDecoration: 'none' }}>
                  <b style={{ fontWeight: 550 }}>{p.titre}</b>
                  <span className="rangee">
                    <PucePole id={p.pole} />
                    {p.versions.length > 0 && <span className="puce">{p.versions.at(-1)}</span>}
                  </span>
                  <span className="discret" style={{ fontSize: 12 }}>
                    {p.nbLignes ? `${p.nbLignes} lignes` : 'Sans script'} · {p.nbRushes} prises
                    {p.commentairesOuverts ? ` · ${p.commentairesOuverts} retours` : ''}
                  </span>
                </a>
              ))}
            </section>
          )
        })}
      </div>
      {creation && <NouveauProjet fermer={() => setCreation(false)} />}
    </div>
  )
}
