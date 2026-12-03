"""Gabarit scanner_messages : la conversation passe au détecteur.

Une colonne de bulles de messages génériques (sans logo de messagerie) monte
par à-coups calés sur la musique et traverse un faisceau lumineux horizontal.
Au passage, chaque bulle est « lue » : sa couleur change exactement à la ligne
du faisceau (balayage), un liseré s'allume. Quand une détection est déclarée
pour la bulle, elle s'allume dans la couleur de la détection, le faisceau prend
cette couleur et une onde part du point de lecture.

Avant `faisceau_debut`, le faisceau est éteint : les premiers messages
apparaissent un par un en bas (comme une discussion qui s'écrit) aux instants
`temps_apparition`, le fil monte d'un cran à chaque message. Ensuite, aux
instants `temps_scan`, les messages traversent le faisceau dans l'ordre.

Le gabarit écrit aussi <nom>_ancres.json (via rendu.py) : pour chaque bulle, sa
boîte à l'écran en pixels image par image et l'instant de sa lecture, pour caler
des étiquettes dans HyperFrames.

Exemple de paramètres :
{"messages": [{"texte": "Tu me manques déjà.", "cote": "recu", "detection": "#D6497F"},
              {"texte": "moi aussi", "cote": "envoye"}],
 "temps_apparition": [0.04, 0.5], "temps_scan": [1.4, 2.3], "faisceau_debut": 1.4,
 "duree": 3.5}
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from bpy_extras.object_utils import world_to_camera_view  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

DEFAUTS = {
    "messages": [
        {"texte": "Tu me manques déjà.", "cote": "recu", "detection": "#D6497F"},
        {"texte": "moi aussi", "cote": "envoye"},
        {"texte": "Laisse tomber, c'est bon.", "cote": "recu", "detection": "#E0662E"},
        {"texte": "Ça va ?", "cote": "envoye"},
    ],
    "temps_apparition": [0.05, 0.5, 0.95, 1.4],
    "temps_scan": [1.9, 2.8, 3.7, 4.6],
    "faisceau_debut": 1.9,
    "duree": 5.5,
    "couleur_faisceau": "#3EA5A0",
    "couleur_brut_recu": "#E6E3DF",     # bulles pas encore lues (gris clair)
    "couleur_brut_envoye": "#CFCAC4",
    "couleur_lue": "#FFFFFF",           # bulle lue sans détection
    "teinte_detection": 0.80,           # remplissage d'une bulle détectée : couleur mêlée de blanc
    "couleur_texte": "#241019",
    "police": "Inter_600SemiBold.ttf",
    "taille_texte": 0.056,              # hauteur du corps du texte (la colonne fait 1 de large)
    "largeur_colonne": 1.0,
    "largeur_max_bulle": 0.74,          # en part de la colonne
    "ecart": 0.034,                     # espace vertical entre deux bulles
    "pas_apparition": 0.26,             # durée de la montée d'un cran (accroche), s
    "pas_scan": 0.42,                   # durée max d'une traversée, s
    "ease_scan": "quart_out",
    "bascule": 0.9,                     # inclinaison des bulles quand le fil bouge
    "camera": [],                       # [{t, az, el, d, cible: [x, y, z], ease}]
    "lentille": 50.0,
    "tremble": 0.6,
    "flou": 0.0,                        # f/ du flou de profondeur (0 = net partout)
    "obturateur": 0.2,                  # flou de mouvement (fraction d'image) : bas = étoiles nettes
    "onde": 0.55,                       # taille de l'onde de détection (part de la largeur de la bulle, 0 = aucune)
    "fond": "noir_profond",
    "ciel": {},
    "bloom": 0.6,
    "vue": "Khronos PBR Neutral",
    "echantillons": 32,
    "graine": 7,
}


# --------------------------------------------------------------------------
# Formes
# --------------------------------------------------------------------------

def _bezier2(a, c, b, n=8):
    return [((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0],
             (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1])
            for t in (i / n for i in range(n + 1))]


def contour_bulle(w, h, r, queue=1):
    """Rectangle arrondi (rayon r) avec une petite queue en bas, du côté de
    l'expéditeur (queue=+1 : à droite, -1 : à gauche)."""
    n = 10
    pts = C.rectangle_arrondi(w, h, r, n_coin=n, depart=None)
    b0 = (w / 2 - 1.3 * r, -h / 2)
    pointe = (w / 2 + 0.55 * r, -h / 2 - 0.08 * r)
    b1 = (w / 2, -h / 2 + 0.9 * r)
    q = _bezier2(b0, (w / 2 - 0.25 * r, -h / 2 + 0.02 * r), pointe, 7)
    q += _bezier2(pointe, (w / 2 - 0.05 * r, -h / 2 + 0.25 * r), b1, 7)[1:]
    pts = q + pts[n + 1:]
    if queue < 0:
        pts = [(-x, y) for x, y in reversed(pts)]
    return pts


def couper_texte(txt, fonte, taille, largeur_max):
    """Coupe le texte en lignes qui tiennent dans largeur_max (mesure réelle)."""
    def largeur(s):
        me, mn, mx = C.texte_en_maillage(s, fonte, taille=taille, nom="Mesure")
        bpy.data.meshes.remove(me)
        return mx.x - mn.x
    mots = txt.split()
    lignes, cur = [], ""
    for m in mots:
        essai = (cur + " " + m).strip()
        if cur and largeur(essai) > largeur_max:
            lignes.append(cur)
            cur = m
        else:
            cur = essai
    if cur:
        lignes.append(cur)
    return lignes[:3]


# --------------------------------------------------------------------------
# Matières
# --------------------------------------------------------------------------

def mat_bulle(nom, brut, lue, detection, flash_max=1.0):
    """Remplissage d'une bulle : couleur `brut` sous le faisceau (z < 0 en
    coordonnées monde), `lue` au-dessus ; prise « Flash » (0..1) qui ajoute
    une lueur de la couleur de détection."""
    m, nd = C._materiau(nom)
    geo = nd.n("ShaderNodeNewGeometry")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(geo.outputs["Position"], sep.inputs[0])
    lu = nd.plage(sep.outputs[2], -0.004, 0.004)
    mix = nd.n("ShaderNodeMix", data_type="RGBA")
    nd._entree(mix.inputs["Factor"], lu)
    nd._entree(mix.inputs[6], brut)
    nd._entree(mix.inputs[7], lue)
    b = C.principled(nd, base=mix.outputs[2], rugosite=0.38, vernis=0.5, vernis_rugosite=0.05)
    flash = nd.valeur(0.0)
    flash.label = "Flash"
    e_base = nd.couleur_x(mix.outputs[2], 0.22)
    e_det = nd.couleur_x(C.eclaircir(detection, 0.25), nd.math("MULTIPLY", flash.outputs[0], 2.2 * flash_max))
    nd.lien(nd.vmath("ADD", e_base, e_det), b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 1.0
    nd.sortie_materiau(b.outputs[0])
    return m, flash.outputs[0]


def mat_lisere(nom, coul, force, flash_force):
    """Liseré lumineux : invisible sous le faisceau, allumé au-dessus (balayage)."""
    m, nd = C._materiau(nom)
    geo = nd.n("ShaderNodeNewGeometry")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(geo.outputs["Position"], sep.inputs[0])
    lu = nd.plage(sep.outputs[2], -0.003, 0.003)
    flash = nd.valeur(0.0)
    flash.label = "Flash"
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], C.eclaircir(coul, 0.12))
    nd.lien(nd.math("MULTIPLY", lu, nd.math("ADD", force, nd.math("MULTIPLY", flash.outputs[0], flash_force))),
            e.inputs["Strength"])
    tr = nd.n("ShaderNodeBsdfTransparent")
    sh = nd.mix_shader(lu, tr.outputs[0], e.outputs[0])
    nd.sortie_materiau(sh)
    m.surface_render_method = "BLENDED"
    return m, flash.outputs[0]


def mat_faisceau(nom, coul, profil="ligne", demi=0.05):
    """Émission du faisceau : couleur de base, couleur de flash (animée) et
    force (animée). profil 'ligne' (cœur), 'nappe' (plan horizontal qui
    s'estompe en profondeur) ou 'bande' (lueur verticale derrière les bulles)."""
    m, nd = C._materiau(nom)
    rgb = nd.n("ShaderNodeRGB")
    rgb.label = "CouleurFlash"
    rgb.outputs[0].default_value = coul
    fac = nd.valeur(0.0)
    fac.label = "Fac"
    force = nd.valeur(0.0)
    force.label = "Force"
    mix = nd.n("ShaderNodeMix", data_type="RGBA")
    nd.lien(fac.outputs[0], mix.inputs["Factor"])
    nd._entree(mix.inputs[6], C.eclaircir(coul, 0.15) if profil == "ligne" else coul)
    nd.lien(rgb.outputs[0], mix.inputs[7])
    e = nd.n("ShaderNodeEmission")
    nd.lien(mix.outputs[2], e.inputs["Color"])
    if profil == "ligne":
        nd.lien(force.outputs[0], e.inputs["Strength"])
        nd.sortie_materiau(e.outputs[0])
    else:
        tc = nd.n("ShaderNodeTexCoord")
        sep = nd.n("ShaderNodeSeparateXYZ")
        nd.lien(tc.outputs["Object"], sep.inputs[0])
        # plan créé par create_grid : coordonnées objet de -1 à 1 (Y = profondeur
        # pour la nappe, hauteur pour la bande, une fois tournée)
        d = nd.math("ABSOLUTE", sep.outputs[1])
        prof = nd.math("POWER", nd.plage(d, 0.0, demi, 1.0, 0.0), 2.4)
        bords = nd.plage(nd.math("ABSOLUTE", sep.outputs[0]), 0.45, 1.0, 1.0, 0.0)
        a = nd.math("MULTIPLY", nd.math("MULTIPLY", prof, bords), force.outputs[0])
        nd.lien(a, e.inputs["Strength"])
        tr = nd.n("ShaderNodeBsdfTransparent")
        add = nd.n("ShaderNodeAddShader")
        nd.lien(e.outputs[0], add.inputs[0])
        nd.lien(tr.outputs[0], add.inputs[1])
        nd.sortie_materiau(add.outputs[0])
        m.surface_render_method = "BLENDED"
    return m, rgb, fac.outputs[0], force.outputs[0]


# --------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------

def construire(ctx):
    p = ctx.p
    sc = ctx.scene
    fps = ctx.fps
    n = ctx.n
    W = float(p["largeur_colonne"])
    ts = float(p["taille_texte"])
    c_fx = C.couleur(p["couleur_faisceau"])
    ctx.accent = c_fx
    try:
        sc.render.motion_blur_position = "START"     # aucun fantôme sur un à-coup de caméra
    except Exception:
        pass
    sc.render.motion_blur_shutter = float(p["obturateur"])
    sc.eevee.ray_tracing_method = "PROBE"
    C.monde(ctx, fond=p["fond"], accent=c_fx, accent2=C.couleur("#D6497F"), nebuleuse=0.0,
            eclairage=0.7, reflets=0.8)

    fonte = C.police(p["police"], "SemiBold")
    msgs = p["messages"]
    nb = len(msgs)
    t_app = [float(x) for x in p["temps_apparition"]]
    t_scan = [float(x) for x in p["temps_scan"]]
    t_fx = float(p["faisceau_debut"])

    # ---- Bulles : géométrie ----
    lh = ts * 1.30
    pv, ph = ts * 0.62, ts * 0.80
    r_coin = ts * 0.62
    ep = ts * 0.30
    larg_max = W * float(p["largeur_max_bulle"]) - 2 * ph
    m_txt = C.mat_emission("TexteBulle", C.couleur(p["couleur_texte"]), 0.0)
    bulles = []
    for i, msg in enumerate(msgs):
        cote = 1 if msg.get("cote", "recu") == "envoye" else -1
        lignes = couper_texte(msg["texte"], fonte, ts, larg_max)
        tm, mn, mx = C.texte_en_maillage("\n".join(lignes), fonte, taille=ts, align="LEFT",
                                         interligne=lh / ts / 1.17, nom="T%d" % i)
        lt, ht = mx.x - mn.x, mx.z - mn.z
        w = max(ts * 2.4, lt + 2 * ph)
        h = max(ts * 1.0 + 2 * pv, ht + 2 * pv)
        det = msg.get("detection") or ""
        c_det = C.couleur(det) if det else c_fx
        brut = C.couleur(p["couleur_brut_envoye"] if cote > 0 else p["couleur_brut_recu"])
        lue = C.melange(c_det, (1, 1, 1, 1), float(p["teinte_detection"])) if det else C.couleur(p["couleur_lue"])
        m_b, flash_b = mat_bulle("Bulle%d" % i, brut, lue, c_det)
        pts = contour_bulle(w, h, r_coin, cote)
        me = C.contour_en_maillage(pts, ep, biseau=ep * 0.45, nom="Bulle%d" % i)
        bm = bmesh.new()
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        dx = -w / 2 + ph - mn.x
        dz = -(mn.z + mx.z) / 2
        C.ajouter_maillage(bm, tm, Matrix.Translation((dx, -ep / 2 - 0.0008, dz)), 1)
        bpy.data.meshes.remove(tm)
        me = bpy.data.meshes.new("Bulle%d" % i)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(m_b)
        me.materials.append(m_txt)
        ob = bpy.data.objects.new("Bulle%d" % i, me)
        C.lier(ob)
        C.visible_partout(ob, ombre=True, reflets=True)
        # liseré
        m_l, flash_l = mat_lisere("Lisere%d" % i, c_det, 3.2 if det else 1.4, 9.0 if det else 2.0)
        cpts = [Vector((x, -ep / 2 - 0.0016, z)) for x, z in pts] + [Vector((pts[0][0], -ep / 2 - 0.0016, pts[0][1]))]
        lis = C._courbe_poly("Lisere%d" % i, cpts, ts * 0.045, m_l)
        lis.parent = ob
        x = (W / 2 - w / 2) if cote > 0 else (-W / 2 + w / 2)
        bulles.append({"ob": ob, "w": w, "h": h, "x": x, "cote": cote, "det": det, "c_det": c_det,
                       "flash_b": flash_b, "flash_l": flash_l, "texte": msg["texte"], "lignes": lignes})

    # ---- Le fil : positions s_i et mouvement F(t) ----
    gap = float(p["ecart"])
    s = [0.0]
    for i in range(1, nb):
        s.append(s[-1] + bulles[i - 1]["h"] / 2 + gap + bulles[i]["h"] / 2)
    marge = gap * 0.9
    J = len(t_app)
    F_pre = s[0] - bulles[0]["h"] / 2 - marge if nb else 0.0
    evts = []      # (t, cible, duree, ease)
    for j, ta in enumerate(t_app[:nb]):
        cible = F_pre - (s[J - 1] - s[j]) if J else F_pre
        evts.append((ta, cible, float(p["pas_apparition"]), "quart_out"))
    for k, tk in enumerate(t_scan[:nb]):
        cible = s[k] + bulles[k]["h"] / 2 + marge
        suiv = t_scan[k + 1] if k + 1 < len(t_scan) else tk + 10
        evts.append((tk, cible, min(float(p["pas_scan"]), 0.85 * (suiv - tk)), p["ease_scan"]))
    evts.sort(key=lambda e: e[0])
    F0 = (F_pre - (s[J - 1] - s[0])) if J else F_pre

    def F(t):
        val = F0
        for (te, cible, du, ez) in evts:
            if t < te:
                break
            depart = val
            if t < te + du:
                return depart + (cible - depart) * C.ease((t - te) / du, ez)
            val = cible
        return val

    z_entree = F_pre - (s[J - 1] if J else 0.0)

    def z_bulle(i, t):
        return F(t) - s[i]

    # apparition : messages de l'accroche à leur instant, les suivants quand ils
    # atteignent la place d'entrée (le fil les fait monter depuis le bas)
    apparition = []
    for i in range(nb):
        if i < J:
            apparition.append(t_app[i])
            continue
        ta = None
        t = 0.0
        while t <= ctx.duree + 1:
            if z_bulle(i, t) >= z_entree - 0.01:
                ta = t
                break
            t += 1.0 / fps / 2
        apparition.append(ta)

    # instant de lecture : le centre passe la ligne du faisceau (z = 0)
    lecture = []
    for i in range(nb):
        tl = None
        if i < len(t_scan):
            t = t_scan[i]
            while t <= t_scan[i] + 2.0:
                if z_bulle(i, t) >= 0.0:
                    tl = t
                    break
                t += 1.0 / fps / 4
        lecture.append(tl)

    images = list(range(-1, n + 3))
    temps = [(fr - 1) / fps for fr in images]
    bascule = float(p["bascule"])
    for i, b in enumerate(bulles):
        ob = b["ob"]
        ta = apparition[i]
        locs, rots, scs = [], [], []
        for t in temps:
            z = z_bulle(i, t)
            v = (z_bulle(i, t + 0.02) - z_bulle(i, t - 0.02)) / 0.04
            locs.append((b["x"], 0.0, z))
            ang = max(-0.5, min(0.5, -v * 0.22 * bascule))
            rots.append((ang, 0.0, b["cote"] * ang * 0.15))
            if ta is None or t < ta:
                k = 0.0
            else:
                k = C.ease(min(1.0, (t - ta) / 0.24), "back_out")
            k = max(0.0001, k)
            scs.append((k, k, k))
        C.cles_par_image(ob, "location", locs, images[0])
        C.cles_par_image(ob, "rotation_euler", rots, images[0])
        C.cles_par_image(ob, "scale", scs, images[0])

    # ---- Faisceau ----
    L = 7.0 * W
    m_coeur, rgb_c, fac_c, force_c = mat_faisceau("FaisceauCoeur", c_fx, "ligne")
    coeur = C.cylindre("FaisceauCoeur", ts * 0.05, L, m_coeur, segments=16)
    coeur.rotation_euler = (0, math.radians(90), 0)
    coeur.location = (0, -ep * 1.6, 0)          # devant les bulles : la ligne passe sur elles
    C.visible_partout(coeur, ombre=False, reflets=False)
    m_nappe, rgb_n, fac_n, force_n = mat_faisceau("FaisceauNappe", c_fx, "nappe", demi=0.6)
    bmn = bmesh.new()
    bmesh.ops.create_grid(bmn, x_segments=1, y_segments=1, size=1.0)
    nappe = C.objet_mesh("FaisceauNappe", bmn, m_nappe)
    nappe.scale = (L / 2, 0.7, 1)
    C.visible_partout(nappe, ombre=False, reflets=False)
    m_bande, rgb_b, fac_b, force_b = mat_faisceau("FaisceauBande", c_fx, "bande", demi=0.3)
    bmb = bmesh.new()
    bmesh.ops.create_grid(bmb, x_segments=1, y_segments=1, size=1.0)
    bande = C.objet_mesh("FaisceauBande", bmb, m_bande)
    bande.rotation_euler = (math.radians(90), 0, 0)
    bande.location = (0, ts * 1.6, 0)
    bande.scale = (L / 2, 0.3, 1)
    C.visible_partout(bande, ombre=False, reflets=False)

    # bornes du portique : deux petites balises métal à anneau lumineux
    m_metal = C.mat_metal("Balise", C.couleur("#1A1C22"), rugosite=0.22, vernis=0.6)
    m_anneau, rgb_a, fac_a, force_a = mat_faisceau("BaliseAnneau", c_fx, "ligne")
    balises = []
    for sx in (-1, 1):
        x = sx * (W / 2 + ts * 2.4)
        corps = C.cylindre("Balise%d" % sx, ts * 0.42, ts * 2.6, m_metal, segments=32,
                           position=(x, 0, 0), biseau=ts * 0.08)
        anneau = C.cylindre("BaliseAnneau%d" % sx, ts * 0.47, ts * 0.22, m_anneau, segments=32,
                            position=(x, 0, 0))
        corps.rotation_euler = anneau.rotation_euler = (0, 0, 0)
        balises.extend([corps, anneau])

    f_fx = ctx.f(t_fx)
    if t_fx > 0.0:
        # les balises du portique arrivent juste avant l'allumage
        for ob in balises:
            C.anim(ob, "scale", [(1, (0.0001,) * 3, "constant"), (max(1, f_fx - 5), (0.0001,) * 3, "back_out"),
                                 (f_fx + 2, (1, 1, 1))])
    if t_fx <= 0.0:
        # faisceau déjà allumé au début du plan (plan qui en suit un autre)
        k_force = [(1, 9.0, "constant")]
        k_nappe = [(1, 1.1, "constant")]
        k_bande = [(1, 0.9, "constant")]
        k_anneau = [(1, 7.0, "constant")]
        nappe.scale = (L / 2, 0.7, 1)
        bande.scale = (L / 2, 0.3, 1)
    else:
        k_force = [(1, 0.0, "constant"), (max(1, f_fx - 1), 0.0, "expo_out"), (f_fx + 1, 26.0, "quad_out"),
                   (f_fx + 12, 9.0, "sine_inout")]
        k_nappe = [(1, 0.0, "constant"), (max(1, f_fx - 1), 0.0, "expo_out"), (f_fx + 1, 3.2, "quad_out"),
                   (f_fx + 12, 1.1, "sine_inout")]
        k_bande = [(1, 0.0, "constant"), (max(1, f_fx - 1), 0.0, "expo_out"), (f_fx + 1, 2.6, "quad_out"),
                   (f_fx + 12, 0.9, "sine_inout")]
        k_anneau = [(1, 0.4, "constant"), (max(1, f_fx - 1), 0.4, "expo_out"), (f_fx + 1, 30.0, "quad_out"),
                    (f_fx + 12, 7.0, "sine_inout")]
        # allumage : le cœur se déploie depuis le centre
        C.anim(coeur, "scale", [(1, (1, 1, 0.0005), "constant"), (max(1, f_fx - 1), (1, 1, 0.0005), "expo_out"),
                                (f_fx + 5, (1, 1, 1))])
        C.anim(nappe, "scale", [(1, (0.0005, 0.7, 1), "constant"),
                                (max(1, f_fx - 1), (0.0005, 0.7, 1), "expo_out"), (f_fx + 6, (L / 2, 0.7, 1))])
        C.anim(bande, "scale", [(1, (0.0005, 0.3, 1), "constant"),
                                (max(1, f_fx - 1), (0.0005, 0.3, 1), "expo_out"), (f_fx + 6, (L / 2, 0.3, 1))])

    # flashs de détection (et petite respiration pour les lectures neutres)
    detections = []
    for i, b in enumerate(bulles):
        tl = lecture[i]
        if tl is None or tl > ctx.duree + 0.5:
            continue
        fd = ctx.f(tl)
        detections.append((fd, b))
    detections.sort(key=lambda x: x[0])

    def ajouter_pics(cles, base, pic, apres=12):
        for fd, b in detections:
            hauteur = pic if b["det"] else pic * 0.45
            cles += [(fd - 1, base, "expo_out"), (fd, hauteur, "quad_out"), (fd + apres, base, "sine_inout")]
        cles.sort(key=lambda k: k[0])
        propres, dernier = [], -1e9
        for k in cles:
            if k[0] > dernier:
                propres.append(k)
                dernier = k[0]
        return propres

    if detections:
        k_force = ajouter_pics(k_force, 9.0, 30.0)
        k_nappe = ajouter_pics(k_nappe, 1.1, 3.0)
        k_bande = ajouter_pics(k_bande, 0.9, 2.4)
        k_anneau = ajouter_pics(k_anneau, 7.0, 24.0)
    C.anim(force_c, "default_value", k_force)
    C.anim(force_n, "default_value", k_nappe)
    C.anim(force_b, "default_value", k_bande)
    C.anim(force_a, "default_value", k_anneau)

    # couleur du faisceau : prend la couleur de la détection puis revient
    k_fac = [(1, 0.0, "constant")]
    for fd, b in detections:
        if not b["det"]:
            continue
        k_fac += [(fd - 1, 0.0, "expo_out"), (fd, 1.0, "constant"), (fd + 4, 1.0, "sine_inout"),
                  (fd + 16, 0.0, "constant")]
        for rgb in (rgb_c, rgb_n, rgb_b, rgb_a):
            C.anim(rgb.outputs[0], "default_value", [(fd - 1, b["c_det"], "constant")])
    if len(k_fac) > 1:
        k_fac.sort(key=lambda k: k[0])
        for fac in (fac_c, fac_n, fac_b, fac_a):
            C.anim(fac, "default_value", k_fac)

    # bulles : flash à la lecture, puis lueur qui reste
    for fd, b in detections:
        if b["det"]:
            C.anim(b["flash_b"], "default_value", [(1, 0.0, "constant"), (fd - 1, 0.0, "expo_out"),
                                                    (fd, 1.0, "sine_inout"), (fd + 14, 0.16)])
            C.anim(b["flash_l"], "default_value", [(1, 0.0, "constant"), (fd - 1, 0.0, "expo_out"),
                                                    (fd, 1.0, "sine_inout"), (fd + 16, 0.12)])
            z_l = 0.0
            if float(p["onde"]) > 0:
                C.onde(ctx, b["c_det"], fd, duree=11, rayon=(0.04, b["w"] * float(p["onde"])), force=3.0,
                       position=(b["x"], -ep * 2, z_l), rotation=(math.radians(90), 0, 0), nom="Onde%d" % fd,
                       finesse=0.05, interieur=0.0)
            C.etincelles(ctx, lambda fr, b=b: Vector((b["x"] + b["cote"] * b["w"] / 2, -ep, 0.0)),
                         fd, fd + 2, 14, b["c_det"], vitesse=0.55, vie=(8, 18), taille=(0.003, 0.008),
                         nom="Etinc%d" % fd, gravite=-0.2, force=24.0)
        else:
            C.anim(b["flash_l"], "default_value", [(1, 0.0, "constant"), (fd - 1, 0.0, "expo_out"),
                                                    (fd, 1.0, "sine_inout"), (fd + 10, 0.0)])

    # ---- Caméra ----
    lentille = float(p["lentille"])
    cles = p["camera"] or [
        {"t": 0.0, "az": -8, "el": 4, "d": 3.2, "cible": [0, 0, -0.6], "ease": "sine_inout"},
        {"t": ctx.duree, "az": 8, "el": 8, "d": 3.0, "cible": [0, 0, 0.0], "ease": "sine_inout"}]
    parcours = C.parcours_camera([(float(k["t"]), float(k["az"]), float(k["el"]), float(k["d"]),
                                   Vector(k["cible"]), k.get("ease", "sine_inout")) for k in cles],
                                 tremble=float(p["tremble"]))
    cam, vise = C.camera(ctx, (0, -3, 0), (0, 0, 0), lentille,
                         flou=float(p["flou"]) if float(p["flou"]) > 0 else None)
    C.cles_par_image(cam, "location", [tuple(parcours(t)[0]) for t in temps], images[0])
    C.cles_par_image(vise, "location", [tuple(parcours(t)[1]) for t in temps], images[0])

    # ---- Lumières, fond ----
    C.eclairage_studio(ctx, centre=(0, 0, 0), echelle=1.4, accent=c_fx, accent2=C.couleur("#D6497F"),
                       force=0.55)
    if ctx.decor:
        if p["fond"] == C.FOND_NOIR:
            C.ciel_profond(ctx, p.get("ciel"), centre=(0, 0, 0), graine=int(p["graine"]))
        else:
            C.etoiles(ctx, nombre=2400, distance=(10, 60), accent=c_fx, force=4.0, ouverture=1.6)
    C.compositeur(ctx, bloom=float(p["bloom"]), seuil=1.1, taille=0.62, vignette=0.18)

    # ---- Ancres à l'écran (pour HyperFrames) ----
    larg, haut = C.FORMATS[ctx.format]
    sortie = {"fps": fps, "largeur": larg, "hauteur": haut, "images": n, "messages": []}
    boites = [[] for _ in bulles]
    faisceau_y = []
    for fr in range(1, n + 1):
        sc.frame_set(fr)
        t = (fr - 1) / fps
        p0 = world_to_camera_view(sc, cam, Vector((-W / 2, 0, 0)))
        p1 = world_to_camera_view(sc, cam, Vector((W / 2, 0, 0)))
        faisceau_y.append([round(p0.x * larg, 1), round((1 - p0.y) * haut, 1),
                           round(p1.x * larg, 1), round((1 - p1.y) * haut, 1)])
        for i, b in enumerate(bulles):
            ob = b["ob"]
            if ob.scale.x < 0.02:
                boites[i].append(None)
                continue
            mw = ob.matrix_world
            xs, ys = [], []
            for cx in (-b["w"] / 2, b["w"] / 2):
                for cz in (-b["h"] / 2, b["h"] / 2):
                    q = world_to_camera_view(sc, cam, mw @ Vector((cx, -ep / 2, cz)))
                    xs.append(q.x * larg)
                    ys.append((1 - q.y) * haut)
            boites[i].append([round(min(xs), 1), round(min(ys), 1), round(max(xs), 1), round(max(ys), 1)])
    for i, b in enumerate(bulles):
        sortie["messages"].append({
            "texte": b["texte"], "cote": "envoye" if b["cote"] > 0 else "recu", "detection": b["det"],
            "apparition": None if apparition[i] is None else round(apparition[i], 3),
            "lecture": None if lecture[i] is None else round(lecture[i], 3),
            "image_lecture": None if lecture[i] is None else ctx.f(lecture[i]),
            "boites": boites[i]})
    sortie["faisceau"] = faisceau_y
    C.ecrire_annexe(ctx, "ancres.json", sortie)
    sc.frame_set(1)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
