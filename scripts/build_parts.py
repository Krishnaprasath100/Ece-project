"""Run with Blender --background --factory-startup --python scripts/build_parts.py."""
from pathlib import Path
import json
import math
import bpy

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
materials = {}
parts = {}
dark, tin, gold, white = "19212c", "bbc7cf", "efb453", "f3f6ed"

def start(name, pins=None):
    global group
    group = bpy.data.collections.new(name)
    scene.collection.children.link(group)
    parts[name] = dict(pins=pins or {}, shapes=[])

def finish(color, bevel=0):
    obj = bpy.context.object
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    group.objects.link(obj)
    if color not in materials:
        mat = materials[color] = bpy.data.materials.new(color)
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get('Principled BSDF')
        rgb = [int(color[i:i+2],16)/255 for i in (0,2,4)]
        shader.inputs['Base Color'].default_value = [x**2.2 for x in rgb] + [1]
        shader.inputs['Metallic'].default_value = float(color in (tin,gold))
        shader.inputs['Roughness'].default_value = .28 if color in (tin,gold,'e31535') else .52
    obj.data.materials.append(materials[color])
    if bevel:
        mod = obj.modifiers.new("Edge radius","BEVEL")
        mod.width = bevel
        mod.segments = 2
    obj.name = group.name + "_" + color

def box(x,y,z,w,d,h,c,b=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
    obj=bpy.context.object
    for v in obj.data.vertices:
        v.co.x*=w
        v.co.y*=d
        v.co.z*=h
    finish(c,b)

def cyl(x,y,z,r,h,c,axis="z",b=0):
    rot={"x":(0,math.pi/2,0),"y":(math.pi/2,0,0),"z":(0,0,0)}
    bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=r,depth=h,location=(x,y,z),rotation=rot[axis])
    finish(c,b)

def pads(pins):
    for x,y,z in pins.values():
        box(x,y,z-.07,.065,.065,.14,gold)

def ic(n=8):
    box(0,0,.15,n*.091,.39,.23,dark,.025)
    for i in range(n//2):
        for side in (-1,1):
            box((i-(n//2-1)/2)*.18,.22*side,.105,.072,.12,.21,tin,.01)
    cyl(-n*.045+.075,.10,.267,.035,.008,"596371")

uno={**{f"D{i}":[1.04-.119*i-(.055 if i>=8 else 0),.81,.43] for i in range(14)},
     **{f"A{i}":[.43+i*.119,-.81,.43] for i in range(6)},
     "5V":[-.10,-.81,.43],"GND":[.019,-.81,.43]}
start("board-arduino-uno",uno)
box(0,0,.058,2.55,1.92,.095,"057e92",.045)
for x in (-1.14,1.16):
    for y in (-.81,.81):
        cyl(x,y,.11,.08,.015,tin)
        cyl(x,y,.12,.052,.008,dark)
for i in range(15):
    box(.94-i*.117,.36,.109,.013,.76,.005,"2996a1")
for y,sets in [(.81,[(1.04,8),(.033,8)]),(-.81,[(1.025,6),(.257,8)])]:
    for end,count in sets:
        box(end-.119*(count-1)/2,y,.26,.119*count,.15,.315,dark,.012)
        for i in range(count):
            x=end-.119*i
            box(x,y,.419,.079,.076,.008,"536270")
            box(x,y,.424,.059,.058,.008,"080e14")
box(-1.12,.38,.36,.59,.49,.505,tin,.038)
box(-1.42,.38,.36,.015,.38,.38,dark)
box(-1.435,.38,.36,.025,.24,.17,"dde6ef")
box(-1.11,-.50,.29,.51,.37,.36,dark,.025)
cyl(-1.22,-.50,.34,.197,.42,dark,"x")
cyl(-1.44,-.50,.34,.133,.04,"070910","x")
cyl(-1.465,-.50,.34,.048,.018,tin,"x")
box(.29,-.34,.23,1.32,.35,.22,dark,.028)
for i in range(14):
    for y in (-.54,-.14):
        box(-.31+i*.093,y,.18,.049,.10,.134,tin,.009)
for y in (-.48,-.12):
    cyl(-.64,y,.24,.131,.27,dark)
    cyl(-.64,y,.385,.13,.034,tin)
for i in range(2):
    for j in range(3):
        box(1.04+i*.105,.17+j*.105,.235,.056,.056,.25,gold)
box(-.54,.33,.18,.31,.30,.138,dark,.015)
box(-.96,.796,.17,.21,.18,.14,tin)
cyl(-.96,.796,.269,.075,.067,"ce3530")
for i in range(6):
    box(-.72+.143*i,.61,.146,.096,.061,.065,["eee5ce","f5a831","70dc84"][i%3])
for i in range(9):
    box(.10+i*.097,-.625,.11,.051,.022,.008,white)
for x in (.34,.63):
    bpy.ops.mesh.primitive_torus_add(major_radius=.149,minor_radius=.025,major_segments=28,minor_segments=6,location=(x,.301,.118))
    finish(white)
    box(x,.30,.122,.134,.019,.01,white)
box(.63,.30,.122,.019,.134,.01,white)

pins={s:[(i-1.5)*.166,-.56,.17] for i,s in enumerate(("VCC","TRIG","ECHO","GND"))}
start("sensor-hc-sr04",pins)
box(0,0,.04,2.06,.984,.077,"0950b6",.036)
for x in (-.547,.547):
    cyl(x,.075,.35,.385,.55,tin,b=.018)
    cyl(x,.075,.625,.329,.018,"27323b")
    cyl(x,.075,.64,.277,.015,"131a21")
    for i in range(-6,7):
        length=2*math.sqrt(.274**2-(i*.042)**2)
        box(x+i*.042,.075,.653,.009,length,.008,"576773")
        box(x,.075+i*.042,.654,length,.009,.008,"576773")
    for y in (-.4,.4):
        cyl(x*1.73,y,.083,.047,.01,gold)
        cyl(x*1.73,y,.091,.031,.01,dark)
box(0,-.403,.118,.72,.15,.12,dark)
box(0,.23,.116,.192,.40,.08,tin,.034)
pads(pins)
start("actuator-led",{"Anode":[-.11,0,.04],"Cathode":[.11,0,.04]})
for x in (-.11,.11):
    box(x,0,.175,.038,.038,.35,tin)
cyl(0,0,.358,.231,.074,"9f1022",b=.014)
cyl(0,0,.492,.206,.248,"e31535")
bpy.ops.mesh.primitive_uv_sphere_add(segments=28,ring_count=14,radius=.206,location=(0,0,.615))
finish("e31535")
for key in ("R","D"):
    start(key,{"1":[-.55,0,.1],"2":[.55,0,.1]})
    cyl(0,0,.126,.019,1.1,tin,"x")
    cyl(0,0,.126,.108,.584,"dec38c" if key=="R" else dark,"x",.029)
    for x in (-.243,.243):
        cyl(x,0,.126,.123,.113,"dec38c" if key=="R" else dark,"x",.025)
    for x,c in ([(-.16,"76351b"),(-.055,"16181a"),(.045,"d82419"),(.17,gold)] if key=="R" else [(.144,tin)]):
        cyl(x,0,.126,.111,.044,c,"x")
start("U")
ic()
start("J")
box(0,0,.12,1.04,.21,.204,dark,.02)
for i in range(5):
    box((i-2)*.205,0,.293,.063,.063,.586,gold,.006)
start("C")
cyl(0,0,.31,.262,.582,"193a64",b=.026)
cyl(0,0,.603,.235,.015,tin)
box(0,0,.613,.38,.019,.006,dark)
box(0,0,.614,.019,.38,.006,dark)
box(0,-.26,.3,.126,.012,.49,"ccd8e2")
for i in range(3):
    box(0,-.271,.17+i*.127,.074,.008,.018,dark)


graph = bpy.context.evaluated_depsgraph_get()
for key,data in parts.items():
    for obj in bpy.data.collections[key].objects:
        ev=obj.evaluated_get(graph)
        mesh=ev.to_mesh()
        mesh.calc_loop_triangles()
        coords=[round(a,5) for vertex in mesh.vertices for a in (obj.matrix_world @ vertex.co)]
        faces=[i for triangle in mesh.loop_triangles for i in triangle.vertices]
        data["shapes"].append([obj.data.materials[0].name,coords,faces])
        ev.to_mesh_clear()
    # Spread groups across the editable source file only.
    offset = list(parts).index(key)
    for obj in bpy.data.collections[key].objects:
        obj.location.x += (offset%3)*3.5
        obj.location.y -= (offset//3)*2.8
(root/'frontend'/'lab-parts.json').write_text(json.dumps(parts,separators=(',',':')))
scene.render.engine='CYCLES'
scene.view_settings.view_transform='AgX'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'scripts'/'lab-parts.blend'), compress=True)

