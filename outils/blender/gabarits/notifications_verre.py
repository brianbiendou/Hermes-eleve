"""Gabarit notifications_verre : cartes de notification en verre dépoli 3D
qui arrivent et s'empilent (icône, titre, texte, heure), sur fond de taches
de couleur et d'étoiles. Option : heure et date d'écran verrouillé en haut.

Exemple de paramètres :
{"cartes": [{"titre": "Ton analyse est prête", "texte": "Découvre qui écrit en premier.",
             "heure": "maintenant", "icone": "C:/chemin/logo.png"}],
 "accent": "#B04BFF", "disposition": "liste", "heure": "21:47", "date": "mardi 14 octobre"}
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
from mathutils import Vector  # noqa: E402

DEFAUTS = {
    "cartes": [
        {"titre": "Nouvelle notification", "texte": "Le texte de la notification tient sur deux lignes au maximum.",
         "heure": "maintenant", "icone": ""},
    ],
    "app": "",                     # nom affiché en petites capitales au-dessus du titre (optionnel)
    "icone": "",                   # icône par défaut de toutes les cartes (png carré)
    "accent": "#7C5CFF",
    "couleurs_fond": ["#7C5CFF", "#2E7BFF", "#FF4FB8"],
    "disposition": "liste",        # "liste" (la plus récente en haut) ou "pile" (style iOS empilé)
    "heure": "",                   # ex. "21:47" : horloge d'écran verrouillé en haut
    "date": "",                    # ex. "mardi 14 octobre"
    "intervalle": 0.85,            # secondes entre deux cartes
    "debut": 0.35,
    "duree": 5.0,
    "teinte_verre": "#FFFFFF",
    "opacite_verre": 0.16,         # voile laiteux du verre (0 = verre clair)
    "fond": "orbes",               # "orbes" ou "etoile"
    "bloom": 0.35,
    "vue": "Khronos PBR Neutral",
    "echantillons": 32,            # le verre coûte cher : 32 suffit (débruitage du lancer de rayons)
    "graine": 6,
}


def mat_verre_depoli(nom, teinte, voile, rugosite=0.32):
    m, nd = C._materiau(nom)
    b = C.principled(nd, base=teinte, transmission=1.0, rugosite=rugosite, ior=1.22,
                     vernis=1.0, vernis_rugosite=0.04, speculaire=0.6)
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], C.melange(teinte, (0.75, 0.78, 0.95, 1), 0.4))
    nd._entree(e.inputs["Strength"], 0.35)
    melange = nd.mix_shader(voile, b.outputs[0], e.outputs[0])
    nd.sortie_materiau(melange)
    m.surface_render_method = "DITHERED"
    m.use_raytrace_refraction = True
    m.thickness_mode = "SLAB"
    return m


def construire(ctx):
    p = ctx.p
    acc = C.couleur(p["accent"])
    ctx.accent = acc
    couls = [C.couleur(c) for c in p["couleurs_fond"]] or [acc]
    C.monde(ctx, fond="etoile", accent=acc, accent2=couls[1 % len(couls)], nebuleuse=0.5,
            eclairage=0.7)

    lentille, d = 50.0, 7.0
    vw, vh = C.taille_visible(ctx, d, lentille)
    cam, vise = C.camera(ctx, (0, -d, 0), (0, 0, 0), lentille, flou=2.8)
    C.anim(cam, "location", [(1, (-0.55, -d * 1.12, -0.35), "sine_inout"), (ctx.n, (0.35, -d * 0.97, 0.15))])
    C.derive(cam, force=0.012, echelle=60, graine=8)

    # ---- Dimensions des cartes ----
    cartes = p["cartes"]
    nb = len(cartes)
    a_app = bool(p["app"])
    a_horloge = bool(p["heure"])

    def dims(W):
        pad, ic = 0.055 * W, 0.135 * W
        t_titre, t_corps, t_app = 0.060 * W, 0.052 * W, 0.036 * W
        Hc = pad * 2 + (t_app * 1.30 if a_app else 0) + t_titre * 1.14 + t_corps * 2.17
        return pad, ic, t_titre, t_corps, t_app, Hc, 0.075 * W, 0.035 * W, 0.022 * W

    W = (0.86 if ctx.portrait else (0.42 if ctx.ratio > 1.2 else 0.70)) * vw
    pad, ic, t_titre, t_corps, t_app, Hc, Rc, gap, ep = dims(W)
    # zone utile : sous l'horloge, au-dessus de la zone basse masquée par l'interface des réseaux
    haut_zone = vh * (0.25 if a_horloge else 0.40)
    bas_zone = -vh * (0.34 if ctx.portrait else 0.42)
    dispo = haut_zone - bas_zone
    besoin = (nb * Hc + (nb - 1) * gap) if p["disposition"] != "pile" else Hc * 1.35
    if besoin > dispo:
        W *= dispo / besoin
        pad, ic, t_titre, t_corps, t_app, Hc, Rc, gap, ep = dims(W)
        besoin = (nb * Hc + (nb - 1) * gap) if p["disposition"] != "pile" else Hc * 1.35
    z_haut = (haut_zone + bas_zone) / 2 + besoin / 2 - Hc / 2

    groupe = C.vide("Notifications")
    groupe.rotation_euler = (math.radians(-4), 0, math.radians(7))
    C.anim(groupe, "rotation_euler", [(1, (math.radians(-6), 0, math.radians(9)), "sine_inout"),
                                      (ctx.n, (math.radians(-2), 0, math.radians(-5)))])

    verre = mat_verre_depoli("Verre", C.couleur(p["teinte_verre"]), float(p["opacite_verre"]))
    f_police_b = C.police("Montserrat-Bold.ttf", "Bold")
    f_police_r = C.police("Montserrat-Medium.ttf", "Medium")
    f_police_s = C.police("Montserrat-SemiBold.ttf", "SemiBold")

    def slot(s):
        """Position, échelle et opacité d'une carte au rang s (0 = la plus récente)."""
        if p["disposition"] == "pile":
            return (Vector((0, 0.10 * s, z_haut - s * 0.16 * Hc)), 0.93 ** s, max(0.0, 1 - 0.38 * s))
        return (Vector((0, 0.015 * s, z_haut - s * (Hc + gap))), 1.0, 1.0)

    f0 = ctx.f(float(p["debut"]))
    pas = max(6, int(round(float(p["intervalle"]) * ctx.fps)))
    arrivees = [f0 + i * pas for i in range(nb)]
    duree_entree = 16

    for i, carte in enumerate(cartes):
        racine = C.vide("Carte%d" % i, parent=groupe)
        fondus = []
        m_v = verre.copy()
        fondus.append(C.ajouter_fondu(m_v))
        corps = C.plaque_arrondie("Verre%d" % i, W, Hc, Rc, ep, biseau=ep * 0.45, materiau=m_v,
                                  parent=racine)
        corps.rotation_euler = (math.radians(90), 0, 0)
        y_txt = -ep / 2 - 0.004
        # icône
        icone = ctx.chemin(carte.get("icone") or p["icone"]) if (carte.get("icone") or p["icone"]) else ""
        xi = -W / 2 + pad + ic / 2
        if icone and os.path.isfile(icone):
            m_i, _, _ = C.mat_image("Icone%d" % i, icone, 1.0, cadrage="centre", rapport_surface=1.0,
                                    rugosite=0.2)
        else:
            m_i = C.mat_emission("Icone%d" % i, acc, 1.2)
        fondus.append(C.ajouter_fondu(m_i))
        ob_i = C.surface_arrondie("Icone%d" % i, ic, ic, ic * 0.24, m_i, n_coin=10, parent=racine)
        ob_i.rotation_euler = (math.radians(90), 0, 0)
        ob_i.location = (xi, y_txt, 0)
        # textes
        x0 = -W / 2 + pad + ic + pad * 0.9
        x1 = W / 2 - pad
        z = Hc / 2 - pad        # lignes posées sur leur ligne de base (TOP_BASELINE)
        m_blanc, fb = C.mat_texte_emissif("TxtBlanc%d" % i, (1, 1, 1, 1), 1.0)
        m_gris, fg = C.mat_texte_emissif("TxtGris%d" % i, (0.78, 0.8, 0.88, 1), 0.85)
        m_doux, fd = C.mat_texte_emissif("TxtDoux%d" % i, (0.93, 0.94, 0.98, 1), 0.95)
        fondus += [fb, fg, fd]

        def ligne(contenu, fonte, taille, base, mat, nom, align="LEFT", x=x0, boite=None, **kw):
            ob = C.texte(contenu, fonte, taille=taille, align=align, align_y="TOP_BASELINE",
                         materiau=mat, parent=racine, nom=nom, boite=boite,
                         debordement="TRUNCATE" if boite else "NONE", **kw)
            ob.rotation_euler = (math.radians(90), 0, 0)
            ob.location = (x, y_txt, base)
            return ob

        if a_app:
            ligne(p["app"].upper(), f_police_s, t_app, z - 0.75 * t_app, m_gris, "App%d" % i,
                  espacement=1.15)
            z -= 1.30 * t_app
        base_titre = z - 0.62 * t_titre
        heure = carte.get("heure", "")
        larg_heure = 0.0
        if heure:
            ob = ligne(heure, f_police_r, t_corps * 0.88, base_titre, m_gris, "Heure%d" % i,
                       align="RIGHT", x=x1)
            mn, mx = C.dimensions_objet(ob)
            larg_heure = (mx.x - mn.x) + pad * 0.6
        ob_t = ligne(carte.get("titre", ""), f_police_b, t_titre, base_titre, m_blanc, "Titre%d" % i,
                     boite=(x1 - x0 - larg_heure, t_titre * 0.5))
        C.limiter_texte(ob_t, 1)
        base_corps = base_titre - 0.52 * t_titre - 0.80 * t_corps
        ob_c = ligne(carte.get("texte", ""), f_police_r, t_corps, base_corps, m_doux, "Corps%d" % i,
                     boite=(x1 - x0, t_corps * 2.3), interligne=1.12)
        C.limiter_texte(ob_c, 2, 1.12)

        # ---- animation : arrivée puis glissements à chaque nouvelle carte ----
        fa = arrivees[i]
        pos0, ech0, _ = slot(0)
        depart = pos0 + Vector((0, -0.8, Hc * 0.10))
        cles_loc = [(1, depart, "constant"), (fa, depart, "back_out"), (fa + duree_entree, pos0)]
        cles_rot = [(1, (math.radians(-28), 0, math.radians(-6)), "constant"),
                    (fa, (math.radians(-28), 0, math.radians(-6)), "back_out"),
                    (fa + duree_entree, (0, 0, 0))]
        cles_ech = [(1, (0.85,) * 3, "constant"), (fa, (0.85,) * 3, "back_out"),
                    (fa + duree_entree, (ech0,) * 3)]
        cles_fondu = [(1, 0.0, "constant"), (fa, 0.0, "sine_out"), (fa + 10, 1.0)]
        for j in range(i + 1, nb):
            s = j - i
            pos, ech, op = slot(s)
            fj = arrivees[j]
            if fj <= cles_loc[-1][0]:
                fj = cles_loc[-1][0] + 1
            prec = cles_loc[-1][1]
            cles_loc[-1] = (cles_loc[-1][0], prec, "sine_inout")
            cles_loc += [(fj, prec, "cubic_out"), (fj + 16, pos)]
            prec_e = cles_ech[-1][1]
            cles_ech[-1] = (cles_ech[-1][0], prec_e, "sine_inout")
            cles_ech += [(fj, prec_e, "sine_inout"), (fj + 16, (ech,) * 3)]
            prec_o = cles_fondu[-1][1]
            cles_fondu[-1] = (cles_fondu[-1][0], prec_o, "sine_inout")
            cles_fondu += [(fj, prec_o, "sine_inout"), (fj + 16, op)]
        C.anim(racine, "location", cles_loc)
        C.anim(racine, "rotation_euler", cles_rot)
        C.anim(racine, "scale", cles_ech)
        for fs in fondus:
            C.anim(fs, "default_value", cles_fondu)

    # ---- Horloge d'écran verrouillé ----
    if a_horloge:
        m_h, fh = C.mat_texte_emissif("Horloge", (0.97, 0.97, 1.0, 1), 1.05)
        z_h = vh * (0.33 if ctx.portrait else 0.34)
        hb = C.texte(p["heure"], C.police("Montserrat-SemiBold.ttf", "SemiBold"), taille=vh * 0.11,
                     align="CENTER", align_y="CENTER", materiau=m_h, nom="Horloge", espacement=0.95)
        hb.rotation_euler = (math.radians(90), 0, 0)
        hb.location = (0, 0.6, z_h)
        C.anim(fh, "default_value", [(1, 0.0, "constant"), (2, 0.0, "sine_out"), (ctx.f(0.5), 1.0)])
        if p["date"]:
            m_d, fdt = C.mat_texte_emissif("Date", (0.9, 0.9, 0.98, 1), 0.9)
            db = C.texte(p["date"], C.police("Montserrat-Medium.ttf", "Medium"), taille=vh * 0.028,
                         align="CENTER", align_y="CENTER", materiau=m_d, nom="Date")
            db.rotation_euler = (math.radians(90), 0, 0)
            db.location = (0, 0.6, z_h + vh * 0.075)
            C.anim(fdt, "default_value", [(1, 0.0, "constant"), (2, 0.0, "sine_out"), (ctx.f(0.5), 1.0)])

    # ---- Lumières et fond ----
    lum = C.eclairage_studio(ctx, centre=(0, 0, z_haut - Hc), echelle=1.5, accent=acc,
                             accent2=couls[1 % len(couls)], force=0.6)
    lum["cle"].data.energy *= 0.5
    if ctx.decor:
        if p["fond"] == "orbes":
            C.fond_orbes(ctx, distance=9.0, couleurs=couls, intensite=0.8, graine=int(p["graine"]))
        C.etoiles(ctx, nombre=1400, distance=(4, 9), accent=acc, force=3.0, ouverture=1.4)
        C.poussieres(ctx, 25, boite=((-vw * 0.7, 0.5, -vh * 0.5), (vw * 0.7, 6, vh * 0.5)),
                     couleur_=C.eclaircir(acc, 0.5), force=2.0, taille=(0.004, 0.01))
    C.compositeur(ctx, bloom=float(p["bloom"]), seuil=1.4, taille=0.6, vignette=0.25)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
