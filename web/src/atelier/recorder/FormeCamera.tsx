import { CONTOURS, FORMES, POSITIONS, styleCadre } from '../formesCamera'
import type { PrefsRecorder } from './preferences'

// Choix de la forme de la caméra (carré, arrondi, cercle, blobs), de son contour et de sa
// position dans la vidéo montée. Chaque vignette montre la forme réelle.
export default function ChoixFormeCamera({ prefs, accent }: { prefs: PrefsRecorder; accent?: string }) {
  return (
    <div className="rc-formes">
      <span className="rc-etiquette">Forme de la caméra</span>
      <div className="rc-formes-grille" role="radiogroup" aria-label="Forme de la caméra">
        {FORMES.map((f) => {
          const actif = prefs.formeCamera === f.id
          return (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={actif}
              className="rc-forme"
              data-actif={actif}
              onClick={() => prefs.setFormeCamera(f.id)}
              title={f.nom}
            >
              <span className="rc-forme-apercu" style={styleCadre({ forme: f.id, contour: 'aucun' }, accent)} />
              <span className="rc-forme-nom">{f.nom}</span>
            </button>
          )
        })}
      </div>
      <label className="rc-etiquette" htmlFor="rc-contour-camera">
        Contour
      </label>
      <select id="rc-contour-camera" className="champ" value={prefs.contourCamera} onChange={(e) => prefs.setContourCamera(e.target.value)}>
        {CONTOURS.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nom}
          </option>
        ))}
      </select>
      <label className="rc-etiquette" htmlFor="rc-position-camera">
        Position dans la vidéo montée
      </label>
      <select id="rc-position-camera" className="champ" value={prefs.positionCamera} onChange={(e) => prefs.setPositionCamera(e.target.value)}>
        {POSITIONS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.nom}
          </option>
        ))}
      </select>
    </div>
  )
}
