"""Authored furniture library for export_pbr.py: contemporary upholstered pieces and sanitaryware.

Poly Haven (CC0) has no contemporary sofa, bed or toilet: its sofas and armchairs are classical, vintage or leather.
These pieces are modelled here instead, in metres at catalogue sizes, from soft rounded meshes (bevelled, puffed
grids) so upholstery and ceramic read as real objects under the baked light. Sizes, orientation, placement rules
and materials of every piece are listed in asset-registry.json.
"""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector, noise


def _mesh(name, bm, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = smooth
    me.materials.append(mat)
    return bpy.data.objects.new(name, me)


def rounded(name, w, d, h, mat, r=.03, puff=0.0, cuts=6, segments=3, rest=True):
    """Box of w x d x h centred on the origin, every edge rounded to r, faces bulged outward by up to puff
    (except the underside when rest: it sits flat on whatever carries it)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=cuts, use_grid_fill=True)
    bm.normal_update()
    sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.link_faces[0].normal.dot(e.link_faces[1].normal) < .5]
    bmesh.ops.bevel(bm, geom=sharp, offset=min(r, min(w, d, h) * .45), segments=segments, profile=.5,
                    affect='EDGES', clamp_overlap=True)
    if puff:
        bm.normal_update()
        half = (w / 2, d / 2, h / 2)
        for v in bm.verts:
            k = max(range(3), key=lambda i: abs(v.normal[i]))
            if rest and k == 2 and v.normal.z < 0:
                continue
            a, b = [i for i in range(3) if i != k]
            g = max(0, 1 - (v.co[a] / half[a]) ** 2) * max(0, 1 - (v.co[b] / half[b]) ** 2)
            v.co[k] += math.copysign(puff * g, v.normal[k])
    return _mesh(name, bm, mat)


def loft(name, rings, mat, n=40, cap_top=True):
    """Smooth solid through superellipse rings (cx, cy, z, rx, ry, power, taper): taper narrows the +y end."""
    bm = bmesh.new()
    loops = []
    for cx, cy, z, rx, ry, pw, taper in rings:
        loop = []
        for i in range(n):
            a = 2 * math.pi * i / n
            c, s = math.cos(a), math.sin(a)
            x = rx * math.copysign(abs(c) ** (2 / pw), c)
            y = ry * math.copysign(abs(s) ** (2 / pw), s)
            x *= 1 - taper * max(0.0, y / ry)
            loop.append(bm.verts.new((cx + x, cy + y, z)))
        loops.append(loop)
    for lo, hi in zip(loops, loops[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    if cap_top:
        top = loops[-1]
        centre = bm.verts.new((sum(v.co.x for v in top) / n, sum(v.co.y for v in top) / n, top[0].co.z))
        for i in range(n):
            bm.faces.new((top[i], top[(i + 1) % n], centre))
    bm.normal_update()
    return _mesh(name, bm, mat)


def place(o, x, y, z, rot=0.0, tilt=None):
    """Move a centred piece so its footprint centre is (x, y) and its centre height z; tilt = (axis, radians)."""
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, 'Z')
    if tilt:
        m = m @ Matrix.Rotation(tilt[1], 4, tilt[0])
    o.matrix_world = m
    return o


def pillow(name, t, w, h, mat, nu=14, nv=18, seam=.1):
    """Stuffed pillow: two faces bulging to t at the centre and pinched to a seam at the edge (w along y, h along z)."""
    bm = bmesh.new()
    grid = {}
    for side in (1, -1):
        for i in range(nu + 1):
            for k in range(nv + 1):
                u, v = 2 * i / nu - 1, 2 * k / nv - 1
                edge = i in (0, nu) or k in (0, nv)
                if edge and side < 0:
                    grid[side, i, k] = grid[1, i, k]
                    continue
                f = seam + (1 - seam) * math.sqrt(max(0, (1 - abs(u) ** 3) * (1 - abs(v) ** 3)))
                grid[side, i, k] = bm.verts.new((side * t / 2 * f if not edge else 0, u * w / 2, v * h / 2))
    for side in (1, -1):
        for i in range(nu):
            for k in range(nv):
                q = [grid[side, i, k], grid[side, i + 1, k], grid[side, i + 1, k + 1], grid[side, i, k + 1]]
                bm.faces.new(q if side > 0 else q[::-1])   # wound outward by construction (+x front, -x back)
    return _mesh(name, bm, mat)


def bounds(o):
    co = [o.matrix_world @ v.co for v in o.data.vertices]
    return [min(c[i] for c in co) for i in range(3)], [max(c[i] for c in co) for i in range(3)]


def settle(o, **at):
    """Slide o so its world bounds meet the given planes, e.g. xmin=.2, zmin=.38: pieces touch, never intersect."""
    lo, hi = bounds(o)
    d = [0.0, 0.0, 0.0]
    for key, v in at.items():
        i = 'xyz'.index(key[0])
        d[i] = v - (lo[i] if key.endswith('min') else hi[i])
    o.matrix_world = Matrix.Translation(d) @ o.matrix_world
    return o


# ---------------------------------------------------------------- sofa
GAP = .003   # pieces rest against each other with a few millimetres to spare, so no bake texel lies inside a solid


def sofa(adopt, F, x0, y0, length, depth=.92, rng=None, accent=None):
    """Low three-seat sofa, back on the wall at x0, seat facing +x; footprint x0..x0+depth, y0..y0+length."""
    j = (lambda s: rng.uniform(-s, s)) if rng else (lambda s: 0.0)
    out = []
    for dy in (.07, length - .07):   # slim oak block legs keep a shadow gap under the base
        for dx in (.07, depth - .07):
            out.append(place(rounded('Sofa leg', .045, .045, .1, F['oak'], r=.006, cuts=0, segments=2), x0 + dx, y0 + dy, .05))
    base = settle(place(rounded('Sofa base', depth, length, .28, F['boucle'], r=.035, puff=.006), x0 + depth / 2, y0 + length / 2, 0),
                  zmin=.1 + GAP)
    seat = bounds(base)[1][2]
    back = settle(place(rounded('Sofa back', .2, length, .4, F['boucle'], r=.06, puff=.01), 0, y0 + length / 2, 0), xmin=x0, zmin=seat + GAP)
    bx = bounds(back)[1][0]
    arms = [settle(place(rounded('Sofa arm', x0 + depth - bx - GAP, .19, .24, F['boucle'], r=.07, puff=.01), 0, 0, 0),
                   xmin=bx + GAP, zmin=seat + GAP, **{'ymin' if k else 'ymax': y0 if k else y0 + length}) for k in (1, 0)]
    out += [base, back, *arms]
    ya, yb = bounds(arms[0])[1][1] + GAP, bounds(arms[1])[0][1] - GAP
    seats = 3 if length > 2.1 else 2
    span = (yb - ya) / seats
    for i in range(seats):
        puff = .018
        c = settle(place(rounded('Seat cushion', depth - (bx - x0) - .03, span - 2 * puff - GAP, .15, F['boucle'], r=.055, puff=puff),
                         0, ya + span * (i + .5) + j(.003), 0, j(.008)), xmin=bx + GAP, zmin=seat + GAP)
        top = bounds(c)[1][2]
        p = place(pillow('Back cushion', .2, span - .02, .46, F['boucle']), 0, ya + span * (i + .5), 0, j(.02), ('Y', -.2 + j(.03)))
        out += [c, settle(p, xmin=bx + GAP, zmin=top - .012)]   # the pinched seam sinks into the seat foam
    if accent is not None:   # one accent cushion leaning in a corner, as people leave them
        a = place(pillow('Accent cushion', .15, .45, .45, accent), 0, ya + .3, 0, .25, ('Y', -.42))
        lo, hi = bounds(out[-1])
        out.append(settle(a, xmin=hi[0] - .05, zmin=top - .01))
    for o in out:
        adopt(o)
    return out


# ---------------------------------------------------------------- bed
def duvet(name, x0, x1, y0, y1, top, drop, mat, r=.07, seed=0.0, fold=.022):
    """Duvet over the mattress: a soft shell whose skirt hangs drop below the top and folds along the sides."""
    w, d, h = x1 - x0, y1 - y0, drop
    o = rounded(name, w, d, h, mat, r=r, puff=.012, cuts=14, segments=4)
    for v in o.data.vertices:
        c = v.co
        depth = (h / 2 - c.z) / h             # 0 at the top, 1 at the hem
        if depth <= .08:
            c.z += .005 * noise.noise(Vector((c.x * 3.1, c.y * 3.1, seed)))
            continue
        side = abs(c.y) > d / 2 - r * 1.2    # long sides and foot end fold; the head end is tucked
        along = c.x if side else c.y
        f = fold * depth ** 1.4 * (math.sin(along * 9.0 + seed) + .6 * noise.noise(Vector((along * 2.3, seed, depth))))
        if side:
            c.y += math.copysign(f, c.y)
        elif c.x > 0:
            c.x += f
        c.z += .012 * depth * noise.noise(Vector((along * 4.0, seed + 3, 0)))
    o.data.update()
    return place(o, (x0 + x1) / 2, (y0 + y1) / 2, top - h / 2)


def bed(adopt, F, x0, yc, length, width, duvet_mat, head=1.05, rng=None):
    """Upholstered bed, headboard on the wall at x0, length along +x; footprint x0..x0+length, yc +- width/2."""
    j = (lambda s: rng.uniform(-s, s)) if rng else (lambda s: 0.0)
    seed = rng.uniform(0, 50) if rng else 0.0
    y0 = yc - width / 2
    hb = settle(place(rounded('Bed headboard', .1, width + .08, head, F['boucle'], r=.04, puff=.012), 0, yc, 0), xmin=x0, zmin=0)
    hx = bounds(hb)[1][0]
    frame = settle(place(rounded('Bed frame', x0 + length - hx - GAP, width, .26, F['boucle'], r=.03, puff=.006), 0, yc, 0),
                   xmin=hx + GAP, zmin=.06)
    plinth = settle(place(rounded('Bed plinth', length - .4, width - .2, .06, F['plinth'], r=.005, cuts=0, segments=1), 0, yc, 0),
                    xmin=hx + .1, zmin=0)
    ftop = bounds(frame)[1][2]
    mat = settle(place(rounded('Mattress', length - .2, width - .04, .22, F['cotton'], r=.06, puff=.01), 0, yc, 0),
                 xmin=hx + .02, zmin=ftop + GAP)
    mtop = bounds(mat)[1][2]
    cover = duvet('Duvet', x0 + .62, x0 + length + .04, y0 - .045, y0 + width + .045, mtop + .05, mtop + .05 - ftop + .07, duvet_mat, seed=seed)
    dtop = bounds(cover)[1][2]
    fold = settle(place(rounded('Duvet fold', .28, width + .1, .045, duvet_mat, r=.02, puff=.01, cuts=8), x0 + .74, yc, 0), zmin=dtop + GAP)
    out = [hb, frame, plinth, mat, cover, fold]
    pw = min(.7, width / 2 - .06)
    for k in (-1, 1):   # sleeping pillows lean on the headboard, resting on the mattress behind the duvet
        p = place(pillow('Pillow', .17, pw, .5, F['cotton']), 0, yc + k * (pw / 2 + .015), 0, j(.04), ('Y', -.5 + j(.05)))
        out.append(settle(p, xmin=hx + GAP, zmin=mtop - .01))
    throw = duvet('Throw', x0 + length - .56, x0 + length + .065, y0 - .1, y0 + width + .1, dtop + .03, .34, F['linen'], r=.03, seed=seed + 9, fold=.012)
    out.append(throw)
    for o in out:
        adopt(o)
    return out


# ---------------------------------------------------------------- close-coupled toilet
def toilet(adopt, F, pieces):
    """Close-coupled toilet, lid down, fitted inside the spec's toilet fixture boxes (same footprint and heights)."""
    cistern = next(f for f in pieces if f['name'] == 'toilet-cistern')
    body = [f for f in pieces if f['name'] in ('toilet-pedestal', 'toilet-seat')]
    cx, cy = cistern['x'] + cistern['w'] / 2, cistern['y'] + cistern['d'] / 2
    bx0, by0 = min(f['x'] for f in body), min(f['y'] for f in body)
    bx1, by1 = max(f['x'] + f['w'] for f in body), max(f['y'] + f['d'] for f in body)
    dx, dy = (bx0 + bx1) / 2 - cx, (by0 + by1) / 2 - cy
    along_y = abs(dy) >= abs(dx)
    if along_y:   # local +y points away from the wall the cistern stands on
        rot = 0.0 if dy > 0 else math.pi
        wall = cistern['y'] if dy > 0 else cistern['y'] + cistern['d']
        reach = by1 - cistern['y'] if dy > 0 else cistern['y'] + cistern['d'] - by0
        half, cd, cw, origin = (bx1 - bx0) / 2, cistern['d'], cistern['w'], (cx, wall, 0)
    else:
        rot = -math.pi / 2 if dx > 0 else math.pi / 2
        wall = cistern['x'] if dx > 0 else cistern['x'] + cistern['w']
        reach = bx1 - cistern['x'] if dx > 0 else cistern['x'] + cistern['w'] - bx0
        half, cd, cw, origin = (by1 - by0) / 2, cistern['w'], cistern['d'], (wall, cy, 0)
    seat_top = max(f['z'] + f['h'] for f in body)
    rim, ry = seat_top - .04, (reach - cd) / 2 + .03
    yc, rx = cd + ry - .06, min(half - .01, .19)
    rings = [(0, yc - .02, 0.0, rx * .62, ry * .62, 2.6, .12), (0, yc - .02, .08, rx * .6, ry * .6, 2.6, .12),
             (0, yc, .2, rx * .72, ry * .74, 2.4, .18), (0, yc, rim - .08, rx * .93, ry * .95, 2.2, .26),
             (0, yc, rim - .015, rx, ry, 2.2, .3), (0, yc, rim, rx * .97, ry * .97, 2.2, .3)]
    ly = (cd + .012 + yc + ry * .97) / 2   # lid runs from just in front of the cistern to the rim's front edge
    lr = (yc + ry * .97 - cd - .012) / 2
    lid = [(0, ly, rim + .002, rx * .94, lr * .97, 2.2, .3), (0, ly, rim + .012, rx * .97, lr, 2.2, .3),
           (0, ly, seat_top - .008, rx * .95, lr * .98, 2.2, .3), (0, ly, seat_top, rx * .88, lr * .9, 2.2, .3)]
    ch = min(.4, cistern['z'] + cistern['h'] - rim)
    parts = [loft('Toilet bowl', rings, F['ceramic']), loft('Toilet lid', lid, F['ceramic']),
             place(rounded('Toilet cistern', cw - .01, cd - .01, ch, F['ceramic'], r=.03, puff=.004), 0, cd / 2, rim + ch / 2),
             place(rounded('Flush button', .07, .045, .012, F['chrome'], r=.006, cuts=0, segments=2), 0, cd / 2, rim + ch + .004)]
    turn = Matrix.Translation(origin) @ Matrix.Rotation(rot, 4, 'Z')
    for o in parts:
        o.matrix_world = turn @ o.matrix_world
        adopt(o)
    return parts
