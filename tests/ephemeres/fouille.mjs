// Données éphémères de la fouille Instagram (veille_instagram_navigateur.mjs) : des reels en français trouvés par les
// recherches, datés autour d'aujourd'hui, et les comptes qui reviennent. Comptes et chiffres de test, tous fictifs.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export function ecrireFouille(dossier) {
  const ecrire = (nom, valeur) => {
    const f = path.join(dossier, 'veille', 'instagram', nom)
    mkdirSync(path.dirname(f), { recursive: true })
    writeFileSync(f, JSON.stringify(valeur, null, 2))
  }
  const il = (heures) => new Date(Date.now() - heures * 3600e3).toISOString()
  const passe = il(5)
  const reel = (code, compte, legende, vues, heures, requetes, extra = {}) => ({
    id: code, url: `https://www.instagram.com/reel/${code}/`, compte, legende, vues, likes: Math.round(vues * 0.05), commentaires: Math.round(vues * 0.003),
    duree: 20 + (vues % 40), date: il(heures), miniature: `miniatures/m${vues % 8}.jpg`, profils: ['moi'], requetes, trouveLe: il(heures > 30 ? 30 : 5), vuLe: passe, source: 'fouille', ...extra,
  })
  const videos = [
    reel('FouIA00001', 'ia.facile.test', 'Claude a codé mon site en 10 minutes, et je n’ai rien touché. Commente SITE', 412000, 52, ['claude ia', '#intelligenceartificielle'], { nom: 'IA Facile' }),
    reel('FouIA00002', 'ia.facile.test', 'Cette IA fait tout ton montage vidéo pendant que tu dors', 268000, 120, ['#intelligenceartificielle'], { nom: 'IA Facile', nouveau: true }),
    reel('FouIA00003', 'ia.facile.test', 'Mon agent Claude répond à mes clients tout seul', 97000, 300, ['claude ia'], { nom: 'IA Facile' }),
    reel('FouCODE001', 'code.express.test', 'J’ai créé une application sans écrire une ligne de code avec Claude Code', 185000, 80, ['#developpeur'], { nom: 'Code Express', nouveau: true }),
    reel('FouCODE002', 'code.express.test', 'Le raccourci que tous les développeurs devraient connaître sur leur ordinateur', 74000, 200, ['#developpeur']),
    reel('FouMOTION1', 'atelier.motion.test', 'Ce motion design a été fait par une IA, regarde jusqu’à la fin', 133000, 30, ['montage vidéo ia']),
    reel('FouSUIVI01', 'hook.maitre.test', 'Le hook qui retient les gens jusqu’au bout', 520000, 70, ['claude ia']),
    reel('FouCUIS001', 'cuisine.rapide.test', 'La recette de pâtes qui sauve tes soirs de semaine', 640000, 90, ['#recette'], { profils: ['cuisine-lea'] }),
  ]
  ecrire('fouille.json', {
    majLe: passe, dernierePasse: passe, rotation: { moi: 3, 'cuisine-lea': 3, 'voyage-tom': 3 },
    regles: { vuesMin: 50000, jours: 365, recherches: 3, maxPages: 40, suggestionMin: 2, langue: 'fr' },
    passe: {
      le: passe, connexion: 'ok', nouvelles: 2, erreurs: [],
      requetes: [
        { profil: 'moi', requete: 'claude ia', reels: 41, avecVues: 38, francais: 12, gardees: 3 },
        { profil: 'moi', requete: '#intelligenceartificielle', reels: 36, avecVues: 33, francais: 9, gardees: 2 },
        { profil: 'moi', requete: '#developpeur', reels: 30, avecVues: 28, francais: 6, gardees: 2 },
        { profil: 'cuisine-lea', requete: '#recette', reels: 33, avecVues: 31, francais: 10, gardees: 1 },
      ],
    },
    videos,
  })
  ecrire('suggestions.json', {
    majLe: passe,
    regle: 'Comptes trouvés au moins 2 fois en fouillant, pas encore suivis. Jamais ajoutés tout seuls : tu choisis « Suivre ».',
    comptes: [
      { handle: 'ia.facile.test', nom: 'IA Facile', profils: ['moi'], videos: 3, requetes: ['claude ia', '#intelligenceartificielle'], vuesMax: 412000, vuesTotal: 777000, exemples: ['FouIA00001', 'FouIA00002', 'FouIA00003'], derniereFois: passe },
      { handle: 'code.express.test', nom: 'Code Express', profils: ['moi'], videos: 2, requetes: ['#developpeur'], vuesMax: 185000, vuesTotal: 259000, exemples: ['FouCODE001', 'FouCODE002'], derniereFois: passe },
      // Déjà suivi entre-temps : Hermes ne le propose plus.
      { handle: 'hook.maitre.test', profils: ['moi'], videos: 2, requetes: ['claude ia'], vuesMax: 520000, vuesTotal: 600000, exemples: ['FouSUIVI01'], derniereFois: passe },
    ],
  })
  return { videos }
}

// La même fouille sur TikTok (ecrireFouille avec cible = donnees/veille/tiktok) : des vidéos en français dont la médiane du
// compte est parfois connue (relevée à part), d'où un ratio ; et les comptes qui reviennent, avec médiane et abonnés.
export function ecrireFouilleTiktok(dossier) {
  const ecrire = (nom, valeur) => {
    const f = path.join(dossier, 'veille', 'tiktok', nom)
    mkdirSync(path.dirname(f), { recursive: true })
    writeFileSync(f, JSON.stringify(valeur, null, 2))
  }
  const il = (heures) => new Date(Date.now() - heures * 3600e3).toISOString()
  const passe = il(3)
  const video = (id, compte, legende, vues, heures, requetes, extra = {}) => ({
    id, url: `https://www.tiktok.com/@${compte}/video/${id}`, compte, legende, vues, likes: Math.round(vues * 0.06), commentaires: Math.round(vues * 0.004),
    partages: Math.round(vues * 0.005), duree: 18 + (vues % 35), date: il(heures), miniature: `miniatures/m${vues % 8}.jpg`, profils: ['moi'], requetes,
    trouveLe: il(heures > 30 ? 30 : 3), vuLe: passe, source: 'fouille', ...extra,
  })
  const videos = [
    video('7590000000000000101', 'ia.express.test', 'Claude a monté toute ma vidéo pendant que je dormais', 880000, 40, ['claude ia'], { nom: 'IA Express', mediane: 52000, ratio: 16.9, nouveau: true }),
    video('7590000000000000102', 'ia.express.test', 'Mon agent IA répond à mes clients à ma place, regarde', 210000, 150, ['claude ia', '#ia'], { nom: 'IA Express', mediane: 52000, ratio: 4 }),
    video('7590000000000000201', 'dev.minute.test', 'J’ai créé une appli sans écrire une ligne de code avec Claude Code', 156000, 96, ['#developpeur'], { nom: 'Dev Minute', mediane: 140000, ratio: 1.1 }),
    video('7590000000000000301', 'motion.lab.test', 'Ce motion design a été fait en dix minutes par une IA', 95000, 60, ['montage ia']),
    video('7590000000000000401', 'cuisine.rapide.test', 'Le gâteau sans four qui fait le tour de TikTok', 1200000, 70, ['#recette'], { profils: ['cuisine-lea'], mediane: 300000, ratio: 4 }),
  ]
  ecrire('fouille.json', {
    majLe: passe, dernierePasse: passe, rotation: { moi: 2, 'cuisine-lea': 1 },
    regles: { vuesMin: 50000, jours: 365, recherches: 3, maxPages: 40, suggestionMin: 2, langue: 'fr' },
    passe: {
      le: passe, connexion: 'ok', nouvelles: 1, erreurs: [],
      requetes: [
        { profil: 'moi', requete: 'claude ia', gardees: 2 },
        { profil: 'moi', requete: '#developpeur', gardees: 1 },
        { profil: 'moi', requete: 'montage ia', gardees: 1 },
        { profil: 'cuisine-lea', requete: '#recette', gardees: 1 },
      ],
    },
    videos,
  })
  ecrire('suggestions.json', {
    majLe: passe,
    comptes: [
      { handle: 'ia.express.test', nom: 'IA Express', profils: ['moi'], videos: 2, requetes: ['claude ia', '#ia'], vuesMax: 880000, vuesTotal: 1090000, exemples: ['7590000000000000101', '7590000000000000102'], derniereFois: passe, mediane: 52000, abonnes: 184000, ratioMax: 16.9 },
      { handle: 'dev.minute.test', nom: 'Dev Minute', profils: ['moi'], videos: 2, requetes: ['#developpeur'], vuesMax: 156000, vuesTotal: 230000, exemples: ['7590000000000000201'], derniereFois: passe },
    ],
  })
  return { videos }
}
