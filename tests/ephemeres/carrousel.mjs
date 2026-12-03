// Un carrousel d'images de Cuisine de Léa (3 images générées par ffmpeg), son dossier de publication et sa publication dans
// le Planning après-demain : de quoi capturer l'onglet Publication du projet et la carte du Planning (drapeau « |carrousel »).
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const SLUG_CARROUSEL = 'carrousel-trois-recettes'

export function ecrireCarrousel(contenu, donnees, quand) {
  const publication = path.join(contenu, 'projets', SLUG_CARROUSEL, 'publication')
  for (const d of ['slides', 'instagram', 'tiktok']) mkdirSync(path.join(publication, d), { recursive: true })
  const couleurs = ['0x46c4dc', '0xf0b84a', '0x8bd17c']
  couleurs.forEach((c, i) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${c}:size=1080x1350`, '-vf', `drawbox=x=120:y=${200 + i * 260}:w=840:h=220:color=white@0.85:t=fill`, '-frames:v', '1', '-update', '1', path.join(publication, 'slides', `0${i + 1}.jpg`)]))
  writeFileSync(path.join(publication, 'instagram', 'legende.txt'), 'Trois recettes avec ce qui reste dans ton frigo.\nEnregistre-les pour ce soir.\n#recette #antigaspi')
  writeFileSync(path.join(publication, 'tiktok', 'legende.txt'), 'Trois recettes avec les restes du frigo. #recette #antigaspi')
  writeFileSync(path.join(contenu, 'projets', SLUG_CARROUSEL, 'projet.json'), JSON.stringify({ titre: 'Trois recettes avec les restes', pole: 'cuisine-lea', type: 'reseaux', format: 'carrousel', statut: 'publication', creeLe: '2026-12-01' }, null, 2))
  const fichiers = ['slides/01.jpg', 'slides/02.jpg', 'slides/03.jpg']
  writeFileSync(path.join(publication, 'plan.json'), JSON.stringify({ entrees: [
    { id: 'instagram', plateforme: 'instagram', compte: 'cuisine-lea', fichiers, legende: 'instagram/legende.txt', statut: 'a-publier' },
    { id: 'tiktok', plateforme: 'tiktok', compte: 'cuisine-lea', fichiers, legende: 'tiktok/legende.txt', titre: 'Trois recettes avec les restes', statut: 'a-publier' },
  ] }, null, 2))
  const rel = (f) => `projets/${SLUG_CARROUSEL}/publication/${f}`
  const id = `${SLUG_CARROUSEL}-capture`
  writeFileSync(path.join(donnees, 'publications', `${id}.json`), JSON.stringify({
    id, titre: 'Trois recettes avec les restes', quand, projet: SLUG_CARROUSEL,
    cibles: ['instagram', 'tiktok'].map((p) => ({ compte: `cuisine-lea:${p}`, statut: 'programme', fichiers: fichiers.map(rel), legende: rel(`${p}/legende.txt`) })),
  }, null, 2))
}
