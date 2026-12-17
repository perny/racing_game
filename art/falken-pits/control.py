"""Race control. Run with Blender --background --factory-startup --python control.py.
The local origin on the ground is the centre of the timing lift. Units are metres.
"""
import bpy
from math import cos, sin, pi, ceil
from mathutils import Vector
from pathlib import Path

root = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
parts = {}
palette = {
    'Porcelain': ('d8dbda', .37, .36),
    'Aluminium': ('a7afb3', .71, .28),
    'Shadow': ('252c33', .42, .54),
    'Core': ('757b7b', .07, .71),
    'Signal': ('d92321', .34, .28),
    'Smoke': ('446375', .47, .12),
    'Desk': ('4c433b', .16, .57),
}

def polygon(mat, pts):
    verts, faces = parts.setdefault(mat, ([], []))
    faces.append(list(range(len(verts), len(verts)+len(pts))))
    verts.extend((x, -z, y) for x,y,z in pts)

def outline(x,y,z,w,d,r,n=6):
    for i, (sx,sz) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))):
        for j in range(n+1):
            a = (i + (j / n if n else .5)) * pi / 2
            yield (x + sx*(w/2-r)+r*cos(a), y, z+sz*(d/2-r)+r*sin(a))

def skin(mat, rings, capped=True):
    for bot,top in zip(rings,rings[1:]):
        for i in range(len(bot)):
            polygon(mat,[bot[i-1],top[i-1],top[i],bot[i]])
    if capped:
        polygon(mat, rings[0])
        polygon(mat, rings[-1][::-1])

def slab(mat, x,y,z, w,h,d,r=0,lip=0):
    profile = [(0,0),(0,h)]
    if lip:
        profile = [(lip,0),(0,lip),(0,h-lip),(lip,h)]
    skin(mat,[list(outline(x,y+b,z,w-a*2,d-a*2,r,8 if r else 0)) for a,b in profile])

def beam(mat,a,b,w,d=None):
    a,b = Vector(a),Vector(b)
    axis=(b-a).normalized()
    u = axis.cross(Vector((0,0,1)))
    if u.length < .001:
        u = axis.cross(Vector((0,1,0)))
    u.normalize()
    v = u.cross(axis)
    offsets = [u*s*w/2+v*t*(d or w)/2 for s,t in ((1,1),(-1,1),(-1,-1),(1,-1))]
    skin(mat,[[p+o for o in offsets] for p in (a,b)])

def curtain(x,y,z,w,h,d,r,flare):
    a = list(outline(x,y,z,w,d,r))
    b = list(outline(x,y+h,z,w+2*flare,d+2*flare,r+flare))
    skin('Smoke',[a,b],False)
    for i in range(len(a)):
        count = ceil((Vector(a[i])-Vector(a[i-1])).length/1.65)
        for j in range(count):
            beam('Shadow',Vector(a[i-1]).lerp(Vector(a[i]),j/count),
                 Vector(b[i-1]).lerp(Vector(b[i]),j/count),.092)
    f = 1-0.58/h
    skin('Aluminium',[list(outline(x,y+h-q,z,w+2*f*flare,d+2*f*flare,r+f*flare)) for q in (.61,.55)],False)

# Service core and lift shaft. Vertical fins climb past the observation deck.
slab('Core', -2,0,0, 13,15,19,.4,.12)
slab('Shadow', 2,0,0, 10,16,12,.5)
slab('Core', -8,0,0, 5,27,8,.3,.12)
for i in range(15):
    slab('Aluminium', -10.54,.2,(i-7)*.51,.22,26.6,.12)
for s in (-1,1):
    for k in range(8):
        slab('Aluminium',-.27,1+k*1.58, s*9.53,8,.07,.15)
    for dx in (-6,5.6):
        beam('Porcelain',(dx*.56,0,6*s),(dx*1.47,15,13*s),.9,1.24)
        beam('Porcelain',(dx*.56,0,6*s),(dx*1.47,15,1*s),.9,1.24)
    slab('Signal', 7.01,0,5.4*s,.18,15,.38)
    slab('Aluminium', 7.1,0,4.93*s,.15,15,.15)
slab('Shadow',7,4,0,.45,9,8)
for i in range(25):
    slab('Core',7.25,1.3+i*.11,0,.22,.04,7.9)

# Wraparound viewing galleries, the upper deck overhangs the lower deck.
for y,w,d in ((15,18,28),(19.68,20,30)):
    slab('Shadow',1,y-.52,0,w+2.5,.94,d+2.5,4.1,.18)
    slab('Porcelain',1,y-.21,0,w+3.5,.71,d+3.5,4.6,.11)
    slab('Aluminium',1,y+.5,0,w+3.15,.08,d+3.15,4.5)
    curtain(1,y+.54,0,w,3.65,d,3,1.1)
    slab('Shadow',-2,y,0,8,4.4,11)
    # Desks with banks of timing monitors
    for s in range(-5,6):
        slab('Desk',w/2-1.4,y+.55,s*1.88,1.2,.8,1.84)
        slab('Aluminium',w/2-1.4,y+1.34,s*1.88,1.32,.085,1.84)
        slab('Shadow',w/2-1.2,y+1.5,s*1.88,.13,.49,.95)
        slab('Shadow',w/2-1.2,y+1.4,s*1.88,.06,.22,.09)
        slab('Desk',w/2-2.57,y+.57,s*1.88,.26,1.2,.63)
    for i in (-1,1):
        for j in range(-2,3):
            slab('Porcelain',j*2.84+1,y+.52,i*(d/2-2),.36,3.72,.36)
slab('Shadow',1,23.82,0,24,.58,34,5,.1)
slab('Signal',1,24.16,0,25,.83,35,5.4,.15)
slab('Porcelain',1,24.99,0,24.54,.25,34.54,5.2,.08)
slab('Core',1,25.23,0,23.7,.08,33.7,5.2)
for z in (-8,8):
    slab('Shadow',-2,25.3,z,4,1.42,5)
    for i in range(9):
        slab('Aluminium',-2,25.44+i*.145,z,4.12,.046,5.12)
    for x in (-3,-1):
        beam('Aluminium',(x,25.3,z*1.2),(x,29,z*1.2),.07)
for i in range(3):
    a=2*pi*i/3
    beam('Aluminium',(-8+.55*cos(a),27,.55*sin(a)),(-8,34,0),.114)
    beam('Shadow',(-8+2*cos(a),27,2*sin(a)),(-8,31,0),.035)
beam('Aluminium',(-8,27,0),(-8,36,0),.1)
slab('Signal',-8.0,35.86,0,.24,.25,.24)

for name,(vertices,faces) in parts.items():
    me = bpy.data.meshes.new(name)
    me.from_pydata(vertices, [], faces)
    me.update()
    obj = bpy.data.objects.new(name,me)
    bpy.context.collection.objects.link(obj)
    mat=bpy.data.materials.new(name)
    rgb,m,r=palette[name]
    c=tuple((int(rgb[i:i+2],16)/255)**2.2 for i in (0,2,4))+(1.,)
    mat.diffuse_color=c
    mat.metallic=m
    mat.roughness=r
    mat.use_nodes=True
    shader=mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=c
    shader.inputs['Metallic'].default_value=m
    shader.inputs['Roughness'].default_value=r
    me.materials.append(mat)
bpy.ops.wm.save_as_mainfile(filepath=str(Path(__file__).with_name("Control.blend")),compress=True)
bpy.ops.export_scene.gltf(filepath=str(root/"Server/public/pits/control.glb"),export_format='GLB')
