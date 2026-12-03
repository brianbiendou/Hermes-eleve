"""Gabarit trainees_lumiere : des traînées de lumière dessinent un contour
(téléphone, texte, logo SVG) ou tournent en spirale, avec étincelles, sur fond
étoilé. Sert d'intro, de transition ou de révélation d'écran.

Exemple de paramètres :
{"forme": "telephone", "ecran": "C:/chemin/capture.png", "couleurs": ["#38C8FF", "#B04BFF"],
 "duree": 4.0}
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import commun as C  # noqa: E402
from mathutils import Vector  # noqa: E402

DEFAUTS = {
    "forme": "telephone",          # "telephone", "texte", "svg", "spirale" ou "balayage"
    "texte": "Mon appli",          # pour forme = "texte"
    "svg": "",                     # pour forme = "svg" (chemin d'un fichier .svg)
    "ecran": "",                   # image ou vidéo qui s'allume dans le téléphone dessiné
    "titre": "",                   # titre chromé qui apparaît au centre (spirale, balayage)
    "sous_titre": "",
    "couleurs": ["#38C8FF", "#B04BFF", "#FFFFFF"],
    "accent": "#7C5CFF",
    "duree": 4.0,
    "epaisseur": 1.0,              # multiplicateur d'épaisseur des traits
    "particules": 1.0,             # multiplicateur du nombre d'étincelles
    "remplissage": True,           # texte et SVG : l'intérieur s'allume après le tracé
    "flash_final": False,          # balayage : flash plein cadre à la fin (transition)
    "fond": "etoile",
    "couleur_haut": "#0B1030",
    "couleur_bas": "#020308",
    "bloom": 0.75,
    "vue": "Khronos PBR Neutral",  # couleurs des traînées plus riches, écran fidèle
    "graine": 9,
}


def vers_3d(points2d, echelle=1.0, decalage=(0, 0), y=0.0):
    return [Vector((x * echelle + decalage[0], y, z * echelle + decalage[1])) for x, z in points2d]


def normaliser(polys, larg_max, haut_max, centre=(0, 0)):
    """polys : listes de Vector (x, y) 2D. Centre et met à l'échelle."""
    xs = [p.x for poly in polys for p in poly]
    ys = [p.y for poly in polys for p in poly]
    mnx, mxx, mny, mxy = min(xs), max(xs), min(ys), max(ys)
    s = min(larg_max / max(mxx - mnx, 1e-6), haut_max / max(mxy - mny, 1e-6))
    cx, cy = (mnx + mxx) / 2, (mny + mxy) / 2
    return [[Vector(((p.x - cx) * s + centre[0], 0.0, (p.y - cy) * s + centre[1])) for p in poly]
            for poly in polys], s


def construire(ctx):
    p = ctx.p
    acc = C.couleur(p["accent"])
    ctx.accent = acc
    couls = [C.couleur(c) for c in (p["couleurs"] or ["#38C8FF"])]
    k_ep = float(p["epaisseur"])
    k_part = float(p["particules"])
    C.monde(ctx, fond=p["fond"], haut=p["couleur_haut"], bas=p["couleur_bas"], accent=acc,
            accent2=couls[0], nebuleuse=0.6)

    lentille, d = 50.0, 8.0
    vw, vh = C.taille_visible(ctx, d, lentille)
    cam, vise = C.camera(ctx, (0, -d, 0), (0, 0, 0), lentille)
    C.anim(cam, "location", [(1, (-0.25, -d * 1.1, 0.25), "sine_inout"), (ctx.n, (0.15, -d, -0.05))])
    C.derive(cam, force=0.02, echelle=50, graine=5)
    groupe = C.vide("Dessin")
    forme = p["forme"]
    n = ctx.n
    rng = ctx.rng
    objets_trait = []

    def coul(i):
        return couls[i % len(couls)]

    if forme == "telephone":
        Wt, Ht, Rt = C.TEL["largeur"], C.TEL["hauteur"], C.TEL["rayon"]
        s = min(0.66 * vh / Ht, 0.62 * vw / Wt)
        W, H, R = Wt * s, Ht * s, Rt * s
        boucle = C.rectangle_arrondi(W, H, R, 20, depart="bas") + [(0.0, -H / 2)]
        pts = C.reechantillonner(vers_3d(boucle), n=600)
        moitie = len(pts) // 2
        f0, f1 = ctx.t(0.03), ctx.t(0.36)
        depart_pt = Vector((0, 0, -H / 2))
        C.etincelles(ctx, lambda fr: depart_pt, 1, f0 + 4, int(40 * k_part),
                     C.eclaircir(couls[0], 0.5), vitesse=1.1, vie=(10, 24), nom="EclatDepart",
                     taille=(0.005, 0.013))
        for k, seg in enumerate((pts[:moitie + 1], list(reversed(pts[moitie:])))):
            tr = C.trainee(ctx, seg, C.eclaircir(coul(k), 0.1), f0, f1, epaisseur=0.016 * k_ep,
                           queue=0.45, force=28, ease_="sine_inout", residuel=2.2,
                           residuel_couleur=coul(k), tete=0.03, nom="Contour%d" % k,
                           etincelles_n=int(45 * k_part))
            objets_trait.append(tr)
        # éclat à la rencontre (en haut)
        sommet = Vector((0, 0, H / 2))
        C.etincelles(ctx, lambda fr: sommet, f1 - 1, f1 + 3, int(70 * k_part),
                     C.eclaircir(couls[0], 0.5), vitesse=1.6, vie=(12, 30), nom="Eclat",
                     taille=(0.006, 0.016))
        flash = C.mat_emission("FlashSommet", (1, 1, 1, 1), 60.0)
        import bmesh
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.06)
        ob_f = C.objet_mesh("FlashSommet", bm, flash, lisse=True)
        ob_f.location = sommet
        C.anim(ob_f, "scale", [(1, (0.001,) * 3, "constant"), (f1 - 1, (0.001,) * 3, "expo_out"),
                               (f1 + 2, (1.4,) * 3, "expo_out"), (f1 + 16, (0.001,) * 3)])
        C.visible_partout(ob_f, ombre=False)
        # contour de l'écran puis îlot
        bz = C.TEL["bord"] * s
        ecr = C.rectangle_arrondi(W - 2 * bz, H - 2 * bz, R - bz, 20, depart=None)
        haut_c = max(range(len(ecr)), key=lambda i: ecr[i][1] - abs(ecr[i][0]) * 0.01)
        ecr = ecr[haut_c:] + ecr[:haut_c + 1]
        C.trainee(ctx, vers_3d(ecr, y=-0.01), C.eclaircir(coul(1), 0.3), ctx.t(0.30), ctx.t(0.58),
                  epaisseur=0.007 * k_ep, queue=0.3, force=16, ease_="sine_inout", residuel=1.0,
                  residuel_couleur=coul(1), nom="Ecran", etincelles_n=int(20 * k_part))
        ile = C.rectangle_arrondi(0.13 * s, 0.038 * s, 0.019 * s, 10, depart="bas") + [(0, -0.019 * s)]
        C.trainee(ctx, vers_3d(ile, decalage=(0, (H - 2 * bz) / 2 - 0.048 * s), y=-0.012),
                  C.eclaircir(coul(0), 0.4), ctx.t(0.5), ctx.t(0.62), epaisseur=0.005 * k_ep,
                  queue=0.5, force=14, residuel=1.2, residuel_couleur=coul(0), nom="Ile")
        if p["ecran"]:
            chemin = ctx.chemin(p["ecran"])
            m_e, force, _ = C.mat_image("EcranImage", chemin, 1.1, rapport_surface=(H - 2 * bz) / (W - 2 * bz),
                                        n_images=ctx.n)
            fondu = C.ajouter_fondu(m_e)
            plan = C.surface_arrondie("EcranImage", W - 2 * bz - 0.01, H - 2 * bz - 0.01, R - bz, m_e,
                                      n_coin=20)
            plan.rotation_euler = (math.radians(90), 0, 0)
            plan.location = (0, 0.012, 0)
            fe = ctx.t(0.6)
            C.anim(fondu, "default_value", [(1, 0.0, "constant"), (fe, 0.0, "sine_out"), (fe + 14, 1.0)])
            C.anim(force, "default_value", [(1, 0.0, "constant"), (fe, 0.0, "expo_out"),
                                            (fe + 5, 2.4, "sine_out"), (fe + 20, 1.1)])
        C.anim(groupe, "rotation_euler", [(1, (0, 0, math.radians(-14)), "sine_inout"),
                                          (n, (0, 0, math.radians(10)))])

    elif forme in ("texte", "svg"):
        polys = []
        if forme == "texte":
            ob = C.texte(p["texte"], C.police("Montserrat-Bold.ttf", "Bold"), taille=1.0, nom="TexteTrace")
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            cu = ob.evaluated_get(dg).to_curve(dg, apply_modifiers=False)
            polys = [[Vector((v.x, v.y)) for v in pl] for pl, _ in C.splines_en_polylignes(cu, resolution=10)]
            ob_remp = ob
        else:
            chemin = ctx.chemin(p["svg"])
            avant = set(bpy.data.objects)
            bpy.ops.import_curve.svg(filepath=chemin)
            imports = [o for o in bpy.data.objects if o not in avant and o.type == "CURVE"]
            bpy.context.view_layer.update()
            for o in imports:
                for pl, _ in C.splines_en_polylignes(o.data, o.matrix_world, resolution=10):
                    polys.append([Vector((v.x, v.y)) for v in pl])
            ob_remp = imports
        polys = [pl for pl in polys if len(pl) > 2]
        larg_max = (0.84 if ctx.portrait else 0.7) * vw
        haut_max = 0.3 * vh if forme == "texte" else 0.42 * vh
        polys3, s = normaliser(polys, larg_max, haut_max)
        ordre = sorted(range(len(polys3)), key=lambda i: min(v.x for v in polys3[i]))
        xs = [v.x for pl in polys3 for v in pl]
        xmin, xmax = min(xs), max(xs)
        t0, t1 = ctx.t(0.04), ctx.t(0.42)
        duree_trait = max(10, int((t1 - t0) * 0.55))
        for j, i in enumerate(ordre):
            pl = polys3[i]
            frac = (min(v.x for v in pl) - xmin) / max(xmax - xmin, 1e-6)
            f0 = int(t0 + frac * (t1 - t0 - duree_trait))
            C.trainee(ctx, pl, C.eclaircir(coul(j), 0.15), f0, f0 + duree_trait,
                      epaisseur=0.009 * k_ep, queue=0.35, force=22, ease_="sine_inout",
                      residuel=1.6, residuel_couleur=coul(j), tete=0.016, nom="Trait%02d" % j,
                      etincelles_n=int(10 * k_part))
        # remplissage lumineux de la forme
        cibles = ob_remp if isinstance(ob_remp, list) else [ob_remp]
        if p["remplissage"]:
            from mathutils import Matrix
            xs2 = [v.x for pl in polys for v in pl]
            ys2 = [v.y for pl in polys for v in pl]
            cx, cy = (min(xs2) + max(xs2)) / 2, (min(ys2) + max(ys2)) / 2
            fondus = []
            for k, o in enumerate(cibles):
                if forme == "svg" and o.active_material is not None:
                    col = tuple(o.active_material.diffuse_color)[:3] + (1.0,)   # couleur du logo
                    opac = 0.95
                else:
                    col, opac = C.eclaircir(couls[0], 0.55), 0.55
                m_r, fondu = C.mat_texte_emissif("Remplissage%d" % k, col, 1.15)
                o.data.materials.clear()
                o.data.materials.append(m_r)
                if o.type == "CURVE" and o.data.dimensions == "2D":
                    o.data.fill_mode = "BOTH"
                # même transformation que les tracés ; chaque forme SVG un peu plus près
                # de la caméra que la précédente (ordre du fichier, pas de scintillement)
                mw = o.matrix_world.copy()
                o.parent = None
                o.matrix_world = (Matrix.Translation((0, 0.02 - 0.003 * k, 0))
                                  @ Matrix.Rotation(math.radians(90), 4, "X")
                                  @ Matrix.Scale(s, 4) @ Matrix.Translation((-cx, -cy, 0)) @ mw)
                fondus.append((fondu, opac))
            fr = ctx.t(0.5)
            for fondu, opac in fondus:
                C.anim(fondu, "default_value", [(1, 0.0, "constant"), (fr, 0.0, "sine_inout"),
                                                (fr + 18, opac)])
        else:
            for o in cibles:
                o.hide_render = True
        C.anim(groupe, "rotation_euler", [(1, (0, 0, math.radians(-8)), "sine_inout"),
                                          (n, (0, 0, math.radians(6)))])

    elif forme == "spirale":
        r = min(vw, vh) * 0.42
        for k in range(3):
            pts = []
            tours = 2.2
            for i in range(500):
                t = i / 499
                a = 2 * math.pi * (tours * t) + k * 2 * math.pi / 3
                rr = r * (0.55 + 0.45 * math.sin(math.pi * t))
                pts.append(Vector((rr * math.cos(a), rr * math.sin(a) + 0.5, (t - 0.5) * vh * 0.8)))
            f0 = ctx.t(0.02 + 0.06 * k)
            C.trainee(ctx, pts, C.eclaircir(coul(k), 0.1), f0, f0 + int(n * 0.55),
                      epaisseur=0.014 * k_ep, queue=0.32, force=26, ease_="quad_inout",
                      tete=0.026, nom="Spirale%d" % k, etincelles_n=int(50 * k_part))
    else:  # balayage
        for k in range(5):
            y = rng.uniform(-0.8, 1.5)
            z0 = rng.uniform(-0.5, 0.5) * vh
            pts = C.catmull_rom([(-vw * 1.2, y, z0 - vh * 0.35), (-vw * 0.3, y - 0.3, z0 - vh * 0.05),
                                 (vw * 0.3, y - 0.2, z0 + vh * 0.08), (vw * 1.2, y, z0 + vh * 0.32)], 220)
            f0 = ctx.t(0.02 + 0.09 * k)
            C.trainee(ctx, pts, C.eclaircir(coul(k), 0.1), f0, f0 + int(n * 0.4),
                      epaisseur=(0.012 + 0.012 * (k % 3)) * k_ep, queue=0.5, force=24,
                      ease_="quart_inout", tete=0.02, nom="Balai%d" % k, etincelles_n=int(25 * k_part))
        if p["flash_final"]:
            m_f, fondu = C.mat_texte_emissif("FlashFinal", C.eclaircir(couls[0], 0.6), 3.0)
            import bmesh
            bm = bmesh.new()
            bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=max(vw, vh) * 0.4)
            pl = C.objet_mesh("FlashFinal", bm, m_f)
            pl.parent = cam
            pl.location = (0, 0, -2.0)
            C.anim(fondu, "default_value", [(1, 0.0, "constant"), (ctx.t(0.78), 0.0, "quad_in"),
                                            (n, 1.0)])

    # Titre au centre (optionnel)
    if p["titre"]:
        info = C.titre_3d(ctx, p["titre"], (0.8 if ctx.portrait else 0.6) * vw, 0.16 * vh,
                          (0, -0.6, 0.0 if forme != "telephone" else vh * 0.4), accent=acc)
        C.animer_lettres(ctx, info, debut=ctx.t(0.35), cadence=1.5)
        if p["sous_titre"]:
            h_l = info["hauteur"] / info["lignes"] * 0.2
            C.sous_titre_3d(ctx, p["sous_titre"], 0.75 * vw, h_l,
                            (0, -0.6, info["bas"] - h_l * 2.0), ctx.t(0.5), accent=acc)

    # les traits suivent la rotation du groupe
    for ob in list(bpy.data.objects):
        if ob.parent is None and ob not in (cam, vise, groupe) and ob.type in ("CURVE", "MESH") \
                and not ob.name.startswith(("Etoiles", "Halo", "Poussiere", "FlashFinal", "Titre")) \
                and not ob.name.startswith("Groupe"):
            mw = ob.matrix_world.copy()
            ob.parent = groupe
            ob.matrix_parent_inverse = groupe.matrix_world.inverted()

    C.eclairage_studio(ctx, echelle=2.0, accent=acc, accent2=couls[0], force=0.8)
    if ctx.decor and p["fond"] == C.FOND_NOIR:
        C.ciel_profond(ctx, p.get("ciel"), graine=int(p.get("graine", 7)))
    elif ctx.decor:
        if p["fond"] == "etoile":
            C.etoiles(ctx, nombre=2600, distance=(10, 60), accent=acc, force=4.0)
        C.halo(ctx, (0, 5.0, 0), rayon=max(vw, vh) * 0.9, couleur_=acc, force=0.32, ecrasement=0.8)
        C.poussieres(ctx, 30, boite=((-vw * 0.7, -2, -vh * 0.5), (vw * 0.7, 4, vh * 0.5)),
                     couleur_=C.eclaircir(couls[0], 0.5), force=2.5)
    C.compositeur(ctx, bloom=float(p["bloom"]), seuil=0.85, taille=0.7, vignette=0.28)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
