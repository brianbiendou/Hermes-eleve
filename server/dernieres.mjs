// Dernières vidéos (Réseaux > <profil> > <réseau> > Dernières vidéos) : tout ce que publient les comptes qu'un profil
// suit sur un réseau, flops compris, de la plus récente à la plus ancienne. Même lecture que les Inspirations
// (lireVeille : ratio face à la médiane du compte, masquées, scriptées, classement) : seuls le choix et le tri changent.
// La veille (outils/moteurs/veille.mjs, 8 h et 17 h) écrit releveLe sur chaque compte relevé dans comptes.json.
import { lireJSON } from './donnees.mjs'
import { lireVeille } from './reseaux.mjs'

const erreur = (message, status = 400) => Object.assign(new Error(message), { status })
const iso = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null)

export async function lireDernieres(plateforme, marque, maintenant = Date.now()) {
  const veille = await lireVeille(plateforme, maintenant, { profil: marque || null })
  // Sans profil demandé, la marque par défaut (la première de contenu/poles.json).
  const profil = marque || veille.marques[0]?.id
  if (!veille.marques.some((m) => m.id === profil)) throw erreur('Profil inconnu', 404)
  // La date du dernier relevé de chaque compte : releveLe (la liste a été relevée), sinon majLe (compteurs remis à jour).
  const brut = await lireJSON(['veille', plateforme, 'comptes.json'], { comptes: [] })
  const releves = new Map((Array.isArray(brut?.comptes) ? brut.comptes : []).filter((c) => typeof c?.handle === 'string').map((c) => [c.handle, iso(c.releveLe) ?? iso(c.majLe)]))
  const comptes = veille.comptes.filter((c) => c.marque === profil || c.secondaire === profil)
  const handles = new Set(comptes.map((c) => c.handle))
  const publications = veille.publications.filter((p) => handles.has(p.compte)).sort((a, b) => b.date.localeCompare(a.date))
  const parCompte = new Map()
  for (const p of publications) {
    const s = parCompte.get(p.compte) ?? { videos: 0, derniere: p.date }
    s.videos++
    parCompte.set(p.compte, s)
  }
  return {
    plateforme, marque: profil, dernierScan: veille.dernierScan, maintenant: veille.maintenant,
    seuils: veille.seuils, niches: veille.niches, classementMaj: veille.classementMaj, marques: veille.marques,
    comptes: comptes
      .map((c) => ({ ...c, releveLe: releves.get(c.handle) ?? null, videos: parCompte.get(c.handle)?.videos ?? 0, derniereVideo: parCompte.get(c.handle)?.derniere ?? null }))
      .sort((a, b) => a.handle.replace(/^\W+/, '').localeCompare(b.handle.replace(/^\W+/, ''))),
    publications,
  }
}
