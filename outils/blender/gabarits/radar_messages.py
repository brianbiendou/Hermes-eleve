"""Gabarit radar_messages : le radar à messages.

L'emblème de l'appli (logo en relief) tient le centre ; les bulles de messages
génériques arrivent une par une (instants `temps_arrivee`) et se posent en anneau
autour de lui. Un balayage de radar (secteur lumineux au sol, cercles de portée)
tourne ; quand il passe sur une bulle à son instant de détection (`temps_detection`),
la bulle prend la couleur de la détection, une onde part au sol et des étincelles
jaillissent. La caméra tourne avec le balayage : chaque détection arrive au même
endroit de l'image (devant, `decalage_detection` degrés à droite).

Écrit aussi <nom>_ancres.json (boîtes des bulles à l'écran, image par image) pour
caler des étiquettes dans HyperFrames.

Exemple :
{"messages": [{"texte": "Fais comme tu veux.", "cote": "recu", "detection": "#8C1D3F"}, ...],
 "temps_arrivee": [0.13, 0.7, ...], "temps_detection": [9.87, 11.0, ...],
 "balayage_debut": 4.7, "logo": "logo.png", "duree": 18.5}
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
import scanner_messages as S  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from bpy_extras.object_utils import world_to_camera_view  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

DEFAUTS = {
    "messages": [
        {"texte": "Fais comme tu veux.", "cote": "recu", "detection": "#8C1D3F"},
        {"texte": "Encore ce sujet ?", "cote": "envoye", "detection": "#D0342C"},
        {"texte": "Je suis bien avec toi.", "cote": "recu", "detection": "#D6497F"},
        {"texte": "Ok.", "cote": "envoye", "detection": "#2E8B84"},
    ],
    "temps_arrivee": [0.1, 0.6, 1.1, 1.6],
    "temps_detection": [3.0, 4.0, 5.0, 6.0],
    "balayage_debut": 2.0,
    "impacts": [],                      # instants d'une grande onde au sol (drop)
    "duree": 7.0,
    "logo": "",
    "rayon": 1.2,
    "taille_texte": 0.064,
    "largeur_max_bulle": 0.68,
    "couleur_balayage": "#3EA5A0",
    "couleur_brut_recu": "#E6E3DF",
    "couleur_brut_envoye": "#CFCAC4",
    "teinte_detection": 0.80,
    "couleur_texte": "#241019",
    "police": "Inter_600SemiBold.ttf",
    "decalage_detection": 14.0,         # degrés : la bulle détectée est un peu à droite de l'axe
    "vitesse_avant": 9.0,               # degrés/s de la caméra avant le balayage
    "camera": [],                       # [{t, el, d, z, ease}] élévation, distance, hauteur visée
    "lentille": 40.0,
    "tremble": 0.6,
    "obturateur": 0.2,
    "fond": "noir_profond",
    "ciel": {},
    "bloom": 0.6,
    "vue": "Khronos PBR Neutral",
    "echantillons": 32,
    "graine": 9,
}


def mat_bulle_radar(nom, brut, lue, detection):
    """Comme scanner_messages.mat_bulle, mais la lecture vient d'une prise « Lu »
    animée (le radar n'a pas de ligne de balayage horizontale)."""
    m, nd = C._materiau(nom)
    lu = nd.valeur(0.0)
    lu.label = "Lu"
    mix = nd.n("ShaderNodeMix", data_type="RGBA")
    nd.lien(lu.outputs[0], mix.inputs["Factor"])
    nd._entree(mix.inputs[6], brut)
    nd._entree(mix.inputs[7], lue)
    b = C.principled(nd, base=mix.outputs[2], rugosite=0.38, vernis=0.5, vernis_rugosite=0.05)
    flash = nd.valeur(0.0)
    flash.label = "Flash"
    e_base = nd.couleur_x(mix.outputs[2], 0.22)
    e_det = nd.couleur_x(C.eclaircir(detection, 0.25), nd.math("MULTIPLY", flash.outputs[0], 1.1))
    nd.lien(nd.vmath("ADD", e_base, e_det), b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 1.0
    nd.sortie_materiau(b.outputs[0])
    return m, lu.outputs[0], flash.outputs[0]


def mat_lisere_radar(nom, coul):
    m, nd = C._materiau(nom)
    f = nd.valeur(0.0)
    f.label = "Force"
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], C.eclaircir(coul, 0.12))
    nd.lien(f.outputs[0], e.inputs["Strength"])
    tr = nd.n("ShaderNodeBsdfTransparent")
    sh = nd.mix_shader(nd.math("MULTIPLY", f.outputs[0], 2.0, borne=True), tr.outputs[0], e.outputs[0])
    nd.sortie_materiau(sh)
    m.surface_render_method = "BLENDED"
    return m, f.outputs[0]


def secteur(nom, r0, r1, largeur_deg, coul, n=48):
    """Secteur de radar dans le plan XY : bord d'attaque à l'angle 0, traîne vers
    les angles négatifs. Émission forte au bord d'attaque, qui s'estompe."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    a0 = -math.radians(largeur_deg)
    vs = []
    for i in range(n + 1):
        u = i / n
        a = a0 + (0 - a0) * u
        vs.append((bm.verts.new((r0 * math.cos(a), r0 * math.sin(a), 0)),
                   bm.verts.new((r1 * math.cos(a), r1 * math.sin(a), 0)), u))
    for (a_in, a_out, ua), (b_in, b_out, ub) in zip(vs, vs[1:]):
        f = bm.faces.new((a_in, b_in, b_out, a_out))
        for lp, (x, y) in zip(f.loops, ((ua, 0), (ub, 0), (ub, 1), (ua, 1))):
            lp[uv].uv = (x, y)
    m, nd = C._materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(tc.outputs["UV"], sep.inputs[0])
    trainee = nd.math("POWER", sep.outputs[0], 3.0)
    bord = nd.math("POWER", nd.plage(sep.outputs[0], 0.93, 1.0), 2.0)
    radial = nd.math("MULTIPLY", nd.plage(sep.outputs[1], 0.0, 0.12), nd.plage(sep.outputs[1], 0.75, 1.0, 1.0, 0.0))
    force = nd.valeur(0.0)
    force.label = "Force"
    a = nd.math("MULTIPLY", nd.math("ADD", nd.math("MULTIPLY", trainee, 0.55), nd.math("MULTIPLY", bord, 2.5)), radial)
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], coul)
    nd.lien(nd.math("MULTIPLY", a, force.outputs[0]), e.inputs["Strength"])
    tr = nd.n("ShaderNodeBsdfTransparent")
    add = nd.n("ShaderNodeAddShader")
    nd.lien(e.outputs[0], add.inputs[0])
    nd.lien(tr.outputs[0], add.inputs[1])
    nd.sortie_materiau(add.outputs[0])
    m.surface_render_method = "BLENDED"
    ob = C.objet_mesh(nom, bm, m)
    C.visible_partout(ob, ombre=False, reflets=False)
    return ob, force.outputs[0]


def cercle(nom, r, ep, coul, force):
    pts = [Vector((r * math.cos(a), r * math.sin(a), 0)) for a in
           (2 * math.pi * i / 128 for i in range(129))]
    m, nd = C._materiau(nom)
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], coul)
    fv = nd.valeur(force)
    fv.label = "Force"
    nd.lien(fv.outputs[0], e.inputs["Strength"])
    nd.sortie_materiau(e.outputs[0])
    ob = C._courbe_poly(nom, pts, ep, m)
    C.visible_partout(ob, ombre=False, reflets=False)
    return ob, fv.outputs[0]


def construire(ctx):
    p = ctx.p
    sc = ctx.scene
    fps = ctx.fps
    n = ctx.n
    ts = float(p["taille_texte"])
    R = float(p["rayon"])
    c_bal = C.couleur(p["couleur_balayage"])
    ctx.accent = c_bal
    try:
        sc.render.motion_blur_position = "START"
    except Exception:
        pass
    sc.render.motion_blur_shutter = float(p["obturateur"])
    sc.eevee.ray_tracing_method = "PROBE"
    C.monde(ctx, fond=p["fond"], accent=c_bal, accent2=C.couleur("#D6497F"), nebuleuse=0.0,
            eclairage=0.7, reflets=0.8)
    fonte = C.police(p["police"], "SemiBold")
    msgs = p["messages"]
    nb = len(msgs)
    t_arr = [float(x) for x in p["temps_arrivee"]]
    t_det = [float(x) for x in p["temps_detection"]]
    t_s = float(p["balayage_debut"])

    # ---- Angle du balayage : passe sur la bulle k à l'instant t_det[k] ----
    pas_ang = 360.0 / max(1, nb)
    theta0 = -90.0 + float(p["decalage_detection"])
    thetas = [theta0 + k * pas_ang for k in range(nb)]
    pts_phi = sorted(zip(t_det, thetas))

    def phi(t):
        if len(pts_phi) == 1:
            return pts_phi[0][1]
        if t <= pts_phi[0][0]:
            (ta, aa), (tb, ab) = pts_phi[0], pts_phi[1]
        elif t >= pts_phi[-1][0]:
            (ta, aa), (tb, ab) = pts_phi[-2], pts_phi[-1]
        else:
            for (ta, aa), (tb, ab) in zip(pts_phi, pts_phi[1:]):
                if ta <= t <= tb:
                    break
        return aa + (ab - aa) * (t - ta) / (tb - ta)

    # ---- Caméra : tourne avec le balayage ----
    dec = 90.0 - float(p["decalage_detection"])
    v_av = float(p["vitesse_avant"])

    def azimut(t):
        apres = phi(t) + dec
        avant = phi(t_s) + dec - v_av * (t_s - t)
        k = C.ease((t - (t_s - 0.7)) / 1.4, "sine_inout")
        return avant + (apres - avant) * k

    cles = p["camera"] or [{"t": 0, "el": 14, "d": 4.0, "z": 0.05, "ease": "sine_inout"},
                           {"t": ctx.duree, "el": 30, "d": 4.4, "z": 0.0, "ease": "sine_inout"}]
    cles = sorted(cles, key=lambda k: k["t"])

    def etat(t):
        if t <= cles[0]["t"]:
            k = cles[0]
            return k["el"], k["d"], k["z"]
        for a, b in zip(cles, cles[1:]):
            if t <= b["t"]:
                s = C.ease((t - a["t"]) / max(1e-6, b["t"] - a["t"]), a.get("ease", "sine_inout"))
                return (a["el"] + (b["el"] - a["el"]) * s, a["d"] + (b["d"] - a["d"]) * s,
                        a["z"] + (b["z"] - a["z"]) * s)
        k = cles[-1]
        return k["el"], k["d"], k["z"]

    tremble = float(p["tremble"])

    def cam_pos(t):
        el, d, z = etat(t)
        az, elr = math.radians(azimut(t)), math.radians(el)
        cible = Vector((0, 0, z))
        bouge = Vector((0.006 * math.sin(2.3 * t + 1.0) + 0.003 * math.sin(5.1 * t), 0.0,
                        0.005 * math.sin(1.9 * t + 2.0) + 0.003 * math.sin(4.3 * t + 0.4))) * tremble
        return cible + Vector((d * math.sin(az) * math.cos(elr), -d * math.cos(az) * math.cos(elr),
                               d * math.sin(elr))) + bouge, cible

    images = list(range(-1, n + 3))
    temps = [(fr - 1) / fps for fr in images]
    cam, vise = C.camera(ctx, (0, -4, 1), (0, 0, 0), float(p["lentille"]))
    C.cles_par_image(cam, "location", [tuple(cam_pos(t)[0]) for t in temps], images[0])
    C.cles_par_image(vise, "location", [tuple(cam_pos(t)[1]) for t in temps], images[0])

    # ---- Emblème central : le logo en relief ----
    taille_logo = 0.62
    m_corps = C.mat_metal("Embleme", C.couleur("#1B1B26"), rugosite=0.25, vernis=0.8)
    pivot = C.vide("Embleme", (0, 0, 0.02))
    corps = C.plaque_arrondie("EmblemeCorps", taille_logo, taille_logo, taille_logo * 0.22, 0.07,
                              biseau=0.012, materiau=m_corps)
    corps.parent = pivot
    corps.rotation_euler = (math.radians(90), 0, 0)
    logo = ctx.chemin(p["logo"]) if p["logo"] else ""
    if logo and os.path.isfile(logo):
        m_logo, f_logo, _ = C.mat_image("Logo", logo, force=1.0, cadrage="centre", base_noire=True, rugosite=0.25)
        for nd_ in m_logo.node_tree.nodes:          # vraies couleurs du logo : pas de vernis teinté par les lumières
            if nd_.type == "BSDF_PRINCIPLED":
                nd_.inputs["Coat Weight"].default_value = 0.0
                nd_.inputs["Specular IOR Level"].default_value = 0.08
        face = C.surface_arrondie("EmblemeFace", taille_logo * 0.96, taille_logo * 0.96, taille_logo * 0.2,
                                  materiau=m_logo, parent=pivot)
        face.rotation_euler = (math.radians(90), 0, 0)
        face.location = (0, -0.0365, 0)
    # l'emblème fait face à la caméra (lacet seulement) et respire sur les détections
    lacets = []
    for t in temps:
        cp, _ = cam_pos(t)
        lacets.append((0.0, 0.0, math.atan2(cp.x, -cp.y) + 0.12 * math.sin(t * 1.3)))
    C.cles_par_image(pivot, "rotation_euler", lacets, images[0])
    echelles = []
    for t in temps:
        k = 1.0
        for td in t_det:
            if td <= t < td + 0.35:
                k = max(k, 1.0 + 0.09 * (1 - (t - td) / 0.35) ** 2)
        a0 = t_arr[0] if t_arr else 0.0
        if t < a0:
            k = 0.0001
        elif t < a0 + 0.4:
            k *= C.ease((t - a0) / 0.4, "back_out")
        echelles.append((max(k, 0.0001),) * 3)
    C.cles_par_image(pivot, "scale", echelles, images[0])

    # ---- Bulles ----
    lh = ts * 1.30
    pv, ph = ts * 0.62, ts * 0.80
    r_coin = ts * 0.62
    ep = ts * 0.30
    larg_max = float(p["largeur_max_bulle"]) - 2 * ph
    m_txt = C.mat_emission("TexteBulle", C.couleur(p["couleur_texte"]), 0.0)
    bulles = []
    for i, msg in enumerate(msgs):
        cote = 1 if msg.get("cote", "recu") == "envoye" else -1
        lignes = S.couper_texte(msg["texte"], fonte, ts, larg_max)
        tm, mn, mx = C.texte_en_maillage("\n".join(lignes), fonte, taille=ts, align="LEFT",
                                         interligne=lh / ts / 1.17, nom="T%d" % i)
        lt, ht = mx.x - mn.x, mx.z - mn.z
        w = max(ts * 2.4, lt + 2 * ph)
        h = max(ts * 1.0 + 2 * pv, ht + 2 * pv)
        det = msg.get("detection") or ""
        c_det = C.couleur(det) if det else c_bal
        brut = C.couleur(p["couleur_brut_envoye"] if cote > 0 else p["couleur_brut_recu"])
        lue = C.melange(c_det, (1, 1, 1, 1), float(p["teinte_detection"])) if det else C.couleur("#FFFFFF")
        m_b, lu_b, flash_b = mat_bulle_radar("Bulle%d" % i, brut, lue, c_det)
        pts = S.contour_bulle(w, h, r_coin, cote)
        me = C.contour_en_maillage(pts, ep, biseau=ep * 0.45, nom="Bulle%d" % i)
        bm = bmesh.new()
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        C.ajouter_maillage(bm, tm, Matrix.Translation((-w / 2 + ph - mn.x, -ep / 2 - 0.0008, -(mn.z + mx.z) / 2)), 1)
        bpy.data.meshes.remove(tm)
        me = bpy.data.meshes.new("Bulle%d" % i)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(m_b)
        me.materials.append(m_txt)
        ob = bpy.data.objects.new("Bulle%d" % i, me)
        C.lier(ob)
        ob.rotation_mode = "QUATERNION"
        m_l, f_l = mat_lisere_radar("Lisere%d" % i, c_det)
        cpts = [Vector((x, -ep / 2 - 0.0016, z)) for x, z in pts] + [Vector((pts[0][0], -ep / 2 - 0.0016, pts[0][1]))]
        lis = C._courbe_poly("Lisere%d" % i, cpts, ts * 0.045, m_l)
        lis.parent = ob
        ang = math.radians(thetas[i])
        pos = Vector((R * math.cos(ang), R * math.sin(ang), 0.0))
        bulles.append({"ob": ob, "w": w, "h": h, "pos": pos, "cote": cote, "det": det, "c_det": c_det,
                       "lu": lu_b, "flash": flash_b, "lis": f_l, "texte": msg["texte"], "theta": thetas[i]})

    rng = ctx.rng
    for i, b in enumerate(bulles):
        ta = t_arr[i] if i < len(t_arr) else 0.0
        # départ : loin, vers l'extérieur et en hauteur, un peu vers la caméra
        dirn = b["pos"].normalized() if b["pos"].length > 1e-6 else Vector((1, 0, 0))
        depart = b["pos"] + dirn * rng.uniform(2.5, 3.5) + Vector((0, 0, rng.uniform(1.0, 2.0)))
        locs, rots, scs = [], [], []
        for t in temps:
            cp, _ = cam_pos(t)
            if t < ta:
                pos, k = depart, 0.0001
            else:
                s = C.ease(min(1.0, (t - ta) / 0.5), "expo_out")
                pos = depart.lerp(b["pos"], s)
                k = max(0.0001, C.ease(min(1.0, (t - ta) / 0.3), "back_out"))
            flott = Vector((0, 0, 0.018 * math.sin(1.7 * t + i * 0.9)))
            locs.append(tuple(pos + flott))
            rots.append(tuple(C.orientation_face(pos, cp)))
            scs.append((k, k, k))
        C.cles_par_image(b["ob"], "location", locs, images[0])
        rots = C.quaternions_continus(rots)
        C.cles_par_image(b["ob"], "rotation_quaternion", [tuple(q) for q in rots], images[0])
        C.cles_par_image(b["ob"], "scale", scs, images[0])

    # ---- Radar au sol ----
    z_sol = -0.13
    rac = C.vide("Radar", (0, 0, z_sol))
    sect, f_sect = secteur("Balayage", 0.36, R + 0.62, 62.0, c_bal)
    sect.parent = rac
    m_bord = C.mat_emission("BordAttaque", C.eclaircir(c_bal, 0.3), 1.0)
    bord_f = None
    cercles = []
    for k, (r, f) in enumerate(((0.45, 0.8), (R, 1.4), (R + 0.62, 0.9))):
        ob, fv = cercle("Cercle%d" % k, r, 0.0035, c_bal, 0.0)
        ob.parent = rac
        cercles.append((fv, f))
    f_s = ctx.f(t_s)
    rots = [(0.0, 0.0, math.radians(phi(t))) for t in temps]
    C.cles_par_image(sect, "rotation_euler", rots, images[0])
    C.anim(sect, "scale", [(1, (0.0001,) * 3, "constant"), (max(1, f_s - 1), (0.0001,) * 3, "expo_out"),
                           (f_s + 8, (1, 1, 1))])
    C.anim(f_sect, "default_value", [(1, 0.0, "constant"), (max(1, f_s - 1), 0.0, "expo_out"),
                                     (f_s + 2, 6.0, "sine_inout"), (f_s + 14, 2.4)])
    for fv, f in cercles:
        C.anim(fv, "default_value", [(1, 0.0, "constant"), (max(1, f_s - 1), 0.0, "expo_out"),
                                     (f_s + 6, f * 2.5, "sine_inout"), (f_s + 20, f)])
    del m_bord, bord_f

    # ---- Détections ----
    lectures = []
    for i, b in enumerate(bulles):
        td = t_det[i] if i < len(t_det) else None
        lectures.append(td)
        # passages neutres du balayage avant la détection : simple reflet
        cles_l = [(1, 0.0, "constant")]
        t = max(t_s, 0.0)
        tl = []
        while t < (td if td is not None else ctx.duree) - 0.2:
            d0 = (phi(t) - b["theta"]) % 360.0
            d1 = (phi(t + 1.0 / fps) - b["theta"]) % 360.0
            if d1 < d0 and t > t_s + 0.1:
                tl.append(t)
            t += 1.0 / fps
        for tg in tl:
            fg = ctx.f(tg)
            cles_l += [(fg - 1, 0.0, "expo_out"), (fg, 1.6, "sine_inout"), (fg + 9, 0.0, "constant")]
        if td is None or td > ctx.duree + 0.3:
            C.anim(b["lis"], "default_value", cles_l)
            continue
        fd = ctx.f(td)
        cles_l += [(fd - 1, 0.0, "expo_out"), (fd, 6.0, "sine_inout"), (fd + 16, 2.4, "constant")]
        C.anim(b["lis"], "default_value", cles_l)
        C.anim(b["lu"], "default_value", [(1, 0.0, "constant"), (fd - 1, 0.0, "expo_out"), (fd + 3, 1.0)])
        C.anim(b["flash"], "default_value", [(1, 0.0, "constant"), (fd - 1, 0.0, "expo_out"),
                                             (fd, 1.0, "sine_inout"), (fd + 14, 0.14)])
        C.onde(ctx, b["c_det"], fd, duree=14, rayon=(0.05, 0.75), force=3.0,
               position=(b["pos"].x, b["pos"].y, z_sol + 0.004), nom="Onde%d" % i, finesse=0.05, interieur=0.0)
        C.etincelles(ctx, lambda fr, b=b: b["pos"] + Vector((0, 0, 0.0)), fd, fd + 2, 16, b["c_det"],
                     vitesse=0.7, vie=(8, 20), taille=(0.004, 0.010), nom="Etinc%d" % i, gravite=-0.25, force=24.0)
        b["fd"] = fd
    # le balayage prend la couleur de la détection : petit coup de force
    k_s = [(1, 0.0, "constant"), (max(1, f_s - 1), 0.0, "expo_out"), (f_s + 2, 6.0, "sine_inout"), (f_s + 14, 2.4)]
    for td in sorted(x for x in t_det if x is not None):
        fd = ctx.f(td)
        k_s += [(fd - 1, 2.4, "expo_out"), (fd, 6.0, "sine_inout"), (fd + 10, 2.4, "constant")]
    for ti in p.get("impacts") or []:
        fi = ctx.f(float(ti))
        C.onde(ctx, c_bal, fi, duree=22, rayon=(0.3, R + 1.6), force=4.0, position=(0, 0, z_sol + 0.003),
               nom="Impact%d" % fi, finesse=0.03, interieur=0.05)
        k_s += [(fi - 1, 2.4, "expo_out"), (fi, 9.0, "sine_inout"), (fi + 14, 2.4, "constant")]
    k_s.sort(key=lambda k: k[0])
    propres, dernier = [], -1e9
    for k in k_s:
        if k[0] > dernier:
            propres.append(k)
            dernier = k[0]
    C.anim(f_sect, "default_value", propres)

    # ---- Lumières, fond ----
    C.eclairage_studio(ctx, centre=(0, 0, 0), echelle=1.6, accent=c_bal, accent2=C.melange(c_bal, (0, 0, 0, 1), 0.3),
                       force=0.42)
    if ctx.decor:
        if p["fond"] == C.FOND_NOIR:
            C.ciel_profond(ctx, p.get("ciel"), centre=(0, 0, 0), graine=int(p["graine"]))
        else:
            C.etoiles(ctx, nombre=2400, distance=(10, 60), accent=c_bal, force=4.0, ouverture=1.6)
    C.compositeur(ctx, bloom=float(p["bloom"]), seuil=1.1, taille=0.62, vignette=0.18)

    # ---- Ancres à l'écran ----
    larg, haut = C.FORMATS[ctx.format]
    sortie = {"fps": fps, "largeur": larg, "hauteur": haut, "images": n, "messages": []}
    boites = [[] for _ in bulles]
    centre_ecran = []
    for fr in range(1, n + 1):
        sc.frame_set(fr)
        q = world_to_camera_view(sc, cam, Vector((0, 0, 0.02)))
        centre_ecran.append([round(q.x * larg, 1), round((1 - q.y) * haut, 1)])
        for i, b in enumerate(bulles):
            ob = b["ob"]
            if ob.scale.x < 0.05:
                boites[i].append(None)
                continue
            mw = ob.matrix_world
            xs, ys, devant = [], [], True
            for cx in (-b["w"] / 2, b["w"] / 2):
                for cz in (-b["h"] / 2, b["h"] / 2):
                    q = world_to_camera_view(sc, cam, mw @ Vector((cx, -ep / 2, cz)))
                    xs.append(q.x * larg)
                    ys.append((1 - q.y) * haut)
                    devant = devant and q.z > 0
            boites[i].append([round(min(xs), 1), round(min(ys), 1), round(max(xs), 1), round(max(ys), 1)]
                             if devant else None)
    for i, b in enumerate(bulles):
        sortie["messages"].append({
            "texte": b["texte"], "cote": "envoye" if b["cote"] > 0 else "recu", "detection": b["det"],
            "apparition": t_arr[i] if i < len(t_arr) else None,
            "lecture": None if lectures[i] is None else round(lectures[i], 3),
            "image_lecture": None if lectures[i] is None else ctx.f(lectures[i]),
            "boites": boites[i]})
    sortie["centre"] = centre_ecran
    C.ecrire_annexe(ctx, "ancres.json", sortie)
    sc.frame_set(1)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
