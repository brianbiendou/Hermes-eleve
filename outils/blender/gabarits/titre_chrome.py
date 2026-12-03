"""Gabarit titre_chrome : titre 3D chromé qui se forme, traînée lumineuse
dessous, fond étoilé, léger mouvement de caméra.

Exemple de paramètres :
{"texte": "Claude Code + Blender", "sous_titre": "Mes vidéos 3D, pilotées par l'IA",
 "accent": "#7C5CFF", "duree": 4.5, "apparition": "lettres"}
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402

DEFAUTS = {
    "texte": "Claude Code + Blender",
    "sous_titre": "",
    "accent": "#7C5CFF",
    "accent2": "#38C8FF",
    "duree": 4.5,
    "apparition": "lettres",       # "lettres" ou "glitch"
    "police": "Montserrat-Black.ttf",
    "police_sous_titre": "Montserrat-SemiBold.ttf",
    "teinte_chrome": "#EEF0FF",
    "fond": "etoile",              # "etoile" ou "degrade"
    "couleur_haut": "#0B1030",
    "couleur_bas": "#020308",
    "trainee": True,
    "camera": "poussee",           # "poussee", "orbite" ou "fixe"
    "max_car_ligne": 0,            # 0 = automatique selon le format
    "bloom": 0.6,
    "graine": 7,
}


def construire(ctx):
    p = ctx.p
    acc = C.couleur(p["accent"])
    acc2 = C.couleur(p["accent2"])
    ctx.accent = acc

    C.monde(ctx, fond=p["fond"], haut=p["couleur_haut"], bas=p["couleur_bas"],
            accent=acc, accent2=acc2, nebuleuse=0.55)

    # ---- Titre (mis à l'échelle pour tenir dans le cadre de fin) ----
    lentille, d_fin = 50.0, 10.0
    vw, vh = C.taille_visible(ctx, d_fin, lentille)
    a_sous = 0.22 if p["sous_titre"] else 0.0
    z_titre = vh * (0.06 if p["sous_titre"] else 0.03)
    info = C.titre_3d(ctx, p["texte"], (0.86 if ctx.portrait else 0.72) * vw,
                      (0.36 if ctx.portrait else 0.48) * vh / (1 + a_sous), (0, 0, z_titre),
                      police_=p["police"], teinte=p["teinte_chrome"], accent=acc,
                      max_car=int(p["max_car_ligne"]))
    larg_m, haut_m = info["largeur"], info["hauteur"]
    bas_titre = info["bas"]

    # ---- Caméra ----
    cible = (0, 0, z_titre * 0.6)
    cam, _ = C.camera(ctx, (0, -d_fin, cible[2]), cible, lentille)
    if p["camera"] == "poussee":
        C.anim(cam, "location", [(1, (-0.35, -d_fin * 1.16, cible[2] + 0.45), "sine_out"),
                                 (ctx.n, (0.12, -d_fin, cible[2] - 0.05))])
    elif p["camera"] == "orbite":
        pts = []
        for i in range(ctx.n):
            t = C.ease(i / (ctx.n - 1), "sine_out")
            a = math.radians(-22 + 26 * t)
            r = d_fin * (1.12 - 0.12 * t)
            pts.append((r * math.sin(a), -r * math.cos(a), cible[2] + 0.5 - 0.5 * t))
        C.cuire(cam, "location", lambda fr: pts[fr - 1], 1, ctx.n)
    C.derive(cam, force=0.025, echelle=55, graine=2)

    # ---- Traînées ----
    debut_tr, fin_tr = ctx.f(0.12), ctx.f(1.45)
    zl = bas_titre - 0.30 * haut_m / info["lignes"] - 0.12
    ext = vw * 0.95
    ctrl = [(-ext, -0.3, zl - 0.55), (-larg_m * 0.55, -0.45, zl - 0.06), (0, -0.5, zl + 0.02),
            (larg_m * 0.55, -0.45, zl - 0.04), (ext, -0.3, zl + 0.35)]
    chemin = C.catmull_rom(ctrl, 240)
    tr = None
    if p["trainee"]:
        tr = C.trainee(ctx, chemin, C.eclaircir(acc2, 0.15), debut_tr, fin_tr, epaisseur=0.012,
                       queue=0.42, force=26, ease_="sine_inout", residuel=1.6,
                       residuel_couleur=acc2, tete=0.028, nom="TraineeSous", etincelles_n=70)
        # un point lumineux parcourt ensuite la ligne restée allumée
        C.trainee(ctx, chemin, C.eclaircir(acc2, 0.4), ctx.t(0.58), ctx.t(0.92), epaisseur=0.016,
                  queue=0.10, force=30, ease_="sine_inout", tete=0.022, nom="PointLigne")
        haut_titre = info["haut"]
        ctrl2 = [(ext, 0.6, haut_titre - 0.6), (larg_m * 0.4, 0.4, haut_titre + 0.35),
                 (-larg_m * 0.3, 0.3, haut_titre + 0.42), (-ext, 0.5, haut_titre + 0.9)]
        C.trainee(ctx, C.catmull_rom(ctrl2, 200), C.eclaircir(acc, 0.1), ctx.f(0.55), ctx.f(1.9),
                  epaisseur=0.008, queue=0.5, force=18, ease_="sine_inout", nom="ArcDessus",
                  etincelles_n=25)

    def image_passage(x):
        for fr in range(debut_tr, fin_tr + 1):
            if C.point_a(tr["points"], tr["frac"](fr)).x >= x - 0.15:
                return fr
        return fin_tr

    C.animer_lettres(ctx, info, debut=ctx.f(0.2), cadence=min(3.0, 26.0 / max(1, len(info["lettres"]))),
                     mode=p["apparition"], image_lettre=image_passage if tr else None)

    # ---- Reflet qui balaie le chrome ----
    balai = C.lumiere("Balayage", "AREA", (-vw, -3.0, z_titre + 1.2), None, energie=110,
                      couleur_=(1, 1, 1, 1), taille=0.25, taille_y=6.0, ombre=False, diffuse=0.0)
    balai.rotation_euler = (math.radians(65), math.radians(-15), 0)
    C.anim(balai, "location", [(1, (-vw * 1.3, -3.0, z_titre + 1.2), "constant"),
                               (ctx.t(0.55), (-vw * 1.3, -3.0, z_titre + 1.2), "sine_inout"),
                               (ctx.t(0.9), (vw * 1.3, -3.0, z_titre + 1.2))])

    # ---- Sous-titre ----
    if p["sous_titre"]:
        h_lettre = haut_m / info["lignes"] * 0.25
        C.sous_titre_3d(ctx, p["sous_titre"], 0.84 * vw, h_lettre,
                        (0, -0.2, bas_titre - haut_m * 0.30 / info["lignes"] - 0.2 - h_lettre * 1.6),
                        ctx.f(1.35), accent=acc, police_=p["police_sous_titre"])

    # ---- Lumières et fond ----
    C.eclairage_studio(ctx, centre=(0, 0, z_titre), echelle=2.0, accent=acc, accent2=acc2)
    if ctx.decor and p["fond"] == C.FOND_NOIR:
        C.ciel_profond(ctx, p.get("ciel"), centre=(0, 0, z_titre), graine=int(p.get("graine", 7)))
    elif ctx.decor:
        if p["fond"] == "etoile":
            C.etoiles(ctx, nombre=2600, distance=(12, 70), accent=acc, force=4.0)
        C.halo(ctx, (0, 6.0, z_titre), rayon=vw * 1.7, couleur_=acc, force=0.32, ecrasement=0.6)
        _, f_halo = C.halo(ctx, (0.0, 3.0, zl), rayon=vw * 0.9, couleur_=acc2, force=0.22,
                           ecrasement=0.22, nom="HaloLigne")
        C.anim(f_halo, "default_value", [(1, 0.0, "constant"), (debut_tr, 0.0, "sine_inout"),
                                         (fin_tr + 10, 0.22)])
        C.poussieres(ctx, 40, boite=((-vw * 0.7, -4, -vh * 0.45), (vw * 0.7, 5, vh * 0.45)),
                     couleur_=C.eclaircir(acc2, 0.5), force=3.0)

    C.compositeur(ctx, bloom=float(p["bloom"]), seuil=0.9, taille=0.65, vignette=0.28)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
