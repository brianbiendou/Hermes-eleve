// Un compte est « connecté » quand il peut partir tout seul par Buffer : un canal Buffer rangé dans donnees/comptes.json
// (`node outils/buffer.mjs canaux --ecrire`), une clé Buffer dans .env et un hébergement de passage pour la vidéo.
// La même règle que le publieur (outils/moteurs/publier.mjs). On ne lit que les noms des clés présentes, jamais leurs valeurs.
//   Buffer : BUFFER_API_KEY pour toutes les marques ; BUFFER_<ID_EN_MAJUSCULES>_API_KEY la remplace pour une marque.
//   Hébergement : Cloudflare R2 (R2_*), ou Supabase en secours (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY), seulement
//   le temps que Buffer télécharge la vidéo.
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const RACINE = path.resolve(import.meta.dirname, '..')
const suffixe = (marque) => String(marque).toUpperCase().replace(/[^A-Z0-9]+/g, '_')
export const CLE_BUFFER = 'BUFFER_API_KEY'
export const R2 = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL']
export const SUPABASE = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
// La clé Buffer propre à une marque, si l'élève publie une marque depuis un autre compte Buffer.
export const cleBufferDe = (marque) => `BUFFER_${suffixe(marque)}_API_KEY`

// Relu seulement quand le fichier change : le Planning interroge souvent.
let cache = { cle: null, noms: new Set(), present: false }
function lireEnv() {
  const fichier = process.env.HERMES_ENV || path.join(RACINE, '.env')
  let cle = 'absent'
  try {
    const s = statSync(fichier)
    cle = `${s.mtimeMs}:${s.size}`
  } catch {
    /* pas de .env : aucun compte connecté */
  }
  if (cle === cache.cle) return cache
  const noms = new Set()
  if (cle !== 'absent') {
    for (const ligne of readFileSync(fichier, 'utf8').split(/\r?\n/)) {
      const m = ligne.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.+?)\s*$/)
      if (m && !ligne.trim().startsWith('#') && m[2].replace(/^(["'])(.*)\1$/, '$2')) noms.add(m[1])
    }
  }
  cache = { cle, noms, present: cle !== 'absent' }
  return cache
}
const nomsPresents = () => lireEnv().noms

// La clé Buffer qui sert pour une marque : la sienne, sinon la clé commune ; null sans aucune des deux.
export function cleBufferUtilisee(marque, noms = nomsPresents()) {
  if (noms.has(cleBufferDe(marque))) return cleBufferDe(marque)
  return noms.has(CLE_BUFFER) ? CLE_BUFFER : null
}

// L'hébergement de passage des vidéos : R2 d'abord, Supabase en secours, null s'il manque une clé aux deux.
export function hebergement(noms = nomsPresents()) {
  if (R2.every((k) => noms.has(k))) return 'r2'
  if (SUPABASE.every((k) => noms.has(k))) return 'supabase'
  return null
}

// `compte` = l'entrée de donnees/comptes.json : sans `buffer.canal`, rien ne part tout seul.
export function estConnecte(marque, _plateforme, compte = null) {
  if (!compte?.buffer?.canal) return false
  const noms = nomsPresents()
  return Boolean(cleBufferUtilisee(marque, noms) && hebergement(noms))
}

// GET /api/connexions : ce qui est branché, par nom de clé (jamais une valeur, jamais un identifiant de canal).
// `marques` = lireComptes() du Planning : { id, nom, comptes: [{ plateforme, via, connecte }] }.
export function etatConnexions(marques) {
  const { noms, present } = lireEnv()
  const cles = (liste) => liste.map((nom) => ({ nom, presente: noms.has(nom) }))
  const choisi = hebergement(noms)
  return {
    fichierEnv: present,
    buffer: { cle: CLE_BUFFER, presente: noms.has(CLE_BUFFER) },
    hebergement: {
      choisi,
      r2: { cles: cles(R2), complet: R2.every((k) => noms.has(k)) },
      supabase: { cles: cles(SUPABASE), complet: SUPABASE.every((k) => noms.has(k)) },
    },
    marques: marques.map((m) => ({
      id: m.id,
      nom: m.nom,
      cleBuffer: { propre: cleBufferDe(m.id), presente: noms.has(cleBufferDe(m.id)), utilisee: cleBufferUtilisee(m.id, noms) },
      comptes: m.comptes.map((c) => ({ plateforme: c.plateforme, canal: c.via === 'buffer', connecte: c.connecte })),
    })),
    pret: Boolean(choisi) && marques.some((m) => cleBufferUtilisee(m.id, noms) && m.comptes.some((c) => c.via === 'buffer')),
  }
}
