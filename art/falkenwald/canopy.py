"""Render a paired sprite for instanced trees from a CC0 Poly Haven .blend.
blender -b /path/to/tree.blend --python canopy.py -- output.png
"""
import bpy, sys
from mathutils import Vector
scene=bpy.context.scene
trees=[o for o in scene.objects if o.type=='MESH' and not o.hide_render]
print('Crown sources',[(o.name,tuple(o.dimensions)) for o in trees][:30],flush=True)
top=max(trees,key=lambda o:o.dimensions.z)
for o in trees:
    if (o.location-top.location).length>top.dimensions.z*.38: o.hide_render=True
bounds=[o.matrix_world @ Vector(v) for o in trees if not o.hide_render for v in o.bound_box]
lo,hi=[Vector([fn(v[i] for v in bounds) for i in range(3)]) for fn in (min,max)]
center=(lo+hi)/2
bpy.ops.object.camera_add(location=center+Vector((0,-60,0)))
cam=bpy.context.object
scene.camera=cam
cam.rotation_euler=(center-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.type='ORTHO'
cam.data.ortho_scale=max(hi-lo)*1.02
bpy.ops.object.light_add(type='SUN', location=(0,0,50))
sun=bpy.context.object
sun.rotation_euler=Vector((-.65,.23,-.71)).to_track_quat('-Z','Y').to_euler()
sun.data.energy=3
scene.world=bpy.data.worlds.new("Alpine skylight")
scene.world.color=(.5,.65,.78)
scene.render.engine='CYCLES'
scene.cycles.samples=4
scene.cycles.transparent_max_bounces=36
scene.cycles.max_bounces=1
scene.render.film_transparent=True
scene.render.resolution_x=scene.render.resolution_y=1024
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGBA'
scene.render.filepath=sys.argv[-1]
bpy.ops.render.render(write_still=True)
