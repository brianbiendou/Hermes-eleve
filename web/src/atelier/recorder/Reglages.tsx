import { Camera, Keyboard, Mic, MonitorUp, ScanFace, Type } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { descriptionEcran } from './Atelier'
import ChoixFormeCamera from './FormeCamera'
import { Interrupteur, Segments, Touche } from './elements'
import type { ModeRecorder, PrefsRecorder, TailleApercu } from './preferences'
import type { InfosEcran } from './useCaptureEcran'
import { RESOLUTIONS, type Appareil, type InfosFlux, type Resolution } from './useMedia'

type Verdict = 'silence' | 'faible' | 'bon' | 'fort'
const LIBELLES_VERDICT: Record<Verdict, string> = {
  silence: 'Parle pour tester le micro',
  faible: 'Un peu faible',
  bon: 'Bon niveau',
  fort: 'Trop fort',
}
// Échelle du vumètre : -60 dBFS à 0 dBFS.
const PLANCHER = -60
const SEUIL_FAIBLE = -36
const SEUIL_FORT = -8
const position = (db: number) => Math.min(1, Math.max(0, (db - PLANCHER) / -PLANCHER))

// Vumètre : l'analyse tourne dans une boucle d'animation qui écrit directement dans le DOM ;
// seul le verdict passe par React, et seulement quand il change.
// `compact` : la barre seule, pour le bandeau du suivi de la voix.
export function Vumetre({ piste, compact = false }: { piste: MediaStreamTrack | null; compact?: boolean }) {
  const remplissage = useRef<HTMLDivElement>(null)
  const crete = useRef<HTMLDivElement>(null)
  const [verdict, setVerdict] = useState<Verdict>('silence')

  useEffect(() => {
    if (!piste) return
    let ctx: AudioContext
    try {
      ctx = new AudioContext()
    } catch {
      return
    }
    const source = ctx.createMediaStreamSource(new MediaStream([piste]))
    const analyseur = ctx.createAnalyser()
    analyseur.fftSize = 2048
    source.connect(analyseur)
    const donnees = new Float32Array(analyseur.fftSize)
    // Sans geste de l'utilisateur, Chrome peut démarrer le contexte audio en pause.
    const reprendre = () => {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    }
    reprendre()
    window.addEventListener('pointerdown', reprendre)
    window.addEventListener('keydown', reprendre)

    let raf = 0
    let precedent = performance.now()
    let affiche = PLANCHER
    let creteDb = PLANCHER
    let creteDepuis = 0
    let dernierVerdict = 0
    let courant: Verdict = 'silence'
    const historique: { t: number; rms: number; pic: number }[] = []

    const boucle = (t: number) => {
      analyseur.getFloatTimeDomainData(donnees)
      let somme = 0
      let pic = 0
      for (let i = 0; i < donnees.length; i++) {
        const x = donnees[i]
        somme += x * x
        const a = x < 0 ? -x : x
        if (a > pic) pic = a
      }
      const rmsDb = 20 * Math.log10(Math.sqrt(somme / donnees.length) || 1e-6)
      const picDb = 20 * Math.log10(pic || 1e-6)
      const dt = Math.min(100, t - precedent)
      precedent = t
      // Monte tout de suite, redescend doucement (environ 30 dB par seconde).
      affiche = rmsDb > affiche ? rmsDb : Math.max(rmsDb, affiche - dt * 0.03)
      if (picDb >= creteDb || t - creteDepuis > 1200) {
        creteDb = picDb
        creteDepuis = t
      }
      if (remplissage.current) remplissage.current.style.transform = `scaleX(${position(affiche)})`
      if (crete.current) crete.current.style.left = `${position(creteDb) * 100}%`

      historique.push({ t, rms: rmsDb, pic: picDb })
      while (historique.length && t - historique[0].t > 1500) historique.shift()
      if (t - dernierVerdict > 250) {
        dernierVerdict = t
        let maxRms = PLANCHER * 2
        let maxPic = PLANCHER * 2
        for (const h of historique) {
          if (h.rms > maxRms) maxRms = h.rms
          if (h.pic > maxPic) maxPic = h.pic
        }
        const v: Verdict = maxPic >= -1 || maxRms > SEUIL_FORT ? 'fort' : maxRms < -55 ? 'silence' : maxRms < SEUIL_FAIBLE ? 'faible' : 'bon'
        if (v !== courant) {
          courant = v
          setVerdict(v)
        }
      }
      raf = requestAnimationFrame(boucle)
    }
    raf = requestAnimationFrame(boucle)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointerdown', reprendre)
      window.removeEventListener('keydown', reprendre)
      source.disconnect()
      ctx.close().catch(() => {})
    }
  }, [piste])

  return (
    <div className="rc-vu" data-verdict={piste ? verdict : 'silence'} data-compact={compact || undefined} title={compact ? (piste ? LIBELLES_VERDICT[verdict] : 'Micro inactif') : undefined}>
      <div className="rc-vu-piste" role="meter" aria-label="Niveau du micro" aria-valuetext={piste ? LIBELLES_VERDICT[verdict] : 'Micro inactif'}>
        <div className="rc-vu-zone" style={{ left: `${position(SEUIL_FAIBLE) * 100}%`, right: `${(1 - position(SEUIL_FORT)) * 100}%` }} />
        <div ref={remplissage} className="rc-vu-remplissage" />
        <div ref={crete} className="rc-vu-crete" />
      </div>
      {!compact && (
        <div className="rc-vu-verdict" aria-live="polite">
          <span className="rc-vu-point" />
          {piste ? LIBELLES_VERDICT[verdict] : 'Micro inactif'}
        </div>
      )}
    </div>
  )
}

function ChoixAppareil({
  id,
  liste,
  valeur,
  actuel,
  onChange,
  disabled,
  vide,
}: {
  id: string
  liste: Appareil[]
  valeur: string
  actuel: string
  onChange: (id: string) => void
  disabled: boolean
  vide: string
}) {
  const choisi = liste.some((a) => a.id === valeur) ? valeur : liste.some((a) => a.id === actuel) ? actuel : (liste[0]?.id ?? '')
  return (
    <select
      id={id}
      className="champ"
      value={choisi}
      disabled={disabled || liste.length === 0}
      onChange={(e) => {
        onChange(e.target.value)
        // Rend la main aux raccourcis clavier (R, V…) dès le choix fait.
        e.target.blur()
      }}
    >
      {liste.length === 0 && <option value="">{vide}</option>}
      {liste.map((a) => (
        <option key={a.id} value={a.id}>
          {a.nom}
        </option>
      ))}
    </select>
  )
}

export default memo(function Reglages({
  prefs,
  cameras,
  micros,
  infos,
  pisteAudio,
  verrouille,
  mode,
  ecranInfos,
  ecranChoix,
  captureDisponible,
  onChoisirEcran,
}: {
  prefs: PrefsRecorder
  cameras: Appareil[]
  micros: Appareil[]
  infos: InfosFlux | null
  pisteAudio: MediaStreamTrack | null
  verrouille: boolean
  mode: ModeRecorder
  ecranInfos: InfosEcran | null
  ecranChoix: boolean
  captureDisponible: boolean
  onChoisirEcran: () => void
}) {
  const atelier = mode === 'atelier'
  const options = RESOLUTIONS.map((r) => ({
    id: r.id,
    nom: r.nom,
    desactive: verrouille || (r.id === '4k' && infos !== null && !infos.max4k),
    titre: r.id === '4k' && infos !== null && !infos.max4k ? 'Ta caméra ne filme pas en 4K' : undefined,
  }))
  return (
    <aside className="rc-col rc-droite" aria-label="Réglages">
      <div className="rc-col-tete">
        <span className="rc-titre-col">Réglages</span>
        {verrouille && <span className="rc-verrou">Verrouillés pendant la prise</span>}
      </div>

      {atelier && (
        <section className="rc-section">
          <h3 className="rc-h3">
            <MonitorUp size={14} aria-hidden="true" /> Écran filmé
          </h3>
          {ecranInfos ? (
            <p className="rc-aide mono">
              {descriptionEcran(ecranInfos)}
              {ecranInfos.ips ? ` · ${ecranInfos.ips} i/s` : ''}
            </p>
          ) : (
            <p className="rc-aide" data-ton="alerte">
              {captureDisponible ? 'Aucun écran choisi.' : 'Ce navigateur ne sait pas filmer l’écran : utilise Chrome ou Edge.'}
            </p>
          )}
          <button type="button" className="bouton petit rc-bouton-section" onClick={onChoisirEcran} disabled={verrouille || ecranChoix || !captureDisponible}>
            <MonitorUp size={13} aria-hidden="true" /> {ecranInfos ? 'Changer d’écran ou de fenêtre' : 'Choisir l’écran ou la fenêtre'}
          </button>
          <p className="rc-aide">Filme la fenêtre de travail (Blender, terminal), pas l’orchestrateur. Garde-la à la même taille pendant la prise.</p>
        </section>
      )}

      <section className="rc-section">
        <label className="rc-h3" htmlFor="rc-camera">
          <Camera size={14} aria-hidden="true" /> Caméra
        </label>
        <ChoixAppareil
          id="rc-camera"
          liste={cameras}
          valeur={prefs.camera}
          actuel={infos?.camera ?? ''}
          onChange={prefs.setCamera}
          disabled={verrouille}
          vide="Aucune caméra détectée"
        />
        <Segments<Resolution> etiquette="Résolution" valeur={prefs.resolution} options={options} onChange={prefs.setResolution} />
        {infos && infos.largeur > 0 && (
          <p className="rc-aide mono">
            {infos.largeur} × {infos.hauteur}
            {infos.ips ? ` · ${infos.ips} i/s` : ''}
          </p>
        )}
      </section>

      <section className="rc-section">
        <label className="rc-h3" htmlFor="rc-micro">
          <Mic size={14} aria-hidden="true" /> Micro
        </label>
        <ChoixAppareil
          id="rc-micro"
          liste={micros}
          valeur={prefs.micro}
          actuel={infos?.micro ?? ''}
          onChange={prefs.setMicro}
          disabled={verrouille}
          vide="Aucun micro détecté"
        />
        <Vumetre piste={pisteAudio} />
        <p className="rc-aide">Son brut : ni réduction de bruit, ni gain automatique.</p>
      </section>

      <section className="rc-section">
        <label className="rc-h3" htmlFor="rc-taille">
          <Type size={14} aria-hidden="true" /> {atelier ? 'Conducteur' : 'Téléprompteur'}
        </label>
        <div className="rc-curseur-ligne">
          <input
            id="rc-taille"
            type="range"
            min={24}
            max={88}
            step={2}
            value={prefs.tailleTexte}
            onChange={(e) => prefs.setTailleTexte(Number(e.target.value))}
            aria-label="Taille du texte"
          />
          <span className="mono rc-valeur">{prefs.tailleTexte} px</span>
        </div>
        <p className="rc-aide">Taille du texte</p>
      </section>

      <section className="rc-section">
        <h3 className="rc-h3">
          <ScanFace size={14} aria-hidden="true" /> {atelier ? 'Aperçus' : 'Aperçu caméra'}
        </h3>
        <Interrupteur actif={prefs.apercu} onChange={prefs.setApercu}>
          {atelier ? 'Afficher les aperçus' : 'Afficher l’aperçu'}
        </Interrupteur>
        <Interrupteur actif={prefs.miroir} onChange={prefs.setMiroir}>
          Miroir
        </Interrupteur>
        <Segments<TailleApercu>
          etiquette="Taille de l’aperçu"
          valeur={prefs.tailleApercu}
          onChange={prefs.setTailleApercu}
          options={[
            { id: 'petite', nom: 'Petit', desactive: !prefs.apercu },
            { id: 'moyenne', nom: 'Moyen', desactive: !prefs.apercu },
            { id: 'grande', nom: 'Grand', desactive: !prefs.apercu },
          ]}
        />
        <ChoixFormeCamera prefs={prefs} />
        <Interrupteur actif={prefs.fondVert} onChange={prefs.setFondVert} title="Enregistre seulement la forme de la caméra, sur fond vert">
          Forme seule sur fond vert
        </Interrupteur>
        <p className="rc-aide">Le miroir ne touche que l’aperçu, jamais la vidéo enregistrée. La forme, le contour et la position sont repris au montage. Avec « Forme seule sur fond vert », la vidéo ne contient que la forme (fond #00FF00) : elle se pose ensuite où tu veux dans le montage.</p>
      </section>

      <section className="rc-section">
        <h3 className="rc-h3">
          <Keyboard size={14} aria-hidden="true" /> Raccourcis
        </h3>
        <dl className="rc-raccourcis">
          <dt>
            <Touche>R</Touche>
          </dt>
          <dd>Enregistrer ou arrêter</dd>
          <dt>
            <Touche>S</Touche>
          </dt>
          <dd>Arrêter la prise</dd>
          <dt>
            <Touche>Échap</Touche>
          </dt>
          <dd>Annuler le compte à rebours</dd>
          {atelier ? (
            <>
              <dt>
                <Touche>M</Touche>
              </dt>
              <dd>Repère et étape suivante</dd>
              <dt>
                <Touche>↓</Touche> <Touche>↑</Touche>
              </dt>
              <dd>Changer d’étape sans repère</dd>
            </>
          ) : (
            <>
              <dt>
                <Touche>↓</Touche> <Touche>Espace</Touche>
              </dt>
              <dd>Ligne suivante</dd>
              <dt>
                <Touche>↑</Touche>
              </dt>
              <dd>Ligne précédente</dd>
              <dt>
                <Touche>V</Touche>
              </dt>
              <dd>Suivi de la voix</dd>
            </>
          )}
        </dl>
        {atelier && <p className="rc-aide">Les raccourcis marchent quand la fenêtre de l’orchestrateur est active. Pendant une prise d’atelier, Ctrl+Alt+M pose aussi un repère depuis n’importe quelle fenêtre (Blender, terminal).</p>}
      </section>
    </aside>
  )
})
