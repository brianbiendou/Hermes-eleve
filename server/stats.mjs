// L'accueil : ce qui demande ton attention aujourd'hui, en un seul appel (Planning, robots, outliers, abonnés).
import { lireDossier } from './donnees.mjs'
import { lirePlanning } from './planning.mjs'
import { lireStats, lireVeille, PLATEFORMES_VEILLE } from './reseaux.mjs'

const JOUR = 86_400_000

export async function lireAccueil(maintenant = Date.now()) {
  const [planning, jobs, ...veilles] = await Promise.all([
    lirePlanning(), lireDossier('automatisations', 'jobs'),
    ...PLATEFORMES_VEILLE.map((p) => lireVeille(p, maintenant)),
  ])
  // Mes chiffres : les réseaux où la marque principale (la première du Planning) a un compte.
  const principale = planning.marques[0] ?? null
  const reseaux = PLATEFORMES_VEILLE.filter((p) => principale?.comptes.some((c) => c.plateforme === p || (p === 'youtube' && c.plateforme === 'youtube-shorts')))
  const stats = await Promise.all(reseaux.map((p) => lireStats(p, principale.id)))
  const aVenir = planning.publications.filter((p) => p.quand && Date.parse(p.quand) >= maintenant - 3600e3).slice(0, 6)
  const enErreur = planning.publications.filter((p) => p.cibles.some((c) => c.statut === 'erreur'))
  // Dans la niche : un sujet de la niche du profil quand elle en a, sinon la bascule « niche » du compte suivi.
  const dansLaNiche = (v, p) => (v.niches?.[p.marque] ? v.niches[p.marque].includes(p.sujet) : p.niche)
  const outliers = veilles
    .flatMap((v) => v.publications.filter((p) => p.outlier && !p.masque && !p.scripte && dansLaNiche(v, p) && maintenant - Date.parse(p.date) <= 3 * JOUR).map((p) => ({ ...p, plateforme: v.plateforme })))
    .sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0))
    .slice(0, 4)
  const robots = jobs.filter((j) => typeof j?.id === 'string')
  return {
    maintenant: new Date(maintenant).toISOString(),
    aVenir, enErreur: enErreur.length, banque: planning.publications.filter((p) => !p.quand).length,
    marques: planning.marques,
    robots: {
      total: robots.length,
      enErreur: robots.filter((j) => j.sante === 'erreur').map((j) => ({ id: j.id, nom: j.nom, compte: j.compte ?? null, erreur: j.derniereErreur ?? null })),
      aSurveiller: robots.filter((j) => j.sante === 'alerte').length,
    },
    outliers,
    marque: principale ? { id: principale.id, nom: principale.nom } : null,
    abonnes: stats.map((s, i) => ({ plateforme: reseaux[i], abonnes: s.stats?.abonnes ?? null, gagnes30j: s.stats?.gagnes30j ?? null })),
  }
}
