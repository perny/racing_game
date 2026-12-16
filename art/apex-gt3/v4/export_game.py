"""Run in Blender 5.2 with the saved v4 scene in a fresh background process.
blender -b APEX-GT3-v4.blend --python-exit-code 1 -P export_game.py
The studio scene is never saved. Export one reusable kit in metres.
"""
from collections import defaultdict
from pathlib import Path
from math import radians
from mathutils import Matrix
import bpy
import bmesh

scene = bpy.context.scene
out = Path(bpy.data.filepath).parents[3] / 'Server/public/models/apex-gt3.glb'
assert bpy.app.background and Path(bpy.data.filepath).name == 'APEX-GT3-v4.blend'
red, blue = list(scene.collection.children)[:2]
# Blender front is -Y. Rotate before glTF's conversion to Y-up so Three.js faces -Z.
rotation = Matrix.Diagonal((-1, -1, 1, 1))
skip = ('Heat shield perforation','Core fins','Sidewall type','Drilled','Reflector','Lamp microprism',
        'Rotor bobbin','Caliper pin','Cap screw','Hex drive','Seat.', 'Side vent','Retainer','Mould keyline',
        'Turned braking surface','Slider gasket','Slotted rotor','Turn array','Dry break filler','Filler surround',
        'Rim pocket','Hub recess','Serration','Valve','Tire casing seam','Sidewall bars','Milled facet',
        'Rain lamp reflector','Bead','Intercooler','Engine outlet','Clear lens','Caliper lettering',
        'Harness','Recaro','Head rest','Shoulder wing','Dashboard','Steering wheel','Cage','Rear bulkhead',
        'Seat back','Roll hoop','Interior lining','Rear view camera','Lamp ribs','Fender reveal',
        'Canopy seal','Aero catch', 'Stop bar elements','Louver highlight',
        'Wing sponsor','Mirror foot','Flush catch | keyway','Quick release','Intake fins','Team name')
# Tiny fasteners and grill cells are below pixel size in the chase cameras.
def role(o, player):
    n=o.name
    if o.type not in {'MESH','CURVE','FONT'} or n.startswith(skip): return
    if n.startswith(('Anthropic |','OpenAI |','Door ID','Roof ID','Wing ID','Race ID')):
        return 'Livery'+str(player)
    if player==2: return
    if o.parent.name.startswith(('Spin ','Steer ')):
        if not o.parent.name.endswith('Front.L'): return
        return 'Wheel' if o.parent.name.startswith('Spin ') else 'Caliper'
    m=o.material_slots[0].material.name
    if m in ('Clear lens','Smoked optical polycarbonate'): return
    if n.startswith(('Y | light guide','Stop bar','Rain lamp optic')): return 'Stops'
    if m=='Ice LED': return 'Lights'
    if m.startswith('01 '): return 'Paint'
    if m.startswith('Smoke laminated'): return 'Windows'
    if m in ('Porcelain','Volt'): return 'Graphics'
    if m in ('Machined titanium','Satin tungsten','Titanium oxide','Anodised bronze'): return 'Alloy'
    return 'Carbon'

def simplify(o, group):
    for mod in o.modifiers:
        if mod.type=='BEVEL': mod.segments=1
    if o.type in ('CURVE','FONT'):
        o.data.bevel_resolution=0
        o.data.resolution_u=2
        return
    # Keep edges on the paint and letter outlines. Remove planar tessellation and
    # redundant curved samples while retaining the original apertures and decals.
    n=o.name
    count=len(o.data.polygons)
    if count<32 or n.startswith(('Rear script','Race ID','Wing ID','Badge','Team signature','Class')):return
    # Dissolving edges across curved glass or glyph counters erases their shape.
    if n.startswith(('Panoramic canopy','Side glazing','Sun strip','Roof ID','Door ID',
                     'Anthropic |','OpenAI |','Wing suction','Wing pressure','Wing chevron')):
        mod=o.modifiers.new('Preserve outline','DECIMATE')
        mod.ratio=.32 if group.startswith('Livery') else .26
        return
    mod=o.modifiers.new('Game planar','DECIMATE')
    mod.decimate_type='DISSOLVE'
    fine=n.startswith(('Wing suction','Wing pressure','Offset racing','Roof offset','Bumper shoulder',
                       'Kamm lip','Tail mask','Sculpted sill','Number roundel','Sweep','Clamshell','Wing chevron'))
    mod.angle_limit=radians(.45 if fine else 1.0 if group.startswith('Livery') else 3.5)
    mod.use_dissolve_boundaries=True
    if n.startswith(('Clamshell','Sculpted sill','Semi slick','Extractor | dark','Projector surround','Optic')):
        mod=o.modifiers.new('Game curvature','DECIMATE')
        mod.ratio=.1 if n.startswith('Clamshell') else .34

parts=[]
for number,team in enumerate((red,blue),1):
    base=next(o for o in team.objects if not o.parent)
    for ob in team.all_objects:
        group=role(ob,number)
        if group:
            simplify(ob,group)
            parts.append((ob,group,base))

bpy.context.view_layer.update()
graph=bpy.context.evaluated_depsgraph_get()
batches=defaultdict(lambda: ([],[],[]))
for ob,group,base in parts:
    # Wheels and calipers are exported in hub coordinates; the game instances them.
    parent=ob.parent if group in ('Wheel','Caliper') else base
    transform=rotation @ parent.matrix_world.inverted() @ ob.matrix_world
    src=ob.evaluated_get(graph)
    data=src.to_mesh()
    vs,faces,colors=batches[group]
    offset=len(vs)
    # Reduce the angle of the game foil so its print clears the trailing edge
    # from a low chase camera. Keep the brackets and endplates in place.
    wing=ob.name.startswith(('Wing suction','Wing pressure','Wing chevron','Gurney return')) or '| Rear wing' in ob.name
    for v in data.vertices:
        p=transform @ v.co
        if wing:p.z+=(p.y+2.098)*.25
        if ob.name.startswith(('Rear script','Race ID')):p.y-=.013
        vs.append(p)
    faces.extend(tuple(offset+i for i in p.vertices) for p in data.polygons)
    mat=ob.material_slots[0].material
    color=tuple(mat.diffuse_color)
    if mat.name.startswith('01 '):color=(.065,.065,.065,1)
    colors.extend([color]*len(data.vertices))
    src.to_mesh_clear()

bpy.ops.object.select_all(action='DESELECT')
for name,(vs,faces,colors) in batches.items():
    data=bpy.data.meshes.new('GT3 '+name)
    data.from_pydata(vs,[],faces)
    data.update()
    if name in ('Wheel','Carbon','Graphics','Alloy','Caliper','Livery1','Livery2'):
        attr=data.color_attributes.new(name='Tint',type='BYTE_COLOR',domain='POINT')
        for dst,rgba in zip(attr.data,colors): dst.color=rgba
        data.color_attributes.active_color=attr
    bm=bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.triangulate(bm,faces=list(bm.faces))
    for f in bm.faces:f.smooth=True
    for edge in bm.edges:
        edge.smooth=edge.calc_face_angle(0)<radians(47)
    bm.to_mesh(data)
    bm.free()
    data.validate()
    data.update()
    obj=bpy.data.objects.new(name,data)
    scene.collection.objects.link(obj)
    obj.select_set(True)
    print(name,len(data.polygons))
assert set(batches)=={'Paint','Wheel','Caliper','Windows','Livery1','Livery2','Lights','Stops','Alloy','Graphics','Carbon'}
out.parent.mkdir(exist_ok=True)
assert bpy.ops.export_scene.gltf(filepath=str(out),use_selection=True,export_format='GLB',
    export_materials='NONE',export_vertex_color='ACTIVE',export_active_vertex_color_when_no_material=True,
    export_texcoords=False,export_animations=False,export_cameras=False,export_lights=False)=={'FINISHED'}
