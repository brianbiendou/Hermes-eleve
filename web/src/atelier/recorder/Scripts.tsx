import { ArrowLeft, RotateCcw, Trash2, Zap } from 'lucide-react'
import { memo, useState, type FormEvent, type MouseEvent } from 'react'
import { api, type ProjetResume } from '../api'
import { PuceStatut } from '../components/commun'
import { aller, dansLeFiltre, useEtat, usePreference } from '../etat'

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

export default memo(function Scripts({ slug, verrouille }: { slug?: string; verrouille: boolean }) {
  const { etat, toast, marque, polesDuFiltre, pole, recharger } = useEtat()
  const [titre, setTitre] = useState('')
  const [creation, setCreation] = useState(false)
  // Filtre : les scripts des vidéos déjà publiées mis de côté (retenu d'une visite à l'autre).
  const [masquerPublies, setMasquerPublies] = usePreference('recorder.masquerPublies', true)
  const [voirRejetes, setVoirRejetes] = useState(false)
  const [enCours, setEnCours] = useState<string | null>(null)

  const projets = etat?.projets ?? []
  // Les projets de la marque choisie (ou de toutes) avec un script, plus le projet ouvert (prise libre).
  const duPlan: ProjetResume[] = projets.filter((p) => p.slug === slug || (p.aScript && dansLeFiltre(p, marque)))
  const rejetes = duPlan.filter((p) => p.rejete)
  // Déjà tourné : la vidéo est au montage, en revue, en publication ou publiée ; il n'y a plus rien à filmer.
  const dejaTourne = (p: ProjetResume) => !['idee', 'script', 'tournage'].includes(p.statut)
  const publies = duPlan.filter((p) => !p.rejete && dejaTourne(p))
  const liste: ProjetResume[] = voirRejetes
    ? rejetes
    : duPlan.filter((p) => p.slug === slug || (!p.rejete && !(masquerPublies && dejaTourne(p))))

  // La poubelle : le script est rejeté (tu n'en veux plus), il quitte les listes ; « Rejetés » permet de le reprendre.
  const rejeter = async (p: ProjetResume, rejete: boolean) => {
    if (enCours) return
    if (verrouille) {
      toast('Arrête d’abord la prise en cours')
      return
    }
    setEnCours(p.slug)
    try {
      await api.majProjet(p.slug, { rejete })
      toast(rejete ? `« ${p.titre} » rejeté` : `« ${p.titre} » reprend sa place`)
      if (rejete && p.slug === slug) aller('recorder')
      if (!rejete && rejetes.length <= 1) setVoirRejetes(false)
      recharger()
    } catch (err) {
      toast(`Impossible : ${(err as Error).message}`)
    } finally {
      setEnCours(null)
    }
  }

  const bloquer = (e: MouseEvent) => {
    if (!verrouille) return false
    e.preventDefault()
    toast('Arrête d’abord la prise en cours')
    return true
  }

  const creer = async (e: FormEvent) => {
    e.preventDefault()
    const t = titre.trim()
    if (!t || creation) return
    if (verrouille) {
      toast('Arrête d’abord la prise en cours')
      return
    }
    setCreation(true)
    try {
      const pourQui = polesDuFiltre[0]?.id ?? etat?.poles[0]?.id
      if (!pourQui) throw new Error('aucune marque, crée-la d’abord dans les Réglages')
      const { slug: nouveau } = await api.creerProjet({ titre: t, pole: pourQui, type: 'reseaux' })
      setTitre('')
      toast('Projet créé, à toi de jouer')
      aller('recorder', nouveau)
    } catch (err) {
      toast(`Création impossible : ${(err as Error).message}`)
    } finally {
      setCreation(false)
    }
  }

  return (
    <aside className="rc-col rc-gauche" aria-label="Scripts">
      <div className="rc-retour">
        <a className="bouton fantome petit" href={slug ? `#/contenu/projets/${encodeURIComponent(slug)}` : '#/contenu/projets'} onClick={bloquer}>
          <ArrowLeft size={14} aria-hidden="true" /> Retour
        </a>
      </div>
      <div className="rc-col-tete">
        <span className="rc-titre-col">{voirRejetes ? 'Scripts rejetés' : 'Scripts'}</span>
        <span className="mono discret">{liste.filter((p) => p.aScript).length}</span>
      </div>

      <div className="rc-filtres" role="group" aria-label="Filtrer les scripts">
        {voirRejetes ? (
          <button type="button" className="rc-filtre" onClick={() => setVoirRejetes(false)}>
            <ArrowLeft size={12} aria-hidden="true" /> Tous les scripts
          </button>
        ) : (
          <>
            <button
              type="button"
              className="rc-filtre"
              aria-pressed={masquerPublies}
              onClick={() => setMasquerPublies(!masquerPublies)}
              title={
                masquerPublies
                  ? 'Afficher aussi les vidéos déjà tournées (montage, revue, publication, publiées)'
                  : 'Ne garder que les scripts encore à tourner'
              }
            >
              {masquerPublies ? `Déjà tournés masqués (${publies.length})` : `Masquer les déjà tournés (${publies.length})`}
            </button>
            {rejetes.length > 0 && (
              <button type="button" className="rc-filtre" onClick={() => setVoirRejetes(true)}>
                Rejetés ({rejetes.length})
              </button>
            )}
          </>
        )}
      </div>

      <nav className="rc-scripts" aria-label="Choisir un script">
        {!etat && <p className="rc-aide rc-scripts-vide">Chargement…</p>}
        {etat && liste.length === 0 && (
          <p className="rc-aide rc-scripts-vide">
            {voirRejetes
              ? 'Aucun script rejeté.'
              : 'Aucun script à tourner. Écris-en un depuis un projet, ou lance une prise libre ci-dessous.'}
          </p>
        )}
        {liste.map((p) => {
          const actif = p.slug === slug
          return (
            <div key={p.slug} className="rc-script-ligne">
              <button
                type="button"
                className="rc-script"
                aria-current={actif ? 'true' : undefined}
                onClick={(e) => {
                  if (actif || bloquer(e)) return
                  aller('recorder', p.slug)
                }}
              >
                <span className="rc-script-titre">
                  <span className="rc-script-pole" style={{ background: pole(p.pole)?.couleur ?? 'var(--discret)' }} aria-hidden="true" />
                  <span className="rc-script-nom">{p.titre}</span>
                </span>
                <span className="rc-script-meta">
                  <span className="mono">
                    {!p.aScript ? 'Sans script' : p.nbEtapes > 0 ? pluriel(p.nbEtapes, 'étape') : pluriel(p.nbLignes, 'ligne')} ·{' '}
                    {pluriel(p.nbRushes, 'prise')}
                  </span>
                  <PuceStatut statut={p.statut} />
                </span>
              </button>
              {p.aScript && (
                <button
                  type="button"
                  className="rc-script-action"
                  disabled={enCours === p.slug}
                  onClick={() => rejeter(p, !p.rejete)}
                  title={p.rejete ? 'Reprendre ce script' : 'Rejeter ce script (je n’en veux plus)'}
                  aria-label={p.rejete ? `Reprendre « ${p.titre} »` : `Rejeter « ${p.titre} »`}
                >
                  {p.rejete ? <RotateCcw size={14} aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
                </button>
              )}
            </div>
          )
        })}
      </nav>

      <form className="rc-yolo" onSubmit={creer}>
        <div className="rc-yolo-tete">
          <Zap size={14} aria-hidden="true" />
          <h2>Prise libre (YOLO)</h2>
        </div>
        <p className="rc-aide">Filme sans script, Claude s’occupe du tri au montage.</p>
        <div className="rc-yolo-champ">
          <input
            className="champ"
            value={titre}
            onChange={(e) => setTitre(e.target.value)}
            placeholder="Titre de la vidéo"
            aria-label="Titre de la prise libre"
            maxLength={120}
          />
          <button className="bouton principal petit" type="submit" disabled={!titre.trim() || creation}>
            {creation ? 'Création…' : 'Créer'}
          </button>
        </div>
      </form>
    </aside>
  )
})
