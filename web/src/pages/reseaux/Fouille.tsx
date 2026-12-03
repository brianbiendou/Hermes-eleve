import { useEffect, useMemo, useState } from 'react'
import { Search, UserPlus } from 'lucide-react'
import { api, useDonnees } from '../../api'
import { Vide, ilYa } from '../../components/commun'
import ListeVideos, { type Vue } from './ListeVideos'
import { NOM_PUBLICATION, PROFIL, court, ratioTexte, vuesParJourDe, type CompteSurveille, type PlateformeVeille, type PublicationVeille, type Sujet } from './types'
import './fouille.css'

// Réponse de /api/reseaux/<réseau>/fouille?marque=<profil> (server/reseaux.mjs, lireFouille).
type PublicationFouille = PublicationVeille & { nom?: string | null; fouille?: { requetes: string[]; trouveLe: string | null }; suivi?: boolean }
interface Suggestion {
  handle: string
  nom: string | null
  videos: number
  requetes: string[]
  vuesMax: number | null
  derniereFois: string | null
  // Connus quand la fouille a relevé le compte à part : médiane de ses vues récentes, abonnés, meilleur ratio trouvé.
  mediane?: number | null
  abonnes?: number | null
  ratioMax?: number | null
}
interface Fouille {
  plateforme: PlateformeVeille
  marque: string
  maintenant: string
  majLe: string | null
  dernierePasse: string | null
  // État du dernier passage du navigateur : ok, requise (pas de session), captcha, blocage, indisponible.
  connexion: string | null
  regles: { vuesMin: number | null; jours: number | null }
  seuils?: { ratio: number; vues: number }
  requetes: { requete: string; gardees: number; erreur: string | null }[]
  niches?: Record<string, Sujet[] | null>
  publications: PublicationFouille[]
  suggestions: Suggestion[]
}

const TRIS = [
  { id: 'vues', nom: 'Plus de vues' },
  { id: 'ratio', nom: 'Meilleur ratio' },
  { id: 'parJour', nom: 'Plus de vues par jour' },
  { id: 'recents', nom: 'Plus récents' },
] as const
const NOMS_RESEAUX: Record<PlateformeVeille, string> = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' }
const CONNEXION_INSTAGRAM = 'node outils/visuels/capture_web.mjs --connexion https://www.instagram.com'

// « Trouvé en fouillant » : les vidéos en français qui font beaucoup de vues, trouvées par les recherches de la veille dans
// la niche de la marque, chez des comptes que tu ne suis pas forcément. Mêmes cartes et même Refaire que les Inspirations ;
// la pastille du ratio apparaît quand la médiane du compte est connue.
export default function Fouille({ plateforme, marque, vue, version = 0, notifier, onCopier, onRefaire, surSuivi }: {
  plateforme: PlateformeVeille
  marque: string
  vue: Vue
  // Monte quand la page a fini un relevé : la fouille est relue.
  version?: number
  notifier: (m: string) => void
  onCopier: (p: PublicationVeille) => void
  onRefaire: (p: PublicationVeille) => void
  // Un compte suggéré vient d'être suivi : la page l'ajoute à ses comptes d'inspiration.
  surSuivi: (c: CompteSurveille) => void
}) {
  const { donnees, setDonnees, erreur, charger } = useDonnees<Fouille>(`/api/reseaux/${plateforme}/fouille?marque=${encodeURIComponent(marque)}`)
  useEffect(() => {
    if (version) charger()
  }, [version]) // eslint-disable-line react-hooks/exhaustive-deps
  const [niche, setNiche] = useState(true)
  const [requete, setRequete] = useState('toutes')
  const [tri, setTri] = useState<(typeof TRIS)[number]['id']>('vues')
  const [suivis, setSuivis] = useState<Set<string>>(new Set())

  // Les reels (Instagram) sont au masculin, les vidéos au féminin.
  const nom = NOM_PUBLICATION[plateforme]
  const feminin = plateforme !== 'instagram'
  const trouve = (n: number) => `${feminin ? 'trouvée' : 'trouvé'}${n > 1 ? 's' : ''}`
  const garde = (n: number) => `${feminin ? 'gardée' : 'gardé'}${n > 1 ? 's' : ''}`
  const instagram = plateforme === 'instagram'
  const maintenant = donnees ? Date.parse(donnees.maintenant) : Date.now()
  const sujets = donnees?.niches?.[marque] ?? null
  const dansNiche = (p: PublicationFouille) => (sujets?.length ? !!p.sujet && sujets.includes(p.sujet) : true)
  const affichees = useMemo(() => (donnees?.publications ?? []).filter((p) => !p.masque), [donnees])
  const avecRatio = affichees.some((p) => p.ratio !== null)
  const deLaNiche = affichees.filter((p) => !niche || dansNiche(p))
  // Les recherches qui ont trouvé quelque chose, de la plus fructueuse à la moins.
  const parRequete = new Map<string, number>()
  for (const p of deLaNiche) for (const q of p.fouille?.requetes ?? []) parRequete.set(q, (parRequete.get(q) ?? 0) + 1)
  const requetes = [...parRequete].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const tris = TRIS.filter((t) => t.id !== 'ratio' || avecRatio)
  const triActif = tris.some((t) => t.id === tri) ? tri : 'vues'
  const cle = {
    vues: (p: PublicationFouille) => p.vues,
    // Sans médiane connue, la vidéo passe après celles qui ont un ratio.
    ratio: (p: PublicationFouille) => p.ratio ?? -1,
    parJour: (p: PublicationFouille) => vuesParJourDe(p, maintenant) ?? 0,
    recents: (p: PublicationFouille) => Date.parse(p.date),
  }[triActif]
  const visibles = deLaNiche.filter((p) => requete === 'toutes' || p.fouille?.requetes.includes(requete)).sort((a, b) => cle(b) - cle(a) || b.vues - a.vues)
  const suggestions = (donnees?.suggestions ?? []).filter((s) => !suivis.has(s.handle))

  if (!donnees) return erreur ? <section className="carte bloc-fouille"><Vide titre={erreur} /></section> : null

  async function masquer(p: PublicationVeille) {
    try {
      await api(`/api/reseaux/${plateforme}/publications/${encodeURIComponent(p.id)}`, 'PATCH', { masque: !p.masque })
      if (donnees) setDonnees({ ...donnees, publications: donnees.publications.map((x) => (x.id === p.id ? { ...x, masque: !p.masque } : x)) })
      notifier(p.masque ? 'Remise dans tes propositions.' : 'Mise de côté : elle ne te sera plus proposée.')
    } catch (e) {
      notifier((e as Error).message)
    }
  }
  async function suivre(s: Suggestion) {
    try {
      const note = `Trouvé en fouillant${s.requetes.length ? ` (${s.requetes.slice(0, 2).map((q) => `« ${q} »`).join(', ')})` : ''}`
      const c = await api<{ handle: string; note: string }>(`/api/reseaux/${plateforme}/comptes`, 'POST', { handle: s.handle, marque, niche: true, note })
      setSuivis(new Set([...suivis, c.handle]))
      surSuivi({ handle: c.handle, nom: s.nom, marque, secondaire: null, abonnes: s.abonnes ?? null, niche: true, note: c.note ?? note, aVerifier: false, mediane90j: null, publications90j: 0, scanne: false })
      notifier(`@${c.handle} rejoint tes inspirations ; ses ${nom.des} arriveront au prochain relevé.`)
    } catch (e) {
      notifier((e as Error).message)
    }
  }

  const derniere = donnees.dernierePasse
  const tentees = donnees.requetes
  const seuilRatio = donnees.seuils?.ratio ?? 2
  return (
    <section className="carte bloc-fouille">
      <div className="bloc-tete">
        <div>
          <h2><Search size={17} className="icone-envoyees" />Trouvé en fouillant</h2>
          <p className="aide">
            Des {nom.des} en français qui font beaucoup de vues{donnees.regles.vuesMin ? ` (au moins ${court(donnees.regles.vuesMin)})` : ''}, {trouve(2)} par les recherches de la veille dans ta niche, chez des comptes que tu ne suis pas forcément.{' '}
            {avecRatio
              ? `La pastille dit combien de fois la médiane de son compte ${feminin ? 'la' : 'le'} ${nom.un} fait, quand cette médiane est connue (un outlier fait au moins ×${seuilRatio}) ; sinon, ce qui compte, ce sont les vues.`
              : 'Pas de médiane ici : ce qui compte, ce sont les vues.'}{' '}
            « Refaire » lance Claude comme sur les autres cartes.
          </p>
        </div>
      </div>
      {derniere ? (
        <p className="ligne-fouille">
          <span>Dernière fouille {ilYa(derniere, maintenant)}</span>
          {tentees.length ? <span>{tentees.map((q) => `« ${q.requete} » (${q.erreur ? 'interrompue' : `${q.gardees} ${garde(q.gardees)}`})`).join(', ')}</span> : null}
        </p>
      ) : null}
      {affichees.length ? (
        <div className="filtres filtres-fouille">
          {sujets?.length ? (
            <div className="bascule">
              <button type="button" aria-pressed={niche} onClick={() => setNiche(true)}>Ma niche <small>{affichees.filter(dansNiche).length}</small></button>
              <button type="button" aria-pressed={!niche} onClick={() => setNiche(false)}>Tous <small>{affichees.length}</small></button>
            </div>
          ) : null}
          {requetes.length > 1 ? (
            <select className="champ choix-requete" value={requete} onChange={(e) => setRequete(e.target.value)} aria-label="Recherche">
              <option value="toutes">Toutes les recherches ({deLaNiche.length})</option>
              {requetes.map(([q, n]) => <option key={q} value={q}>« {q} » ({n})</option>)}
            </select>
          ) : null}
          <select className="champ tri tri-fouille" value={triActif} onChange={(e) => setTri(e.target.value as typeof tri)} aria-label={`Trier les ${nom.des} ${trouve(2)}`}>
            {tris.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}
          </select>
        </div>
      ) : null}
      {visibles.length ? (
        <ListeVideos key={`fouille-${vue}-${niche}-${requete}-${triActif}`} videos={visibles} vue={vue} maintenant={maintenant} nomDes={nom.des} onCopier={onCopier} onMasquer={masquer} onRefaire={onRefaire} />
      ) : affichees.length ? (
        <Vide titre="Rien avec ces filtres">Passe sur « Tous » ou sur « Toutes les recherches ».</Vide>
      ) : instagram && donnees.connexion === 'requise' ? (
        <Vide titre="Instagram attend ta connexion">
          La fouille passe à 8 h et 17 h dans le Chrome de Hermes, avec ta session. Connecte-toi une fois avec <code>{CONNEXION_INSTAGRAM}</code>, puis ferme la fenêtre : la fouille suivante remplira ce bloc.
        </Vide>
      ) : instagram && (donnees.connexion === 'captcha' || donnees.connexion === 'blocage') ? (
        <Vide titre={donnees.connexion === 'captcha' ? 'Instagram a demandé une vérification' : 'Instagram a limité les visites'}>
          La fouille s’est arrêtée net, sans insister. {donnees.connexion === 'captcha' ? <>Ouvre Instagram une fois à la main pour la passer : <code>{CONNEXION_INSTAGRAM}</code>.</> : 'Elle réessaiera au prochain passage.'}
        </Vide>
      ) : instagram ? (
        <Vide titre={derniere ? 'Rien trouvé au dernier passage' : 'Pas encore de fouille'}>
          {derniere ? 'Les recherches tournent d’un passage à l’autre : d’autres sujets de ta niche passeront au prochain relevé.' : 'Au prochain relevé (8 h ou 17 h), la veille cherche des reels en français dans ta niche et les range ici.'}
        </Vide>
      ) : (
        <Vide titre={derniere ? 'Rien trouvé à la dernière fouille' : `Pas encore de fouille ${NOMS_RESEAUX[plateforme]}`}>
          {derniere ? 'D’autres recherches de ta niche passeront à la prochaine fouille.' : `Les ${nom.des} ${NOMS_RESEAUX[plateforme]} en français trouvées dans ta niche arriveront ici.`}
        </Vide>
      )}

      {suggestions.length ? (
        <div className="suggestions-comptes">
          <h3>Comptes qui reviennent</h3>
          <p className="aide">Trouvés plusieurs fois en fouillant, ou dont une vidéo fait au moins 3 fois la médiane du compte, pas encore suivis. Les plus forts ratios d’abord. « Suivre » en fait un compte d’inspiration ; rien n’est ajouté sans toi.</p>
          <ul>
            {suggestions.map((s) => {
              const chiffres = [
                `${s.videos} ${s.videos > 1 ? nom.des : nom.un} ${trouve(s.videos)}`,
                s.vuesMax ? `jusqu’à ${court(s.vuesMax)} vues` : null,
                s.ratioMax ? `${ratioTexte(s.ratioMax)} sa médiane` : null,
              ].filter(Boolean).join(', ')
              // Abonnés et médiane d'abord : la fin de la ligne (les recherches) peut être coupée sans rien perdre d'important.
              const detail = [s.abonnes ? `${court(s.abonnes)} abonnés` : null, s.mediane ? `médiane ${court(s.mediane)}` : null, s.requetes.length ? s.requetes.slice(0, 3).map((q) => `« ${q} »`).join(', ') : null].filter(Boolean).join(' · ')
              return (
                <li key={s.handle} className="suggestion">
                  <span className="initiale">{s.handle.replace(/^\W+/, '')[0]?.toUpperCase()}</span>
                  <span className="suggestion-qui">
                    <a href={PROFIL[plateforme](s.handle)} target="_blank" rel="noreferrer noopener">@{s.handle}</a>
                    {s.nom ? <small>{s.nom}</small> : null}
                  </span>
                  <span className="suggestion-chiffres">
                    <small>{chiffres}</small>
                    {detail ? <small className="suggestion-requetes">{detail}</small> : null}
                  </span>
                  <button type="button" className="bouton suivre" onClick={() => suivre(s)}><UserPlus size={15} />Suivre</button>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
