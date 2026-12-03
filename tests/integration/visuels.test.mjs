// Outils de visuels du montage (outils/visuels/) : parties pures seulement, aucun appel réseau ni navigateur.
// Les réponses Openverse et Commons ci-dessous sont des extraits de vraies réponses (03/11/2026), raccourcis.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  dimensionsImage, entrelacer, estGenereIA, filtrer, licenceUtilisable, lireCommons, lireOpenverse, lirePexels,
  normaliserLicence, options, requeteCommons, requeteOpenverse, requetePexels, texteAttribution, texteSansHtml, variantes,
} from '../../outils/visuels/images_libres.mjs'
import { detecterMur, formatCapture, positionDefilement, REFUS_COOKIES } from '../../outils/visuels/capture_web.mjs'

const OPENVERSE = {
  result_count: 240,
  results: [
    {
      id: '51badb82-252d-4647-9ae2-d3a9c1108915', title: 'Soda Hall abacus with laptop and smartphone - closeup',
      url: 'https://live.staticflickr.com/7159/6773901135_72798a0a48_b.jpg', creator: 'D Coetzee', creator_url: 'https://www.flickr.com/photos/29507259@N02',
      license: 'cc0', license_version: '1.0', license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      foreign_landing_url: 'https://www.flickr.com/photos/29507259@N02/6773901135', provider: 'flickr', source: 'flickr',
      category: null, filetype: null, width: 1024, height: 680, mature: false,
      tags: [{ name: 'abacus' }, { name: 'laptop' }],
    },
    {
      id: 'b2', title: 'Phone in the street', url: 'https://live.staticflickr.com/1/2_b.jpg', creator: 'Quelqu’un',
      license: 'by-sa', license_version: '2.0', license_url: 'https://creativecommons.org/licenses/by-sa/2.0/',
      foreign_landing_url: 'https://www.flickr.com/photos/x/2', source: 'flickr', width: 681, height: 1024, mature: false, tags: [],
    },
    // Écartées : NC, générée par IA (tag), contenu sensible, dessin quand on veut une photo.
    { id: 'nc', title: 'x', url: 'https://a/nc.jpg', license: 'by-nc', width: 2000, height: 3000, tags: [] },
    { id: 'ia', title: 'Futuristic girl', url: 'https://a/ia.jpg', license: 'cc0', width: 2000, height: 3000, tags: [{ name: 'AI generated' }] },
    { id: 'mature', title: 'x', url: 'https://a/m.jpg', license: 'cc0', width: 2000, height: 3000, mature: true, tags: [] },
    { id: 'dessin', title: 'x', url: 'https://a/d.jpg', license: 'cc0', category: 'illustration', width: 2000, height: 3000, tags: [] },
  ],
}

const COMMONS = {
  batchcomplete: true,
  query: {
    pages: [
      {
        pageid: 47395025, title: 'File:Person looking at smartphone in the dark (2).jpg', index: 4,
        imageinfo: [{
          width: 5184, height: 3456, thumbwidth: 2000,
          thumburl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/10/Person_looking_at_smartphone_in_the_dark_%282%29.jpg/3840px-Person_looking_at_smartphone_in_the_dark_%282%29.jpg',
          url: 'https://upload.wikimedia.org/wikipedia/commons/1/10/Person_looking_at_smartphone_in_the_dark_%282%29.jpg',
          descriptionurl: 'https://commons.wikimedia.org/wiki/File:Person_looking_at_smartphone_in_the_dark_(2).jpg', mime: 'image/jpeg',
          extmetadata: {
            ObjectName: { value: 'Person looking at smartphone in the dark (2)' },
            Artist: { value: '<a rel="nofollow" class="external text" href="https://www.flickr.com/people/68532869@N08">Japanexperterna.se</a> from Japan' },
            LicenseShortName: { value: 'CC BY-SA 2.0' }, License: { value: 'cc-by-sa-2.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/2.0' },
            AttributionRequired: { value: 'true' }, Categories: { value: 'Darkness|Flickr images reviewed by FlickreviewR|People with smartphones' },
          },
        }],
      },
      {
        pageid: 2, title: 'File:Robot selfie.png', index: 1,
        imageinfo: [{ width: 1024, height: 1536, url: 'https://upload.wikimedia.org/r.png', mime: 'image/png', extmetadata: { License: { value: 'cc0' }, Categories: { value: 'AI-generated images|Robots' } } }],
      },
      {
        pageid: 3, title: 'File:Logo.svg', index: 2,
        imageinfo: [{ width: 512, height: 512, url: 'https://upload.wikimedia.org/l.svg', mime: 'image/svg+xml', extmetadata: { License: { value: 'pd' } } }],
      },
      {
        pageid: 4, title: 'File:Non commercial.jpg', index: 3,
        imageinfo: [{ width: 3000, height: 4000, url: 'https://upload.wikimedia.org/nc.jpg', mime: 'image/jpeg', extmetadata: { LicenseShortName: { value: 'CC BY-NC-SA 4.0' } } }],
      },
    ],
  },
}

test('licences : seules CC0, domaine public, CC BY et CC BY-SA passent', () => {
  for (const ok of ['cc0', 'CC0 1.0', 'pdm', 'pd', 'Public domain', 'by', 'CC BY 4.0', 'cc-by-2.0', 'by-sa', 'CC BY-SA 4.0', 'cc-by-sa-3.0-de', 'Creative Commons Attribution-ShareAlike'.replace('Attribution-ShareAlike', 'by-sa')]) {
    assert.ok(licenceUtilisable(ok), ok)
  }
  for (const non of ['by-nc', 'CC BY-NC 2.0', 'by-nd', 'cc-by-nc-nd-4.0', 'CC BY-NC-SA 4.0', 'sampling+', 'GFDL', 'all rights reserved', '', null]) {
    assert.equal(licenceUtilisable(non), null, String(non))
  }
  assert.equal(normaliserLicence('CC BY-SA 4.0'), 'by-sa')
  assert.equal(licenceUtilisable('cc-by-4.0').attribution, true)
  assert.equal(licenceUtilisable('cc0').attribution, false)
})

test('génération par IA repérée dans les tags, catégories et descriptions', () => {
  assert.ok(estGenereIA('AI-generated images|Robots'))
  assert.ok(estGenereIA(['portrait', 'midjourney']))
  assert.ok(estGenereIA('Image générée par IA'))
  assert.ok(!estGenereIA('Person looking at smartphone', ['laptop', 'airport']))
})

test('requêtes : licence filtrée côté serveur, orientation et nombre', () => {
  const ov = new URL(requeteOpenverse('person scrolling phone'))
  assert.equal(ov.host, 'api.openverse.org')
  assert.equal(ov.searchParams.get('q'), 'person scrolling phone')
  assert.equal(ov.searchParams.get('license'), 'cc0,pdm,by,by-sa')
  assert.equal(ov.searchParams.get('page_size'), '20')
  const co = new URL(requeteCommons('woman using smartphone', { nombre: 6 }))
  assert.equal(co.searchParams.get('gsrsearch'), 'woman using smartphone filetype:bitmap')
  assert.equal(co.searchParams.get('gsrnamespace'), '6')
  assert.equal(co.searchParams.get('gsrlimit'), '30')
  assert.match(co.searchParams.get('iiprop'), /extmetadata/)
  assert.equal(new URL(requeteCommons('x', { type: 'tout' })).searchParams.get('gsrsearch'), 'x')
  const px = new URL(requetePexels('phone', { portrait: true, nombre: 3 }))
  assert.equal(px.searchParams.get('orientation'), 'portrait')
  assert.equal(px.searchParams.get('per_page'), '15')
  assert.deepEqual(variantes(' person scrolling phone | woman using smartphone |'), ['person scrolling phone', 'woman using smartphone'])
})

test('lecture Openverse : garde les licences utilisables, écarte NC, IA, sensible et dessins', () => {
  const l = lireOpenverse(OPENVERSE)
  assert.deepEqual(l.map((c) => c.id), ['51badb82-252d-4647-9ae2-d3a9c1108915', 'b2'])
  assert.equal(l[0].licence, 'CC0')
  assert.equal(l[0].attribution, false)
  assert.equal(l[0].lien, 'https://www.flickr.com/photos/29507259@N02/6773901135')
  assert.equal(l[1].licence, 'CC BY-SA 2.0')
  assert.equal(l[1].attribution, true)
  assert.equal(lireOpenverse(OPENVERSE, { type: 'tout' }).length, 3)
})

test('lecture Commons : auteur sans HTML, vignette 2000 px, IA, SVG et NC écartés', () => {
  const l = lireCommons(COMMONS)
  assert.equal(l.length, 1)
  const [c] = l
  assert.equal(c.auteur, 'Japanexperterna.se from Japan')
  assert.equal(c.licence, 'CC BY-SA 2.0')
  assert.equal(c.attribution, true)
  assert.match(c.url, /3840px-/)
  assert.equal(c.largeur, 2000)
  assert.equal(c.hauteur, Math.round(3456 * (2000 / 5184)))
  assert.equal(c.lien, 'https://commons.wikimedia.org/wiki/File:Person_looking_at_smartphone_in_the_dark_(2).jpg')
  assert.equal(texteSansHtml('<b>A</b> &amp; B'), 'A & B')
  assert.match(texteAttribution(c), /par Japanexperterna\.se from Japan, CC BY-SA 2\.0, https:\/\/commons/)
  assert.doesNotMatch(texteAttribution(c), /[–—]/)
})

test('lecture Pexels : licence Pexels, pas d’attribution', () => {
  const [p] = lirePexels({ photos: [{ id: 7, width: 4000, height: 6000, url: 'https://www.pexels.com/photo/7/', photographer: 'Ana', alt: 'Woman scrolling', src: { original: 'https://images.pexels.com/7.jpeg' } }] })
  assert.equal(p.attribution, false)
  assert.equal(p.largeur, 2000)
  assert.equal(p.hauteur, 3000)
  assert.match(p.url, /w=2000/)
  assert.equal(texteAttribution(p), null)
})

test('filtre de définition et d’orientation, alternance des sources', () => {
  const c = (id, largeur, hauteur) => ({ id, largeur, hauteur })
  const l = filtrer([c('large-ok', 3840, 2560), c('haute', 1080, 1920), c('petite', 500, 800), c('large-basse', 1024, 680), c('inconnue')], { portrait: true, min: 1000 })
  assert.deepEqual(l.map((x) => x.id), ['haute', 'inconnue', 'large-ok'])
  assert.equal(l[2].recadrer, true)
  assert.deepEqual(entrelacer([1, 2, 3], ['a'], ['x', 'y']), [1, 'a', 'x', 2, 'y', 3])
  assert.deepEqual(options(['req', '--nombre', '3', '--portrait', '--sortie', 'd']), { _: ['req'], nombre: '3', portrait: true, sortie: 'd' })
})

test('dimensions lues dans l’en-tête PNG et JPEG', () => {
  const png = Buffer.alloc(24)
  png.set([0x89, 0x50, 0x4e, 0x47], 0)
  png.writeUInt32BE(1080, 16)
  png.writeUInt32BE(1920, 20)
  assert.deepEqual(dimensionsImage(png), { largeur: 1080, hauteur: 1920 })
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x07, 0x80, 0x04, 0x38, 0x03])
  assert.deepEqual(dimensionsImage(jpg), { largeur: 1080, hauteur: 1920 })
})

test('capture web : format, défilement, cookies refusés, murs repérés', () => {
  assert.deepEqual(formatCapture({ mobile: true }).viewport, { width: 360, height: 640, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
  assert.deepEqual(formatCapture({}).viewport.width, 1920)
  assert.equal(formatCapture({ largeur: '1080', hauteur: '1920' }).viewport.height, 1920)
  assert.equal(positionDefilement(0, { hauteurEcran: 640 }), 0)
  assert.equal(positionDefilement(2, { hauteurEcran: 640, vitesse: 0.5 }), 640)
  // Par swipes : immobile, puis un écran pile à chaque saut.
  assert.equal(positionDefilement(1, { hauteurEcran: 640, saut: 2 }), 0)
  assert.equal(positionDefilement(2, { hauteurEcran: 640, saut: 2 }), 640)
  assert.ok(positionDefilement(1.8, { hauteurEcran: 640, saut: 2 }) > 0)
  const refuse = (t) => REFUS_COOKIES.some((r) => r.test(t))
  for (const t of ['Tout refuser', 'Décliner les cookies facultatifs', 'Reject all', 'Refuser les cookies optionnels', 'Decline optional cookies']) assert.ok(refuse(t), t)
  for (const t of ['Tout autoriser', 'Accept all', 'Accepter']) assert.ok(!refuse(t), t)
  assert.equal(detecterMur('Fais glisser le curseur pour compléter le puzzle'), 'captcha')
  assert.equal(detecterMur('Connecte-toi à TikTok'), 'mur de connexion')
  assert.equal(detecterMur('#smartphone 8 M vidéos'), null)
})
