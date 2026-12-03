import { existsSync } from 'node:fs'
import path from 'node:path'
import express from 'express'
import { dossierDonnees, lireDossier } from './donnees.mjs'
import { brancherAtelier, garde } from './atelier/routes.mjs'
import { etatConnexions } from './connexions.mjs'
import { creerPublication, creneauxProjet, deplacerPublication, importerProjet, lireComptes, lirePlanning } from './planning.mjs'
import { lireProjetBrut } from './atelier/contenu-planning.mjs'
import { lireMarque, lireProfils, majMarque } from './profils.mjs'
import { ajouterCompte, lireFouille, lireIdeesProfil, lireStats, lireStatsGlobales, lireVeille, masquer, modifierCompte } from './reseaux.mjs'
import { lireDernieres } from './dernieres.mjs'
import { lireIdeesDuProfil } from './idees.mjs'
import { lancerReleve, lireReleve } from './releves.mjs'
import { lireAccueil } from './stats.mjs'
import { cheminDeId, listerVideos, montrerVideo } from './videos.mjs'
import { demanderIa, ecrireRetraits, lancerRenduRush, lireRush } from './rush.mjs'
import { annulerTravail, lancerTravail, listerTravaux, lireTravail } from './travaux.mjs'

const SANTES = new Set(['ok', 'alerte', 'erreur', 'inactif'])

// Les routes async renvoient leurs erreurs au gestionnaire commun.
const route = (f) => (req, res, next) => Promise.resolve(f(req, res)).catch(next)

export function creerApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(garde)
  // L'atelier lit lui-même ses corps (vidéos brutes, JSON jusqu'à 25 Mo) : il passe avant le lecteur JSON général.
  brancherAtelier(app)
  app.use(express.json({ limit: '100kb' }))

  // Santé des robots (publieur, veille, archiveur…) : donnees/automatisations/jobs/, écrit par chaque tâche planifiée.
  app.get('/api/jobs', route(async (_req, res) => {
    const jobs = (await lireDossier('automatisations', 'jobs'))
      .filter((j) => typeof j.id === 'string' && typeof j.nom === 'string')
      .map((j) => ({ ...j, sante: SANTES.has(j.sante) ? j.sante : 'inactif', metriques: Array.isArray(j.metriques) ? j.metriques : [] }))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || String(a.compte).localeCompare(String(b.compte), 'fr'))
    res.json({ jobs })
  }))

  // Tes marques (server/profils.mjs) : contenu/poles.json (nom, couleur, niche) et donnees/comptes.json (comptes du
  // Planning). Le menu de l'interface se construit avec /api/profils ; la page Réglages lit et écrit /api/marque.
  app.get('/api/profils', route(async (_req, res) => res.json({ profils: await lireProfils() })))
  app.get('/api/marque', route(async (req, res) => res.json(await lireMarque(req.query.id == null ? null : String(req.query.id)))))
  app.put('/api/marque', route(async (req, res) => res.json(await majMarque(req.body))))
  // Ce qui est branché pour publier tout seul : les noms des clés de .env présentes (jamais leurs valeurs) et, par
  // compte, si un canal Buffer est rangé dans donnees/comptes.json.
  app.get('/api/connexions', route(async (_req, res) => res.json(etatConnexions(await lireComptes()))))

  app.get('/api/planning', route(async (_req, res) => res.json(await lirePlanning())))
  // Fenêtre Programmer du Studio : heures libres d'un jour pour les réseaux cochés, prochain créneau.
  app.get('/api/planning/creneaux', route(async (req, res) => res.json(await creneauxProjet({
    slug: req.query.slug, jour: req.query.jour ? String(req.query.jour) : null, reseaux: req.query.reseaux == null ? null : String(req.query.reseaux),
  }, lireProjetBrut))))
  app.post('/api/publications', route(async (req, res) => res.status(201).json(await creerPublication(req.body))))
  app.post('/api/publications/depuis-projet', route(async (req, res) => res.status(201).json(await importerProjet(req.body?.slug, lireProjetBrut))))
  app.patch('/api/publications/:id', route(async (req, res) => res.json(await deplacerPublication(req.params.id, req.body))))

  // Travaux de Claude en arrière-plan (Refaire, montage…) : l'interface donne un type et ses paramètres, jamais une commande.
  app.post('/api/travaux', route(async (req, res) => res.status(201).json(await lancerTravail(String(req.body?.type ?? ''), req.body ?? {}))))
  app.get('/api/travaux', route(async (req, res) => res.json({ travaux: await listerTravaux(req.query.type ? String(req.query.type) : null) })))
  app.get('/api/travaux/:id', route(async (req, res) => res.json(await lireTravail(req.params.id))))
  app.post('/api/travaux/:id/annuler', route(async (req, res) => res.json(await annulerTravail(req.params.id))))

  // `marque` : le profil qui regarde (sans marque, la première de contenu/poles.json).
  app.get('/api/reseaux/:plateforme/veille', route(async (req, res) => res.json(await lireVeille(req.params.plateforme, Date.now(), { profil: req.query.marque ? String(req.query.marque) : null }))))
  // Bouton « Actualiser » d'un réseau : un vrai relevé gratuit de ce réseau pour ce profil, en arrière-plan (releves.mjs).
  // Un relevé qui tourne déjà est rendu tel quel (200, deja), jamais relancé.
  app.post('/api/reseaux/:plateforme/releve', route(async (req, res) => {
    const r = await lancerReleve(req.params.plateforme, req.body?.marque)
    res.status(r.deja ? 200 : 201).json(r)
  }))
  app.get('/api/reseaux/:plateforme/releve', route(async (req, res) => res.json(await lireReleve(req.params.plateforme))))
  app.get('/api/reseaux/:plateforme/idees', route(async (req, res) => res.json(await lireIdeesProfil(req.params.plateforme, req.query.marque))))
  // Dernières vidéos des comptes suivis par un profil, flops compris, la plus récente d'abord.
  app.get('/api/reseaux/:plateforme/dernieres', route(async (req, res) => res.json(await lireDernieres(req.params.plateforme, req.query.marque ? String(req.query.marque) : null))))
  // Trouvé en fouillant : les vidéos repérées par les recherches de la veille, et les comptes qui reviennent.
  app.get('/api/reseaux/:plateforme/fouille', route(async (req, res) => res.json(await lireFouille(req.params.plateforme, req.query.marque ? String(req.query.marque) : null))))
  app.patch('/api/reseaux/:plateforme/publications/:id', route(async (req, res) => res.json(await masquer(req.params.plateforme, req.params.id, req.body))))
  app.post('/api/reseaux/:plateforme/comptes', route(async (req, res) => res.status(201).json(await ajouterCompte(req.params.plateforme, req.body))))
  app.patch('/api/reseaux/:plateforme/comptes/:handle', route(async (req, res) => res.json(await modifierCompte(req.params.plateforme, req.params.handle, req.body))))
  app.get('/api/reseaux/:plateforme/stats', route(async (req, res) => res.json(await lireStats(req.params.plateforme, req.query.marque))))
  // Les idées d'un profil, avec leur confiance et leurs preuves : valider ou écarter passe par PATCH /api/idees/:slug
  // { statut } (route de l'atelier).
  app.get('/api/profils/:id/idees', route(async (req, res) => res.json(await lireIdeesDuProfil(req.params.id))))
  app.get('/api/stats/reseaux', route(async (_req, res) => res.json(await lireStatsGlobales())))

  // Studio : toutes les vidéos montées, lues sur le PC (projets de Hermes et dossiers de livraison déclarés).
  app.get('/api/videos', route(async (_req, res) => res.json(await listerVideos())))
  app.post('/api/videos/montrer', route(async (req, res) => res.json(montrerVideo(req.body?.id))))
  // « Voir le rush » d'une vidéo du Studio (server/rush.mjs), tant que contenu/projets/<slug>/montage/ existe :
  // la timeline par pistes (reconstruite si la composition ou la version a changé), les retraits validés
  // contre elle, le rendu sans IA (travail rendu-rush, un seul à la fois) et la demande à l'IA (travail revue).
  // Un refus parce qu'un travail tourne (409) rend aussi ce travail, pour que la fenêtre le suive.
  app.get('/api/studio/:slug/rush', route(async (req, res) => res.json(await lireRush(req.params.slug))))
  app.put('/api/studio/:slug/rush/retraits', route(async (req, res) => res.json(await ecrireRetraits(req.params.slug, req.body ?? {}))))
  app.post('/api/studio/:slug/rush/rendu', route(async (req, res) => res.status(201).json(await lancerRenduRush(req.params.slug, req.body ?? {}))))
  app.post('/api/studio/:slug/rush/ia', route(async (req, res) => res.status(201).json(await demanderIa(req.params.slug, req.body ?? {}))))
  app.get('/api/accueil', route(async (_req, res) => res.json(await lireAccueil())))

  app.use('/api', (_req, res) => res.status(404).json({ erreur: 'introuvable' }))

  // Miniatures et vidéos téléchargées par la veille : seulement des fichiers médias.
  app.use('/media/veille', (req, res, next) => (/\.(jpe?g|png|webp|mp4|webm)$/i.test(req.path) ? next() : res.status(404).end()))
  app.use('/media/veille', express.static(path.join(dossierDonnees(), 'veille'), { index: false, dotfiles: 'deny', fallthrough: false, maxAge: '1d' }))
  // Une vidéo montée ou sa miniature, servie depuis son dossier du PC (lecture par plages pour le lecteur).
  app.get('/media/pc/:id', (req, res) => {
    const cible = cheminDeId(req.params.id)
    if (!cible || !existsSync(cible)) return res.status(404).end()
    res.sendFile(cible, { acceptRanges: true, dotfiles: 'deny', maxAge: 0 })
  })
  app.use((err, _req, res, _next) => {
    const status = err.status ?? (err.type === 'entity.parse.failed' ? 400 : 500)
    if (status >= 500) console.error(err)
    res.status(status).json({ erreur: status >= 500 ? 'Erreur du serveur Hermes' : err.message, ...(status < 500 && err.travail ? { travail: err.travail } : {}) })
  })

  const dist = path.resolve(import.meta.dirname, '..', 'web', 'dist')
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }))
    app.get('/{*chemin}', (_req, res) => res.sendFile(path.join(dist, 'index.html')))
  }
  return app
}
