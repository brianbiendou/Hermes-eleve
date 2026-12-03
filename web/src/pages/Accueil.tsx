import { AlertCircle, Archive, ArrowRight, CheckCircle2, Hand, House, Plug, Wrench } from 'lucide-react'
import { useDonnees } from '../api'
import { EnTete, Vide, compact, nombre } from '../components/commun'
import { useProfils } from '../profils'
import { dateLongue, hhmm, parties } from '../temps'
import { logo, type Marque, type Publication } from './planning/types'
import { ratioTexte, type PublicationVeille } from './reseaux/types'
import './accueil.css'

interface Reponse {
  maintenant: string
  aVenir: Publication[]
  enErreur: number
  banque: number
  marques: Marque[]
  robots?: { total: number; enErreur: { id: string; nom: string; compte: string | null; erreur: string | null }[]; aSurveiller: number }
  outliers?: (PublicationVeille & { plateforme: string })[]
  // Les abonnés de tes comptes ; `marque` dit à quelle marque ils sont (sinon la première).
  abonnes?: { plateforme: string; marque?: string; abonnes: number | null; gagnes30j: number | null }[]
}

const FUSEAU = 'Europe/Paris'
const NOMS: Record<string, string> = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' }

// Sans adresse, une tâche informe seulement (les robots n'ont pas de page à eux).
function Tache({ href, icone: I, ton, children }: { href?: string; icone: typeof Hand; ton: string; children: React.ReactNode }) {
  if (!href) {
    return (
      <div className="tache info">
        <I size={18} className={ton} />
        <span>{children}</span>
      </div>
    )
  }
  return (
    <a className="tache" href={href}>
      <I size={18} className={ton} />
      <span>{children}</span>
      <ArrowRight size={16} className="fleche" />
    </a>
  )
}

export default function Accueil() {
  const { donnees, erreur } = useDonnees<Reponse>('/api/accueil', 30_000)
  const maintenant = donnees ? Date.parse(donnees.maintenant) : Date.now()
  const auj = parties(maintenant, FUSEAU)
  const plateformesDe = (p: Publication) => [...new Set(p.cibles.map((c) => c.compte.split(':')[1]))]
  const marqueDe = (p: Publication) => donnees?.marques.find((m) => m.id === p.cibles[0]?.compte.split(':')[0])
  // Les liens vers Réseaux vont à la marque concernée, sinon à ta première marque.
  const profils = useProfils()
  const premiere = profils[0]?.id ?? donnees?.marques[0]?.id ?? null
  const robots = donnees?.robots ?? { total: 0, enErreur: [], aSurveiller: 0 }
  const outliers = donnees?.outliers ?? []
  const abonnes = donnees?.abonnes ?? []
  const pageReseau = (marque: string | null | undefined, plateforme: string, onglet: string) =>
    marque ?? premiere ? `#/reseaux/${marque ?? premiere}/${plateforme}/${onglet}` : '#/reglages'

  const taches = donnees ? [
    donnees.enErreur ? <Tache key="pub" href="#/planning" icone={AlertCircle} ton="ton-rouge"><b>{donnees.enErreur}</b> post{donnees.enErreur > 1 ? 's' : ''} n’{donnees.enErreur > 1 ? 'ont' : 'a'} pas pu partir</Tache> : null,
    ...robots.enErreur.map((r) => <Tache key={r.id} icone={Wrench} ton="ton-rouge">Le robot <b>{r.nom}</b>{r.compte ? ` (@${r.compte})` : ''} est en erreur{r.erreur ? ` : ${r.erreur}` : ''}</Tache>),
    robots.aSurveiller ? <Tache key="alerte" icone={Wrench} ton="ton-orange"><b>{robots.aSurveiller}</b> robot{robots.aSurveiller > 1 ? 's' : ''} à surveiller</Tache> : null,
    profils.length && profils.every((p) => !p.niche.sujets.length) ? <Tache key="niche" href="#/reglages" icone={Hand} ton="ton-violet">Décris <b>ta niche</b> dans les Réglages : la veille classe les vidéos avec elle</Tache> : null,
    donnees.marques.length && !donnees.marques.some((m) => m.comptes.some((c) => c.connecte)) ? <Tache key="buffer" href="#/reglages" icone={Plug} ton="ton-violet">Branche <b>Buffer</b> dans les Réglages : tes vidéos partiront toutes seules à leur heure</Tache> : null,
    donnees.banque ? <Tache key="banque" href="#/planning" icone={Archive} ton="ton-violet"><b>{donnees.banque}</b> vidéo{donnees.banque > 1 ? 's' : ''} prête{donnees.banque > 1 ? 's' : ''} sans date</Tache> : null,
  ].filter(Boolean) : []

  return (
    <>
      <EnTete icone={House} titre="Accueil" />
      <div className="contenu accueil">
        <div className="titre-bloc">
          <div>
            <h2>Bonjour</h2>
            <p>{dateLongue(auj.jour)}, {hhmm(auj.heure, auj.minute)}</p>
          </div>
        </div>
        {erreur ? <Vide titre={erreur} /> : null}
        {donnees ? (
          <div className="accueil-grille">
            <section className="carte bloc">
              <h3>À faire</h3>
              {taches.length ? <div className="taches">{taches}</div> : (
                <p className="tout-va-bien"><CheckCircle2 size={18} className="ton-vert" />Rien ne t’attend. Les robots s’occupent du reste.</p>
              )}
            </section>

            <section className="carte bloc">
              <h3>Prochains posts <a href="#/planning" className="voir">Planning <ArrowRight size={14} /></a></h3>
              {donnees.aVenir.length ? (
                <ul className="prochains">
                  {donnees.aVenir.map((p) => {
                    const q = parties(p.quand!, FUSEAU)
                    const m = marqueDe(p)
                    return (
                      <li key={p.id}>
                        <span className="quand">{q.jour === auj.jour ? 'Aujourd’hui' : dateLongue(q.jour).split(' ').slice(0, 2).join(' ')} <b>{hhmm(q.heure, q.minute)}</b></span>
                        <span className="reseaux">{plateformesDe(p).map((pl) => { const L = logo(pl); return <L key={pl} size={15} /> })}</span>
                        <span className="titre">{p.titre}</span>
                        {m ? <small className="marque-point"><i style={{ background: m.couleur }} />{m.nom}</small> : null}
                      </li>
                    )
                  })}
                </ul>
              ) : <p className="aide">Rien de programmé. Glisse une vidéo de la banque dans le planning.</p>}
            </section>

            <section className="carte bloc chiffres">
              <h3>Mes chiffres</h3>
              <div className="chiffres-grille">
                {abonnes.map((a) => {
                  const L = logo(a.plateforme)
                  return (
                    <a key={`${a.marque ?? ''}-${a.plateforme}`} href={pageReseau(a.marque, a.plateforme, 'stats')} className="chiffre">
                      <span><L size={16} />{NOMS[a.plateforme]}</span>
                      <b>{a.abonnes === null ? '…' : nombre(a.abonnes)}</b>
                      <small>{a.abonnes === null ? 'pas encore connecté' : `+${nombre(a.gagnes30j ?? 0)} en 30 jours`}</small>
                    </a>
                  )
                })}
                {abonnes.length ? null : <p className="aide">Tes abonnés s’affichent ici dès que tes comptes sont relevés (Réseaux, onglet Mes stats).</p>}
              </div>
            </section>

            <section className="carte bloc">
              <h3>Idées qui marchent en ce moment <a href={pageReseau(null, 'instagram', 'inspirations')} className="voir">Inspirations <ArrowRight size={14} /></a></h3>
              {outliers.length ? (
                <div className="mini-outliers">
                  {outliers.map((p) => (
                    <a key={p.id} href={p.url ?? pageReseau(p.marque, p.plateforme, 'inspirations')} target={p.url ? '_blank' : undefined} rel="noreferrer noopener" className="mini-outlier">
                      {p.miniature ? <img src={p.miniature} alt="" loading="lazy" /> : <span className="vide-media" />}
                      <b className="reel-ratio">{ratioTexte(p.ratio)}</b>
                      <span className="mini-legende">{p.legende}</span>
                      <small>@{p.compte} · {compact(p.vues)} vues</small>
                    </a>
                  ))}
                </div>
              ) : <p className="aide">Aucun outlier pas encore scripté ces 3 derniers jours.</p>}
            </section>
          </div>
        ) : null}
      </div>
    </>
  )
}
