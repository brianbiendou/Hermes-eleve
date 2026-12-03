// Idées d'exemple (Réseaux > Cuisine de Léa > Idées) : des nouvelles à trier, une validée, une écartée, avec preuves,
// style et confiance. Une idée de Voyage de Tom montre que chaque marque ne voit que les siennes. Comptes fictifs.
import { writeFileSync } from 'node:fs'
import path from 'node:path'

export const IDEES_MARQUES = {
  'cl-test-pates-10-minutes': {
    titre: 'Les pâtes en 10 minutes chrono',
    pole: 'cuisine-lea', format: 'vertical', statut: 'nouvelle', confiance: 'forte',
    hook: 'Lance le minuteur : dans 10 minutes, tu manges.',
    angle: 'Le minuteur tourne à l’écran pendant toute la recette, le spectateur cuisine en même temps.',
    pourquoi: 'Les recettes chronométrées portent les meilleurs scores de la semaine, et personne ne montre le minuteur en vrai.',
    preuves: [
      { type: 'outlier', texte: 'Le minuteur à l’écran chez @cuisine.chrono.test', url: 'https://www.tiktok.com/@cuisine.chrono.test/video/7700000000000000001', vues: 607500, ratio: 12, compte: 'cuisine.chrono.test' },
      { type: 'nos-videos', texte: 'Notre vidéo « Le croque-monsieur à la poêle » a fait trois fois notre médiane', vues: 18400, ratio: 3.1 },
      { type: 'commentaires', texte: 'Sous nos vidéos, on demande « et en moins de 10 minutes ? »' },
    ],
    style: { id: 'reference', nom: 'Le style de @cuisine.chrono.test', reference: { url: 'https://www.tiktok.com/@cuisine.chrono.test/video/7700000000000000001', compte: 'cuisine.chrono.test', vues: 607500 } },
    structure: ['Hook avec le minuteur, écrit en haut', 'La recette, geste par geste', 'L’assiette finie quand le minuteur sonne', 'Question en commentaire'],
    sources: [{ url: 'https://www.tiktok.com/@cuisine.chrono.test/video/7700000000000000001', plateforme: 'tiktok', compte: 'cuisine.chrono.test', vues: 607500 }],
  },
  'cl-test-frigo-vide': {
    titre: 'Frigo vide, dîner quand même',
    pole: 'cuisine-lea', format: 'vertical', statut: 'nouvelle', confiance: 'a-tester',
    hook: 'Trois restes dans le frigo. Un vrai dîner dans vingt minutes.',
    angle: 'Les trois restes posés sur le plan de travail, puis l’assiette finie.',
    pourquoi: 'L’anti-gaspillage revient dans les recherches de la semaine, sans grosse vidéo dessus pour l’instant.',
    preuves: [{ type: 'recherche', texte: '« recette avec les restes » revient dans les recherches TikTok de la semaine' }],
    style: { id: 'defaut', nom: 'Le style de la marque' },
    structure: ['Le frigo presque vide', 'Les trois restes', 'Le plat fini'],
  },
  'cl-test-gateau-yaourt': {
    titre: 'Le gâteau au yaourt sans balance',
    pole: 'cuisine-lea', format: 'vertical', statut: 'retenue', confiance: 'moyenne',
    hook: 'Pas de balance ? Le pot de yaourt mesure tout.',
    angle: 'Le pot de yaourt sert de mesure pour chaque ingrédient, à l’écran.',
    pourquoi: 'Une astuce que tout le monde peut refaire ce soir, montrée en dix secondes.',
    preuves: [{ type: 'outlier', texte: 'Le pot qui mesure tout chez @patisserie.facile.test', url: 'https://www.tiktok.com/@patisserie.facile.test/video/7700000000000000002', vues: 411400, ratio: 6.4, compte: 'patisserie.facile.test' }],
    style: { id: 'defaut' },
    structure: ['Le pot vide', 'Chaque ingrédient mesuré au pot', 'Le gâteau qui sort du four'],
  },
  'cl-test-horoscope-cuisine': {
    titre: 'Ton signe astro dit quel plat tu es',
    pole: 'cuisine-lea', format: 'vertical', statut: 'ecartee', confiance: 'a-tester',
    hook: 'Ton signe astro en dit plus long que ton frigo.',
    angle: 'Hors du sujet de la marque.',
    pourquoi: 'L’astro marche, mais ne mène pas à la cuisine.',
    structure: [],
  },
  'vt-test-valise-cabine': {
    titre: 'Une semaine dans une valise cabine',
    pole: 'voyage-tom', format: 'vertical', statut: 'nouvelle', confiance: 'forte',
    hook: 'Sept jours, une valise cabine, zéro supplément.',
    angle: 'La valise qui se remplit en accéléré, puis le passage à l’embarquement.',
    pourquoi: 'Un problème que tout voyageur reconnaît.',
    preuves: [{ type: 'nos-videos', texte: 'Notre vidéo sur les bagages a battu notre médiane', ratio: 2.4 }],
    style: { id: 'defaut' },
    structure: ['La valise vide', 'Le pliage en accéléré', 'L’embarquement'],
  },
}

export function ecrireIdeesMarques(contenu, jour) {
  for (const [slug, idee] of Object.entries(IDEES_MARQUES)) {
    writeFileSync(path.join(contenu, 'idees', `${slug}.json`), JSON.stringify({ ...idee, creeLe: jour }, null, 2))
  }
}
