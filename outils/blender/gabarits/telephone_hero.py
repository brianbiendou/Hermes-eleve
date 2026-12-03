"""Gabarit telephone_hero : smartphone 3D procédural avec la vraie capture
(image ou vidéo) de l'appli à l'écran, entrée en rotation, orbite de caméra,
lumières de contour, reflets, fond étoilé ou dégradé, titre optionnel.

Exemple de paramètres :
{"ecran": "C:/chemin/capture.png", "couleur_coque": "#2B2B30", "accent": "#7C5CFF",
 "mouvement": "orbite", "titre": "Mon appli", "sous_titre": "Ce qu’elle fait pour toi"}
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
from mathutils import Vector  # noqa: E402

DEFAUTS = {
    "ecran": "",                   # image (png, jpg, webp) ou vidéo (mp4, mov)
    "couleur_coque": "#2B2B30",
    "accent": "#7C5CFF",
    "accent2": "#38C8FF",
    "mouvement": "orbite",         # "orbite", "revelation" ou "survol"
    "fond": "etoile",              # "etoile", "degrade" ou "noir_profond" (noir + étoiles en plans)
    "ciel": {},                    # réglages du fond noir_profond (voir commun.CIEL_PROFOND)
    "couleur_haut": "#0B1030",
    "couleur_bas": "#020308",
    "sol": None,                   # None = automatique (oui sur fond dégradé)
    "titre": "",
    "sous_titre": "",
    "duree": 5.0,
    "force_ecran": 1.15,
    "allumage": True,
    "cadrage_ecran": "haut",       # "haut" ou "centre" si l'image est plus haute que l'écran
    "trainee": True,               # traînée lumineuse qui contourne le téléphone à l'arrivée
    "bloom": 0.5,
    "vue": "Khronos PBR Neutral",  # rend la capture fidèle (AgX délave les écrans)
    "graine": 5,
}


def construire(ctx):
    p = ctx.p
    acc = C.couleur(p["accent"])
    acc2 = C.couleur(p["accent2"])
    ctx.accent = acc
    fond = p["fond"]
    C.monde(ctx, fond=fond, haut=p["couleur_haut"], bas=p["couleur_bas"], accent=acc,
            accent2=acc2, nebuleuse=0.5, eclairage=0.8)

    ecran = ctx.chemin(p["ecran"]) if p["ecran"] else None
    if ecran and not os.path.isfile(ecran):
        raise FileNotFoundError("capture d'écran introuvable : %s" % ecran)
    tel = C.telephone(ctx, ecran, p["couleur_coque"], float(p["force_ecran"]),
                      cadrage=p["cadrage_ecran"])
    rac = tel["racine"]
    W, H, D = tel["dims"]

    # ---- Mise en page ----
    lentille = 60.0
    a_titre = bool(p["titre"])
    paysage = not ctx.portrait and ctx.ratio > 1.2
    if paysage:
        d = C.distance_pour(ctx, hauteur=H, lentille=lentille, marge=1.0 / 0.80)
    else:
        d = C.distance_pour(ctx, hauteur=H, lentille=lentille, marge=1.0 / (0.54 if a_titre else 0.66))
        if not ctx.portrait:
            d = C.distance_pour(ctx, hauteur=H, lentille=lentille, marge=1.0 / (0.62 if a_titre else 0.74))
    vw, vh = C.taille_visible(ctx, d, lentille)
    if paysage:
        pos_tel = Vector((vw * 0.18 if a_titre else 0.0, 0, 0))
    else:
        pos_tel = Vector((0, 0, -vh * 0.07 if a_titre else 0.0))
    rac.location = pos_tel

    # ---- Caméra et mouvement ----
    centre_cadre = Vector((0, 0, 0)) if a_titre else pos_tel
    cam, vise = C.camera(ctx, (0, -d, 0), tuple(centre_cadre), lentille, flou=2.4)
    mvt = p["mouvement"]
    f_pose = ctx.f(1.6)
    f_allume = ctx.f(0.9)

    def orbite(az0, az1, el0, el1, r0, r1, ease_="sine_inout"):
        def pos(fr):
            t = C.ease((fr - 1) / (ctx.n - 1), ease_)
            az = math.radians(az0 + (az1 - az0) * t)
            el = math.radians(el0 + (el1 - el0) * t)
            r = d * (r0 + (r1 - r0) * t)
            c = vise.location
            return (c.x + r * math.sin(az) * math.cos(el), c.y - r * math.cos(az) * math.cos(el),
                    c.z + r * math.sin(el))
        C.cuire(cam, "location", pos, 1, ctx.n)

    if mvt == "revelation":
        dep = pos_tel + Vector((0.8, 9.0, 0.9))
        C.anim(rac, "location", [(1, dep, "expo_out"), (ctx.f(1.4), pos_tel)])
        C.anim(rac, "rotation_euler", [(1, (math.radians(30), math.radians(-25), math.radians(-250)), "quart_out"),
                                       (ctx.f(1.5), (math.radians(4), 0, math.radians(-14)), "sine_inout"),
                                       (ctx.n, (math.radians(2), 0, math.radians(9)))])
        orbite(-4, 6, 6, 2, 1.12, 0.98)
        f_pose = ctx.f(1.5)
        f_allume = ctx.f(1.2)
    elif mvt == "survol":
        C.anim(rac, "rotation_euler", [(1, (math.radians(6), 0, math.radians(22)), "sine_inout"),
                                       (ctx.n, (math.radians(2), 0, math.radians(-8)))])
        haut_ecran = pos_tel + Vector((0, 0, H * 0.33))
        C.anim(vise, "location", [(1, haut_ecran, "sine_inout"), (ctx.n, vise.location.copy())])
        C.anim(cam, "location", [(1, haut_ecran + Vector((0.55, -1.05, 0.75)), "sine_inout"),
                                 (ctx.n, Vector(vise.location) + Vector((-0.9, -d * 0.98, 0.25)))])
        f_pose = 1
        f_allume = 0
    else:  # orbite
        f_pose = ctx.f(2.0)
        C.anim(rac, "rotation_euler", [(1, (math.radians(14), 0, math.radians(-215)), "quart_out"),
                                       (f_pose, (math.radians(3), 0, math.radians(-6)), "sine_inout"),
                                       (ctx.n, (math.radians(1), 0, math.radians(7)))])
        C.anim(rac, "location", [(1, pos_tel + Vector((0, 0.6, -0.35)), "quart_out"), (f_pose, pos_tel)])
        orbite(-22, 16, 9, 3, 1.08, 1.0)
    C.derive(cam, force=0.012, echelle=60, graine=3)
    C.derive(rac, force=0.006, echelle=45, rotation=0.012, graine=4)

    # ---- Allumage de l'écran ----
    fe = float(p["force_ecran"])
    if p["allumage"] and f_allume > 0:
        C.anim(tel["force"], "default_value", [(1, 0.0, "constant"), (f_allume, 0.0, "expo_out"),
                                               (f_allume + 5, fe * 1.8, "sine_out"),
                                               (f_allume + 18, fe)])

    # ---- Traînée lumineuse qui fait le tour du téléphone à l'arrivée ----
    if p["trainee"]:
        contour = C.rectangle_arrondi(W + 0.10, H + 0.10, 0.17, 16, depart="bas")
        for k, (sens, coul) in enumerate(((1, acc2), (-1, acc))):
            pts = [Vector((x * sens, -0.02, z)) for x, z in contour] + \
                  [Vector((contour[0][0], -0.02, contour[0][1]))]
            pts = [pos_tel + Vector((0, 0.05, 0)) + v for v in pts]
            C.trainee(ctx, pts, C.eclaircir(coul, 0.15), f_pose - 6, f_pose + 26, epaisseur=0.007,
                      queue=0.35, force=22, ease_="sine_inout", nom="Contour%d" % k,
                      etincelles_n=30, tete=0.012)

    # ---- Reflet qui traverse la vitre ----
    balai = C.lumiere("Balayage", "AREA", (0, -d * 0.55, 0.4), None, energie=45,
                      couleur_=(1, 1, 1, 1), taille=0.18, taille_y=4.0, ombre=False, diffuse=0.0)
    f_b0, f_b1 = ctx.t(0.55), ctx.t(0.88)
    C.anim(balai, "rotation_euler", [(1, (math.radians(-90), math.radians(28), 0), "constant")])
    C.anim(balai, "location", [(1, (-2.6, -d * 0.55, 0.4), "constant"),
                               (f_b0, (-2.6, -d * 0.55, 0.4), "sine_inout"),
                               (f_b1, (2.6, -d * 0.55, 0.4))])

    # ---- Titre ----
    if a_titre:
        if paysage:
            larg_t, haut_t = vw * 0.40, vh * 0.30
            c_titre = (-vw * 0.2, -0.3, vh * 0.05)
        else:
            larg_t, haut_t = vw * 0.72, vh * 0.075
            haut_tel = pos_tel.z + H / 2
            c_titre = (0, -0.3, haut_tel + (vh / 2 - haut_tel) * 0.52)
        info = C.titre_3d(ctx, p["titre"], larg_t, haut_t, c_titre, accent=acc,
                          extrusion=0.10, biseau=0.018, max_car=18 if paysage else 14)
        f_t = f_pose + 4 if mvt != "survol" else ctx.t(0.35)
        C.animer_lettres(ctx, info, debut=f_t, cadence=1.6)
        if p["sous_titre"]:
            h_l = info["hauteur"] / info["lignes"] * 0.22
            C.sous_titre_3d(ctx, p["sous_titre"], larg_t * 0.92, h_l,
                            (c_titre[0], -0.3, info["bas"] - h_l * 1.9), f_t + 14, accent=acc)

    # ---- Lumières, fond ----
    lum = C.eclairage_studio(ctx, centre=tuple(pos_tel), echelle=0.9, accent=acc, accent2=acc2, force=1.0)
    lum["cle"].data.energy *= 0.8
    if ctx.decor:
        avec_sol = p["sol"] if p["sol"] is not None else (fond == "degrade")
        if avec_sol:
            C.sol(ctx, z=pos_tel.z - H / 2 - 0.16, couleur_=C.melange(C.couleur(p["couleur_bas"]),
                                                                        (0, 0, 0, 1), 0.6), rayon=2.4,
                  centre=(pos_tel.x, pos_tel.y + 0.6))
        if fond == C.FOND_NOIR:
            # noir pur + étoiles blanches en plusieurs plans ; la couleur reste sur les objets
            C.ciel_profond(ctx, p.get("ciel"), centre=tuple(pos_tel), graine=int(p["graine"]))
        else:
            if fond == "etoile":
                C.etoiles(ctx, nombre=2400, distance=(10, 60), accent=acc, force=4.0, ouverture=1.6)
            C.halo(ctx, tuple(pos_tel + Vector((0, 3.0, 0.2))), rayon=max(vw, vh) * 0.9, couleur_=acc,
                   force=0.5, ecrasement=0.9)
            C.halo(ctx, tuple(pos_tel + Vector((0.4, 2.5, -0.6))), rayon=max(vw, vh) * 0.5, couleur_=acc2,
                   force=0.22, ecrasement=0.8, nom="Halo2")
            C.poussieres(ctx, 22, boite=((-vw * 0.8, 0.6, -vh * 0.6), (vw * 0.8, 4, vh * 0.6)),
                         couleur_=C.eclaircir(acc2, 0.5), force=2.0, taille=(0.004, 0.010))

    C.compositeur(ctx, bloom=float(p["bloom"]), seuil=1.25, taille=0.6, vignette=0.26)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
