// Fausse veille (outils/moteurs/veille.mjs) pour les tests du bouton « Actualiser » : jamais un vrai relevé réseau.
// Écrit ses arguments, le même journal que la vraie, et le vrai job (jobVeille de veille.mjs) dans HERMES_DONNEES.
// FAUX_VEILLE=connexion (défaut) : pas de session dans le Chrome de Hermes (TikTok et Instagram) ;
// FAUX_VEILLE=ok : 3 nouvelles vidéos et dernierScan à maintenant ; FAUX_VEILLE=vide : aucun compte suivi ;
// FAUX_VEILLE=plante : s'arrête en erreur sans écrire de job.
// FAUX_VEILLE_PORTE=<fichier> : ne finit qu'une fois ce fichier créé (un relevé « en cours » tant qu'on veut).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as attendre } from 'node:timers/promises'
import { jobVeille } from '../../outils/moteurs/veille.mjs'

const args = process.argv.slice(2)
const option = (nom) => args[args.indexOf(`--${nom}`) + 1]
const reseau = option('reseau')
const NOMS = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram' }
const CONNEXION = `node outils/visuels/capture_web.mjs --connexion https://www.${reseau}.com`
const donnees = process.env.HERMES_DONNEES
const mode = process.env.FAUX_VEILLE || 'connexion'

console.log(`ARGS ${JSON.stringify(args)}`)
console.log(`Veille ${new Date().toLocaleTimeString('fr-FR')} : ${NOMS[reseau]}`)
console.log(`${NOMS[reseau]} :`)
console.log('  @astucesia.test : 12 vidéos lues')
const porte = process.env.FAUX_VEILLE_PORTE
if (porte) while (!existsSync(porte)) await attendre(40)

if (mode === 'plante') {
  console.error('[veille] Chrome introuvable sur ce PC')
  process.exit(1)
}

const maintenant = Date.now()
const bilan = {
  connexion: reseau === 'instagram'
    ? { etat: 'inactif', comptes: 9, listes: 0, nouveaux: 0, texte: '0/9 comptes listés par le navigateur ; connexion Instagram requise', erreurs: [`Instagram : pas de session ouverte dans le Chrome de Hermes. Connecte-toi une fois : ${CONNEXION}`], connexion: 'requise' }
    : { etat: 'alerte', comptes: 25, listes: 0, rafraichis: 24, nouveaux: 0, texte: '0/25 comptes listés, 24 remis à jour, 0 nouvelle(s), 1257 suivies', erreurs: [`TikTok : TikTok renvoie des listes vides sans session : connecte-toi une fois avec ${CONNEXION}`], connexion: 'requise' },
  ok: { etat: 'ok', comptes: 3, listes: 3, nouveaux: 3, texte: '3/3 comptes listés, 3 nouvelle(s), 120 suivies', erreurs: [] },
  vide: { etat: 'vide', comptes: 0, listes: 0, nouveaux: 0, texte: 'aucun compte suivi', erreurs: [] },
}[mode]
console.log(`  => ${bilan.etat} : ${bilan.texte}`)
for (const e of bilan.erreurs) console.log(`     ${e}`)

const job = jobVeille({ [reseau]: bilan }, null, maintenant)
mkdirSync(path.join(donnees, 'automatisations', 'jobs'), { recursive: true })
writeFileSync(path.join(donnees, 'automatisations', 'jobs', 'veille.json'), JSON.stringify(job, null, 2))
if (mode === 'ok') {
  const f = path.join(donnees, 'veille', reseau, 'publications.json')
  if (existsSync(f)) writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), dernierScan: new Date(maintenant).toISOString() }, null, 2))
}
console.log(`Fini ${new Date().toLocaleTimeString('fr-FR')} : santé ${job.sante}`)
if (bilan.connexion === 'requise') console.log(`Pour les nouvelles vidéos ${NOMS[reseau]}, connecte-toi une fois : ${CONNEXION}`)
