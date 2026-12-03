"""Gabarit personnages_tripo : un ou plusieurs personnages riggés (FBX Tripo,
squelette Mixamo) posés et animés à la main dans un décor de soirée clair.

Les poses se décrivent en rotations autour des axes du MONDE (le personnage
regarde la caméra, côté -Y) : X = pencher en avant / en arrière, Y = incliner
sur le côté, Z = tourner. Les angles sont en degrés.

Exemple de paramètres :
{"duree": 5, "personnages": [
  {"fbx": "../personnages/hoodie/x.fbx", "x": 0.3, "role": "calme"},
  {"fbx": "../personnages/sweat-jaune/y.fbx", "x": -0.3, "role": "deborde"}],
 "camera": {"debut": 3.2, "fin": 2.3}}
"""

import math
import os
import sys

import bpy
from mathutils import Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402

PERSOS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "personnages")

DEFAUTS = {
    "duree": 5.0,
    "personnages": [
        {"fbx": "hoodie", "x": 0.30, "role": "calme"},
        {"fbx": "sweat-jaune", "x": -0.30, "role": "deborde"},
    ],
    "camera": {"debut": 3.4, "fin": 2.5, "lentille": 40.0, "flou": 2.2},
    "mur": "#F3E6D8",
    "sol": "#D9C6B2",
    "guirlande": "#FFC27A",
    "graine": 5,
}


# --------------------------------------------------------------------------
# Chargement et pose
# --------------------------------------------------------------------------

def charger(ctx, ref):
    """Importe un FBX Tripo ; `ref` = chemin ou nom de dossier dans personnages/."""
    chemin = ctx.chemin(ref) if ref.lower().endswith(".fbx") else ""
    if not chemin or not os.path.isfile(chemin):
        dossier = os.path.join(PERSOS, ref)
        fbx = [f for f in os.listdir(dossier) if f.lower().endswith(".fbx")]
        chemin = os.path.join(dossier, fbx[0])
    avant = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=chemin)
    neufs = [o for o in bpy.data.objects if o not in avant]
    arm = next(o for o in neufs if o.type == "ARMATURE")
    for o in neufs:
        if o.type == "MESH":
            o.data.shade_smooth()
    return arm, [o for o in neufs if o.type == "MESH"]


def os_(arm, nom):
    return arm.pose.bones.get("mixamorig:" + nom) or arm.pose.bones.get(nom)


def poser(arm, rotations):
    """rotations = {os: (rx, ry, rz)} en degrés autour des axes du monde,
    appliquées dans le repère de repos de chaque os."""
    rm = arm.matrix_world.to_3x3()
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion()
    for nom, (rx, ry, rz) in rotations.items():
        pb = os_(arm, nom)
        if pb is None:
            continue
        repos = (rm @ pb.bone.matrix_local.to_3x3()).normalized()
        inv = repos.inverted()
        q = Quaternion()
        for axe, ang in (((0, 0, 1), rz), ((0, 1, 0), ry), ((1, 0, 0), rx)):
            if ang:
                q = Quaternion((inv @ Vector(axe)).normalized(), math.radians(ang)) @ q
        pb.rotation_quaternion = q


def cle(arm, fr):
    for pb in arm.pose.bones:
        pb.keyframe_insert("rotation_quaternion", frame=fr)


# Bras en pose A -> bras le long du corps (gauche du personnage = +X monde)
# (la pose A de Tripo n'écarte les bras que d'environ 20 degrés)
BRAS_BAS = {"LeftArm": (4, 14, 0), "RightArm": (4, -14, 0),
            "LeftForeArm": (-12, 2, 0), "RightForeArm": (-12, -2, 0)}


def role_calme(t, d):
    """Celui qui a l’appli : posé, respire, sourit à la caméra, petit hochement."""
    s = math.sin
    r = dict(BRAS_BAS)
    resp = s(t * 2 * math.pi / 3.2)
    r["Spine1"] = (1.2 * resp, 0, 0)
    r["Spine2"] = (0.8 * resp, 0.6 * s(t * 0.9), 0)
    r["Hips"] = (0, 1.5 * s(t * 0.8), 2.0 * s(t * 0.5))
    hoche = math.exp(-((t - d * 0.62) / 0.25) ** 2)
    r["Neck"] = (4 * hoche, 0, 0)
    r["Head"] = (3 * hoche + 1.0 * resp, -3, -6 + 2 * s(t * 0.7))
    # mains détendues, doigts légèrement repliés
    for cote, sg in (("Left", 1), ("Right", -1)):
        for doigt in ("Index", "Middle", "Ring", "Pinky"):
            r[cote + "Hand" + doigt + "2"] = (0, 0, 0)
        r[cote + "Hand"] = (6, 0, sg * 4)
    return r


def role_deborde(t, d):
    """Celui qui note tout partout : nerveux, regarde à gauche à droite, haussement."""
    s = math.sin
    r = dict(BRAS_BAS)
    resp = s(t * 2 * math.pi / 1.9)
    regard = 26 * math.tanh(3 * s(t * 2 * math.pi / 2.4))      # bascule rapide G/D
    hauss = math.exp(-((t - d * 0.7) / 0.3) ** 2)
    r["Spine1"] = (2.0 * resp, 0, 0)
    r["Spine2"] = (1.5 * resp, 0, 4 * s(t * 1.3))
    r["Hips"] = (0, 2.5 * s(t * 1.7), 0)
    r["Neck"] = (0, 0, regard * 0.35)
    r["Head"] = (-4 * hauss, 3 * s(t * 2.1), regard * 0.65)
    r["LeftShoulder"] = (0, -14 * hauss, 0)
    r["RightShoulder"] = (0, 14 * hauss, 0)
    r["LeftArm"] = (4, 14 - 16 * hauss, 0)
    r["RightArm"] = (4, -14 + 16 * hauss, 0)
    r["LeftForeArm"] = (-12 - 50 * hauss, 2, 0)
    r["RightForeArm"] = (-12 - 50 * hauss, -2, 0)
    return r


ROLES = {"calme": role_calme, "deborde": role_deborde}


# --------------------------------------------------------------------------
# Décor : pièce claire, guirlande guinguette floue
# --------------------------------------------------------------------------

def decor(ctx, p, h):
    import bmesh
    mur = C.mat_plastique("Mur", C.couleur(p["mur"]), rugosite=0.9)
    sol = C.mat_plastique("Sol", C.couleur(p["sol"]), rugosite=0.55)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12)
    C.objet_mesh("Sol", bm, sol)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12)
    m = C.objet_mesh("Mur", bm, mur)
    m.rotation_euler = (math.radians(90), 0, 0)
    m.location = (0, 2.2 * h, 0)
    # guirlande : ampoules sur deux arcs, loin derrière -> bokeh
    amp = C.mat_emission("Ampoule", C.couleur(p["guirlande"]), 18.0)
    import random
    rng = random.Random(int(p["graine"]))
    for rang, (y, z0, creux) in enumerate(((1.6 * h, 1.55 * h, 0.22 * h), (1.0 * h, 1.75 * h, 0.3 * h))):
        n = 16
        for i in range(n):
            u = i / (n - 1)
            x = (u - 0.5) * 3.2 * h
            z = z0 - creux * (1 - (2 * u - 1) ** 2)
            bmx = bmesh.new()
            bmesh.ops.create_icosphere(bmx, subdivisions=2, radius=0.018 * h)
            b = C.objet_mesh("Ampoule%d_%d" % (rang, i), bmx, amp, lisse=True)
            b.location = (x + rng.uniform(-0.02, 0.02), y, z)
            C.visible_partout(b, ombre=False)
            if rng.random() < 0.35:
                f = rng.randint(1, ctx.n)
                C.anim(b, "scale", [(max(1, f - 6), (1, 1, 1)), (f, (0.6, 0.6, 0.6)),
                                                       (min(ctx.n, f + 6), (1, 1, 1))])


# --------------------------------------------------------------------------

def construire(ctx):
    p = ctx.p
    persos = []
    for spec in p["personnages"]:
        arm, meshes = charger(ctx, spec["fbx"])
        arm.location.x += float(spec.get("x", 0.0))
        arm.rotation_euler.z += math.radians(float(spec.get("tourne", 0.0)))
        persos.append((arm, meshes, ROLES[spec.get("role", "calme")]))
    bpy.context.view_layer.update()
    zs = [(m.matrix_world @ Vector(c)).z for _, ms, _ in persos for m in ms for c in m.bound_box]
    z0, h = min(zs), max(zs) - min(zs)
    for arm, _, _ in persos:          # pieds au sol z = 0
        arm.location.z -= z0
    decor(ctx, p, h)

    # animation : une clé toutes les 2 images
    for fr in range(1, ctx.n + 1, 2):
        t = (fr - 1) / ctx.fps
        for arm, _, role in persos:
            poser(arm, role(t, ctx.duree))
            cle(arm, fr)

    # lumière douce de fin d'après-midi
    cible = (0, 0, 0.6 * h)
    C.lumiere("Cle", "AREA", (1.4 * h, -2.0 * h, 2.2 * h), cible, energie=260 * h * h,
              couleur_=C.couleur("#FFE9D2"), taille=1.6 * h)
    C.lumiere("Rempl", "AREA", (-2.0 * h, -1.6 * h, 1.2 * h), cible, energie=90 * h * h,
              couleur_=C.couleur("#DDE8FF"), taille=2.4 * h, ombre=False)
    C.lumiere("Contre", "AREA", (0.0, 1.4 * h, 2.0 * h), cible, energie=220 * h * h,
              couleur_=C.couleur(p["guirlande"]), taille=1.2 * h)
    w = bpy.data.worlds.new("Monde")
    ctx.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = C.couleur("#F6EEE6")
    bg.inputs[1].default_value = 0.35

    # caméra : légère poussée vers les deux personnages
    cp = p["camera"]
    cam, vise = C.camera(ctx, (0.15 * h, -cp["debut"] * h, 0.62 * h), (0, 0, 0.55 * h),
                         cp["lentille"], flou=cp.get("flou"))
    C.anim(cam, "location", [(1, (0.15 * h, -cp["debut"] * h, 0.62 * h), "sine_inout"),
                             (ctx.n, (-0.05 * h, -cp["fin"] * h, 0.60 * h))])


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
