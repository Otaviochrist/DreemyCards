#!/usr/bin/env python3
"""Round 2: abstract Brazilian marks from the poster/folk refs (no letters, no nature)."""
import math
from pathlib import Path

OUT = Path(__file__).parent
G, Y, K, W = "#1F4729", "#E0B33A", "#111111", "#F4F0E4"
CX, CY, R = 128.0, 128.0, 112.0


def pt(cx, cy, r, deg):
    a = math.radians(deg)
    return (cx + r * math.cos(a), cy + r * math.sin(a))


def rnd(p):
    return f"{p[0]:.2f} {p[1]:.2f}"


def clip_in(x, y, r=R - 2):
    dx, dy = x - CX, y - CY
    d = math.hypot(dx, dy) or 1
    if d <= r:
        return (x, y)
    s = r / d
    return (CX + dx * s, CY + dy * s)


def svg(title, inner):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" '
        f'role="img" aria-labelledby="title">\n  <title id="title">{title}</title>\n{inner}</svg>\n'
    )


def field(fill):
    return f'    <circle cx="128" cy="128" r="112" fill="{fill}"/>'


def ray_band(sx, sy, core, a, half, fill_unused=None):
    """Trapezoid ray: inner on the core, outer as a chord on the badge rim."""
    i0 = pt(sx, sy, core, a - half)
    i1 = pt(sx, sy, core, a + half)
    o0 = clip_in(*pt(sx, sy, 220, a - half), r=R - 2)
    o1 = clip_in(*pt(sx, sy, 220, a + half), r=R - 2)
    return f"M{rnd(i0)}L{rnd(o0)}L{rnd(o1)}L{rnd(i1)}Z"


# --- A Sol: sun low, poster bands up ---
def sol_paths(fill):
    sx, sy, core = 128.0, 172.0, 46.0
    parts = [f'<circle cx="{sx}" cy="{sy}" r="{core}" fill="{fill}"/>']
    d = "".join(ray_band(sx, sy, core - 0.5, a, 11) for a in (-150, -120, -90, -60, -30))
    parts.append(f'<path fill="{fill}" d="{d}"/>')
    return "\n".join(parts)


# --- B Semente: vesica (two arcs) — seed/falls, not a fruit ---
def semente_path(fill):
    r = 78.0
    top = (CX, CY - 72)
    bot = (CX, CY + 72)
    return (
        f'<path fill="{fill}" d="M{rnd(top)}A{r} {r} 0 0 1 {rnd(bot)}A{r} {r} 0 0 1 {rnd(top)}Z"/>'
    )


# --- C Cartaz: sun at top, poster bands down ---
def faixas_path(fill):
    sx, sy, core = 128.0, 84.0, 46.0
    parts = [f'<circle cx="{sx}" cy="{sy}" r="{core}" fill="{fill}"/>']
    d = "".join(ray_band(sx, sy, core - 0.5, a, 11) for a in (30, 60, 90, 120, 150))
    parts.append(f'<path fill="{fill}" d="{d}"/>')
    return "\n".join(parts)


def mark(title, field_c, art):
    inner = f'  <g id="symbol">\n{field(field_c)}\n{art}\n  </g>\n'
    return svg(title, inner)


files = {
    "a-sol-black.svg": mark("DreemyCards A Sol", K, sol_paths(W)),
    "b-semente-black.svg": mark("DreemyCards B Semente", K, semente_path(W)),
    "c-cartaz-sol-black.svg": mark("DreemyCards C Cartaz", K, faixas_path(W)),
    "a-sol-color.svg": mark("DreemyCards A Sol colour", G, sol_paths(Y)),
    "b-semente-color.svg": mark("DreemyCards B Semente colour", G, semente_path(Y)),
    "c-cartaz-sol-color.svg": mark("DreemyCards C Cartaz colour", G, faixas_path(Y)),
}

for name, body in files.items():
    (OUT / name).write_text(body, encoding="utf-8")
    print("wrote", name)
