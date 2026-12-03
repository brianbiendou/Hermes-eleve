"""EXEMPLE COMPLET de générateur de composition (vidéo de 50 s sur un outil gratuit) : écrit hyperframes/index.html et sons.json.

À copier dans contenu/projets/<slug>/montage/v1/ avec style.css et mixer.py. On garde tel quel ce qui sert à toutes les
vidéos (sous-titres du style, intro choc, éclats, traits de vitesse, glitch, punch-in, ondes, déplacement de la forme,
convention « Voir le rush », sons.json) et on remplace les scènes (S, J, NOMS_SCENES, CLES, SONS) par celles du script.
Entrées : mots-v1.json (transcription de voix-v1.wav) et coupes-v1.json (écrits par nettoyer.py), la caméra dans
hyperframes/assets/ (forme-v1.webm détourée, ou camera-v1.mp4 : adapter la balise <video> en bas du fichier).
Recette : aucun blanc, intro choc dès l'image 0 (éclats de verre, typo énorme mot par mot, traits de vitesse, ondes,
secousses), dynamisme intense (caméra qui dérive, punch-in sur chaque mot fort, transitions fouettées entre les scènes).
"""
import html
import json
import math
import os
import random
import re

ICI = os.path.dirname(os.path.abspath(__file__))
HF = os.path.join(ICI, "hyperframes")
mots = [(m["mot"], m["debut"], m["fin"]) for m in json.load(open(os.path.join(ICI, "mots-v1.json"), encoding="utf-8"))]
DUREE_VIDEO = json.load(open(os.path.join(ICI, "coupes-v1.json"), encoding="utf-8"))["duree"]
FIN_VOIX = mots[-1][2]
DUREE = round(max(FIN_VOIX, DUREE_VIDEO) + 0.33, 2)

T = {}
for m, d, f in mots:
    T.setdefault(re.sub(r"[^\wÀ-ÿ']", "", m).lower(), []).append(d)


def t(mot, n=0):
    return T[mot][n]


def tl_(mot):
    return T[mot][-1]


LAV, TENV, QUN = "l'avoir", "t'envoie", "quelqu'un"


# ---------- convention « Voir le rush » (07/11/2026, outils/montage/CONTRAT-RUSH.md) ----------
# Chaque clip porte data-piste (video|motion|texte|bruits|musique), data-id stable et data-label en français ; les
# éléments animés importants d'une scène portent au moins data-label (lab("…")). Le Studio les lit pour sa timeline
# et tu peux les retirer toi-même. Jamais de tiret cadratin ni demi-cadratin dans un label.
def pistes(piste, ident, label):
    return f' data-piste="{piste}" data-id="{ident}" data-label="{html.escape(label, quote=True)}"'


def lab(label, piste=None):
    return (f' data-piste="{piste}"' if piste else "") + f' data-label="{html.escape(label, quote=True)}"'


# Le nom de chaque scène dans la timeline du Studio (sinon « Scène N » et ses premiers mots).
NOMS_SCENES = {"s1": "Intro choc", "s2": "Le dépôt GitHub", "s3": "La page ressources", "s4": "Les modèles gratuits",
               "s5": "Free LLM API branché à Claude Code", "s6": "La limite et le routeur", "s7": "Le changement de modèle",
               "s8": "La ressource clé en main", "s9": "Carte de fin Commente CLAUDE"}

# ---------- sous-titres ----------
CLES = {"CLAUDE", "CODE", "GRATUITEMENT", "ILLIMITÉ", "GITHUB", "7", "MILLIARDS", "TOKENS", "BIO", "CHATGPT", "GEMINI",
        "GLM", "KIMI", "GROK", "MISTRAL", "QWEN", "FREE", "LLM", "API", "600", "LIMITE", "BASCULER", "NOTE", "CONTEXTE",
        "CLÉ", "MAIN", "INSTAGRAM", "GRATUITS", "MEILLEUR", "SESSION"}


def propre(m):
    return re.sub(r"[.,!]", "", m).upper().replace("?", " ?").strip()


groupes, cur = [], []
for m, d, f in mots:
    txt = propre(m)
    longueur = sum(len(propre(x[0])) + 1 for x in cur) + len(txt)
    if cur and (len(cur) >= 3 or longueur > 16 or re.search(r"[.,?!]$", cur[-1][0]) or len(txt) >= 11):
        groupes.append(cur)
        cur = []
    cur.append((m, d, f))
    if len(txt) >= 11:
        groupes.append(cur)
        cur = []
if cur:
    groupes.append(cur)
caps_html, caps_js = [], []
for g, grp in enumerate(groupes):
    debut = grp[0][1]
    fin = groupes[g + 1][0][1] if g + 1 < len(groupes) else DUREE
    spans = []
    for j, (m, d, f) in enumerate(grp):
        txt = propre(m)
        cle = re.sub(r"[^A-Z0-9ÉÈ]", "", txt) in CLES
        sid = f"w{g}_{j}"
        spans.append(f'<span id="{sid}" class="{"k" if cle else "g"}">{html.escape(txt)}</span>')
        caps_js.append(f'tl.set("#{sid}",{{color:"#FDFBF9"}},{d:.3f});tl.set("#{sid}",{{color:"{"#61A6FC" if cle else "#8A8A8A"}"}},{min(f, fin) - 0.001:.3f});')
    texte_cap = " ".join(propre(m) for m, _, _ in grp)
    caps_html.append(f'<div id="cap{g}" class="clip cap" data-start="{debut:.3f}" data-duration="{fin - debut:.3f}" data-track-index="20"'
                     f'{pistes("texte", f"cap{g}", f"Sous-titre « {texte_cap} »")}><div class="pill">{" ".join(spans)}</div></div>')


# ---------- éléments ----------
def logo(nom, taille, extra=""):
    return f'<img src="assets/logos/{nom}.svg" style="width:{taille}px;height:{taille}px;{extra}">'


MASCOTTE = ('<svg viewBox="0 0 12 8" shape-rendering="crispEdges" width="100%" height="100%"><g fill="#D97757">'
            '<rect x="1" y="0" width="10" height="5"/><rect x="0" y="2" width="1" height="1.4"/><rect x="11" y="2" width="1" height="1.4"/>'
            '<rect x="2" y="5" width="1" height="2"/><rect x="4" y="5" width="1" height="2"/><rect x="7" y="5" width="1" height="2"/>'
            '<rect x="9" y="5" width="1" height="2"/></g><g fill="#161518"><rect x="3" y="1.4" width="1" height="1.6"/>'
            '<rect x="8" y="1.4" width="1" height="1.6"/></g></svg>')
CURSEUR = ('<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M4 2 L4 20 L9 15 L12.5 22 L15.5 20.6 L12 13.8 L19 13.8 Z" '
           'fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>')
CHECK = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M5 12.5 L10 17.5 L19 7" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
LIEN = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>'
CLE = '<svg viewBox="0 0 24 24" width="100%" height="100%"><circle cx="7.5" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M11.7 12 H21 M17.5 12 V15.5 M20.5 12 V14.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>'
LIVRE = '<svg viewBox="0 0 16 16" width="100%" height="100%"><path fill="#57606a" d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z"/></svg>'
ETOILE = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" fill="#E3B341"/></svg>'

rnd = random.Random(7)
# éclats de verre (première image)
eclats = []
for k in range(38):
    cx, cy = rnd.uniform(-40, 1120), rnd.uniform(-40, 1960)
    pts = []
    n = rnd.choice([3, 3, 4])
    r = rnd.uniform(50, 190)
    a0 = rnd.uniform(0, 6.28)
    for j in range(n):
        a = a0 + j * 6.283 / n + rnd.uniform(-0.5, 0.5)
        rr = r * rnd.uniform(0.5, 1.2)
        pts.append(f"{cx + rr * math.cos(a):.0f},{cy + rr * math.sin(a):.0f}")
    dx, dy = cx - 540, cy - 900
    L = math.hypot(dx, dy) + 1
    eclats.append((k, " ".join(pts), dx / L * rnd.uniform(380, 900), dy / L * rnd.uniform(380, 900), rnd.uniform(-160, 160), rnd.uniform(0.55, 0.95), cx, cy))
ECLATS = "".join(f'<polygon id="ec{k}" points="{p}" style="transform-origin:{cx:.0f}px {cy:.0f}px"/>' for k, p, _, _, _, _, cx, cy in eclats)
# traits de vitesse (manga)
traits = []
for k in range(64):
    a = k * 6.2832 / 64 + rnd.uniform(-0.03, 0.03)
    r0 = rnd.uniform(380, 520)
    w = rnd.uniform(0.006, 0.016)
    p = [(540 + r0 * math.cos(a), 600 + r0 * math.sin(a)), (540 + 1500 * math.cos(a - w), 600 + 1500 * math.sin(a - w)),
         (540 + 1500 * math.cos(a + w), 600 + 1500 * math.sin(a + w))]
    traits.append(" ".join(f"{x:.0f},{y:.0f}" for x, y in p))
VITESSE = "".join(f'<polygon points="{p}"/>' for p in traits)

S = {}
s2, s3, s4, s5 = t(QUN), t("le"), t("et"), t("ça", 1)
s6, s7, s8, s9 = t("dès"), t("et", 3), t("tout", 2), t("tu", 2)

# S1 intro choc
S["s1"] = (0.0, s2, f'''
  <div id="infg" class="infg">∞</div>
  <div id="term0" class="card sombre" style="left:110px;top:420px;width:860px;height:430px;">
    <div class="tbar"><i class="d r"></i><i class="d y"></i><i class="d g"></i><span>~/mon-projet</span><span class="tlogo">{logo("claude-color", 40)}</span></div>
    <div class="tcorps"><div class="tl"><b class="prompt">&gt;</b> <span id="ty0"></span></div><div class="tl ok"><b class="pt">●</b> <span id="ty1"></span></div><div class="tl ok"><b class="pt">●</b> <span id="ty2"></span></div></div>
  </div>
  <div class="hrow" style="top:110px;"><span id="hw0" class="hw">TU</span> <span id="hw1" class="hw">PEUX</span> <span id="hw2" class="hw">MAINTENANT</span></div>
  <div class="hrow" style="top:205px;"><span id="hw3" class="hw">UTILISER</span></div>
  <div class="hrow big" style="top:300px;"><span id="hw4" class="hw orange">CLAUDE</span> <span id="hw5" class="hw orange">CODE</span></div>
  <div id="masc1" class="masc" style="left:880px;top:190px;width:150px;height:100px;">{MASCOTTE}</div>
  <div class="hrow" style="top:500px;"><span id="hw6" class="hw">ENTIÈREMENT</span></div>
  <div id="grat" class="gratuit" style="top:600px;"{lab("« GRATUITEMENT » géant", "texte")}>GRATUITEMENT</div>
  <div id="ex1" class="excl" style="left:40px;top:610px;">!!</div><div id="ex2" class="excl" style="left:950px;top:610px;">!!</div>
  <div class="hrow" style="top:810px;"><span id="hw7" class="hw">AVEC</span> <span id="hw8" class="hw">UN</span> <span id="hw9" class="hw">USAGE</span></div>
  <div class="hrow big2" style="top:900px;"><span id="hw10" class="hw">QUASI</span> <span id="hw11" class="hw bleu">ILLIMITÉ</span></div>
  <div id="prix" class="tampon vert" style="left:24px;top:1340px;">0 €</div>
''')

# S2 GitHub
S["s2"] = (s2, s3, f'''
  <div id="repo" class="card" style="left:60px;top:110px;width:960px;height:990px;"><img id="repoi" src="assets/repo-x4.png" style="position:absolute;left:0;top:0;width:960px;transform-origin:0 0;">
    <div id="masque2" style="position:absolute;left:684px;top:762px;width:276px;height:34px;background:#FFFFFF;"></div>
    <div id="surl" class="surl" style="left:150px;top:138px;width:520px;height:80px;"></div>
    <svg id="cer2" class="geste" width="960" height="990" style="left:0;top:0;"><ellipse id="cer2p" cx="160" cy="250" rx="160" ry="62" fill="none" stroke="#268EFC" stroke-width="7" stroke-linecap="round"/></svg>
  </div>
  <div id="gh" class="rond" style="left:870px;top:55px;width:150px;height:150px;"{lab("Logo GitHub qui tourne")}>{logo("github", 96)}</div>
  <div id="c7" style="left:40px;top:1290px;width:520px;">
    <div class="gros"><span id="c7n">+7</span></div>
    <div id="c7m" class="sousgros">MILLIARDS</div>
    <div id="c7t" class="petitgros">de tokens</div>
    <div id="c7g" class="badge vertb" style="left:250px;top:300px;">gratuits</div>
    <div id="c7mo" class="etiq" style="left:0;top:300px;">/ mois</div>
  </div>
''')

S["s3"] = (s3, s4, f'''
  <div id="nav" class="card" style="left:90px;top:120px;width:900px;height:960px;">
    <div class="navbar"><i class="d r"></i><i class="d y"></i><i class="d g"></i><div class="url"><span class="cad">{LIEN}</span><span id="urlt"></span></div><div id="urlok" class="okrond">{CHECK}</div></div>
    <div style="position:absolute;left:0;top:96px;width:900px;height:864px;overflow:hidden;"><img id="resi" src="assets/ressources.png" style="position:absolute;left:0;top:0;width:900px;"></div>
    <div id="cur3" class="curseur" style="left:640px;top:600px;width:64px;height:64px;">{CURSEUR}</div>
  </div>
  <div id="bio" class="badge bleub" style="left:600px;top:1320px;"><span class="ico">{LIEN}</span>lien en bio</div>
''')

TUILES = [("openai", "ChatGPT", "chatgpt"), ("gemini-color", "Gemini", "gemini"), ("zhipu-color", "GLM", "glm"),
          ("kimi", "Kimi", "kimi"), ("grok", "Grok", "grok"), ("mistral-color", "Mistral", "mistral"), ("qwen-color", "Qwen", "qwen")]
POS4 = [(55, 120), (395, 120), (735, 120), (55, 430), (395, 430), (735, 430), (55, 740)]
tu = "".join(f'<div id="tu{k}" class="tuile" style="left:{x}px;top:{y}px;">{logo(f, 130)}<b>{nom}</b></div>' for k, ((f, nom, _), (x, y)) in enumerate(zip(TUILES, POS4)))
S["s4"] = (s4, s5, f'''
  <div id="modt" class="titre" style="top:150px;">Modèles <span class="bleu">gratuits</span></div>
  <div id="mods" class="card" style="left:40px;top:300px;width:1000px;height:420px;"><img src="assets/models.png" style="position:absolute;left:-80px;top:-160px;width:1160px;"></div>
  {tu}
  <div id="tu7" class="tuile large" style="left:395px;top:740px;"><b>+ plein d'autres</b><div class="pts"><i id="pa0"></i><i id="pa1"></i><i id="pa2"></i></div></div>
  <div id="ring4" class="anneau" style="left:45px;top:110px;width:310px;height:300px;"></div>
''')

NOEUDS = [("openai", 540, 210), ("gemini-color", 840, 385), ("zhipu-color", 840, 735), ("kimi", 540, 910), ("mistral-color", 240, 735), ("qwen-color", 240, 385)]
traits5 = "".join(f'<path id="tr{k}" d="M540 560 L{x} {y}" stroke="#268EFC" stroke-width="6" stroke-linecap="round"/>' for k, (_, x, y) in enumerate(NOEUDS))
noeuds = "".join(f'<div id="nd{k}" class="noeud" style="left:{x - 70}px;top:{y - 70}px;">{logo(f, 80)}</div>' for k, (f, x, y) in enumerate(NOEUDS))
S["s5"] = (s5, s6, f'''
  <div id="nomw" style="left:0;top:0;width:1080px;height:1120px;">
    <div class="titre" style="top:150px;"><span id="n1">Free</span> <span id="n2" class="bleu">LLM</span> <span id="n3">API</span></div>
    <div id="nomc" class="card" style="left:110px;top:430px;width:860px;height:300px;">
      <div class="repoligne"><span class="livre">{LIVRE}</span><span class="own">tashfeenahmed /</span></div>
      <div class="reponom">freellmapi <em>Public</em></div>
      <div id="etoiles" class="etoiles"><span class="et">{ETOILE}</span>48.2k étoiles</div>
    </div>
    <div id="mit" class="etiq" style="left:640px;top:780px;">open source</div>
  </div>
  <div id="hub" style="left:0;top:0;width:1080px;height:1120px;">
    <svg width="1080" height="1120" style="left:0;top:0;">{traits5}<circle id="orb" cx="540" cy="560" r="230" fill="none" stroke="#268EFC" stroke-width="5" stroke-dasharray="2 18" stroke-linecap="round"/></svg>
    {noeuds}
    <div id="cc" class="rondcc" style="left:400px;top:420px;width:280px;height:280px;"><div style="width:170px;height:114px;">{MASCOTTE}</div><b>Claude Code</b></div>
  </div>
  <div id="conf" class="card" style="left:110px;top:260px;width:860px;height:560px;">
    <div class="confh">Configuration</div>
    <div class="confl"><span class="cico">{logo("claude-color", 56)}</span><b>Claude Code</b><span class="fleche">→</span><b>Free LLM API</b><div id="tog" class="tog"><i id="togk"></i></div></div>
    <div class="confl"><span class="cico">{logo("openai", 52)}</span><b>600+ modèles gratuits</b><div id="tog2" class="tog"><i id="togk2"></i></div></div>
    <div id="confok" class="tampon vert" style="left:250px;top:390px;font-size:64px;">C'est prêt</div>
  </div>
  <div id="c600" style="left:40px;top:1300px;width:520px;">
    <div class="gros"><span class="bleuc">+</span><span id="c600n">0</span></div>
    <div id="c600m" class="sousgros">MODÈLES IA</div>
    <div id="c600g" class="badge vertb" style="left:0;top:300px;">gratuits</div>
  </div>
''')

LIGNES = [("1", "Groq · GPT-OSS 120B", "429, passé", "jaune"), ("2", "Cerebras · Qwen3 235B", "200", "vert"),
          ("3", "Cloudflare · GLM-4.7", "en attente", "gris"), ("4", "Mistral · Large 3", "en attente", "gris")]
rows = "".join(f'<div id="rw{k}" class="rw"><i>{n}</i><b>{nm}</b><span id="st{k}" class="st {c}">{st}</span></div>' for k, (n, nm, st, c) in enumerate(LIGNES))
S["s6"] = (s6, s7, f'''
  <div id="lim" class="card" style="left:90px;top:130px;width:900px;height:330px;">
    <div class="limh">{logo("claude-color", 70)}<b>Claude Code</b><span id="limp">0 %</span></div>
    <div class="liml">Limite d'usage</div>
    <div class="limb"><i id="limi"></i></div>
  </div>
  <div id="atteinte" class="tampon rouge" style="left:430px;top:80px;">LIMITE ATTEINTE</div>
  <div id="chain" class="card sombre" style="left:90px;top:520px;width:900px;height:560px;">
    <div class="chh"><i class="pv"></i>Routeur Free LLM API<span id="swi">bascule…</span></div>
    {rows}
    <div id="ring6" class="anneau" style="left:14px;top:228px;width:872px;height:108px;border-radius:24px;"></div>
    <div id="cur6" class="curseur" style="left:760px;top:150px;width:56px;height:56px;">{CURSEUR}</div>
  </div>
  <div id="sess" class="badge vertb" style="left:600px;top:1340px;"><i class="pv blanc"></i>session continue</div>
''')

S["s7"] = (s7, s8, f'''
  <div id="mA" class="modele" style="left:110px;top:170px;">{logo("claude-color", 150)}<b>Claude</b></div>
  <div id="mB" class="modele" style="left:690px;top:170px;">{logo("zhipu-color", 150)}<b>GLM</b><div id="ajour" class="okrond grand">{CHECK}</div></div>
  <svg id="arc7" class="geste" width="1080" height="600" style="left:0;top:0;"><path id="arc7p" d="M400 300 C 470 200, 610 200, 680 300" fill="none" stroke="#268EFC" stroke-width="8" stroke-linecap="round"/><path id="arc7h" d="M650 286 L682 304 L690 268" fill="none" stroke="#268EFC" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>
  <div id="note" class="note" style="left:250px;top:560px;width:580px;">
    <b>Note de passation</b>
    <div id="nl0"><em>OBJECTIF</em>Monter la vidéo toute seule</div>
    <div id="nl1"><em>FAIT</em>Script écrit, rush nettoyé</div>
    <div id="nl2"><em>ENSUITE</em>Caler les sous-titres</div>
  </div>
  <div id="ctx" class="badge vertb" style="left:640px;top:530px;">contexte à jour</div>
''')

S["s8"] = (s8, s9, f'''
  <div id="page" class="card" style="left:70px;top:110px;width:940px;height:900px;"><img id="pagei" src="assets/ressources.png" style="position:absolute;left:0;top:0;width:940px;"></div>
  <svg id="cer8" class="geste" width="1080" height="1100" style="left:0;top:0;"><ellipse id="cer8p" cx="320" cy="440" rx="270" ry="85" fill="none" stroke="#268EFC" stroke-width="8" stroke-linecap="round"/></svg>
  <div id="cleb" class="badge bleub" style="left:610px;top:60px;"><span class="ico">{CLE}</span>clé en main</div>
  <div id="kit" class="card" style="left:200px;top:640px;width:680px;height:200px;"><div class="kit"><div class="kitm">{MASCOTTE}</div><div><b>Free LLM API</b><span>prêt à brancher</span></div></div></div>
  <div id="cur8" class="curseur" style="left:700px;top:900px;width:70px;height:70px;">{CURSEUR}</div>
  <div id="sess8" class="badge vertb" style="left:40px;top:1300px;"><i class="pv blanc"></i>session continue</div>
  <div id="limt" class="limtombe" style="left:60px;top:1450px;"><span>limite</span><div class="limb petit"><i style="width:100%;background:#E4464B;"></i></div></div>
''')

S["s9"] = (s9, DUREE, f'''
  <div id="cmt" class="titre" style="top:110px;">Commente</div>
  <div id="claudeb" class="motcta" style="top:250px;">CLAUDE</div>
  <div id="champ" class="champ" style="left:70px;top:560px;width:940px;">
    <div class="av">{logo("instagram", 48, "filter:invert(1);")}</div>
    <div class="saisie"><span id="ph">Ajouter un commentaire</span><span id="tape"></span><i id="car9" class="car"></i></div>
    <div id="pub" class="pub">Publier</div>
  </div>
  <div id="ig" class="rond" style="left:900px;top:470px;width:120px;height:120px;">{logo("instagram", 70)}</div>
  <div id="dm" class="dm" style="left:250px;top:800px;width:760px;"><div class="dmh">Message privé</div><div class="dmb">Le lien de Free LLM API</div></div>
''')

# ---------- timeline ----------
J = []
a = J.append
BC, BR, BL = (300, 1270), (565, 1270), (35, 1270)
MOUV = [(s2, BR), (s3, BL), (s4, BC), (s5, BR), (s6, BL), (s7, BC), (s8, BR), (s9, BC)]
a(f'tl.set("#formew",{{x:{BC[0]},y:{BC[1]}}},0);')
a('tl.fromTo("#formew",{y:1500,rotation:-6},{y:1270,rotation:0,duration:0.45,ease:"back.out(1.6)"},0);')
for k, (tm, (x, y)) in enumerate(MOUV):
    rot = -5 if k % 2 else 5
    a(f'tl.to("#formew",{{x:{x},y:{y},rotation:{rot},duration:0.32,ease:"power3.out"}},{tm:.3f});tl.to("#formew",{{rotation:0,duration:0.35,ease:"back.out(2.5)"}},{tm + 0.32:.3f});')
a(f'tl.to("#formew",{{y:2000,duration:0.25,ease:"power3.in"}},{DUREE_VIDEO - 0.26:.3f});')

# caméra : dérive lente par scène, punch-in sur les mots forts, secousses, transitions fouettées
bornes = [0.0, s2, s3, s4, s5, s6, s7, s8, s9, DUREE]
for k in range(len(bornes) - 1):
    d0, d1 = bornes[k], bornes[k + 1]
    a(f'tl.fromTo("#cam",{{scale:1,rotation:{-0.6 if k % 2 else 0.6}}},{{scale:1.045,rotation:0,duration:{d1 - d0 - 0.02:.3f},ease:"none",immediateRender:{"true" if k == 0 else "false"}}},{d0:.3f});')
for b in [s3, s4, s5, s6, s7, s8, s9]:
    a(f'tl.to("#whip",{{x:-170,filter:"blur(14px)",duration:0.12,ease:"power2.in"}},{b - 0.12:.3f});')
    a(f'tl.fromTo("#whip",{{x:190,filter:"blur(14px)"}},{{x:0,filter:"blur(0px)",duration:0.2,ease:"power3.out",immediateRender:false}},{b:.3f});')
    a(f'tl.fromTo("#flash",{{opacity:0.55}},{{opacity:0,duration:0.14,ease:"power1.out",immediateRender:false}},{b:.3f});')
PUNCH = [t("claude"), t("gratuitement"), t("illimité"), t("github"), t("7"), t("gratuits"), t("bio"), t("chatgpt"), t("qwen"),
         t("api"), t("600"), t("simple"), t("atteinte"), t("meilleur"), t("note"), t("contexte"), t("clé"), t("tombe"),
         t("claude", 3), t(TENV)]
for p in sorted(PUNCH):
    a(f'tl.fromTo("#punch",{{scale:1.075}},{{scale:1,duration:0.32,ease:"power3.out",immediateRender:false}},{p:.3f});')
SECOUSSES = [t("claude"), t("gratuitement"), t("illimité"), t("7"), t("600"), t("atteinte"), t("claude", 3)]
for s in SECOUSSES:
    for j, (dx, dy) in enumerate([(16, -8), (-13, 9), (10, -6), (-7, 4), (4, -2), (0, 0)]):
        a(f'tl.set("#punch",{{x:{dx},y:{dy}}},{s + j * 0.034:.3f});')
# traits de vitesse et ondes
VIT = [(t("claude"), 0.6), (t("gratuitement"), 0.7), (t("illimité"), 0.6), (t("600"), 0.6), (t("atteinte"), 0.6), (t("claude", 3), 0.8)]
for s, d in VIT:
    a(f'tl.set("#sl",{{opacity:1}},{s:.3f});tl.fromTo("#sl",{{scale:1.18}},{{scale:1,duration:{d:.2f},ease:"power2.out",immediateRender:false}},{s:.3f});')
    for j, r in enumerate([0, 2.5, -2, 3, -1.5, 1]):
        a(f'tl.set("#sl",{{rotation:{r}}},{s + j * 0.07:.3f});')
    a(f'tl.to("#sl",{{opacity:0,duration:0.15}},{s + d:.3f});')
ONDES = [(t("claude"), 540, 400), (t("gratuitement"), 540, 680), (t("illimité"), 700, 980), (t("7"), 200, 1400), (t("bio"), 760, 1360),
         (t("api"), 540, 230), (t("600"), 200, 1400), (t("atteinte"), 640, 120), (t("meilleur"), 540, 800), (t("contexte"), 780, 330),
         (t("clé"), 760, 100), (t("claude", 3), 540, 350)]
for k, (s, x, y) in enumerate(ONDES):
    for j in range(3):
        a(f'tl.set("#on{j}",{{attr:{{cx:{x},cy:{y}}}}},{s:.3f});tl.fromTo("#on{j}",{{attr:{{r:20}},opacity:0.9}},{{attr:{{r:{260 + j * 90}}},opacity:0,duration:{0.5 + j * 0.12:.2f},ease:"power2.out",immediateRender:false}},{s + j * 0.07:.3f});')
# éclats de verre + flash à la première image
a('tl.fromTo("#flash",{opacity:1},{opacity:0,duration:0.16,ease:"power1.out"},0);')
for k, p, dx, dy, rot, dur, cx, cy in eclats:
    a(f'tl.fromTo("#ec{k}",{{x:0,y:0,rotation:0,opacity:0.95}},{{x:{dx:.0f},y:{dy:.0f},rotation:{rot:.0f},opacity:0,duration:{dur:.2f},ease:"power2.out"}},0);')
# glitch au passage du hook à la suite
g0 = s2 - 0.1
a(f'tl.set("#stage",{{filter:"url(#gl)"}},{g0:.3f});tl.set("#glr",{{attr:{{dx:18}}}},{g0:.3f});tl.set("#glc",{{attr:{{dx:-18}}}},{g0:.3f});')
a(f'tl.set("#glr",{{attr:{{dx:-12}}}},{g0 + 0.067:.3f});tl.set("#glc",{{attr:{{dx:12}}}},{g0 + 0.067:.3f});tl.set("#glr",{{attr:{{dx:10}}}},{g0 + 0.133:.3f});tl.set("#glc",{{attr:{{dx:-14}}}},{g0 + 0.133:.3f});')
a(f'tl.set("#stage",{{filter:"none"}},{g0 + 0.2:.3f});tl.set(".bord",{{opacity:1}},{g0:.3f});tl.set(".bord",{{opacity:0}},{g0 + 0.2:.3f});')
a(f'tl.fromTo("#tranche",{{opacity:1,x:-40}},{{opacity:1,x:40,duration:0.2,ease:"none",immediateRender:false}},{g0:.3f});tl.set("#tranche",{{opacity:0}},{g0 + 0.2:.3f});')

# S1 : mots qui claquent
a('tl.fromTo("#term0",{opacity:0,scale:0.6,rotation:-6},{opacity:1,scale:1,rotation:0,duration:0.22,ease:"back.out(1.8)"},0.0);')
a('taper("ty0","claude",0.15,0.25);taper("ty1","Fichier modifié : app/page.tsx",0.45,0.45);taper("ty2","Tests verts",0.95,0.25);')
a(f'tl.to("#term0",{{scale:0.15,rotation:25,opacity:0,y:300,duration:0.22,ease:"power3.in"}},{t("claude") - 0.18:.3f});')
HW = [("tu", 0), ("peux", 0), ("maintenant", 0), ("utiliser", 0), ("claude", 0), ("code", 0), ("entièrement", 0), None, ("avec", 0), ("un", 0), ("usage", 0), ("quasi", 0), ("illimité", 0)]
k = 0
for item in HW:
    if item is None:
        continue
    w_, n_ = item
    tm = max(0.0, t(w_, n_) - 0.03)
    grand = w_ in ("claude", "code", "illimité")
    a(f'tl.fromTo("#hw{k}",{{opacity:0,scale:{2.4 if grand else 1.7},y:{-30 if grand else -14}}},{{opacity:1,scale:1,y:0,duration:{0.2 if grand else 0.14},ease:"{"back.out(2.2)" if grand else "power3.out"}"}},{tm:.3f});')
    k += 1
a(f'tl.fromTo("#masc1",{{opacity:0,y:120,rotation:-30}},{{opacity:1,y:0,rotation:8,duration:0.3,ease:"back.out(2.6)"}},{t("code"):.3f});tl.to("#masc1",{{yPercent:-14,duration:0.16,yoyo:true,repeat:17,ease:"sine.inOut"}},{t("code") + 0.3:.3f});')
a(f'tl.fromTo("#grat",{{opacity:0,scale:2.6,rotation:-14}},{{opacity:1,scale:1,rotation:-4,duration:0.24,ease:"back.out(2)"}},{t("gratuitement") - 0.03:.3f});')
a(f'tl.to("#grat",{{scale:1.06,duration:0.22,yoyo:true,repeat:5,ease:"sine.inOut"}},{t("gratuitement") + 0.3:.3f});')
for e, r in (("#ex1", -12), ("#ex2", 12)):
    a(f'tl.fromTo("{e}",{{opacity:0,scale:0.2,rotation:{r * 3}}},{{opacity:1,scale:1,rotation:{r},duration:0.22,ease:"back.out(3)"}},{t("gratuitement") + 0.05:.3f});tl.to("{e}",{{rotation:{-r},duration:0.12,yoyo:true,repeat:9,ease:"sine.inOut"}},{t("gratuitement") + 0.3:.3f});')
a(f'tl.fromTo("#prix",{{opacity:0,scale:1.8,rotation:-20}},{{opacity:1,scale:1,rotation:-8,duration:0.22,ease:"back.out(2)"}},{t("gratuitement") + 0.15:.3f});')
a(f'tl.fromTo("#infg",{{opacity:0,scale:0.3,rotation:-40}},{{opacity:0.16,scale:1,rotation:0,duration:0.4,ease:"back.out(1.8)"}},{t("illimité") - 0.03:.3f});tl.to("#infg",{{rotation:12,scale:1.08,duration:0.6,ease:"none"}},{t("illimité") + 0.4:.3f});')

# S2
a(f'tl.fromTo("#repo",{{opacity:0,scale:0.7,y:60}},{{opacity:1,scale:1,y:0,duration:0.24,ease:"back.out(1.6)"}},{s2:.3f});')
a(f'tl.fromTo("#gh",{{opacity:0,scale:0.3,rotation:-40}},{{opacity:1,scale:1,rotation:-6,duration:0.3,ease:"back.out(2.4)"}},{t("github"):.3f});tl.to("#gh",{{rotation:6,duration:0.3,yoyo:true,repeat:9,ease:"sine.inOut"}},{t("github") + 0.3:.3f});')
a(f'tl.fromTo("#repoi",{{scale:1,x:0,y:0}},{{scale:1.6,x:0,y:-38,duration:0.45,ease:"power2.out",immediateRender:false}},{t("construire"):.3f});')
a(f'trace("cer2p",{t("outil"):.3f},0.3);tl.set("#masque2",{{opacity:0}},{t("construire"):.3f});')
a(f'tl.to("#cer2",{{opacity:0,duration:0.12}},{t("donne") - 0.12:.3f});')
a(f'tl.to("#repoi",{{scale:2.8,x:-1782,y:-592,duration:0.5,ease:"power2.inOut"}},{t("donne"):.3f});')
a(f'tl.fromTo("#surl",{{scaleX:0}},{{scaleX:1,duration:0.4,ease:"power1.inOut"}},{t("7"):.3f});')
a(f'tl.to("#repoi",{{y:-640,duration:2.0,ease:"none"}},{t("7") + 0.3:.3f});tl.to("#surl",{{y:-48,duration:2.0,ease:"none"}},{t("7") + 0.3:.3f});')
a(f'tl.fromTo("#c7n",{{opacity:0,scale:2.6}},{{opacity:1,scale:1,duration:0.22,ease:"back.out(2.2)"}},{t("7"):.3f});')
a(f'taper("c7m","MILLIARDS",{t("milliards"):.3f},0.25);')
a(f'tl.fromTo("#c7t",{{opacity:0,y:20}},{{opacity:1,y:0,duration:0.18,ease:"power2.out"}},{t("tokens"):.3f});')
a(f'tl.fromTo("#c7g",{{opacity:0,scale:0.5,rotation:-10}},{{opacity:1,scale:1,rotation:-4,duration:0.24,ease:"back.out(2.2)"}},{t("gratuits"):.3f});')
a(f'tl.fromTo("#c7mo",{{opacity:0,scale:0.5,rotation:10}},{{opacity:1,scale:1,rotation:4,duration:0.24,ease:"back.out(2.2)"}},{t("mois"):.3f});')

# S3
a(f'tl.fromTo("#nav",{{opacity:0,scale:0.8,y:40}},{{opacity:1,scale:1,y:0,duration:0.22,ease:"back.out(1.7)"}},{s3:.3f});')
a(f'taper("urlt","monsite.fr/ressources",{t("lien"):.3f},0.6);')
a(f'tl.fromTo("#resi",{{y:0}},{{y:-260,duration:1.3,ease:"power2.inOut"}},{t(LAV):.3f});')
a(f'tl.fromTo("#urlok",{{opacity:0,scale:0.3}},{{opacity:1,scale:1,duration:0.22,ease:"back.out(3)"}},{t("déjà"):.3f});')
a(f'tl.fromTo("#cur3",{{opacity:0,x:200,y:200}},{{opacity:1,x:0,y:0,duration:0.4,ease:"power2.out"}},{t(LAV):.3f});tl.to("#cur3",{{x:-300,y:-520,duration:0.5,ease:"power2.inOut"}},{t("est"):.3f});tl.to("#cur3",{{scale:0.8,duration:0.07,yoyo:true,repeat:1}},{t("déjà") - 0.05:.3f});')
a(f'tl.fromTo("#bio",{{opacity:0,scale:0.4,rotation:-12}},{{opacity:1,scale:1,rotation:-4,duration:0.26,ease:"back.out(2.4)"}},{t("dans"):.3f});')
a(f'tl.to("#bio",{{y:-16,duration:0.16,yoyo:true,repeat:3,ease:"sine.inOut"}},{t("bio"):.3f});')

# S4
a(f'tl.fromTo("#mods",{{opacity:0,scale:0.8,filter:"blur(12px)"}},{{opacity:1,scale:1,filter:"blur(0px)",duration:0.2,ease:"power2.out"}},{s4:.3f});')
a(f'tl.fromTo("#modt",{{opacity:0,scale:1.6}},{{opacity:1,scale:1,duration:0.2,ease:"back.out(2)"}},{t("modèles"):.3f});')
a(f'tl.to("#mods",{{opacity:0.15,scale:0.92,filter:"blur(6px)",duration:0.25,ease:"power2.out"}},{t("chatgpt"):.3f});tl.to("#modt",{{opacity:0,duration:0.12}},{t("chatgpt"):.3f});')
for k, c in enumerate(["chatgpt", "gemini", "glm", "kimi", "grok", "mistral", "qwen"]):
    tm = t(c)
    x, y = POS4[k]
    a(f'tl.fromTo("#tu{k}",{{opacity:0,scale:0.3,rotation:{-12 if k % 2 else 12},y:40}},{{opacity:1,scale:1,rotation:0,y:0,duration:0.24,ease:"back.out(2.2)"}},{tm - 0.02:.3f});')
    if k == 0:
        a(f'tl.fromTo("#ring4",{{opacity:0,x:{x - 55},y:{y - 120},scale:1.2}},{{opacity:1,x:{x - 55},y:{y - 120},scale:1,duration:0.22,ease:"back.out(2)"}},{tm:.3f});')
    else:
        a(f'tl.to("#ring4",{{x:{x - 55},y:{y - 120},duration:0.2,ease:"power3.out"}},{tm:.3f});')
        a(f'tl.to("#tu{k - 1}",{{scale:0.94,duration:0.15}},{tm:.3f});')
tp = t("plein")
a(f'tl.fromTo("#tu7",{{opacity:0,scale:0.3,y:40}},{{opacity:1,scale:1,y:0,duration:0.24,ease:"back.out(2)"}},{tp:.3f});')
a(f'tl.to("#ring4",{{x:340,y:620,width:650,duration:0.22,ease:"power3.out"}},{tp:.3f});')
for k in range(3):
    a(f'tl.fromTo("#pa{k}",{{opacity:0.2,y:0}},{{opacity:1,y:-12,duration:0.16,yoyo:true,repeat:3,ease:"sine.inOut"}},{tp + 0.06 + k * 0.08:.3f});')

# S5
a(f'tl.fromTo("#n1",{{opacity:0,scale:2.2}},{{opacity:1,scale:1,duration:0.2,ease:"back.out(2)"}},{t("free") - 0.03:.3f});')
a(f'tl.fromTo("#n2",{{opacity:0,scale:2.2}},{{opacity:1,scale:1,duration:0.2,ease:"back.out(2)"}},{t("llm") - 0.03:.3f});')
a(f'tl.fromTo("#n3",{{opacity:0,scale:2.2}},{{opacity:1,scale:1,duration:0.2,ease:"back.out(2)"}},{t("api") - 0.03:.3f});')
a(f'tl.fromTo("#nomc",{{opacity:0,y:120,rotation:-4}},{{opacity:1,y:0,rotation:0,duration:0.3,ease:"back.out(1.6)"}},{s5 + 0.05:.3f});')
a(f'tl.fromTo("#etoiles",{{opacity:0,scale:0.4}},{{opacity:1,scale:1,duration:0.26,ease:"back.out(2.5)"}},{t("api"):.3f});')
a(f'tl.fromTo("#mit",{{opacity:0,scale:0.5,rotation:10}},{{opacity:1,scale:1,rotation:4,duration:0.24,ease:"back.out(2.2)"}},{t("api") + 0.25:.3f});')
tb = t("branche") - 0.3
a(f'tl.to("#nomw",{{opacity:0,scale:0.6,duration:0.18,ease:"power2.in"}},{tb:.3f});')
a(f'tl.fromTo("#hub",{{opacity:0}},{{opacity:1,duration:0.01}},{tb + 0.15:.3f});')
a(f'tl.fromTo("#cc",{{opacity:0,scale:0.2,rotation:-90}},{{opacity:1,scale:1,rotation:0,duration:0.34,ease:"back.out(2)"}},{tb + 0.15:.3f});')
a(f'tl.fromTo("#orb",{{opacity:0}},{{opacity:1,duration:0.2}},{t("claude", 1):.3f});')
a(f'tl.fromTo("#orb",{{rotation:0}},{{rotation:160,svgOrigin:"540 560",duration:4,ease:"none"}},{t("claude", 1):.3f});')
for k in range(6):
    tm = t("plus", 1) + k * 0.08
    a(f'trace("tr{k}",{tm:.3f},0.2);')
    a(f'tl.fromTo("#nd{k}",{{opacity:0,scale:0.2}},{{opacity:1,scale:1,duration:0.22,ease:"back.out(2.5)"}},{tm + 0.12:.3f});')
    a(f'tl.to("#nd{k}",{{y:{-10 if k % 2 else 10},duration:0.4,yoyo:true,repeat:3,ease:"sine.inOut"}},{tm + 0.4:.3f});')
a(f'compteur("c600n",0,600,{t("600"):.3f},0.6);')
a(f'tl.fromTo("#c600n",{{scale:1}},{{scale:1.15,duration:0.12,yoyo:true,repeat:1,immediateRender:false}},{t("600") + 0.6:.3f});')
a(f'tl.fromTo("#c600",{{opacity:0,y:40}},{{opacity:1,y:0,duration:0.18,ease:"power2.out"}},{t("600") - 0.15:.3f});')
a(f'taper("c600m","MODÈLES IA",{t("modèles", 1):.3f},0.25);')
a(f'tl.fromTo("#c600g",{{opacity:0,scale:0.5,rotation:-10}},{{opacity:1,scale:1,rotation:-4,duration:0.24,ease:"back.out(2.2)"}},{t("gratuits", 1):.3f});')
tav = t("avec", 1)
a(f'tl.to("#hub",{{opacity:0,scale:0.7,duration:0.12}},{tav - 0.05:.3f});')
a(f'tl.fromTo("#conf",{{opacity:0,scale:0.6,y:60}},{{opacity:1,scale:1,y:0,duration:0.24,ease:"back.out(1.8)"}},{tav + 0.07:.3f});')
a(f'tl.to("#tog",{{backgroundColor:"#1CA058",duration:0.15}},{t("configuration"):.3f});tl.fromTo("#togk",{{x:0}},{{x:56,duration:0.22,ease:"back.out(2)"}},{t("configuration"):.3f});')
a(f'tl.to("#tog2",{{backgroundColor:"#1CA058",duration:0.15}},{t("super"):.3f});tl.fromTo("#togk2",{{x:0}},{{x:56,duration:0.22,ease:"back.out(2)"}},{t("super"):.3f});')
a(f'tl.fromTo("#confok",{{opacity:0,scale:2.2,rotation:-16}},{{opacity:1,scale:1,rotation:-6,duration:0.22,ease:"back.out(2)"}},{t("simple"):.3f});')

# S6
tc = t("basculer") - 0.38
a(f'tl.fromTo("#lim",{{opacity:0,scale:0.8,y:340}},{{opacity:1,scale:1.12,y:300,duration:0.22,ease:"back.out(1.7)"}},{s6:.3f});tl.fromTo("#atteinte",{{y:300}},{{y:300,duration:0.01}},{s6:.3f});')
a(f'tl.to(["#lim","#atteinte"],{{y:0,scale:1,duration:0.3,ease:"expo.out"}},{tc - 0.05:.3f});')
dl = t("atteinte") - t("limite")
a(f'tl.fromTo("#limi",{{width:"8%",backgroundColor:"#268EFC"}},{{width:"100%",backgroundColor:"#E4464B",duration:{dl:.3f},ease:"power1.in"}},{t("limite"):.3f});')
a(f'compteur("limp",0,100,{t("limite"):.3f},{dl:.3f}," %");')
a(f'tl.fromTo("#atteinte",{{opacity:0,scale:2.2,rotation:-18}},{{opacity:1,scale:1,rotation:-6,duration:0.2,ease:"back.out(2)"}},{t("atteinte"):.3f});')
a(f'tl.fromTo("#chain",{{opacity:0,y:200}},{{opacity:1,y:0,duration:0.3,ease:"expo.out"}},{tc:.3f});')
for k in range(4):
    a(f'tl.fromTo("#rw{k}",{{opacity:0,x:-60}},{{opacity:1,x:0,duration:0.18,ease:"power2.out"}},{tc + 0.07 * (k + 1):.3f});')
a(f'tl.fromTo("#swi",{{opacity:0.3}},{{opacity:1,duration:0.15,yoyo:true,repeat:9,ease:"none"}},{t("basculer"):.3f});')
a(f'tl.fromTo("#st0",{{opacity:0,scale:0.5}},{{opacity:1,scale:1,duration:0.18,ease:"back.out(2)"}},{t("basculer"):.3f});')
a(f'tl.to("#rw0",{{opacity:0.45,x:-10,duration:0.18}},{t("tout") + 0.1:.3f});')
a(f'tl.fromTo("#cur6",{{opacity:0,x:0,y:0}},{{opacity:1,x:-80,y:60,duration:0.32,ease:"power2.out"}},{t("tout"):.3f});')
a(f'tl.to("#cur6",{{x:-140,y:150,duration:0.32,ease:"power2.inOut"}},{t("vers"):.3f});')
a(f'tl.to("#cur6",{{scale:0.8,duration:0.07,yoyo:true,repeat:1}},{t("meilleur"):.3f});')
a(f'tl.fromTo("#ring6",{{opacity:0,scale:1.1}},{{opacity:1,scale:1,duration:0.22,ease:"back.out(2)"}},{t("meilleur"):.3f});')
a(f'tl.to("#rw1",{{scale:1.04,duration:0.2,yoyo:true,repeat:3}},{t("meilleur") + 0.1:.3f});')
a(f'tl.fromTo("#st1",{{opacity:0,scale:0.5}},{{opacity:1,scale:1,duration:0.2,ease:"back.out(2.5)"}},{t("disponible"):.3f});')
a(f'tl.to("#limi",{{width:"35%",backgroundColor:"#1CA058",duration:0.4,ease:"power2.out"}},{t("continuer"):.3f});compteur("limp",100,35,{t("continuer"):.3f},0.4," %");')
a(f'tl.to("#atteinte",{{opacity:0,scale:0.6,duration:0.18}},{t("continuer"):.3f});')
a(f'tl.fromTo("#sess",{{opacity:0,scale:0.4,rotation:-14}},{{opacity:1,scale:1,rotation:-3,duration:0.24,ease:"back.out(2.4)"}},{t("continuer"):.3f});')

# S7
a(f'tl.fromTo("#mA",{{opacity:0,scale:0.3,rotation:-20}},{{opacity:1,scale:1,rotation:0,duration:0.24,ease:"back.out(2)"}},{s7:.3f});')
a(f'tl.fromTo("#mB",{{opacity:0,scale:0.3,rotation:20}},{{opacity:1,scale:1,rotation:0,duration:0.24,ease:"back.out(2)"}},{t("moment"):.3f});')
a(f'tl.to("#mA",{{yPercent:-5,duration:0.45,yoyo:true,repeat:5,ease:"sine.inOut"}},{s7 + 0.3:.3f});tl.to("#mB",{{yPercent:-5,duration:0.5,yoyo:true,repeat:5,ease:"sine.inOut"}},{t("moment") + 0.3:.3f});')
a(f'trace("arc7p",{t("changement"):.3f},0.3);trace("arc7h",{t("changement") + 0.25:.3f},0.1);')
a(f'tl.to("#mA",{{opacity:0.5,scale:0.9,duration:0.25}},{t("changement") + 0.2:.3f});')
a(f'tl.fromTo("#note",{{opacity:0,scale:0.2,x:-220,y:-280,rotation:-20}},{{opacity:1,scale:1,x:0,y:0,rotation:-2,duration:0.34,ease:"back.out(1.6)"}},{t("note") - 0.05:.3f});')
for k, tm in enumerate([t("note") + 0.2, t("nouveau") - 0.1, tl_("modèle") - 0.05]):
    a(f'tl.fromTo("#nl{k}",{{opacity:0,x:-30}},{{opacity:1,x:0,duration:0.16,ease:"power2.out"}},{tm:.3f});')
a(f'tl.to("#note",{{x:260,y:-120,scale:0.55,rotation:4,duration:0.4,ease:"power2.inOut"}},{t("déjà", 1):.3f});')
a(f'tl.to("#note",{{opacity:0,scale:0.2,x:330,y:-260,duration:0.22,ease:"power2.in"}},{t("contexte"):.3f});')
a(f'tl.fromTo("#ajour",{{opacity:0,scale:0.3}},{{opacity:1,scale:1,duration:0.22,ease:"back.out(3)"}},{t("contexte") + 0.18:.3f});')
a(f'tl.fromTo("#ctx",{{opacity:0,scale:0.5,rotation:8}},{{opacity:1,scale:1,rotation:3,duration:0.24,ease:"back.out(2.2)"}},{t("contexte") + 0.22:.3f});')

# S8
a(f'tl.fromTo("#page",{{opacity:0,scale:0.8,y:50}},{{opacity:1,scale:1,y:0,duration:0.22,ease:"back.out(1.6)"}},{s8:.3f});')
a(f'tl.fromTo("#pagei",{{y:0}},{{y:-180,duration:2.4,ease:"power1.inOut"}},{s8 + 0.2:.3f});')
a(f'trace("cer8p",{t("bio", 1):.3f},0.32);')
a(f'tl.to("#cer8",{{opacity:0,duration:0.15}},{t("clé"):.3f});')
a(f'tl.fromTo("#cleb",{{opacity:0,scale:0.3,rotation:-20}},{{opacity:1,scale:1,rotation:-5,duration:0.26,ease:"back.out(2.4)"}},{t("clé"):.3f});tl.to("#cleb",{{rotation:5,duration:0.2,yoyo:true,repeat:5,ease:"sine.inOut"}},{t("clé") + 0.3:.3f});')
a(f'tl.fromTo("#kit",{{opacity:0,y:-260,rotation:-8}},{{opacity:1,y:0,rotation:0,duration:0.36,ease:"bounce.out"}},{t("tu", 1) - 0.1:.3f});')
a(f'tl.fromTo("#cur8",{{opacity:0,x:120,y:120}},{{opacity:1,x:0,y:-120,duration:0.3,ease:"power2.out"}},{t("prends") - 0.22:.3f});')
a(f'tl.to("#cur8",{{scale:0.8,duration:0.07,yoyo:true,repeat:1}},{t("prends") + 0.08:.3f});')
a(f'tl.to("#kit",{{boxShadow:"0 0 0 10px #268EFC, 0 12px 40px rgba(0,0,0,0.3)",scale:1.05,duration:0.12}},{t("prends") + 0.1:.3f});')
a(f'tl.fromTo("#sess8",{{opacity:0,scale:0.4,rotation:-12}},{{opacity:1,scale:1,rotation:-3,duration:0.24,ease:"back.out(2.2)"}},{t("session", 1):.3f});')
a(f'tl.fromTo("#limt",{{opacity:0,y:20}},{{opacity:1,y:0,duration:0.18}},{t("limite", 1):.3f});')
a(f'tl.to("#limt",{{y:520,rotation:28,duration:0.5,ease:"power2.in"}},{t("tombe"):.3f});')

# S9
a(f'tl.fromTo("#champ",{{opacity:0,y:120,scale:0.8}},{{opacity:1,y:0,scale:1,duration:0.28,ease:"back.out(1.6)"}},{s9:.3f});')
a(f'tl.fromTo("#car9",{{opacity:1}},{{opacity:0,duration:0.01,yoyo:true,repeat:5,repeatDelay:0.22}},{s9 + 0.3:.3f});')
a(f'tl.fromTo("#cmt",{{opacity:0,scale:2.2}},{{opacity:1,scale:1,duration:0.2,ease:"back.out(2)"}},{t("commente") - 0.03:.3f});')
tcl = t("claude", 3)
a(f'tl.set("#ph",{{opacity:0}},{tcl:.3f});taper("tape","CLAUDE",{tcl:.3f},0.4);')
a(f'tl.fromTo("#claudeb",{{opacity:0,scale:2.6,rotation:-14}},{{opacity:1,scale:1,rotation:-3,duration:0.26,ease:"back.out(2.4)"}},{tcl - 0.03:.3f});')
a(f'tl.to("#pub",{{backgroundColor:"#268EFC",color:"#FFFFFF",duration:0.12}},{tcl + 0.45:.3f});tl.to("#pub",{{scale:0.88,duration:0.07,yoyo:true,repeat:1}},{tcl + 0.6:.3f});')
a(f'tl.fromTo("#ig",{{opacity:0,scale:0.3,rotation:-30}},{{opacity:1,scale:1,rotation:8,duration:0.26,ease:"back.out(2.4)"}},{t("instagram"):.3f});tl.to("#ig",{{rotation:-8,duration:0.22,yoyo:true,repeat:7,ease:"sine.inOut"}},{t("instagram") + 0.3:.3f});')
a(f'tl.fromTo("#dm",{{opacity:0,x:260}},{{opacity:1,x:0,duration:0.3,ease:"back.out(1.6)"}},{t(TENV):.3f});')
a(f'tl.to("#claudeb",{{scale:1.07,duration:0.32,yoyo:true,repeat:{int((DUREE - tcl - 0.5) / 0.32)},ease:"sine.inOut"}},{tcl + 0.4:.3f});')
a(f'tl.to("#dm",{{y:-10,duration:0.3,yoyo:true,repeat:3,ease:"sine.inOut"}},{t(TENV) + 0.35:.3f});')

# ---------- sons ----------
# (temps, fichier de la banque, nom dans la timeline du Studio) ; mixer.py ne lit que « bruitages », le Studio lit aussi
# « etiquettes » (même ordre) et « musique ».
SONS = [(0.0, "whoosh-doux.wav", "Whoosh de l'intro"), (t("claude"), "pop-grave.wav", "Pop grave sur « Claude »"),
        (t("gratuitement"), "pop.wav", "Pop sur « gratuitement »"), (t("600"), "ding-doux.wav", "Ding sur « 600 »"),
        (t("atteinte"), "erreur.wav", "Erreur sur « limite atteinte »"), (tcl, "frappe-rafale.wav", "Frappe du mot CLAUDE")]
json.dump({"duree": DUREE, "fin_voix": FIN_VOIX, "bruitages": [[round(x, 3), f] for x, f, _ in SONS],
           "etiquettes": [{"id": f"bruit-{k}-{os.path.splitext(f)[0]}", "label": nom} for k, (_, f, nom) in enumerate(SONS)],
           "musique": {"id": "musique", "fichier": "mixkit-a-happy-child.mp3", "label": "Musique de fond (-20 dB)"}},
          open(os.path.join(ICI, "sons.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

sections = "\n".join(f'<section id="{k}" class="clip scene" data-start="{d:.3f}" data-duration="{f - d:.3f}" data-track-index="3"'
                     f'{pistes("motion", f"scene-{k}", NOMS_SCENES.get(k, "Scène " + k[1:]))}>{c}</section>'
                     for k, (d, f, c) in S.items())
CSS = open(os.path.join(ICI, "style.css"), encoding="utf-8-sig").read()
page = f'''<!doctype html>
<html lang="fr"><head><meta charset="UTF-8" /><meta name="viewport" content="width=1080, height=1920" />
<title>Exemple du kit de montage</title>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<style>
{CSS}
</style></head>
<body>
<div id="root" data-composition-id="gratuit5" data-start="0" data-width="1080" data-height="1920" data-duration="{DUREE:.3f}" data-fps="30">
 <svg width="0" height="0" style="position:absolute;"><filter id="gl" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
  <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/><feOffset id="glr" in="r" dx="16" dy="0" result="ro"/>
  <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" result="gb"/><feOffset id="glc" in="gb" dx="-16" dy="0" result="gbo"/>
  <feBlend in="ro" in2="gbo" mode="screen"/></filter></svg>
 <div id="stage">
  <div id="papier"></div>
  <div id="cam"><div id="whip"><div id="punch">
   <svg id="sl" width="1080" height="1920" viewBox="0 0 1080 1920">{VITESSE}</svg>
{sections}
   <svg id="ondes" width="1080" height="1920" viewBox="0 0 1080 1920"><circle id="on0" cx="540" cy="600" r="20"/><circle id="on1" cx="540" cy="600" r="20"/><circle id="on2" cx="540" cy="600" r="20"/></svg>
  </div></div></div>
  <div id="formew"><video id="cam1" class="clip" src="assets/forme-v1.webm" muted playsinline data-start="0" data-duration="{DUREE_VIDEO:.3f}" data-track-index="10"{pistes("video", "camera", "Caméra (forme détourée)")}></video></div>
  <svg id="eclats" width="1080" height="1920" viewBox="0 0 1080 1920">{ECLATS}</svg>
  <div id="caps">{"".join(caps_html)}</div>
  <div id="flash"></div>
  <div id="tranche"></div>
  <div class="bord" style="left:0;top:0;bottom:0;width:10px;background:#FF2A3C;"></div><div class="bord" style="right:0;top:0;bottom:0;width:10px;background:#16E0FF;"></div>
 </div>
</div>
<script>
(function () {{
  gsap.defaults({{ lazy: false }});
  const tl = gsap.timeline({{ paused: true }});
  const trace = (id, t, d) => {{ const p = document.getElementById(id); const L = p.getTotalLength();
    tl.set(p, {{opacity: 1}}, t); tl.fromTo(p, {{strokeDasharray: L, strokeDashoffset: L}}, {{strokeDashoffset: 0, duration: d || 0.4, ease: "power1.inOut"}}, t); }};
  const taper = (id, texte, t, d) => {{ const o = {{n: 0}}; const el = document.getElementById(id);
    tl.fromTo(o, {{n: 0}}, {{n: texte.length, duration: d, ease: "none", onUpdate: () => {{ el.textContent = texte.slice(0, Math.round(o.n)); }}}}, t); }};
  const compteur = (id, a, b, t, d, suf) => {{ const o = {{n: a}}; const el = document.getElementById(id);
    tl.fromTo(o, {{n: a}}, {{n: b, duration: d, ease: "power2.out", immediateRender: false, onUpdate: () => {{ el.textContent = Math.round(o.n) + (suf || ""); }}}}, t); }};
  {"".join(J)}
  {"".join(caps_js)}
  window.__timelines["gratuit5"] = tl;
}})();
</script>
</body></html>
'''
open(os.path.join(HF, "index.html"), "w", encoding="utf-8").write(page)
print("index.html écrit,", len(groupes), "groupes, durée", DUREE, "vidéo", DUREE_VIDEO, "scènes", [round(x, 2) for x in bornes])
