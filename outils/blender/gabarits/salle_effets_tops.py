"""Gabarit salle_effets_tops : la salle blanche de salle_personnages + deux effets pour les pubs d’appli en format « top ».

Tout ce que sait faire salle_personnages (personnages low poly, messages, caméra, téléphone, gel) reste
disponible avec les mêmes paramètres ; ce gabarit ajoute :

- `bombes` : une phrase devient une bombe. La bulle (texte Inter, liseré encre) part du téléphone d'un
  personnage, vient flotter devant la caméra avec une mèche allumée sur le dessus (étincelles), tremble et
  rougit de plus en plus fort sur les temps, puis explose : flash, lumière orange, onde au sol, nuages
  cartoon, étincelles, éclats de la bulle et LETTRES de la phrase qui volent, retombent, rebondissent et
  restent au sol (le sol se couvre des phrases cassées au fil des bombes).
  `[{texte, depart: [x,y,z], position: [x,y,z], lancer, pose, explose, couleur?, taille_texte?, largeur_max?}]`
- `courbe` : une courbe d'évolution 3D (tube lumineux teal -> rose -> rouge) qui se dessine dans la salle,
  avec une aire pleine dessous, des graduations, une tête brillante, des cartes (bulles) posées aux chutes,
  et une CASSURE : à l'instant voulu, la fin de la courbe se brise en morceaux qui tombent et rebondissent,
  les cartes tombent aussi. La caméra peut suivre la tête de la courbe (`camera` de la courbe).
  `{points: [[x,z]...], y, rayon, trace: [[t, frac, ease]...], cassure: {t, frac?}, cartes: [{texte, t, frac,
    decalage: [dx,dy,dz], couleur, chute?}], graduations: [..], lignes: [z...], camera: [{t, az, el, d, decal, lentille}]}`

Tous les temps sont en secondes de vidéo. Écrit aussi <nom>_effets.json : position à l'écran du centre de
chaque bombe et de la tête de la courbe, boîte de chaque carte, image par image (pixels du cadre final).
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
import salle_personnages as SP  # noqa: E402
import scanner_messages as S  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Quaternion, Vector  # noqa: E402

DEFAUTS = dict(SP.DEFAUTS)
DEFAUTS.update({
    "bombes": [],
    "courbe": None,
    "gravite": 7.5,
    "couleur_feu": "#FF9A3C",
    "rouge_bombe": "#E0453A",
})

Z_SOL = 0.006


# --------------------------------------------------------------------------
# Matières
# --------------------------------------------------------------------------

def mat_fondu_emission(nom, coul, force):
    """Émission qui s'efface vers le transparent (prise « Fondu » à animer)."""
    m, nd = C._materiau(nom)
    fv = nd.valeur(1.0)
    fv.label = "Fondu"
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], coul)
    nd.lien(nd.math("MULTIPLY", fv.outputs[0], force), e.inputs["Strength"])
    tr = nd.n("ShaderNodeBsdfTransparent")
    nd.sortie_materiau(nd.mix_shader(fv.outputs[0], tr.outputs[0], e.outputs[0]))
    m.surface_render_method = "BLENDED"
    return m, fv.outputs[0]


def mat_bulle_bombe(nom, pastel, rouge):
    """Fond de bulle qui vire au rouge (prise « Rouge » de 0 à 1) et rougeoie."""
    m, nd = C._materiau(nom)
    rv = nd.valeur(0.0)
    rv.label = "Rouge"
    mix = nd.n("ShaderNodeMix", data_type="RGBA")
    nd.lien(rv.outputs[0], mix.inputs["Factor"])
    nd._entree(mix.inputs[6], pastel)
    nd._entree(mix.inputs[7], rouge)
    b = C.principled(nd, base=mix.outputs[2], rugosite=0.36, vernis=0.35, vernis_rugosite=0.06, speculaire=0.45)
    nd.lien(mix.outputs[2], b.inputs["Emission Color"])
    nd.lien(nd.math("ADD", 0.12, nd.math("MULTIPLY", rv.outputs[0], 0.9)), b.inputs["Emission Strength"])
    nd.sortie_materiau(b.outputs[0])
    return m, rv.outputs[0]


def mat_fumee(nom):
    m, nd = C._materiau(nom)
    b = C.principled(nd, base=C.couleur("#F7F4FC"), rugosite=0.92, speculaire=0.15)
    nd._entree(b.inputs["Emission Color"], C.couleur("#FFFFFF"))
    b.inputs["Emission Strength"].default_value = 0.35
    nd.sortie_materiau(b.outputs[0])
    return m


# --------------------------------------------------------------------------
# Petite physique : chute, rebond, repos à plat
# --------------------------------------------------------------------------

def physique(p0, v0, q0, omega, t0, temps, g, demi_ep, rebond=0.32, frottement=0.55, graine=0, base=None):
    """Positions et orientations image par image d'un objet lancé à t0 (avant : pose de départ).
    Une fois posé, l'objet se couche à plat (face +Z locale vers le haut, lacet aléatoire)."""
    rng = random.Random(graine)
    lacet = rng.uniform(-math.pi, math.pi)
    dt = 1.0 / 240.0
    p, v = Vector(p0), Vector(v0)
    q = Quaternion(q0)
    w = Vector(omega)
    zf = Z_SOL + demi_ep
    t = t0
    repos = None
    q_repos = None
    t_repos = None
    sortie_p, sortie_q = [], []
    for tv in temps:
        if tv <= t0:
            sortie_p.append(Vector(p0))
            sortie_q.append(Quaternion(q0))
            continue
        while t < tv:
            t += dt
            if repos is None:
                v.z -= g * dt
                p += v * dt
                if w.length > 1e-6:
                    q = Quaternion(w.normalized(), w.length * dt) @ q
                if p.z < zf and v.z < 0:
                    p.z = zf
                    if abs(v.z) < 0.9:
                        repos = Vector(p)
                        q_repos = Quaternion(q)
                        t_repos = t
                        v = Vector((v.x, v.y, 0.0)) * frottement
                    else:
                        v = Vector((v.x * frottement, v.y * frottement, -v.z * rebond))
                        w *= 0.45
            else:
                # glisse en freinant
                v *= max(0.0, 1.0 - 6.0 * dt)
                p += Vector((v.x, v.y, 0.0)) * dt
                p.z = zf
        if repos is not None:
            k = C.ease(min(1.0, (tv - t_repos) / 0.22), "quad_out")
            q_plat = Quaternion((0, 0, 1), lacet) @ (base or Quaternion())
            if q_plat.dot(q_repos) < 0:
                q_plat.negate()
            sortie_q.append(q_repos.slerp(q_plat, k))
        else:
            sortie_q.append(Quaternion(q))
        sortie_p.append(Vector(p))
    return sortie_p, C.quaternions_continus(sortie_q)


def poly_eclat(rng, r):
    n = rng.choice((3, 4, 4, 5))
    angs = sorted(rng.uniform(0, 2 * math.pi) for _ in range(n))
    return [(r * rng.uniform(0.55, 1.0) * math.cos(a), r * rng.uniform(0.55, 1.0) * math.sin(a)) for a in angs]


def maillage_eclat(nom, pts, ep, mats):
    """Éclat plat (dans XY, face +Z) extrudé : dessus pastel, tranche encre."""
    bm = bmesh.new()
    bas = [bm.verts.new((x, y, -ep / 2)) for x, y in pts]
    haut = [bm.verts.new((x, y, ep / 2)) for x, y in pts]
    f = bm.faces.new(haut)
    f.material_index = 0
    f2 = bm.faces.new(list(reversed(bas)))
    f2.material_index = 0
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        fs = bm.faces.new((bas[i], bas[j], haut[j], haut[i]))
        fs.material_index = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(nom)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    return me


def icosphere_me(nom, subdiv=1):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    me = bpy.data.meshes.new(nom)
    bm.to_mesh(me)
    bm.free()
    return me


def poser(ob, f_debut, locs, rots=None, scs=None):
    ob.rotation_mode = "QUATERNION"
    C.cles_par_image(ob, "location", locs, f_debut)
    if rots is not None:
        C.cles_par_image(ob, "rotation_quaternion", rots, f_debut)
    if scs is not None:
        C.cles_par_image(ob, "scale", [(s, s, s) if not hasattr(s, "__len__") else s for s in scs], f_debut)


# --------------------------------------------------------------------------
# Les bombes
# --------------------------------------------------------------------------

def construire_bombes(ctx, atelier, temps, f_debut, cam_f, battement, proj, coll):
    p = ctx.p
    g = float(p["gravite"])
    feu = C.couleur(p["couleur_feu"])
    rouge = C.couleur(p["rouge_bombe"])
    encre = C.couleur(p["encre"])
    m_encre = SP.mat_mat("EncreBombe", encre, rugosite=0.4)
    fonte_l = C.police("Inter_800ExtraBold.ttf", "ExtraBold")
    m_fumee = mat_fumee("Fumee")
    me_sphere = icosphere_me("SphereFumee", 2)
    me_sphere.shade_smooth()
    me_flash = icosphere_me("SphereFlash", 2)
    infos = []
    for i, bo in enumerate(p.get("bombes") or []):
        rng = random.Random(1000 + 37 * i)
        txt = bo["texte"]
        pastel = bo.get("couleur", "#FBE3EC")
        ts = float(bo.get("taille_texte", 0.15))
        lmax = float(bo.get("largeur_max", 1.45))
        tl, tp, te = float(bo["lancer"]), float(bo["pose"]), float(bo["explose"])
        P0 = Vector(bo.get("depart", [0, 0, 0.9]))
        P1 = Vector(bo["position"])
        me, w, h, ep, lignes = atelier.message(txt, pastel, ts, -1 if P0.x < P1.x else 1, lmax, "Bombe%d" % i)
        m_fond, prise_rouge = mat_bulle_bombe("BombeFond%d" % i, C.couleur(pastel), rouge)
        me.materials[0] = m_fond
        ob = bpy.data.objects.new("Bombe%d" % i, me)
        coll.objects.link(ob)
        C.visible_partout(ob, ombre=True, reflets=True)
        fe = ctx.f(te)

        def montee(t):
            return max(0.0, min(1.0, (t - tp) / max(0.05, te - tp)))

        def centre(t):
            if t <= tl:
                return Vector(P0)
            if t < tp:
                u = C.ease((t - tl) / (tp - tl), "quart_out")
                haut = 0.55 + 0.25 * (P1 - P0).length
                mil = (P0 + P1) / 2 + Vector((0, 0, haut))
                a = 1 - u
                return P0 * a * a + mil * (2 * u * a) + P1 * u * u
            r = montee(t)
            amp = 0.004 + 0.035 * r * r
            return P1 + Vector((amp * math.sin(57 * t), amp * 0.6 * math.sin(43 * t + 2), amp * math.sin(63 * t + 1)))

        def echelle(t):
            if t <= tl or t >= te:
                return 0.0
            if t < tp:
                return 0.25 + 0.75 * C.ease((t - tl) / (tp - tl), "back_out")
            ph, k = battement(t)
            r = montee(t)
            return 1.0 + (0.03 + 0.10 * r) * math.exp(-ph * 5.0) + 0.06 * r

        locs, scs, rots, reds = [], [], [], []
        for t in temps:
            c = centre(t)
            cp = cam_f(t)[0]
            locs.append(c)
            scs.append(max(1e-4, echelle(t)))
            wob = Quaternion((0, 1, 0), (0.05 * math.sin(3.1 * t) + 0.04 * montee(t) * math.sin(31 * t)))
            rots.append(C.orientation_face(c, cp) @ wob)
            ph, _ = battement(t)
            r = montee(t) if t >= tp else 0.0
            reds.append(min(1.0, 0.55 * r ** 1.4 + 0.35 * r * math.exp(-ph * 6.0)))
        rots = C.quaternions_continus(rots)
        poser(ob, f_debut, locs, rots, scs)
        vnode = prise_rouge.node
        C.cles_par_image(vnode.outputs[0], "default_value", reds, f_debut)

        # ---- mèche et étincelle ----
        x0, z0 = w / 2 - 0.16 * h, h / 2
        pts_m = [Vector((x0, -0.0, z0 - 0.01)), Vector((x0 + 0.03, 0, z0 + 0.09)),
                 Vector((x0 + 0.11, 0, z0 + 0.16)), Vector((x0 + 0.21, 0, z0 + 0.17))]
        pts_m = C.reechantillonner(C.catmull_rom(pts_m, 40), 30)
        cu = bpy.data.curves.new("Meche%d" % i, "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = 0.016
        cu.bevel_resolution = 2
        cu.use_fill_caps = True
        cu.bevel_factor_mapping_end = "SPLINE"
        sp = cu.splines.new("POLY")
        sp.points.add(len(pts_m) - 1)
        for pt, v in zip(sp.points, pts_m):
            pt.co = (v.x, v.y, v.z, 1.0)
        cu.materials.append(m_encre)
        meche = bpy.data.objects.new("Meche%d" % i, cu)
        coll.objects.link(meche)
        meche.parent = ob
        restant = [1.0 if t < tp else max(0.12, 1.0 - 0.88 * montee(t)) for t in temps]
        C.cles_par_image(cu, "bevel_factor_end", restant, f_debut)
        m_et, _ = mat_fondu_emission("Etincelle%d" % i, C.eclaircir(feu, 0.35), 9.0)
        me_et = me_sphere.copy()
        me_et.materials.append(m_et)
        etinc = bpy.data.objects.new("EtincelleMeche%d" % i, me_et)
        coll.objects.link(etinc)
        C.visible_partout(etinc, ombre=False, reflets=False)
        etinc.parent = ob
        e_locs, e_scs = [], []
        for k, t in enumerate(temps):
            fr = restant[k]
            e_locs.append(C.point_a(pts_m, fr))
            on = tp - 0.05 < t < te
            e_scs.append((0.036 + 0.016 * math.sin(47 * t) ** 2) if on else 1e-4)
        poser(etinc, f_debut, e_locs, None, e_scs)

        def tete_monde(fr_img, locs=locs, rots=rots, scs=scs, restant=restant):
            k = max(0, min(len(temps) - 1, int(fr_img) - f_debut))
            loc_m = C.point_a(pts_m, restant[k])
            return locs[k] + rots[k] @ (loc_m * scs[k])
        C.etincelles(ctx, tete_monde, ctx.f(tp), fe - 1, int(26 * (te - tp) + 10), feu, vitesse=0.9,
                     vie=(5, 12), taille=(0.004, 0.011), nom="EtMeche%d" % i, gravite=-0.6, graine=50 + i)

        # ---- explosion ----
        k_e = max(0, min(len(temps) - 1, fe - f_debut))
        B = locs[k_e]
        R = rots[k_e]
        Rm = R.to_matrix()
        sc_e = scs[max(0, k_e - 1)]
        vers_cam = (cam_f(te)[0] - B).normalized()
        # lettres
        tob = C.texte("\n".join(lignes), fonte_l, taille=ts * 1.75, extrusion=ts * 0.16, align="CENTER",
                      align_y="CENTER", interligne=1.05, materiau=m_encre, nom="Lettres%d" % i)
        tob.rotation_euler = (math.pi / 2, 0, 0)
        bpy.context.view_layer.update()
        let = [lo for lo in C.lettres(tob) if lo.get("caractere", " ").strip()]
        q_rx = Quaternion((1, 0, 0), math.pi / 2)
        for j, lo in enumerate(let):
            L = Vector(lo.location) * sc_e * 0.62
            p0 = B + Rm @ L
            radial = Rm @ Vector((L.x, 0.0, L.z))
            radial = radial.normalized() if radial.length > 1e-4 else Vector((rng.uniform(-1, 1), 0, 1)).normalized()
            v0 = radial * rng.uniform(0.7, 1.7) + vers_cam * rng.uniform(0.4, 1.3) + Vector((0, 0, rng.uniform(1.0, 2.3)))
            om = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized() * rng.uniform(5, 13)
            q0 = R @ q_rx
            pl, ql = physique(p0, v0, q0, om, te, temps, g, ts * 0.14, graine=777 + 31 * i + j)
            scl = [1e-4 if t < te - 1e-6 else sc_e for t in temps]
            poser(lo, f_debut, pl, ql, scl)
            C.visible_partout(lo, ombre=True, reflets=True)
        # éclats de la bulle
        m_ecl, pr_ecl = mat_bulle_bombe("EclatFond%d" % i, C.couleur(pastel), rouge)
        pr_ecl.node.outputs[0].default_value = 0.45
        for j in range(int(bo.get("eclats", 26))):
            r = rng.uniform(0.06, 0.15) * (w / 1.2) ** 0.5
            mesh = maillage_eclat("Eclat%d_%d" % (i, j), poly_eclat(rng, r), ep * 0.7, [m_ecl, m_encre])
            eo = bpy.data.objects.new("Eclat%d_%d" % (i, j), mesh)
            coll.objects.link(eo)
            C.visible_partout(eo, ombre=True, reflets=True)
            L = Vector((rng.uniform(-w / 2, w / 2), 0, rng.uniform(-h / 2, h / 2))) * sc_e
            p0 = B + Rm @ L
            radial = (Rm @ Vector((L.x, 0, L.z))).normalized() if L.length > 1e-3 else Vector((0, 0, 1))
            v0 = radial * rng.uniform(1.4, 3.2) + vers_cam * rng.uniform(0.2, 1.6) + Vector((0, 0, rng.uniform(1.2, 2.8)))
            om = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized() * rng.uniform(7, 16)
            q0 = R @ q_rx
            pl, ql = physique(p0, v0, q0, om, te, temps, g, ep * 0.35, graine=4000 + 31 * i + j)
            poser(eo, f_debut, pl, ql, [1e-4 if t < te - 1e-6 else 1.0 for t in temps])
        # flash
        m_fl, pr_fl = mat_fondu_emission("Flash%d" % i, C.eclaircir(feu, 0.55), 14.0)
        fl = bpy.data.objects.new("Flash%d" % i, me_flash.copy())
        fl.data.materials.append(m_fl)
        coll.objects.link(fl)
        C.visible_partout(fl, ombre=False, reflets=False)
        fl.location = B
        R_fl = max(w, h) * 0.42
        C.anim(fl, "scale", [(fe - 1, (1e-4,) * 3, "constant"), (fe, (R_fl * 0.5,) * 3, "expo_out"),
                             (fe + 4, (R_fl * 1.2,) * 3, "quad_in"), (fe + 6, (1e-4,) * 3)])
        C.anim(pr_fl, "default_value", [(fe - 1, 0.0, "constant"), (fe, 0.85, "quad_in"), (fe + 5, 0.0)])
        lum = C.lumiere("LumBombe%d" % i, "POINT", tuple(B + vers_cam * 0.3), None, energie=0.0,
                        couleur_=feu, taille=0.3, ombre=True, specular=0.2)
        C.anim(lum.data, "energy", [(fe - 1, 0.0, "constant"), (fe, 2600.0, "quad_out"), (fe + 10, 0.0)])
        C.onde(ctx, feu, fe + 1, duree=20, rayon=(0.15, 3.6), force=5.0, position=(B.x, B.y, 0.012),
               nom="OndeBombe%d" % i, finesse=0.08, interieur=0.18)
        C.onde(ctx, C.couleur("#FFFFFF"), fe, duree=11, rayon=(0.1, 1.9), force=7.0, position=tuple(B),
               rotation=(R @ q_rx).to_euler(), nom="OndeAir%d" % i, finesse=0.1, interieur=0.1)
        C.etincelles(ctx, lambda fr, B=B: Vector(B), fe, fe + 3, 70, feu, vitesse=3.4, vie=(8, 22),
                     taille=(0.007, 0.02), nom="EtBombe%d" % i, gravite=-2.2, graine=90 + i)
        # nuages cartoon
        for j in range(14):
            if j == 0:
                me_fu = me_sphere.copy()
                me_fu.materials.append(m_fumee)
            so = bpy.data.objects.new("Fumee%d_%d" % (i, j), me_fu)
            coll.objects.link(so)
            C.visible_partout(so, ombre=False, reflets=True)
            a_ = 2 * math.pi * (j + rng.uniform(-0.3, 0.3)) / 14
            d = Vector((math.cos(a_), 0.0, 0.45 * math.sin(a_) + 0.15))
            d = Rm @ d + Vector((0, 0.5 * rng.uniform(-1.0, 1.0), 0))
            d = d.normalized()
            dist = rng.uniform(0.42, 0.8) * min(w, 1.2)
            smax = rng.uniform(0.17, 0.29)
            t1 = te + rng.uniform(0.0, 0.06)
            locs_s, scs_s, rots_s = [], [], []
            for t in temps:
                u = max(0.0, t - t1)
                pos = B + d * dist * C.ease(min(1.0, u / 0.5), "expo_out") + Vector((0, 0, 0.35 * u))
                if t < t1:
                    s = 1e-4
                elif u < 0.14:
                    s = smax * C.ease(u / 0.14, "back_out")
                elif u < 0.45:
                    s = smax
                else:
                    s = max(1e-4, smax * (1 - C.ease(min(1.0, (u - 0.45) / 0.55), "quad_in")))
                locs_s.append(pos)
                scs_s.append(s)
                rots_s.append(Quaternion((0, 0, 1), 0.8 * u + j))
            poser(so, f_debut, locs_s, rots_s, scs_s)

        # ---- ancres à l'écran ----
        ecran, boites = [], []
        for k in range(2, len(temps) - 2):
            t = temps[k]
            proj.regler(*cam_f(t))
            pc = proj(locs[k])
            if pc is None or scs[k] < 0.05:
                ecran.append(None)
                boites.append(None)
                continue
            ecran.append([round(pc[0], 1), round(pc[1], 1)])
            coins = [locs[k] + rots[k] @ (Vector((sx * w / 2, 0, sz * h / 2)) * scs[k]) for sx in (-1, 1) for sz in (-1, 1)]
            pp = [proj(c_) for c_ in coins]
            if any(q is None for q in pp):
                boites.append(None)
            else:
                boites.append([round(min(q[0] for q in pp), 1), round(min(q[1] for q in pp), 1),
                               round(max(q[0] for q in pp), 1), round(max(q[1] for q in pp), 1)])
        infos.append({"index": i, "texte": txt, "lancer": tl, "pose": tp, "explose": te, "centre": ecran,
                      "boite": boites})
    return infos


# --------------------------------------------------------------------------
# La courbe d'évolution
# --------------------------------------------------------------------------

def chemin_courbe(cb):
    y = float(cb.get("y", 0.4))
    pts = [Vector((float(x), y, float(z))) for x, z in cb["points"]]
    lisse_ = C.catmull_rom(pts, 600)
    return C.reechantillonner(lisse_, 700)


def frac_au_temps(cb):
    cles = sorted(([float(k[0]), float(k[1]), (k[2] if len(k) > 2 else "sine_inout")] for k in cb["trace"]),
                  key=lambda k: k[0])

    def f(t):
        if t <= cles[0][0]:
            return cles[0][1]
        for a, b in zip(cles, cles[1:]):
            if t <= b[0]:
                s = C.ease((t - a[0]) / max(1e-6, b[0] - a[0]), a[2])
                return a[1] + (b[1] - a[1]) * s
        return cles[-1][1]
    return f


def cles_camera_courbe(cb, chemin, frac):
    out = []
    for k in cb.get("camera") or []:
        t = float(k["t"])
        d = dict(k)
        if k.get("suit", True) and "cible" not in k:
            tete = C.point_a(chemin, frac(t))
            dec = Vector(k.get("decal", [0.0, 0.0, 0.0]))
            d["cible"] = list(tete + dec)
        out.append(d)
    return out


def construire_courbe(ctx, atelier, temps, f_debut, cam_f, proj, coll, chemin, frac):
    p = ctx.p
    cb = p["courbe"]
    g = float(p["gravite"])
    rng = random.Random(4242)
    r = float(cb.get("rayon", 0.05))
    cols = [C.couleur(c) for c in cb.get("couleurs", ["#3EA5A0", "#D6497F", "#D0342C"])]
    xs = [v.x for v in chemin]
    x0, x1 = cb.get("x_degrade", [min(xs), max(xs)])
    y = chemin[0].y
    cas = cb.get("cassure")
    t_cas = float(cas["t"]) if cas else 1e9
    f_cas = float(cas.get("frac", 0.0)) if cas else 1.0
    f_avant = frac(t_cas) if cas else 1.0
    if cas and "frac" not in cas:
        f_cas = max(0.0, f_avant - 0.18)

    # matière du tube : dégradé le long de x, lumineux
    m, nd = C._materiau("Courbe")
    geo = nd.n("ShaderNodeNewGeometry")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(geo.outputs["Position"], sep.inputs[0])
    a1 = nd.plage(sep.outputs[0], x0, (x0 + x1) / 2)
    a2 = nd.plage(sep.outputs[0], (x0 + x1) / 2, x1)
    mx1 = nd.n("ShaderNodeMix", data_type="RGBA")
    nd.lien(a1, mx1.inputs["Factor"])
    nd._entree(mx1.inputs[6], cols[0])
    nd._entree(mx1.inputs[7], cols[1])
    mx2 = nd.n("ShaderNodeMix", data_type="RGBA")
    nd.lien(a2, mx2.inputs["Factor"])
    nd.lien(mx1.outputs[2], mx2.inputs[6])
    nd._entree(mx2.inputs[7], cols[2])
    b = C.principled(nd, base=mx2.outputs[2], rugosite=0.3, vernis=0.8, vernis_rugosite=0.04, speculaire=0.6)
    nd.lien(mx2.outputs[2], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = float(cb.get("lueur", 1.9))
    nd.sortie_materiau(b.outputs[0])
    m_tube = m

    cu = bpy.data.curves.new("CourbeTube", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r
    cu.bevel_resolution = 4
    cu.use_fill_caps = True
    cu.bevel_factor_mapping_end = "SPLINE"
    sp = cu.splines.new("POLY")
    sp.points.add(len(chemin) - 1)
    for pt, v in zip(sp.points, chemin):
        pt.co = (v.x, v.y, v.z, 1.0)
    sp.use_smooth = True
    cu.materials.append(m_tube)
    tube = bpy.data.objects.new("CourbeTube", cu)
    coll.objects.link(tube)
    C.visible_partout(tube, ombre=True, reflets=True)
    fins = []
    for t in temps:
        fr_ = frac(t)
        if t >= t_cas:
            fr_ = f_cas
        fins.append(max(0.0005, min(1.0, fr_)))
    C.cles_par_image(cu, "bevel_factor_end", fins, f_debut)

    # aire pleine sous la courbe (dalle), révélée derrière la tête
    ma, nda = C._materiau("CourbeAire")
    geo = nda.n("ShaderNodeNewGeometry")
    sep = nda.n("ShaderNodeSeparateXYZ")
    nda.lien(geo.outputs["Position"], sep.inputs[0])
    tete_x = nda.valeur(x0)
    tete_x.label = "TeteX"
    vis = nda.math("LESS_THAN", sep.outputs[0], tete_x.outputs[0])
    haut = nda.plage(sep.outputs[2], 0.0, max(v.z for v in chemin))
    mixa = nda.n("ShaderNodeMix", data_type="RGBA")
    nda.lien(haut, mixa.inputs["Factor"])
    nda._entree(mixa.inputs[6], C.couleur(cb.get("aire_bas", "#FBF4F8")))
    nda._entree(mixa.inputs[7], C.couleur(cb.get("aire_haut", "#F6CFE0")))
    ba = C.principled(nda, base=mixa.outputs[2], rugosite=0.45, speculaire=0.3)
    nda.lien(mixa.outputs[2], ba.inputs["Emission Color"])
    ba.inputs["Emission Strength"].default_value = 0.25
    tr = nda.n("ShaderNodeBsdfTransparent")
    opa = nda.math("MULTIPLY", vis, nda.plage(sep.outputs[2], 0.0, max(v.z for v in chemin),
                                               float(cb.get("opacite_bas", 0.25)), float(cb.get("opacite_haut", 0.92))))
    nda.sortie_materiau(nda.mix_shader(opa, tr.outputs[0], ba.outputs[0]))
    ma.surface_render_method = "DITHERED"
    bm = bmesh.new()
    epa = float(cb.get("epaisseur_aire", 0.05))
    pts_aire = chemin[::4] + [chemin[-1]]
    av_h = [bm.verts.new((v.x, y - epa / 2, v.z - r * 0.6)) for v in pts_aire]
    av_b = [bm.verts.new((v.x, y - epa / 2, Z_SOL)) for v in pts_aire]
    ar_h = [bm.verts.new((v.x, y + epa / 2, v.z - r * 0.6)) for v in pts_aire]
    ar_b = [bm.verts.new((v.x, y + epa / 2, Z_SOL)) for v in pts_aire]
    for k in range(len(pts_aire) - 1):
        bm.faces.new((av_b[k], av_b[k + 1], av_h[k + 1], av_h[k]))
        bm.faces.new((ar_b[k + 1], ar_b[k], ar_h[k], ar_h[k + 1]))
        bm.faces.new((av_h[k], av_h[k + 1], ar_h[k + 1], ar_h[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("CourbeAire")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(ma)
    aire = bpy.data.objects.new("CourbeAire", me)
    coll.objects.link(aire)
    C.visible_partout(aire, ombre=True, reflets=True)
    tetes_x = []
    for k, t in enumerate(temps):
        tetes_x.append(C.point_a(chemin, fins[k]).x + (0.0 if t >= t_cas else 0.01))
    C.cles_par_image(tete_x.outputs[0], "default_value", tetes_x, f_debut)

    # graduations : lignes horizontales derrière et étiquettes au pied
    m_ligne = SP.mat_mat("Graduation", C.couleur("#DCD6EA"), rugosite=0.6, emission=0.25)
    for z in cb.get("lignes", []):
        C.boite_arrondie("Ligne%.2f" % z, (x1 - x0 + 0.6, 0.012, 0.012), 0.005, materiau=m_ligne,
                         position=((x0 + x1) / 2, y + epa / 2 + 0.08, float(z)))
    fonte = C.police("Inter_700Bold.ttf", "Bold")
    m_lab = C.mat_emission("Etiquette", C.couleur(cb.get("couleur_etiquettes", "#6E645E")), 1.0)
    grads = cb.get("graduations") or []
    for k, lab in enumerate(grads):
        xg = x0 + (x1 - x0) * (k / max(1, len(grads) - 1))
        mm, mn, mx = C.texte_en_maillage(lab, fonte, taille=float(cb.get("taille_etiquettes", 0.11)), nom="Grad%d" % k)
        lo = bpy.data.objects.new("Grad%d" % k, mm)
        mm.materials.append(m_lab)
        coll.objects.link(lo)
        lo.location = (xg - (mn.x + mx.x) / 2, y - epa / 2 - 0.12, 0.05)

    # tête brillante (suit la courbe, tombe à la cassure)
    m_t, _ = mat_fondu_emission("TeteCourbe", C.couleur("#FFF1F6"), 7.0)
    tete = bpy.data.objects.new("TeteCourbe", icosphere_me("TeteCourbe", 2))
    tete.data.materials.append(m_t)
    coll.objects.link(tete)
    C.visible_partout(tete, ombre=False, reflets=True)
    t_locs = [C.point_a(chemin, frac(t)) for t in temps]
    if cas:
        p_cas = C.point_a(chemin, f_avant)
        pl, _ = physique(p_cas, Vector((0.6, -0.4, 1.2)), Quaternion(), Vector((0, 0, 0)), t_cas, temps, g, r * 1.6)
        t_locs = [t_locs[k] if temps[k] < t_cas else pl[k] for k in range(len(temps))]
    t_scs = [(r * 1.7 * (1 + 0.15 * math.sin(9 * t))) if frac(t) > 0.002 else 1e-4 for t in temps]
    poser(tete, f_debut, t_locs, None, t_scs)
    C.etincelles(ctx, lambda fr: t_locs[max(0, min(len(temps) - 1, int(fr) - f_debut))], 2,
                 min(ctx.n, ctx.f(t_cas)), int(9 * min(ctx.duree, t_cas)), cols[1], vitesse=0.35, vie=(6, 14),
                 taille=(0.004, 0.009), nom="EtTete", gravite=-0.3, graine=5)

    # impacts : un anneau lumineux à la tête de la courbe à chaque chute
    for j, ti in enumerate(cb.get("impacts") or []):
        pi_ = C.point_a(chemin, frac(float(ti)))
        C.onde(ctx, cols[1] if j % 2 == 0 else cols[2], ctx.f(float(ti)), duree=14, rayon=(0.04, 0.85), force=5.0,
               position=(pi_.x, pi_.y - r * 1.5, pi_.z), rotation=(math.pi / 2, 0, 0), nom="OndeImpact%d" % j,
               finesse=0.12, interieur=0.12)

    # cassure : la fin de la courbe se brise en morceaux qui tombent
    if cas:
        fc = ctx.f(t_cas)
        n_morc = int(cas.get("morceaux", 9))
        for j in range(n_morc):
            fa = f_cas + (f_avant - f_cas) * j / n_morc
            fb = f_cas + (f_avant - f_cas) * (j + 1) / n_morc
            seg = [C.point_a(chemin, fa + (fb - fa) * u / 8) for u in range(9)]
            mid = sum(seg, Vector()) / len(seg)
            cu2 = bpy.data.curves.new("Morceau%d" % j, "CURVE")
            cu2.dimensions = "3D"
            cu2.bevel_depth = r
            cu2.bevel_resolution = 4
            cu2.use_fill_caps = True
            sp2 = cu2.splines.new("POLY")
            sp2.points.add(len(seg) - 1)
            for pt, v in zip(sp2.points, seg):
                vv = v - mid
                pt.co = (vv.x, vv.y, vv.z, 1.0)
            cu2.materials.append(m_tube)
            mo = bpy.data.objects.new("Morceau%d" % j, cu2)
            coll.objects.link(mo)
            C.visible_partout(mo, ombre=True, reflets=True)
            v0 = Vector((rng.uniform(-0.8, 1.6), rng.uniform(-1.6, -0.3), rng.uniform(0.6, 2.2)))
            om = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized() * rng.uniform(3, 9)
            dseg = seg[-1] - seg[0]
            base = dseg.rotation_difference(Vector((1, 0, 0))) if dseg.length > 1e-4 else Quaternion()
            pl, ql = physique(mid, v0, Quaternion(), om, t_cas, temps, g, r, graine=900 + j, base=base)
            poser(mo, f_debut, pl, ql, [1e-4 if t < t_cas - 1e-6 else 1.0 for t in temps])
        p_cas = C.point_a(chemin, f_cas)
        C.etincelles(ctx, lambda fr, P=p_cas: Vector(P), fc, fc + 3, 60, cols[2], vitesse=2.6, vie=(8, 20),
                     taille=(0.006, 0.016), nom="EtCassure", gravite=-2.0, graine=77)
        m_fl, pr_fl = mat_fondu_emission("FlashCassure", C.couleur("#FFE6EE"), 12.0)
        fl = bpy.data.objects.new("FlashCassure", icosphere_me("FlashCassure", 2))
        fl.data.materials.append(m_fl)
        coll.objects.link(fl)
        C.visible_partout(fl, ombre=False, reflets=False)
        fl.location = p_cas
        C.anim(fl, "scale", [(fc - 1, (1e-4,) * 3, "constant"), (fc, (0.12,) * 3, "expo_out"),
                             (fc + 5, (0.7,) * 3, "quad_in"), (fc + 8, (1e-4,) * 3)])
        C.anim(pr_fl, "default_value", [(fc - 1, 0.0, "constant"), (fc, 1.0, "quad_in"), (fc + 7, 0.0)])
        C.onde(ctx, cols[2], fc + 1, duree=18, rayon=(0.1, 2.4), force=4.0, position=(p_cas.x, p_cas.y - 0.3, 0.012),
               nom="OndeCassure", finesse=0.08, interieur=0.15)

    # cartes posées aux chutes
    infos_c = []
    for j, ca in enumerate(cb.get("cartes") or []):
        tc_ = float(ca["t"])
        couleur_c = ca.get("couleur", "#FFFFFF")
        ts = float(ca.get("taille_texte", 0.1))
        me, w, h, ep, lignes = atelier.message(ca["texte"], couleur_c, ts, -1, float(ca.get("largeur_max", 1.2)),
                                               "Carte%d" % j)
        co = bpy.data.objects.new("Carte%d" % j, me)
        coll.objects.link(co)
        C.visible_partout(co, ombre=True, reflets=True)
        base = C.point_a(chemin, float(ca["frac"])) + Vector(ca.get("decalage", [0.0, -0.35, 0.35]))
        t_ch = float(ca.get("chute", t_cas))
        locs, rots, scs = [], [], []
        pl = ql = None
        for k, t in enumerate(temps):
            if t < tc_:
                s = 1e-4
            else:
                s = C.ease(min(1.0, (t - tc_) / 0.35), "back_out")
            pos = base + Vector((0, 0, 0.02 * math.sin(1.7 * t + j)))
            locs.append(pos)
            scs.append(max(1e-4, s))
            rots.append(C.orientation_face(pos, cam_f(t)[0]) @ Quaternion((0, 1, 0), 0.06 * math.sin(1.3 * t + j)))
        rots = C.quaternions_continus(rots)
        if t_ch < 1e8:
            k_ch = max(0, min(len(temps) - 1, ctx.f(t_ch) - f_debut))
            v0 = Vector((rng.uniform(-0.5, 0.8), rng.uniform(-1.4, -0.4), rng.uniform(0.3, 1.4)))
            om = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized() * rng.uniform(2.5, 6)
            pl, ql = physique(locs[k_ch], v0, rots[k_ch], om, t_ch, temps, g, ep * 0.5, graine=300 + j,
                              base=Quaternion((1, 0, 0), -math.pi / 2))
            for k, t in enumerate(temps):
                if t >= t_ch:
                    locs[k] = pl[k]
                    rots[k] = ql[k]
            rots = C.quaternions_continus(rots)
        poser(co, f_debut, locs, rots, scs)
        boites = []
        for k in range(2, len(temps) - 2):
            proj.regler(*cam_f(temps[k]))
            coins = [locs[k] + rots[k] @ (Vector((sx * w / 2, 0, sz * h / 2)) * scs[k]) for sx in (-1, 1) for sz in (-1, 1)]
            pp = [proj(c_) for c_ in coins]
            boites.append(None if any(q is None for q in pp) or scs[k] < 0.05 else
                          [round(min(q[0] for q in pp), 1), round(min(q[1] for q in pp), 1),
                           round(max(q[0] for q in pp), 1), round(max(q[1] for q in pp), 1)])
        infos_c.append({"index": j, "texte": ca["texte"], "t": tc_, "boite": boites})
    tetes = []
    for k in range(2, len(temps) - 2):
        proj.regler(*cam_f(temps[k]))
        pc = proj(t_locs[k])
        tetes.append(None if pc is None else [round(pc[0], 1), round(pc[1], 1)])
    return {"tete": tetes, "cartes": infos_c, "cassure": t_cas if cas else None}


# --------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------

def construire(ctx):
    p = ctx.p
    chemin = frac = None
    if p.get("courbe"):
        chemin = chemin_courbe(p["courbe"])
        frac = frac_au_temps(p["courbe"])
        cc = cles_camera_courbe(p["courbe"], chemin, frac)
        if cc:
            p["camera"] = sorted(list(p.get("camera") or []) + cc, key=lambda k: float(k["t"]))
    SP.construire(ctx)
    fps = ctx.fps
    images = list(range(-1, ctx.n + 3))
    temps = [(fr - 1) / fps for fr in images]
    f_debut = images[0]
    cam_f = SP.fonction_camera(p["camera"], float(p["tremble"]), float(p["derive"]))
    bt = p.get("battement") or {}
    b_t0, b_per = float(bt.get("t0", 0.0)), max(0.05, float(bt.get("periode", 0.5)))

    def battement(v):
        x = (v - b_t0) / b_per
        k = math.floor(x)
        return x - k, int(k)
    LARG, HAUT = C.FORMATS[ctx.format]
    proj = SP.Projecteur(LARG, HAUT)
    atelier = SP.Atelier(p)
    coll = bpy.data.collections.new("EffetsTops")
    ctx.scene.collection.children.link(coll)
    sortie = {"fps": fps, "largeur": LARG, "hauteur": HAUT, "images": ctx.n, "bombes": [], "courbe": None}
    if p.get("bombes"):
        sortie["bombes"] = construire_bombes(ctx, atelier, temps, f_debut, cam_f, battement, proj, coll)
    if p.get("courbe"):
        sortie["courbe"] = construire_courbe(ctx, atelier, temps, f_debut, cam_f, proj, coll, chemin, frac)
    C.ecrire_annexe(ctx, "effets.json", sortie)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
