import { useEffect, useState, type KeyboardEvent } from 'react'
import { AlertCircle, Check, CheckCircle2, Copy, KeyRound, MessageSquarePlus, Save, Search, Sparkles, Tags, X } from 'lucide-react'
import { api, useDonnees } from '../api'
import { useEtat } from '../atelier/etat'
import { EnTete, Vide } from '../components/commun'
import { Instagram, TikTok, YouTube } from '../components/Marques'
import type { Section } from '../navigation'
import { chargerProfils, COULEUR_DEFAUT, nicheVide, useProfils, type Niche, type ReseauProfil } from '../profils'
import { logo, nomPlateforme } from './planning/types'
import './reglages.css'

// Réglages : ta marque (nom, couleur, description), ta niche (ce que la veille et Claude utilisent pour classer les
// vidéos), tes réseaux actifs, et l'état de tes connexions (Buffer, hébergement des vidéos). Lecture par GET /api/profils
// et GET /api/marque?id= (les comptes de publication), enregistrement par PUT /api/marque, état des clés par
// GET /api/connexions (le serveur ne donne que des noms de clés, jamais leurs valeurs).

const RESEAUX: { id: ReseauProfil; nom: string; logo: typeof Instagram }[] = [
  { id: 'instagram', nom: 'Instagram', logo: Instagram },
  { id: 'tiktok', nom: 'TikTok', logo: TikTok },
  { id: 'youtube', nom: 'YouTube', logo: YouTube },
]
const COMMANDE_CANAUX = 'node outils/buffer.mjs canaux --ecrire'

interface Brouillon {
  nom: string
  couleur: string
  description: string
  niche: Niche
  reseaux: ReseauProfil[]
}

// Un texte encore à écrire (« À remplir : … ») s'affiche vide, avec la consigne en exemple.
const A_REMPLIR = /^\s*À remplir\s*:\s*/i
const valeur = (t: string) => (A_REMPLIR.test(t) ? '' : t)
const exemple = (t: string, defaut: string) => {
  const consigne = A_REMPLIR.test(t) ? t.replace(A_REMPLIR, '').trim() : ''
  return consigne ? consigne[0].toUpperCase() + consigne.slice(1) : defaut
}

// Un sujet de niche : un id court, sans accents ni espaces (« Recettes rapides » donne « recettes-rapides »), 30 signes.
function idSujet(t: string) {
  return t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 30)
    .replace(/^-+|-+$/g, '')
}
const motCle = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 60)

// ---------- Les réponses du serveur ----------
// GET /api/connexions : ce qui est branché, par nom de clé.
interface Cle { nom: string; presente: boolean }
interface Connexions {
  fichierEnv: boolean
  buffer: { cle: string; presente: boolean }
  hebergement: { choisi: 'r2' | 'supabase' | null; r2: { cles: Cle[]; complet: boolean }; supabase: { cles: Cle[]; complet: boolean } }
  marques: { id: string; nom: string; cleBuffer: { propre: string; presente: boolean; utilisee: string | null }; comptes: { plateforme: string; canal: boolean; connecte: boolean }[] }[]
  pret: boolean
}
// GET /api/marque?id= : la marque et ses comptes de publication (jamais l'identifiant d'un canal Buffer).
interface MarqueDetail {
  id: string
  comptes: { plateforme: string; reseau: ReseauProfil; handle: string | null; canalBuffer: boolean; nomBuffer: string | null }[]
}

// Des étiquettes modifiables : Entrée ou une virgule ajoute, la croix retire.
function Etiquettes({ valeurs, onChange, normaliser, placeholder, libelle }: {
  valeurs: string[]
  onChange: (v: string[]) => void
  normaliser: (t: string) => string
  placeholder: string
  libelle: string
}) {
  const [saisie, setSaisie] = useState('')
  const ajouter = (t: string) => {
    const nouvelles = t.split(',').map(normaliser).filter((x) => x && !valeurs.includes(x))
    if (nouvelles.length) onChange([...valeurs, ...new Set(nouvelles)])
    setSaisie('')
  }
  const touche = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      ajouter(saisie)
    } else if (e.key === 'Backspace' && !saisie && valeurs.length) onChange(valeurs.slice(0, -1))
  }
  return (
    <div className="etiquettes">
      {valeurs.map((v) => (
        <span key={v} className="etiquette-pastille">
          {v}
          <button type="button" onClick={() => onChange(valeurs.filter((x) => x !== v))} aria-label={`Retirer ${v}`}><X size={13} /></button>
        </span>
      ))}
      <input
        className="etiquettes-saisie"
        value={saisie}
        placeholder={valeurs.length ? 'Ajouter…' : placeholder}
        aria-label={libelle}
        onChange={(e) => setSaisie(e.target.value)}
        onKeyDown={touche}
        onBlur={() => saisie.trim() && ajouter(saisie)}
      />
    </div>
  )
}

function EtatCle({ ok, oui, non, inconnu }: { ok: boolean | null | undefined; oui: string; non: string; inconnu?: string }) {
  if (ok === null || ok === undefined) return <span className="etat-connexion inconnu"><AlertCircle size={15} />{inconnu ?? 'inconnu'}</span>
  return ok
    ? <span className="etat-connexion ok"><CheckCircle2 size={15} />{oui}</span>
    : <span className="etat-connexion manque"><AlertCircle size={15} />{non}</span>
}

function Commande({ texte, notifier }: { texte: string; notifier: (m: string) => void }) {
  async function copier() {
    try {
      await navigator.clipboard.writeText(texte)
      notifier('Commande copiée : colle-la dans un terminal ouvert dans le dossier de Hermes.')
    } catch {
      notifier(texte)
    }
  }
  return (
    <span className="commande">
      <code>{texte}</code>
      <button type="button" className="outil-copier" onClick={copier} aria-label="Copier la commande" title="Copier"><Copy size={14} /></button>
    </span>
  )
}

export default function Reglages({ section }: { section: Section }) {
  const profils = useProfils()
  const { recharger } = useEtat()
  const [choisi, setChoisi] = useState<string | null>(null)
  const id = choisi && profils.some((p) => p.id === choisi) ? choisi : profils[0]?.id ?? null
  const profil = profils.find((p) => p.id === id) ?? null
  const [initial, setInitial] = useState<Brouillon | null>(null)
  const [brouillon, setBrouillon] = useState<Brouillon | null>(null)
  const [enregistrement, setEnregistrement] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  // Le brouillon repart de la marque lue sur le serveur, quand on change de marque ou après un enregistrement.
  useEffect(() => {
    if (!profil) return
    const b: Brouillon = {
      nom: profil.nom,
      couleur: profil.couleur,
      description: profil.description,
      niche: profil.niche ?? nicheVide(),
      reseaux: profil.reseaux.length ? [...profil.reseaux] : RESEAUX.map((r) => r.id),
    }
    setInitial(b)
    setBrouillon(b)
  }, [profil])

  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(null), Math.min(9000, 3500 + message.length * 30))
    return () => clearTimeout(t)
  }, [message])

  const { donnees: connexions, erreur: erreurConnexions, charger: relireConnexions } = useDonnees<Connexions>('/api/connexions', 60_000)
  const { donnees: detail, charger: relireDetail } = useDonnees<MarqueDetail>(id ? `/api/marque?id=${encodeURIComponent(id)}` : null, 60_000)
  const comptes = detail?.id === id ? detail.comptes : []
  const etatMarque = connexions?.marques.find((m) => m.id === id)

  const modifie = Boolean(brouillon && initial && JSON.stringify(brouillon) !== JSON.stringify(initial))
  const maj = (patch: Partial<Brouillon>) => brouillon && setBrouillon({ ...brouillon, ...patch })
  const majNiche = (patch: Partial<Niche>) => brouillon && setBrouillon({ ...brouillon, niche: { ...brouillon.niche, ...patch } })

  async function enregistrer() {
    if (!brouillon || !profil) return
    if (!brouillon.nom.trim()) {
      setMessage('Donne un nom à ta marque.')
      return
    }
    setEnregistrement(true)
    try {
      const sujets = brouillon.niche.sujets
      const motsCles = Object.fromEntries(sujets.map((s) => [s, brouillon.niche.motsCles[s] ?? []]))
      await api('/api/marque', 'PUT', {
        id: profil.id,
        nom: brouillon.nom.trim(),
        couleur: brouillon.couleur.trim(),
        description: brouillon.description.trim(),
        niche: { description: brouillon.niche.description.trim(), sujets, motsCles },
        reseaux: brouillon.reseaux,
      })
      await chargerProfils()
      recharger()
      relireDetail()
      relireConnexions()
      setMessage('C’est enregistré : le menu et la veille suivent tes nouveaux réglages.')
    } catch (e) {
      setMessage(`Pas enregistré : ${(e as Error).message}`)
    } finally {
      setEnregistrement(false)
    }
  }

  const basculerReseau = (r: ReseauProfil) => {
    if (!brouillon) return
    const dedans = brouillon.reseaux.includes(r)
    if (dedans && brouillon.reseaux.length === 1) {
      setMessage('Garde au moins un réseau actif.')
      return
    }
    maj({ reseaux: dedans ? brouillon.reseaux.filter((x) => x !== r) : RESEAUX.map((x) => x.id).filter((x) => x === r || brouillon.reseaux.includes(x)) })
  }

  const bouton = (
    <button type="button" className="bouton principal" onClick={enregistrer} disabled={!modifie || enregistrement}>
      {modifie ? <Save size={17} /> : <Check size={17} />}
      {enregistrement ? 'Enregistrement…' : modifie ? 'Enregistrer' : 'Enregistré'}
    </button>
  )

  const heberge = connexions?.hebergement.choisi
  const clesR2Manquantes = connexions ? connexions.hebergement.r2.cles.filter((c) => !c.presente).map((c) => c.nom) : []

  return (
    <>
      <EnTete icone={section.icone} teinte={section.teinte} titre="Réglages" droite={brouillon ? bouton : undefined} />
      <div className="contenu reglages">
        {profils.length > 1 ? (
          <div className="bascule reglages-marques" role="group" aria-label="Marque à régler">
            {profils.map((p) => (
              <button key={p.id} type="button" aria-pressed={p.id === id} onClick={() => setChoisi(p.id)}>
                <i className="point-marque" style={{ background: p.couleur }} />{p.nom}
              </button>
            ))}
          </div>
        ) : null}

        {!profil || !brouillon ? (
          <Vide titre="Tes marques n’ont pas pu être lues">Vérifie que Hermes tourne (Hermes.cmd), puis recharge la page.</Vide>
        ) : (
          <div className="reglages-grille">
            <div className="reglages-colonne">
              <section className="carte reglages-bloc">
                <h3><Sparkles size={17} style={{ color: brouillon.couleur }} />Ta marque</h3>
                <div className="reglages-ligne">
                  <label className="etiquette reglages-nom">
                    Nom
                    <input className="champ" value={brouillon.nom} maxLength={40} onChange={(e) => maj({ nom: e.target.value })} placeholder="Ma marque" />
                  </label>
                  <label className="etiquette reglages-couleur">
                    Couleur
                    <span className="choix-couleur">
                      <input type="color" value={/^#[0-9a-f]{6}$/i.test(brouillon.couleur) ? brouillon.couleur : COULEUR_DEFAUT} onChange={(e) => maj({ couleur: e.target.value })} aria-label="Choisir la couleur" />
                      <input className="champ" value={brouillon.couleur} maxLength={7} onChange={(e) => maj({ couleur: e.target.value })} aria-label="Couleur en hexadécimal" />
                    </span>
                  </label>
                </div>
                <label className="etiquette">
                  Description
                  <textarea
                    className="champ zone-texte" rows={2} maxLength={600} value={valeur(brouillon.description)}
                    onChange={(e) => maj({ description: e.target.value })}
                    placeholder={exemple(brouillon.description, 'En une phrase, ce que ta marque montre et à qui elle parle.')}
                  />
                </label>
              </section>

              <section className="carte reglages-bloc">
                <h3><Tags size={17} />Ta niche</h3>
                <p className="aide">La veille et Claude s’en servent pour garder les vidéos de ta niche, classer les outliers et écrire tes idées.</p>
                <label className="etiquette">
                  Description
                  <textarea
                    className="champ zone-texte" rows={3} maxLength={600} value={valeur(brouillon.niche.description)}
                    onChange={(e) => majNiche({ description: e.target.value })}
                    placeholder={exemple(brouillon.niche.description, 'Ta niche en deux ou trois phrases : tes sujets, ton public, ce que tu vends ou veux faire faire.')}
                  />
                </label>
                <div className="etiquette">
                  <span>Sujets</span>
                  <Etiquettes
                    valeurs={brouillon.niche.sujets} normaliser={idSujet} libelle="Ajouter un sujet"
                    placeholder="cuisine, recettes-rapides… puis Entrée"
                    onChange={(sujets) => majNiche({ sujets: sujets.slice(0, 30) })}
                  />
                  <small className="aide">Des mots courts, sans accents ni espaces : la veille range chaque vidéo dans l’un d’eux (ou « autre »).</small>
                </div>
                {brouillon.niche.sujets.length ? (
                  <div className="mots-cles">
                    <span className="etiquette">Mots-clés par sujet</span>
                    <small className="aide">Le classement de secours, quand Claude n’a pas regardé une vidéo : un mot de la légende suffit à la ranger dans le sujet.</small>
                    {brouillon.niche.sujets.map((s) => (
                      <div key={s} className="mots-cles-ligne">
                        <b>{s}</b>
                        <Etiquettes
                          valeurs={brouillon.niche.motsCles[s] ?? []} normaliser={motCle} libelle={`Mots-clés de ${s}`}
                          placeholder="un mot, puis Entrée"
                          onChange={(mots) => majNiche({ motsCles: { ...brouillon.niche.motsCles, [s]: mots } })}
                        />
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            </div>

            <div className="reglages-colonne">
              <section className="carte reglages-bloc">
                <h3>Tes réseaux</h3>
                <p className="aide">Chaque réseau coché a sa page dans Réseaux (Inspirations, Dernières vidéos, Mes stats) et un compte de publication dans le Planning.</p>
                <div className="choix-reseaux">
                  {RESEAUX.map((r) => {
                    const L = r.logo
                    const coche = brouillon.reseaux.includes(r.id)
                    return (
                      <label key={r.id} className={coche ? 'reseau-coche oui' : 'reseau-coche'}>
                        <input type="checkbox" checked={coche} onChange={() => basculerReseau(r.id)} />
                        <L size={20} />
                        {r.nom}
                      </label>
                    )
                  })}
                </div>
                <p className="aide">
                  Pour trouver des comptes à suivre, ouvre Réseaux, puis le réseau, onglet Inspirations ; ou demande à Claude avec le skill <code>/niche</code> dans le chat.
                </p>
                <a className="bouton reglages-lien" href={`#/reseaux/${profil.id}/${profil.reseaux[0] ?? 'instagram'}/inspirations`}><Search size={16} />Chercher des comptes à suivre</a>
              </section>

              <section className="carte reglages-bloc">
                <h3><KeyRound size={17} />Connexions</h3>
                {erreurConnexions ? <p className="aide">L’état des clés n’est pas lisible ({erreurConnexions}) : relance Hermes, puis recharge la page.</p> : null}
                <ul className="liste-connexions">
                  <li>
                    <span>Fichier <code>.env</code> <small>à la racine de Hermes</small></span>
                    <EtatCle ok={connexions?.fichierEnv} oui="trouvé" non="absent" inconnu="…" />
                  </li>
                  <li>
                    <span>Clé Buffer <small>{etatMarque?.cleBuffer.utilisee ?? connexions?.buffer.cle ?? 'BUFFER_API_KEY'}</small></span>
                    <EtatCle ok={connexions ? Boolean(etatMarque?.cleBuffer.utilisee ?? connexions.buffer.presente) : undefined} oui="présente" non="manquante" inconnu="…" />
                  </li>
                  <li>
                    <span>Hébergement des vidéos <small>{heberge === 'supabase' ? 'Supabase (secours)' : 'Cloudflare R2, ou Supabase en secours'}</small></span>
                    <EtatCle ok={connexions ? heberge !== null : undefined} oui={heberge === 'supabase' ? 'Supabase' : 'Cloudflare R2'} non="manquant" inconnu="…" />
                  </li>
                </ul>
                <div className="canaux">
                  <span className="etiquette">Canaux Buffer de {profil.nom}</span>
                  {comptes.length ? (
                    <ul className="liste-connexions">
                      {comptes.map((c) => {
                        const L = logo(c.plateforme)
                        const connecte = etatMarque?.comptes.find((x) => x.plateforme === c.plateforme)?.connecte
                        return (
                          <li key={c.plateforme}>
                            <span className="canal">
                              <L size={17} />{c.reseau === 'youtube' ? `YouTube ${nomPlateforme(c.plateforme)}`.replace('YouTube YouTube', 'YouTube') : nomPlateforme(c.plateforme)}
                              <small>{c.handle ? `@${c.handle.replace(/^@/, '')}` : c.nomBuffer ?? ''}</small>
                            </span>
                            <EtatCle ok={c.canalBuffer} oui={connecte ? 'relié, publie tout seul' : 'relié'} non="pas relié" />
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    <p className="aide">Aucun compte de publication pour cette marque : coche un réseau, puis enregistre.</p>
                  )}
                </div>
                {connexions?.pret && etatMarque?.comptes.some((c) => c.connecte) ? (
                  <p className="reglages-pret"><CheckCircle2 size={16} />Tout est branché : tes vidéos programmées partent toutes seules à leur heure.</p>
                ) : (
                  <div className="aide-connexion">
                    <b>Pour publier tout seul par Buffer</b>
                    <ol>
                      <li>Mets ta clé Buffer dans le fichier <code>.env</code> à la racine de Hermes : <code>BUFFER_API_KEY=…</code></li>
                      <li>
                        Ajoute l’hébergement de passage des vidéos :{' '}
                        {(clesR2Manquantes.length ? clesR2Manquantes : ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL']).map((k, n, t) => (
                          <span key={k}><code>{k}</code>{n < t.length - 1 ? ', ' : ''}</span>
                        ))}{' '}
                        (ou <code>SUPABASE_URL</code> et <code>SUPABASE_SERVICE_ROLE_KEY</code>).
                      </li>
                      <li>Relie tes canaux, puis recharge cette page : <Commande texte={COMMANDE_CANAUX} notifier={setMessage} /></li>
                    </ol>
                    <small className="aide">Hermes ne lit que les noms des clés, jamais leurs valeurs.</small>
                  </div>
                )}
              </section>

              <section className="carte reglages-bloc">
                <h3><MessageSquarePlus size={17} />Une autre marque ?</h3>
                <p className="aide">
                  Une marque a son menu, sa niche, ses comptes suivis et ses canaux Buffer. Pour en ajouter une, demande-le à Claude dans le chat :
                  « ajoute une marque <i>nom</i> sur Instagram et TikTok, sa niche c’est… ». Elle apparaît ici dès qu’elle est écrite.
                </p>
              </section>
            </div>
          </div>
        )}
        {modifie ? <div className="reglages-pied">{bouton}</div> : null}
        {message ? <div className="toast" role="status">{message}</div> : null}
      </div>
    </>
  )
}
