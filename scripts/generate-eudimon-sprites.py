"""Generate the EUDIMON pixel sprites (src/client/shared/eudimon-sprites.ts) and
the credential card images and logos of the three starters and of Zaptero, the
arena reward (eudiplo-config/playground/images/eudimon-<id>[-logo].png).

Usage: python3 scripts/generate-eudimon-sprites.py [--preview DIR]
Requires rsvg-convert (brew install librsvg). --preview also writes an 8x
scaled PNG per sprite to DIR.

In the style of 8-bit handhelds, every sprite has its own four colour palette
(see PALETTES): '.' transparent, '0' white, '1' light, '2' dark, '3' black.
Each body part is drawn as a black outline (mask grown by one pixel) plus its
fill, back to front, so overlapping parts get inner outlines.
Tweak a sprite by editing its function below and re-running the script.
"""
import math, pathlib, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "client" / "shared" / "eudimon-sprites.ts"
IMAGES = ROOT / "eudiplo-config" / "playground" / "images"
# white, light, dark, black
PALETTES = {
    "cindrex": ["#FFFFFF", "#F8A048", "#C83818", "#000000"],
    "ferndon": ["#FFFFFF", "#A8D878", "#4A8838", "#000000"],
    "ripplo": ["#FFFFFF", "#88C8F0", "#2870B8", "#000000"],
    "zaptero": ["#FFFFFF", "#F8E048", "#7058C8", "#000000"],
    "professor": ["#FFFFFF", "#E8C890", "#9A6030", "#000000"],
    "rival": ["#FFFFFF", "#90D8C0", "#2E5A88", "#000000"],
    "egg": ["#FFFFFF", "#E8DCB8", "#5AA050", "#000000"],
}


class Sprite:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.px = [["."] * w for _ in range(h)]

    def inside(self, x, y):
        return 0 <= x < self.w and 0 <= y < self.h

    def set(self, x, y, c):
        if self.inside(x, y):
            self.px[y][x] = c

    # --- masks: sets of (x, y) pixels ---------------------------------------
    def ellipse_mask(self, cx, cy, rx, ry, rot=0.0):
        cr, sr = math.cos(rot), math.sin(rot)
        mask = set()
        for y in range(self.h):
            for x in range(self.w):
                dx, dy = x + 0.5 - cx, y + 0.5 - cy
                u, v = dx * cr + dy * sr, -dx * sr + dy * cr
                if (u / rx) ** 2 + (v / ry) ** 2 <= 1.0:
                    mask.add((x, y))
        return mask

    def poly_mask(self, pts):
        mask = set()
        for y in range(self.h):
            for x in range(self.w):
                px, py, inside, j = x + 0.5, y + 0.5, False, len(pts) - 1
                for i, (xi, yi) in enumerate(pts):
                    xj, yj = pts[j]
                    if (yi > py) != (yj > py) and px < (xj - xi) * (py - yi) / (yj - yi) + xi:
                        inside = not inside
                    j = i
                if inside:
                    mask.add((x, y))
        return mask

    def thick_curve_mask(self, pts, r0, r1=None):
        """Discs along a polyline, radius interpolated from r0 to r1."""
        r1 = r0 if r1 is None else r1
        segs = list(zip(pts, pts[1:]))
        mask = set()
        for si, ((x0, y0), (x1, y1)) in enumerate(segs):
            for k in range(61):
                t = k / 60
                r = r0 + (r1 - r0) * (si + t) / len(segs)
                mask |= self.ellipse_mask(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, r)
        return mask

    # --- drawing -------------------------------------------------------------
    def part(self, mask, fill="1", outline="3", shade="2"):
        """Outline + fill, with a shade band along the bottom right edge."""
        if outline:
            for x, y in mask:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    if (x + dx, y + dy) not in mask:
                        self.set(x + dx, y + dy, outline)
        for x, y in mask:
            self.set(x, y, fill)
        if shade:
            for x, y in mask:
                if (x + 1, y + 1) not in mask or ((x + 2, y + 2) not in mask and (x + 2, y) not in mask):
                    self.set(x, y, shade)
        return mask

    def fill(self, mask, c):
        for x, y in mask:
            self.set(x, y, c)

    def line(self, x0, y0, x1, y1, c="3"):
        dx, dy = abs(x1 - x0), -abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        err = dx + dy
        while True:
            self.set(x0, y0, c)
            if x0 == x1 and y0 == y1:
                break
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy

    def pixels(self, pts, c):
        for x, y in pts:
            self.set(x, y, c)

    def rows(self):
        return ["".join(r) for r in self.px]


def outline_only(s, mask, c="3"):
    for x, y in mask:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            if (x + dx, y + dy) not in mask:
                s.set(x + dx, y + dy, c)


# --- sprites (front views face left) ----------------------------------------
# A small dinosaur family, like Diplo, EUDIPLO's mascot.
def ferndon():
    """Grass/Poison: a young sauropod with fern fronds along its back."""
    s = Sprite(40, 40)
    # tail behind, tapering up to the right
    tail = s.thick_curve_mask([(30, 29), (35, 27), (38.5, 21)], 2.8, 1.0)
    s.part(tail)
    # fern fronds along the back, behind the body
    for bx, by, ang in ((18, 22, -1.35), (23, 20.5, -1.05), (28, 21, -0.75), (32.5, 23.5, -0.45)):
        cx, cy = bx + 3.2 * math.cos(ang), by + 3.2 * math.sin(ang)
        leaf = s.ellipse_mask(cx, cy, 4.4, 1.8, rot=ang)
        s.part(leaf, fill="1", shade="2")
        s.line(round(bx + math.cos(ang)), round(by + math.sin(ang)),
               round(bx + 6 * math.cos(ang)), round(by + 6 * math.sin(ang)), "2")
    # far legs
    s.part(s.ellipse_mask(31, 34, 2.7, 3.8))
    s.part(s.ellipse_mask(20.5, 34.5, 2.7, 3.6))
    # body
    body = s.ellipse_mask(25, 28, 10, 6.8)
    s.part(body)
    s.fill({(x, y) for (x, y) in s.ellipse_mask(23.5, 31.5, 7, 3) if (x, y) in body}, "0")
    # poison spots
    s.pixels([(27, 24), (28, 24), (31, 26), (32, 26), (22, 25), (34, 29)], "2")
    # near legs
    s.part(s.ellipse_mask(27, 35, 2.9, 3.4))
    s.part(s.ellipse_mask(16.5, 34.5, 2.9, 3.4))
    s.pixels([(14, 38), (16, 38), (25, 38), (27, 38)], "3")
    # long neck
    neck = s.thick_curve_mask([(19, 26), (14.5, 20), (12, 13)], 3.2, 2.3)
    s.part(neck)
    # head with a rounded snout
    head = s.ellipse_mask(10.5, 10, 4.8, 3.8) | s.ellipse_mask(5.5, 11.5, 3.2, 2.5)
    s.part(head)
    # leaf sprout on the head
    sprout = s.ellipse_mask(13.5, 4.5, 2.8, 1.2, rot=-0.8)
    s.part(sprout, fill="1", shade=None)
    s.line(11, 7, 13, 5, "2")
    # eye, nostril, smile
    s.fill({(x, y) for x in range(8, 10) for y in range(8, 11)}, "3")
    s.set(8, 8, "0")
    s.set(3, 10, "3")
    s.line(3, 13, 7, 13)
    s.line(7, 13, 9, 12)
    return s


def cindrex():
    """Fire: a small theropod with a flame crest and tiny arms."""
    s = Sprite(40, 40)
    # tail sweeping down to the right, behind
    tail = s.thick_curve_mask([(23, 27), (31, 31), (38.5, 35)], 3.4, 1.0)
    s.part(tail)
    # far leg + foot
    s.part(s.ellipse_mask(25, 31, 3.4, 4.6))
    s.part(s.ellipse_mask(26, 37, 3.8, 1.6))
    # body, leaning forward
    body = s.ellipse_mask(20.5, 24.5, 6.8, 9, rot=0.4)
    s.part(body)
    s.fill({(x, y) for (x, y) in s.ellipse_mask(18, 26, 3.4, 6, rot=0.4) if (x, y) in body}, "0")
    # back ridge
    s.pixels([(25, 18), (26, 20), (27, 22)], "2")
    # near thigh + foot
    s.part(s.ellipse_mask(19, 30.5, 4.2, 4.6))
    s.part(s.ellipse_mask(16, 36.5, 4.4, 1.8))
    s.pixels([(11, 37), (13, 37)], "3")
    # flame crest, behind the head
    flame = s.poly_mask([(14, 7), (15.5, 1), (18.5, 4.5), (21, -0.5), (23, 4.5), (27.5, 1.5), (26, 8.5), (16, 9)])
    s.part(flame, fill="1", shade="2")
    s.fill(s.poly_mask([(17.5, 7.5), (21, 2.5), (23.5, 7.5)]), "0")
    # head: big skull, long snout, lower jaw
    head = s.ellipse_mask(18, 12, 7, 5) | s.ellipse_mask(10, 12.5, 6.5, 3.6)
    s.part(head)
    jaw = s.ellipse_mask(11.5, 16.5, 5.5, 1.8) | s.ellipse_mask(17, 16, 4, 2.2)
    s.part(jaw)
    # mouth with teeth
    s.line(4, 15, 18, 15, "3")
    s.pixels([(6, 16), (9, 16), (12, 16), (15, 16)], "0")
    # tiny arm
    s.part(s.ellipse_mask(13, 22, 2.5, 1.4, rot=0.6), shade=None)
    s.set(10, 23, "3")
    # eye with a brow, nostril
    s.fill({(x, y) for x in range(15, 18) for y in range(10, 13)}, "3")
    s.set(16, 10, "0")
    s.line(14, 8, 18, 9)
    s.set(5, 11, "3")
    return s


def ripplo():
    """Water: a baby plesiosaur paddling with four flippers."""
    s = Sprite(40, 40)
    # far flippers, behind
    s.part(s.ellipse_mask(31, 25.5, 4.6, 1.8, rot=-0.7))
    s.part(s.ellipse_mask(20, 25.5, 4.6, 1.8, rot=-0.9))
    # short tail
    s.part(s.thick_curve_mask([(32, 31), (36, 31), (39, 28.5)], 2.3, 0.8))
    # body with a pale belly
    body = s.ellipse_mask(24, 30.5, 10.5, 5.6)
    s.part(body)
    s.fill({(x, y) for (x, y) in s.ellipse_mask(23, 33, 8.5, 2.8) if (x, y) in body}, "0")
    s.pixels([(25, 27), (26, 27), (29, 28), (30, 28), (21, 27)], "2")
    # long neck
    neck = s.thick_curve_mask([(17, 29), (13.5, 22), (12.5, 15)], 3.1, 2.3)
    s.part(neck)
    s.fill({(x, y) for (x, y) in s.thick_curve_mask([(15, 29), (12, 22), (11, 16)], 1.0) if (x, y) in neck}, "0")
    # head, snout to the left
    head = s.ellipse_mask(11.5, 11.5, 4.8, 3.8) | s.ellipse_mask(6.5, 13, 3, 2.2)
    s.part(head)
    s.fill({(x, y) for x in range(9, 11) for y in range(9, 12)}, "3")
    s.set(9, 9, "0")
    s.set(4, 12, "3")
    s.line(4, 14, 8, 15)
    s.line(8, 15, 10, 14)
    # near flippers
    s.part(s.ellipse_mask(16.5, 35, 5, 1.9, rot=0.45))
    s.part(s.ellipse_mask(31.5, 35, 4.6, 1.8, rot=-0.35))
    # ripples
    for y, x0, x1 in ((38, 4, 11), (39, 19, 27), (38, 33, 38)):
        s.line(x0, y, x1, y, "2")
    return s


def zaptero():
    """Electric: a pterosaur with a lightning-bolt crest, the arena reward."""
    s = Sprite(40, 40)
    # far wing, raised to the upper right
    far = s.poly_mask([(23, 22), (30, 9), (39, 11.5), (34, 17), (36, 21), (28, 28)])
    s.part(far, fill="1", shade="2")
    s.line(24, 21, 30, 10, "2")
    s.line(30, 10, 38, 12, "2")
    # legs
    s.part(s.ellipse_mask(20.5, 34, 1.6, 2.8), shade=None)
    s.part(s.ellipse_mask(25, 33.5, 1.6, 2.8), shade=None)
    s.pixels([(18, 37), (19, 37), (23, 37), (24, 37)], "3")
    # body
    body = s.ellipse_mask(22.5, 27, 5, 6.5, rot=0.3)
    s.part(body)
    s.fill({(x, y) for (x, y) in s.ellipse_mask(21.5, 29, 2.4, 3.8, rot=0.3) if (x, y) in body}, "0")
    # near wing, spread down to the left
    near = s.poly_mask([(20, 24), (3, 21), (0.5, 27), (6, 29), (5, 33), (12, 35), (21, 31)])
    s.part(near, fill="1", shade="2")
    s.line(20, 24, 3, 22, "2")
    s.pixels([(2, 21), (1, 22)], "3")
    # zigzag crest, behind the head
    crest = s.poly_mask([(21, 8), (27, 3.5), (25.5, 6.5), (33, 0.5), (30, 8), (32, 7.5), (25, 12.5), (22, 11.5)])
    s.part(crest, fill="2", shade="3")
    # head and a long white beak
    s.part(s.ellipse_mask(20, 11, 4.4, 3.8))
    beak = s.poly_mask([(17, 9), (2.5, 12.5), (17, 14.5)])
    s.part(beak, fill="0", shade="1")
    s.line(5, 12, 16, 12, "2")
    s.fill({(x, y) for x in range(18, 20) for y in range(9, 11)}, "3")
    s.set(18, 9, "0")
    # neck
    s.part(s.thick_curve_mask([(21, 14), (22, 20)], 2.2), shade=None)
    return s


def professor():
    """Professor Amber, palaeontologist: lab coat, hair in a bun, round glasses."""
    s = Sprite(32, 56)
    # legs + boots
    s.part(s.poly_mask([(10, 40), (15.5, 40), (15.5, 51), (10, 51)]), fill="2", shade="3")
    s.part(s.poly_mask([(16.5, 40), (22, 40), (22, 51), (16.5, 51)]), fill="2", shade="3")
    s.part(s.ellipse_mask(12, 53, 3.6, 2), fill="3", shade=None)
    s.part(s.ellipse_mask(20, 53, 3.6, 2), fill="3", shade=None)
    # lab coat
    s.part(s.poly_mask([(8, 20), (24, 20), (27, 45), (5, 45)]), fill="0", shade="1")
    # shirt, no tie
    s.part(s.poly_mask([(13, 20), (19, 20), (17.5, 30), (14.5, 30)]), fill="1", shade=None, outline=None)
    s.line(16, 30, 16, 44, "3")
    # arms holding a fossil
    s.part(s.poly_mask([(6, 22), (9, 23), (12, 33), (9, 35)]), fill="0", shade="1")
    s.part(s.poly_mask([(26, 22), (23, 23), (20, 33), (23, 35)]), fill="0", shade="1")
    fossil = s.ellipse_mask(16, 34, 5, 3)
    s.part(fossil, fill="1", shade="2")
    s.pixels([(13, 34), (14, 33), (15, 34), (16, 33), (17, 34), (18, 33), (19, 34)], "2")
    # head
    s.part(s.ellipse_mask(16, 12.5, 6, 7), fill="0", shade="1")
    # hair: bun on top, fringe, bob to the chin
    s.part(s.ellipse_mask(16, 2.5, 2.8, 2.3), fill="2", shade="3")
    hair = {(x, y) for (x, y) in s.ellipse_mask(16, 9, 7, 5.5) if y <= 7}
    hair |= s.ellipse_mask(10, 11.5, 1.6, 4.5) | s.ellipse_mask(22, 11.5, 1.6, 4.5)
    s.part(hair, fill="2", shade="3")
    s.pixels([(13, 5), (12, 6)], "1")
    # glasses: thin frames, eyes inside
    for gx in (11, 17):
        for x in range(gx, gx + 4):
            s.set(x, 9, "2")
            s.set(x, 12, "2")
        for y in (10, 11):
            s.set(gx, y, "2")
            s.set(gx + 3, y, "2")
        s.pixels([(gx + 1, 10), (gx + 1, 11)], "3")
    s.pixels([(15, 10), (16, 10)], "2")
    # smile
    s.line(14, 15, 18, 15, "3")
    s.pixels([(13, 14), (19, 14)], "3")
    return s


def rival():
    """Rival Kai: cap with the brim to the side, hoodie, hands in the pockets."""
    s = Sprite(32, 56)
    # legs + sneakers
    s.part(s.poly_mask([(10, 37), (15.5, 37), (15, 51), (10, 51)]), fill="2", shade="3")
    s.part(s.poly_mask([(16.5, 37), (22, 37), (22, 51), (17, 51)]), fill="2", shade="3")
    s.part(s.ellipse_mask(11.5, 53, 3.8, 1.8), fill="0", shade="1")
    s.part(s.ellipse_mask(20.5, 53, 3.8, 1.8), fill="0", shade="1")
    # arms bent into the pocket, behind the torso
    s.part(s.poly_mask([(9, 21), (5, 30), (9, 34), (11, 31), (9, 29), (11, 24)]), fill="1", shade="2")
    s.part(s.poly_mask([(23, 21), (27, 30), (23, 34), (21, 31), (23, 29), (21, 24)]), fill="1", shade="2")
    # hoodie with a front pocket and strings
    s.part(s.poly_mask([(9, 19), (23, 19), (23, 38), (9, 38)]), fill="1", shade="2")
    s.part(s.poly_mask([(11, 30), (21, 30), (22, 35), (10, 35)]), fill="1", shade=None)
    s.line(14, 21, 14, 26, "3")
    s.line(18, 21, 18, 26, "3")
    s.pixels([(14, 27), (18, 27)], "0")
    # hood collar
    s.line(10, 19, 22, 19, "2")
    # head
    s.part(s.ellipse_mask(16, 12.5, 5.6, 6.5), fill="0", shade=None)
    s.pixels([(20, 14), (20, 15), (19, 16), (19, 17)], "1")
    # hair under the cap
    s.part(s.ellipse_mask(21.5, 10, 1.6, 2.8) | s.ellipse_mask(10.5, 10, 1.4, 2.2), fill="3", shade=None)
    # cap: dome + brim to the left
    cap = {(x, y) for (x, y) in s.ellipse_mask(16.5, 8, 7, 5.5) if y <= 8}
    s.part(cap, fill="2", shade="3")
    s.part(s.poly_mask([(3, 8), (13, 7), (13, 10), (4, 10.5)]), fill="2", shade="3")
    s.pixels([(15, 4), (16, 3), (17, 4)], "1")
    # face: confident grin
    s.line(13, 11, 15, 11, "3")
    s.line(17, 11, 19, 11, "3")
    s.pixels([(14, 12), (18, 12)], "3")
    s.line(14, 15, 18, 15, "3")
    s.set(18, 14, "3")
    return s


def egg():
    """A spotted dinosaur egg: the starters' picker and the send-out."""
    s = Sprite(16, 16)
    m = s.ellipse_mask(8, 8.5, 6, 7.3)
    outline_only(s, m)
    for x, y in m:
        s.set(x, y, "0" if (x + 1, y + 1) in m and (x + 2, y + 2) in m else "1")
    for spot in (s.ellipse_mask(6, 6, 1.6, 1.3), s.ellipse_mask(10.5, 10.5, 1.7, 1.4), s.ellipse_mask(5.5, 11.5, 1, 1)):
        s.fill(spot & m, "2")
    s.pixels([(10, 4), (11, 5)], "2")
    s.pixels([(5, 3), (4, 4)], "0")
    return s


SPRITES = {
    "cindrex": cindrex,
    "ferndon": ferndon,
    "ripplo": ripplo,
    "zaptero": zaptero,
    "professor": professor,
    "rival": rival,
    "egg": egg,
}


# --- credential cards ----------------------------------------------------------

# Same data as EUDIMON in src/shared/eudimon-rules.ts
LAB = dict(label="STARTER", footer=("PROF. AMBER", "FOSSIL HILL LAB"))
CARD_STARTERS = [
    dict(id="ferndon", name="FERNDON", dex=1, type="GRASS/POISON", **LAB),
    dict(id="cindrex", name="CINDREX", dex=2, type="FIRE", **LAB),
    dict(id="ripplo", name="RIPPLO", dex=3, type="WATER", **LAB),
    dict(id="zaptero", name="ZAPTERO", dex=4, type="ELECTRIC", label="REWARD",
         footer=("RIVAL KAI", "WON IN THE ARENA")),
]

# 5x7 pixel font for the card texts
FONT = {
    "A": [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "B": ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
    "C": [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
    "D": ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
    "E": ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
    "F": ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
    "G": [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".###."],
    "H": ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "I": [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
    "J": ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
    "K": ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
    "L": ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
    "M": ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
    "N": ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
    "O": [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "P": ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
    "Q": [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
    "R": ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
    "S": [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
    "T": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
    "U": ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "V": ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
    "W": ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
    "X": ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
    "Y": ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
    "Z": ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
    "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
    "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
    "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
    "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
    "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
    "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
    "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
    ".": [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
    "/": [".....", "....#", "...#.", "..#..", ".#...", "#....", "....."],
    "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
    ":": [".....", ".##..", ".##..", ".....", ".##..", ".##..", "....."],
    " ": ["....."] * 7,
}


def text_rects(text, x, y, scale, colour):
    """SVG rects for a text in the pixel font, one rect per horizontal run."""
    out = []
    for i, ch in enumerate(text):
        for row, line in enumerate(FONT[ch]):
            col = 0
            while col < 5:
                if line[col] == "#":
                    end = col
                    while end < 5 and line[end] == "#":
                        end += 1
                    out.append(
                        f'<rect x="{x + (i * 6 + col) * scale}" y="{y + row * scale}" '
                        f'width="{(end - col) * scale}" height="{scale}" fill="{colour}"/>'
                    )
                    col = end
                else:
                    col += 1
    return "".join(out)


def text_width(text, scale):
    return (len(text) * 6 - 1) * scale


def sprite_rects(name, rows, x, y, scale):
    palette = PALETTES[name]
    out = []
    for row_index, row in enumerate(rows):
        col = 0
        while col < len(row):
            c = row[col]
            end = col + 1
            while end < len(row) and row[end] == c:
                end += 1
            if c != ".":
                out.append(
                    f'<rect x="{x + col * scale}" y="{y + row_index * scale}" '
                    f'width="{(end - col) * scale}" height="{scale}" fill="{palette[int(c)]}"/>'
                )
            col = end
    return "".join(out)


def gb_box(x, y, w, h, b, line):
    """8-bit text box: black border, white gap, thin inner line."""
    return (
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#000000"/>'
        f'<rect x="{x + b}" y="{y + b}" width="{w - 2 * b}" height="{h - 2 * b}" fill="#FFFFFF"/>'
        f'<rect x="{x + 2 * b}" y="{y + 2 * b}" width="{w - 4 * b}" height="{h - 4 * b}" fill="{line}"/>'
        f'<rect x="{x + 3 * b}" y="{y + 3 * b}" width="{w - 6 * b}" height="{h - 6 * b}" fill="#FFFFFF"/>'
    )


CARD_W, CARD_H = 1012, 638


def card_svg(starter, sprites):
    """Card in the colours of the starter: dark header, light floor tiles."""
    white, light, dark, black = PALETTES[starter["id"]]
    header = 120
    # floor tiles like the lab's
    tiles = "".join(
        f'<rect x="{x}" y="{header}" width="4" height="{CARD_H - header}" fill="{light}"/>' for x in range(0, CARD_W, 46)
    ) + "".join(
        f'<rect x="0" y="{y}" width="{CARD_W}" height="4" fill="{light}"/>' for y in range(header + 40, CARD_H, 46)
    )
    name_scale = 8 if len(starter["name"]) <= 8 else 7
    egg_x = CARD_W - 60 - 16 * 4
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{CARD_W}" height="{CARD_H}" viewBox="0 0 {CARD_W} {CARD_H}" shape-rendering="crispEdges">
  <rect width="{CARD_W}" height="{CARD_H}" fill="{white}"/>
  {tiles}
  <rect width="{CARD_W}" height="{header}" fill="{dark}"/>
  <rect y="{header}" width="{CARD_W}" height="8" fill="{black}"/>
  {text_rects("EUDIMON", 60 + 7, 32 + 7, 8, black)}
  {text_rects("EUDIMON", 60, 32, 8, white)}
  {sprite_rects("egg", sprites["egg"], egg_x, 28, 4)}
  {text_rects(starter["label"], egg_x - 24 - text_width(starter["label"], 3), 50, 3, white)}
  {sprite_rects(starter["id"], sprites[starter["id"]], CARD_W - 40 * 11 - 40, header + 30, 11)}
  {text_rects("NO." + str(starter["dex"]).zfill(3), 60, header + 70, 5, dark)}
  {text_rects(starter["name"], 60, header + 130, name_scale, black)}
  {text_rects("TYPE/", 60, header + 230, 4, black)}
  {text_rects(starter["type"], 60, header + 270, 4, black)}
  {gb_box(40, CARD_H - 150, 470, 110, 6, light)}
  {text_rects(starter["footer"][0], 76, CARD_H - 122, 4, black)}
  {text_rects(starter["footer"][1], 76, CARD_H - 82, 3, dark)}
  <rect x="0" y="0" width="{CARD_W}" height="{CARD_H}" fill="none" stroke="{black}" stroke-width="16"/>
</svg>
"""


LOGO = 256


def logo_svg(starter, sprites):
    scale = 5
    offset = (LOGO - 40 * scale) // 2
    light = PALETTES[starter["id"]][1]
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{LOGO}" height="{LOGO}" viewBox="0 0 {LOGO} {LOGO}" shape-rendering="crispEdges">
  <rect width="{LOGO}" height="{LOGO}" fill="{light}"/>
  <rect x="8" y="8" width="{LOGO - 16}" height="{LOGO - 16}" fill="#FFFFFF"/>
  {sprite_rects(starter["id"], sprites[starter["id"]], offset, offset, scale)}
</svg>
"""


def render_png(svg, target):
    with tempfile.NamedTemporaryFile("w", suffix=".svg", delete=False) as f:
        f.write(svg)
    subprocess.run(["rsvg-convert", f.name, "-o", str(target)], check=True)
    print("wrote", target.relative_to(ROOT) if target.is_relative_to(ROOT) else target)


def to_ts(sprites):
    out = [
        "// Generated by scripts/generate-eudimon-sprites.py - do not edit by hand.",
        "// rows: '.' transparent, otherwise the index into palette (white, light, dark, black)",
        "",
        "export const SPRITES = {",
    ]
    for name, rows in sprites.items():
        palette = ", ".join(f"'{c}'" for c in PALETTES[name])
        out.append(f"  {name}: {{")
        out.append(f"    palette: [{palette}],")
        out.append("    rows: [")
        out += [f"      '{r}'," for r in rows]
        out.append("    ],")
        out.append("  },")
    out += ["} as const;", "", "export type SpriteName = keyof typeof SPRITES;", ""]
    return "\n".join(out)


def preview(name, rows, out_dir, scale=8):
    h, w = len(rows), len(rows[0])
    rects = sprite_rects(name, rows, 0, 0, scale)
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w * scale}" height="{h * scale}" shape-rendering="crispEdges">'
        f'<rect width="100%" height="100%" fill="#e8f0ff"/>{rects}</svg>'
    )
    render_png(svg, out_dir / f"{name}.png")


if __name__ == "__main__":
    sprites = {name: fn().rows() for name, fn in SPRITES.items()}
    OUT.write_text(to_ts(sprites))
    print("wrote", OUT.relative_to(ROOT))
    for starter in CARD_STARTERS:
        render_png(card_svg(starter, sprites), IMAGES / f"eudimon-{starter['id']}.png")
        render_png(logo_svg(starter, sprites), IMAGES / f"eudimon-{starter['id']}-logo.png")
    if "--preview" in sys.argv:
        out_dir = pathlib.Path(sys.argv[sys.argv.index("--preview") + 1])
        out_dir.mkdir(parents=True, exist_ok=True)
        for name, rows in sprites.items():
            preview(name, rows, out_dir)
        print("previews in", out_dir)
