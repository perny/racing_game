"""APEX R04 | Blender 5.2, millimetre detail in metre units.
Run in a new background process. mode: draft, publish, or a named camera.
"""
import bpy as B, math, os
from math import sin, cos, pi, sqrt, atan2
from mathutils import Vector as V, Matrix
root=globals().get('root',os.path.dirname(os.path.abspath(globals().get('__file__','apex.py'))))
mode=globals().get('mode','draft')
if not B.app.background or B.data.filepath:
    raise RuntimeError("Launch Blender in a new background process without an open project.")
B.ops.wm.read_homefile(use_empty=True,use_factory_startup=True)
S=B.context.scene
B.context.preferences.filepaths.save_version=0
def mat(name,col,metal=.0,rough=.36,coat=0,glow=0):
    m=B.data.materials.new(name); m.use_nodes=True
    bs=m.node_tree.nodes.get("Principled BSDF")
    m.diffuse_color=(*col,1)
    for k,v in {'Base Color':(*col,1),'Metallic':metal,'Roughness':rough,'Coat Weight':coat,'Coat Roughness':.13,'Emission Color':(*col,1),'Emission Strength':glow}.items():
        bs.inputs[k].default_value=v
    return m
red=mat('01 • Corsa scarlet',(.66,.006,.009),.36,.23,.6)
blue=mat('02 • Ultramarine',(.004,.089,.74),.44,.22,.65)
paint=red
black=mat('Ink',(.005,.007,.011),.22,.29,.3)
gap=mat('Recess',(.002,.003,.004),0,.55)
cf=mat('2x2 twill • graphite',(.021,.026,.032),.5,.36,.15)
nodes=cf.node_tree.nodes; link=cf.node_tree.links.new
coord=nodes.new('ShaderNodeTexCoord')
mapping=nodes.new('ShaderNodeMapping');mapping.inputs['Rotation'].default_value=(.72,0,.65)
link(coord.outputs['Object'],mapping.inputs[0])
checker=nodes.new('ShaderNodeTexChecker');checker.inputs[1].default_value=(.011,.014,.019,1);checker.inputs[2].default_value=(.037,.044,.056,1);checker.inputs['Scale'].default_value=400
link(mapping.outputs[0],checker.inputs[0]);link(checker.outputs[0],nodes.get('Principled BSDF').inputs[0])
white=mat('Porcelain',(.91,.935,.95),.12,.26,.24)
hi=mat('Volt',(.72,1,.018),.08,.28,.2,.15)
glass=mat('Smoke laminated glass',(.031,.057,.078),.1,.095,.24)
glass.node_tree.nodes.get('Principled BSDF').inputs['Transmission Weight'].default_value=.48
silver=mat('Machined titanium',(.51,.53,.56),.89,.23)
metal=mat('Satin tungsten',(.108,.119,.135),.79,.25,.18)
iron=mat('Cast rotor',(.24,.234,.21),.72,.42)
tyre=mat('Racing compound',(.013,.015,.018),.02,.58)
rubber=mat('Embossed rubber',(.043,.044,.047),0,.48)
caliper=mat('Ceramic yellow',(.99,.47,.004),.4,.27,.3)
tail=mat('Ruby light guide',(1,.002,.004),.15,.19,.3,4)
ruby=mat('Ruby lens',(.29,.001,.005),.2,.18,.4,.35)
led=mat('Ice LED',(.73,.91,1),.1,.16,.25,9)
# Layered finishes and high frequency highlights at grazing angles
smoke=mat('Smoked optical polycarbonate',(.08,.11,.15),.32,.12,.7)
clear=mat('Clear lens',(.72,.87,1),.08,.095,.9)
def film(m,density):
    nt=m.node_tree; bs=nt.nodes.get('Principled BSDF')
    mix=nt.nodes.new('ShaderNodeMixShader')
    mix.inputs[0].default_value=density
    nt.links.new(nt.nodes.new('ShaderNodeBsdfTransparent').outputs[0],mix.inputs[1])
    nt.links.new(bs.outputs[0],mix.inputs[2]);nt.links.new(mix.outputs[0],nt.nodes.get('Material Output').inputs[0])
film(clear,.052);film(smoke,.135);film(glass,.811)
gun=mat('Black chrome',(.046,.055,.071),.86,.21,.3)
brass=mat('Anodised bronze',(.42,.193,.048),.82,.23,.19)
burnt=mat('Titanium oxide',(.052,.098,.22),.79,.23,.18)
rib=mat('Lamp ribs',(.53,.008,.009),.46,.2,.31,.58)
flake=mat('Lens edge',(.29,.41,.54),.8,.16,.32)
def texture(m,scale,strength,distance):
    nt=m.node_tree;noise=nt.nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=scale
    nt.links.new(nt.nodes.new('ShaderNodeTexCoord').outputs['Object'],noise.inputs[0])
    bump=nt.nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=strength;bump.inputs['Distance'].default_value=distance
    nt.links.new(noise.outputs[0],bump.inputs['Height']);nt.links.new(bump.outputs[0],nt.nodes.get('Principled BSDF').inputs['Normal'])
for m in (red,blue):texture(m,880,.085,.00013)
texture(tyre,420,.31,.00035)
texture(iron,380,.25,.00012)
texture(cf,1400,.18,.00012)
def collection(n,parent=None):
    c=B.data.collections.new(n);(parent or S.collection).children.link(c);return c
team=collection('01   /   ROSSO')
C=team
def obj(n,d=None,m=None):
    o=B.data.objects.new(n,d);C.objects.link(o)
    if m: d.materials.append(m)
    return o
base=obj('01 | chassis origin')
def finish(o,bev=0,smooth=False):
    if smooth:
        for p in o.data.polygons:p.use_smooth=True
    if bev:
        a=o.modifiers.new('Edge radius','BEVEL');a.width=bev;a.segments=5;a.harden_normals=True
        b=o.modifiers.new('Face highlights','WEIGHTED_NORMAL');b.keep_sharp=True
    return o
def mesh(n,v,f,m,bev=0,sm=False):
    d=B.data.meshes.new(n);d.from_pydata(v,[],f);d.update()
    return finish(obj(n,d,m),bev,sm)
def box(n,p,size,m,b=.006,rot=(0,0,0)):
    x,y,z=[a/2 for a in size]
    vs=[(i*x,j*y,k*z) for k in (-1,1) for j in (-1,1) for i in (-1,1)]
    o=mesh(n,vs,[(0,2,3,1),(4,5,7,6),(0,1,5,4),(1,3,7,5),(3,2,6,7),(2,0,4,6)],m,min(b,x*.9,y*.9,z*.9))
    o.location=p;o.rotation_euler=rot;return o
def strip(n,rows,m,flip=False,sm=True,wrap=False):
    k=len(rows[0]);faces=[]
    for i in range(len(rows)-1):
        for j in range(k if wrap else k-1):
            a=i*k+j;b=i*k+(j+1)%k
            f=(a,b,b+k,a+k);faces.append(f[::-1] if flip else f)
    return mesh(n,[p for r in rows for p in r],faces,m,0,sm)
def poly(n,pts,m,ofs=None,b=0):
    k=len(pts);f=[tuple(range(k))]
    if ofs:
        pts=list(pts)+[V(p)+V(ofs) for p in pts]
        f+=[tuple(reversed(range(k,2*k)))]+[(j,i,i+k,j+k) for i in range(k) for j in [(i+1)%k]]
    return mesh(n,pts,f,m,b)
def line(n,ps,r,m,loop=False):
    d=B.data.curves.new(n,'CURVE');d.dimensions='3D';d.bevel_depth=r;d.bevel_resolution=3;d.use_fill_caps=True
    s=d.splines.new('POLY');s.points.add(len(ps)-1);s.use_cyclic_u=loop
    for pt,p in zip(s.points,ps):pt.co=(*p,1)
    return obj(n,d,m)
def cyl(n,a,b,r,m,k=40,bev=.002):
    a,b=V(a),V(b);axis=(b-a).normalized();u=axis.orthogonal().normalized()*r;v=axis.cross(u)
    ring=[u*cos(2*pi*i/k)+v*sin(2*pi*i/k) for i in range(k)]
    return poly(n,[b+d for d in ring],m,a-b,bev)
def sample(a,b,k): return [a+(b-a)*i/k for i in range(k+1)]
def val(tab,y,j=1,linear=False):
    for i in range(len(tab)-1):
        a,b=tab[i:i+2]
        if y<=b[0]:
            t=max(0,(y-a[0])/(b[0]-a[0]))
            if linear:return a[j]+(b[j]-a[j])*t
            def slope(k):
                p,q=tab[max(0,k-1)],tab[min(len(tab)-1,k+1)]
                return (q[j]-p[j])/(q[0]-p[0])
            return a[j]+(b[j]-a[j])*t*t*(3-2*t)+(b[0]-a[0])*t*(1-t)*((1-t)*slope(i)-t*slope(i+1))
    return tab[-1][j]
def fillet(coords,r=.015,k=6,closed=True):
    pts=[V(p) for p in coords];out=[]
    for i,p in enumerate(pts):
        if not closed and i in (0,len(pts)-1):out.append(p);continue
        a=pts[i-1]-p;b=pts[(i+1)%len(pts)]-p
        start=p+a.normalized()*min(r,a.length*.43)
        end=p+b.normalized()*min(r,b.length*.43)
        out.extend([start*(1-u)**2+p*(2*u*(1-u))+end*u*u for u in sample(0,1,k)])
    return out
def trace(n,pts,fn,r,m,turn=.022,loop=False,steps=7):
    knots=fillet(pts,turn,5,loop);path=[]
    for a,b in zip(knots,knots[1:]+([knots[0]] if loop else [])):
        path.extend(fn(*a.lerp(b,u)) for u in sample(0,1,max(1,int((a-b).length*steps*9)))[:-1])
    if not loop:path.append(fn(*knots[-1]))
    return line(n,path,r,m,loop)
def loft(n,boundary,fn,profile,m,r=.022,solid=False):
    # Ruled shell between concentric rounded rims. Profiles are scale and local depth.
    ps=fillet(boundary,r);center=sum([V(t) for t in boundary],V((0,0)))/len(boundary)
    pts=[a.lerp(b,t) for a,b in zip(ps,ps[1:]+[ps[0]]) for t in sample(0,1,max(1,int((a-b).length*65)))[:-1]]
    rows=[[fn(*center.lerp(p,u),d) for p in pts] for u,d in profile]
    if solid:rows.append([fn(*center,profile[-1][1])]*len(pts))
    return strip(n,rows,m,False,True,True)
def bolt(p,axis,r=.009):
    a=V(axis).normalized();p=V(p)
    cyl('Seat',p-a*.002,p+a*.001,r*1.39,gun,20,.0007)
    cyl('Cap screw',p+a*.001,p+a*.003,r,silver,16,.0007)
    cyl('Hex drive',p+a*.003,p+a*.0033,r*.56,gap,6,0)
def oval(n,p,ax,ay,m):
    return poly(n,[V(p)+V(ax)*cos(t)+V(ay)*sin(t) for t in sample(0,2*pi,44)[:-1]],m)
def axes(x,y):
    x=V(x).normalized();z=x.cross(V(y)).normalized();return Matrix((x,z.cross(x),z)).transposed()
F='/System/Library/Fonts/Supplemental/'
fonts={k:B.data.fonts.load(F+v+'.ttf') for k,v in [('bold','Arial Black'),('num','Impact'),('thin','Arial Bold')]}
number_objects=[];skin_numbers=[];skin_twos={}
def label(n,txt,p,x,y,w,m,font='bold',h=None,slant=.16,space=1.02):
    d=B.data.curves.new(n,'FONT');d.body=txt;d.font=fonts[font];d.align_x='CENTER';d.align_y='CENTER'
    d.shear=slant;d.space_character=space;d.resolution_u=8
    o=obj(n,d,m);o.location=p;o.rotation_euler=axes(x,y).to_euler()
    B.context.view_layer.update()
    x0,x1=min(i[0] for i in o.bound_box),max(i[0] for i in o.bound_box)
    y0,y1=min(i[1] for i in o.bound_box),max(i[1] for i in o.bound_box)
    sx=w/(x1-x0);sy=h/(y1-y0) if h else sx
    o.scale=(sx,sy,sx);o.location-=axes(x,y)@V(((x0+x1)*sx/2,(y0+y1)*sy/2,0))
    if txt=='01':number_objects.append(o)
    return o
X=(1,0,0);Y=(0,1,0);Z=(0,0,1);NX=(-1,0,0);NY=(0,-1,0)
# Longitudinal surface stations: half breadth, spine, fender crest, belt line.
hull=[(-2.31,.978,.434,.453,.45),(-2.24,.981,.48,.508,.465),(-2.07,.989,.53,.621,.554),(-1.81,1.006,.595,.753,.65),(-1.43,1.032,.653,.833,.784),(-1.16,1.027,.679,.808,.745),(-.89,.972,.705,.734,.659),(-.53,.93,.735,.702,.629),(.12,.928,.755,.721,.643),(.55,.98,.768,.765,.692),(.95,1.03,.796,.843,.728),(1.38,1.06,.804,.876,.789),(1.76,1.049,.789,.835,.704),(2.05,1.01,.765,.78,.734),(2.224,.973,.767,.754,.728)]
def W(y):return val(hull,y)
def snout(x):return .157*abs(x)**2+.093*abs(x)**10
def stern(x):return .105*abs(x)**2+.082*abs(x)**12
def scoop(t,y):
    if not -1.89<y< -1.266:return 0
    u=(y+1.58)/.248
    v=(abs(t)-.29)/(.188+u*.025)
    q=max(0,min(1,(1-u**6-v**6)*1.5))
    return -.067*q*q*(3-2*q)
def bumper_y(x,y):
    if y< -1.70:return y+(snout(x)-.017)*((-1.70-y)/.61)**1.68
    if y>1.76:return y+(.019-stern(x))*((y-1.76)/.464)**1.74
    return y
def deck(t,y,d=0):
    a,b,c=[val(hull,y,k) for k in (2,3,4)]
    z=val([(-.42,a-.011),(0,a),(.42,a-.011),(.54,a-.022),(.58,a-.029),(.63,a+.21*(b-a)-.014),(.78,b-.014),(.846,b),(.91,b-.012),(.976,b*.56+c*.44),(1,c)],abs(t))
    x=W(y)*t
    if y< -2.24:
        z+=(val([(0,.434),(.44,.43),(.61,.439),(.824,.453),(.978,.45)],abs(x),1,True)-z)*((-2.24-y)/.07)**2
    if y>2.12:
        z+=(val([(0,.767),(.47,.761),(.86,.754),(.955,.744),(.973,.728)],abs(x),1,True)-z)*(1-cos(pi*(y-2.12)/.104))*.5
    return (x,bumper_y(x,y),z+d+scoop(t,y))
def arch(y):
    t=abs(abs(y)-1.37)
    if t<.4:return .354+sqrt(.400**2-t*t)
    return max(.121,.354-(t-.4)*2.65)
def flank(s,y,z,d=0):
    h=val(hull,y,4);l=arch(y);p=(z-l)/max(h-l,.03)
    curve=val([(0,-.037),(.1,-.05),(.43,-.082),(.7,-.041),(.83,-.012),(.94,-.002),(1,0)],p)
    depth=min(1,max(0,(abs(abs(y)-1.37)-.404)/.255))
    x=s*(W(y)+curve*depth*min(1,max(0,(2.212-abs(y))/.16))+d)
    if abs(y)>2.11:
        z+=(deck(1,y)[2]-h)*max(0,min(p,1))
    return (x,bumper_y(x,y),z)
ys=sorted(set([round(y,6) for y in sample(-2.31,2.224,236)]+[round(s*(1.37+.4*cos(i*pi/60)),6) for i in range(61) for s in (-1,1)]+[s*(1.37+t) for s in [-1,1] for t in (-.488,.488)]))
cross_t=sorted(set(sample(0,1,100)+[.575,.585,.605,.846,.976,.995]))
ys=sorted(set(ys+[round(t,6) for t in sample(-1.845,-1.303,74)]))
# The clamshell and each folded edge share the same vertices.
# Dimensions below are fractions of half breadth and longitudinal metres.
V_PORT=(.811,-1.286,.141,.236)
CATCHES=[(.497,-1.899,.028,.028),(.535,-1.145,.027,.027)]
cutouts=[V_PORT,*CATCHES]
for x,y,w,h in cutouts:
    cross_t=sorted(set(cross_t+[round(u,7) for u in sample(x-w,x+w,30)]))
    ys=sorted(set(ys+[round(v,7) for v in sample(y-h,y+h,42)]))
def vent_uv(u,v):
    # Swept and slightly tapered plenum, following the crown of the wheel.
    return (.811-.017*v+(.092+.008*v)*u,-1.286+.185*v-.017*u+.006*u*u)
def form_panel(s):
    stride=len(cross_t)
    coords=[(t,y) for y in ys for t in cross_t]
    cuts=[];border=[]
    for t,y,w,h in cutouts:
        a,b=[cross_t.index(round(q,7)) for q in (t-w,t+w)]
        l,r=[ys.index(round(q,7)) for q in (y-h,y+h)]
        cuts.append((a,b,l,r))
        border.append([l*stride+i for i in range(a,b)]+[j*stride+b for j in range(l,r)]+
                      [r*stride+i for i in range(b,a,-1)]+[j*stride+a for j in range(r,l,-1)])
    vs=[];fs=[];index={}
    def vertex(t,y,h=0):
        vs.append(deck(s*t,y,h));return len(vs)-1
    def get(i):
        if i not in index:index[i]=vertex(*coords[i])
        return index[i]
    for j in range(len(ys)-1):
        for i in range(stride-1):
            if any(a<=i<b and l<=j<r for a,b,l,r in cuts):continue
            k=j*stride+i
            fs.append([get(q) for q in (k,k+1,k+stride+1,k+stride)])
    for k,((cx,cy,rx,ry),ids) in enumerate(zip(cutouts,border)):
        rim=[get(i) for i in ids]
        params=[]
        for i in ids:
            t,y=coords[i]
            u,v=(t-cx)/rx,(y-cy)/ry
            if k==0:
                # Project each boundary ray to the superellipse in local coordinates.
                lo,up=0,1
                for _ in range(21):
                    sc=(lo+up)/2
                    x1,y1=(t-cx)*sc,(y-cy)*sc
                    b=y1/.185
                    for _ in range(6):
                        a=(x1+.017*b)/(.092+.008*b)
                        b=(y1+.017*a-.006*a*a)/.185
                    if a**6+b**6>1:up=sc
                    else:lo=sc
                params.append((a,b))
            else:
                r=math.hypot(u,v)
                params.append((u/r,v/r))
        def ring(scale,height):
            if k==0:return [(*vent_uv(a*scale,b*scale),height) for a,b in params]
            return [(cx+.012*a*scale/W(cy),cy+.012*b*scale,height) for a,b in params]
        def attach(row):
            nonlocal rim
            next_row=[vertex(*p) for p in row]
            for i in range(len(rim)):
                j=(i+1)%len(rim);fs.append([rim[i],rim[j],next_row[j],next_row[i]])
            rim=next_row
        count=13 if not k else 4
        edge=ring(1,0)
        for progress in sample(0,1,count)[1:]:
            attach([(coords[i][0]+(q[0]-coords[i][0])*progress,
                     coords[i][1]+(q[1]-coords[i][1])*progress,0) for i,q in zip(ids,edge)])
        def rows(profile):
            return [[deck(s*x,y,d) for x,y,d in ring(scale,h)] for scale,h in profile]
        if k==0:
            for scale,h in [(.964,-.0004),(.929,-.002),(.895,-.0055),(.875,-.01),(.859,-.018),(.85,-.033)]:
                attach(ring(scale,h))
            strip('Extractor | dark inner return',rows([(.87,-.015),(.853,-.024),(.837,-.04),(.708,-.045),(.52,-.046),(.36,-.046),(.18,-.046),(.001,-.046)]),gap,s>0,True,True)
        else:
            for scale,h in [(.94,-.0001),(.891,-.0005),(.864,-.0012),(.86,-.002)]:attach(ring(scale,h))
            strip('Flush catch | gasket',rows([(.866,-.0016),(.80,-.00165),(.73,-.0017)]),gun,s>0,True,True)
            strip('Flush catch | painted cap',rows([(.81,-.0018),(.8,-.00055),(.77,-.00015),(.735,0),(.48,0),(.18,0),(.0001,0)]),paint,s>0,True,True)
            line('Flush catch | keyway',[deck(s*(cx+u/W(cy)),cy+.17*u,.00004) for u in sample(-.0044,.0044,10)],.00051,gun)
    if s<0:fs=[f[::-1] for f in fs]
    mesh('Clamshell | formed apertures',vs,fs,paint,0,True)
def fender_blades(s):
    # The edges of each aerofoil seat inside both walls. All leading edges
    # stay beneath the original fender envelope.
    for i in range(4):
        mid=-.619+i*.406
        def pos(u,v,h):
            t,y=vent_uv(u,mid+v+.026*u*u)
            return deck(s*t,y,h-.0016*u*u)
        # Rounded nose, curved pressure face and undercut on the trailing edge.
        profile=[(-.108,-.023),(-.103,-.020),(-.085,-.017),(-.042,-.0135),
                 (.029,-.0085),(.072,-.006),(.096,-.005),(.108,-.0053),
                 (.112,-.0064),(.104,-.008),(.07,-.0092),(.027,-.0114),
                 (-.062,-.0179),(-.105,-.024),(-.108,-.023)]
        strip('Extractor | swept painted blade',[[pos(u,v,h) for u in sample(-.946,.946,62)] for v,h in profile],paint,s<0)
        strip('Extractor | inner carbon face',[[pos(u,v,h) for u in sample(-.892,.892,52)] for v,h in [(.103,-.007),(.088,-.013),(.056,-.017),(-.023,-.025),(-.128,-.035)]],cf,s<0)

C=collection('10   /   Monocoque',team)
for s in [-1,1]:
    form_panel(s)
    fender_blades(s)
    strip('Sculpted sill',[[flank(s,y,arch(y)+(val(hull,y,4)-arch(y))*p) for p in sample(1,0,28)] for y in ys],paint,s<0)
    strip('Wheel tub',[[flank(s,y,arch(y)),(s*.716,y,arch(y)-.022)] for y in ys],gap)
    for u in [-1.37,1.37]:
        ps=[flank(s,y,arch(y),.001) for y in ys if abs(y-u)<.489]
        line('Arch return',ps,.009,cf)
        strip('Wheel arch flange',[[p,(p[0]-s*.012,p[1],p[2]+.019)] for p in ps],paint)
    for u in [-1.37,1.37]:
        arc=sample(-1.49,1.49,88)
        strip('Rolled fender',[[flank(s,u+r*sin(t),.354+r*cos(t),offset) for r,offset in [(.399,-.001),(.402,.007),(.406,.009),(.414,.006),(.423,0)]] for t in arc],paint)
        line('Fender reveal',[flank(s,u+.425*sin(t),.354+.425*cos(t),.0005) for t in arc],.0016,gun)
    poly('Blade rocker',[(s*x,y,.125) for x,y in [(.77,-.944),(1.01,-.928),(.984,-.62),(.977,.29),(1.053,.804),(1.022,.94),(.77,.958)]],cf,(0,0,-.051),.009)
    line('Sill pinstripe',[(s*x,y,.114) for x,y in [(1.01,-.919),(.984,-.62),(.977,.29),(1.052,.81)]],.006,hi)
box('Flat floor',(0,0,.119),(1.37,4.42,.066),cf,.024)
box('Interior',(0,0,.317),(1.316,3.65,.375),gap,.048)

# Glazing • sections at sill, top rail and roof centre
C=collection('20   /   Greenhouse',team)
cab=[(-1.045,.688,.62,.685),(-.87,.729,.633,.795),(-.51,.77,.616,1.004),(-.253,.775,.601,1.137),(-.121,.776,.598,1.187),(.165,.767,.59,1.219),(.527,.753,.563,1.197),(.717,.733,.535,1.143),(1.04,.69,.479,1.013),(1.49,.617,.413,.832),(1.62,.57,.387,.775)]
def top(t,y,d=0):
    h=val(cab,y,3);l=deck(.735,y)[2]-.009
    return (t*val(cab,y,2),y,h-(.014+.045*min(1,max(0,(h-l)*3.8)))*t*t+d)
def window(s,t,y,d=0):
    a=top(1,y);w=val(cab,y);l=deck(w/W(y),y)[2]-.014
    return (s*(a[0]+(w-a[0])*t+.017*sin(pi*t)+d),y,a[2]*(1-t)+l*t)
def patch(n,fn,aa,bb,m,rev=False):
    return strip(n,[[fn(t,y) for t in aa] for y in bb],m,rev)
for a,b,m in [(-1.045,-.94,black),(-.94,-.264,glass),(-.264,-.111,black),(-.111,.64,paint),(.64,.703,black),(.703,1.53,glass),(1.53,1.62,cf)]:
    patch('Panoramic canopy',top,sample(-1,1,32),sample(a,b,16),m)
for s in [-1,1]:
    for a,b,m in [(-1.045,-.885,paint),(-.885,-.775,black),(-.775,.417,glass),(.417,.487,cf),(.487,.558,glass),(.558,1.62,paint)]:
        patch('Side glazing / flying buttress',lambda t,y:window(s,t,y),sample(0,1,8),sample(a,b,32),m,s<0)
    rail=sample(-.96,1.55,70)
    line('Canopy seal',[top(s,y) for y in rail],.017,black)
    line('Roof rail',[top(s*.988,y,.009) for y in rail],.012,paint)
    line('Window lower frame',[window(s,.916,y) for y in sample(-.78,.576,68)],.013,black)
    line('A post',[window(s,t,-.17-.659*t,.004) for t in sample(0,1,16)],.024,black)
    line('C post',[window(s,t,.555+.055*t,.003) for t in sample(0,1,10)],.017,paint)
    line('Roll hoop',[(s*.607,.37,.577),(s*.5,.368,1.067),(s*.442,.368,1.122),(0,.368,1.136)],.026,metal)
    line('Cage brace',[(s*.459,.37,1.117),(-s*.48,1.13,.699)],.022,silver)
    box('Seat back',(s*.322,.19,.818),(.406,.167,.42),cf,.068,(.13,0,0))
    box('Head rest',(s*.322,.231,1.015),(.245,.122,.179),black,.049)
    for i in [-1,1]:box('Harness',(s*.322+i*.085,.085,.891),(.053,.048,.229),hi,.01,(.18,0,0))
    trace('Mirror arm',[(s*.754,-.522,.765),(s*.825,-.579,.844),(s*.987,-.612,.885)],lambda *p:p,.012,cf,.046)
    trace('Brace',[(s*.761,-.489,.76),(s*.944,-.58,.837),(s*1.008,-.607,.886)],lambda *p:p,.008,gun,.042)
    def mirror(a,r,y):
        return (s*(1.012+.122*cos(a)*r),-.634+y-.018*r*cos(a),.913+.049*r*sin(a)+.009*r*cos(a))
    for pr,m in [([(.001,-.087),(.44,-.078),(.75,-.058),(.912,-.025),(1,.017)],paint),([(1,.017),(1.01,.024),(.99,.037),(.94,.045),(.856,.046),(.812,.039)],cf),([(.812,.039),(.6,.04),(.001,.041)],silver)]:
        strip('Aero mirror',[[mirror(t,r,y) for t in sample(0,2*pi,64)[:-1]] for r,y in pr],m,False,True,True)
    trace('Side glass perimeter',[(0,-.19),(.938,-.755),(.925,.524),(.02,.502)],lambda t,y:window(s,t,y,.006),.006,gun,.035,True)
    for h in (.36,.52,.68):
        for y in [.474,-.15-.596*h]:
            bolt(window(s,h,y,.009),(s,0,.32),.005)
    # Quarter-window ventilation slider
    def quarter(t,y,d=0):return window(s,t,y,d)
    trace('Slider gasket',[(.26,.07),(.27,.346),(.672,.346),(.68,.07)],lambda t,y:quarter(t,y,.005),.0038,metal,.025,True)
    for y in (.092,.31):
        for h in (.311,.623):bolt(quarter(h,y,.008),(s,0,.35),.004)
    for a in (.05,.082,.114):
        trace('Side vent',[(.34,a+.094),(.56,a+.094)],lambda t,y:quarter(t,y,.007),.005,gun)

# Black tub liner underneath glazing, complete bulkhead and dash
patch('Interior lining',lambda t,y:deck(t,y,.006),sample(-.677,.677,64),sample(-.982,.932,68),gap)
box('Rear bulkhead',(0,.591,.823),(1.22,.07,.372),cf,.035)
for s in (-1,1):
    line('Cage roof tie',[(s*.49,.441,1.1),(s*.535,-.162,1.099),(s*.688,-.746,.748)],.017,metal)
    box('Shoulder wing',(s*.324,.146,.947),(.45,.122,.132),tyre,.05)
    for i in (-1,1):
        box('Recaro bolster',(s*.322+.167*i,.182,.983),(.071,.16,.167),black,.029)
        box('Harness adjuster',(s*.322+i*.085,.049,.847),(.055,.019,.046),metal,.007)
        box('Harness webbing',(s*.322+i*.085,.034,.847),(.032,.011,.022),hi,.004)
box('Telemetry binnacle',(-.352,-.53,.831),(.386,.16,.076),cf,.036)
box('Rear view camera display',(0,-.227,1.042),(.254,.046,.079),gun,.019)
line('Mirror foot',[(0,-.224,1.042),(0,-.199,1.136)],.011,black)
box('Dashboard',(0,-.602,.709),(1.28,.331,.177),cf,.069)
line('Steering wheel',[(-.344+.146*cos(t),-.324,.814+.128*sin(t)) for t in sample(0,2*pi,44)],.018,black)
# Curved aerofoil engine louvers with turned edges
for y in [.968,1.086,1.204,1.322,1.44,1.558]:
    strip('Engine louver',[[top(t,y+ofs,h*(1-.32*t*t)) for t in sample(-.928,.928,48)] for ofs,h in [(-.085,.009),(-.079,.016),(-.063,.021),(-.025,.03),(.002,.039),(.003,.033),(-.01,.028),(-.084,.006)]],cf)
    line('Satin trailing edge',[top(t,y+.001,.038*(1-.32*t*t)) for t in sample(-.924,.924,40)],.0016,metal)
for s in (-1,1):
    line('Rear screen rail',[top(s*.936,y,.014) for y in sample(.715,1.57,45)],.011,gun)
    for y in [.805,1.05,1.32,1.51]:bolt(top(s*.938,y,.024),(s*.18,.38,1),.0065)
# Parked centre wiper
for dx,r in [(0,.009),(.022,.0045)]:
    trace('Wiper linkage',[(.48+dx,-.964),(.158+dx,-.881),(-.1+dx,-.854)],lambda t,y:top(t,y,.025),r,gun)
trace('Blade',[(-.616,-.788),(-.124,-.837),(.367,-.847)],lambda t,y:top(t,y,.019),.009,black)
for t in [-.111,.491]:bolt(top(t,-.853 if t<0 else -.962,.034),(0,-.5,1),.006)

# Spectator markings. Follow the curved surface with mesh text.
def decal(n,txt,w,h,fn,m=white,font='bold',shear=.16,space=1.015):
    o=label(n,txt,(0,0,0),X,Y,w,m,font,h,shear,space)
    B.context.view_layer.update();d=B.data.meshes.new_from_object(o.evaluated_get(B.context.evaluated_depsgraph_get()))
    import bmesh
    bm=bmesh.new();bm.from_mesh(d)
    for _ in range(3):
        long=[e for e in bm.edges if e.calc_length()*max(o.scale)>.029]
        if not long:break
        bmesh.ops.subdivide_edges(bm,edges=long,cuts=1,use_grid_fill=True)
        bmesh.ops.triangulate(bm,faces=[f for f in bm.faces if len(f.verts)>3])
    bm.to_mesh(d);bm.free()
    for v in d.vertices:
        p=o.matrix_world@v.co;v.co=fn(p.x,p.y)
    q=obj(n,d);q.visible_shadow=False;q.visible_glossy=False
    if txt=='01':skin_numbers.append(q)
    B.data.objects.remove(o,do_unlink=True);return q
decal('Sun strip','A P E X',.564,.078,lambda x,y:top(x,-.19+y,.009))
for s in [-1,1]:
    patch('Sun strip ends',lambda t,y:top(s*t,y,.006),[.697,.94],sample(-.249,-.14,5),hi)
for a,b,m in [(-.723,-.352,black),(-.693,-.637,hi),(-.321,-.265,white)]:
    patch('Roof offset stripe',lambda t,y:top(t,y,.006 if m==hi else .003),sample(a,b,6),sample(-.111,.63,30),m)
for a,b,m in [(-.431,-.216,black),(-.414,-.382,hi),(-.197,-.166,white)]:
    for u,v in [(-2.31,-1.842),(-1.329,-1.017),(1.59,2.224)]:
        patch('Offset racing stripe',lambda t,y:deck(t,y,.006 if m==hi else .003),sample(a,b,5),sample(u,v,62),m)
for digits in ('01','02'):
    roof_id=decal('Roof ID',digits,.432,.377,lambda x,y:top((.122-x)/val(cab,.239-y,2),.239-y,.003),white,'num')
skin_twos[skin_numbers[-1]]=roof_id.data
B.data.objects.remove(roof_id,do_unlink=True)
# front: swept headlamp lenses, bonnet vents, fender pressure bleeds
C=collection('30   /   Aero & lights',team)
def on_deck(n,s,shape,m,d=.005):
    rows=[]
    for (y,a,b),(Y2,A2,B2) in zip(shape,shape[1:]):
        for u in sample(0,1,8)[:-1]:
            rows.append([deck(s*t,y+(Y2-y)*u,d) for t in sample(a+(A2-a)*u,b+(B2-b)*u,12)])
    y,a,b=shape[-1];rows.append([deck(s*t,y,d) for t in sample(a,b,12)])
    return strip(n,rows,m,s<0)
for s in [-1,1]:
    lens=[(.575,-2.245),(.845,-2.244),(.938,-2.179),(.956,-2.041),(.903,-1.849),(.797,-1.932),(.67,-2.071)]
    def lamp(t,y,d):return deck(s*t,y,d)
    loft('Headlight pocket',lens,lamp,[(1.038,.002),(1,.009),(.965,.011),(.93,.009),(.82,.008),(.51,.007),(.15,.008)],gap,.052,True)
    loft('Lens black chrome rim',lens,lamp,[(1.015,.007),(.984,.012),(.963,.014),(.948,.012)],gun,.051)
    loft('Optical seal',lens,lamp,[(.962,.013),(.95,.0145)],flake,.05)
    for i,(t,y,r) in enumerate([(.729,-2.129,.038),(.813,-2.073,.041),(.855,-1.99,.033)]):
        def proj(u,k,d):return deck(s*(t+r*u),y+r*k,d)
        ring=[(cos(a),sin(a)) for a in sample(0,2*pi,32)[:-1]]
        for title,pr,m in [('Projector surround',[(1.12,.012),(1.03,.025),(.91,.027),(.72,.023)],metal),('Reflector',[(.83,.024),(.76,.028),(.59,.027),(.54,.021)],silver),('Optic',[(.572,.021),(.44,.028),(.04,.031)],flake)]:
            loft(title,ring,proj,pr,m,.03,True if m==flake else False)
        trace('LED module',[(-.37,.08),(.38,.08)],lambda u,k:proj(u,k,.033),.0055,led)
    sig=[(.622,-2.213),(.844,-2.201),(.906,-2.152),(.917,-2.061),(.899,-1.937)]
    for h,r,m in [(.019,.013,metal),(.029,.0065,led)]:trace('Daylight signature',sig,lambda t,y:lamp(t,y,h),r,m,.029)
    for j in range(5):
        t=.659+j*.032
        trace('Position LEDs',[(t,-2.184),(t+.006,-2.173)],lambda a,b:lamp(a,b,.023),.0045,led)
    loft('Hardcoated lens',lens,lamp,[(1,.011),(.95,.033),(.87,.041),(.74,.048),(.61,.052),(.47,.054),(.28,.055),(.1,.055)],clear,.051,True)
    # Recessed trapezoidal tunnels, intersecting the bonnet surface only at the rolled lip
    def scoop_xy(t,y,h=0):
        u=(y+1.58)/.248
        return deck(s*(.29+t*(.188+u*.025)),y,h)
    def normlip(a,scale,d):
        def power(t):return math.copysign(abs(t)**(1/3),t)
        return scoop_xy(scale*power(cos(a)),-1.58+.248*scale*power(sin(a)),d)
    for name,rad,m in [('Air extractor lip',[(1.047,.004),(1.019,.009),(.99,.012),(.968,.012),(.939,.01)],cf),('Recessed channel',[(.942,.009),(.91,.008),(.887,.008),(.845,.008),(.82,.007),(.7,.007),(.51,.007),(.18,.007),(.001,.007)],gap)]:
        strip(name,[[normlip(t,r,h) for t in sample(0,2*pi,128)[:-1]] for r,h in rad],m,False,True,True)
    for y in [-1.728,-1.645,-1.562,-1.479,-1.396]:
        strip('Bonnet turning vane',[[scoop_xy(t,y+dy,h*(1-.56*t**8)) for t in sample(-.887,.887,48)] for dy,h in [(-.043,.011),(-.037,.019),(-.016,.035),(.002,.046),(.008,.047),(.008,.039),(-.039,.006)]],cf)
        line('Louver highlight',[scoop_xy(t,y+.006,.046*(1-.56*t**8)) for t in sample(-.84,.84,44)],.0018,metal)


    trace('Hood seam',[(.495,-2.31),(.512,-2.232),(.54,-2.07),(.566,-1.83),(.58,-1.63),(.587,-1.412),(.598,-1.25),(.65,-.988)],lambda t,y:deck(s*t,y,.0008),.0023,gap,.102)


def nose(x,z,d=0):return (x,-2.315+snout(x)-d,z)
def rear(x,z,d=0):return (x,2.231-stern(x)+d,z)
def panel(n,fn,pts,m,d=.0,depth=.008,be=.003):
    return poly(n,[fn(x,z,d) for x,z in pts],m,(0,depth if fn==nose else -depth,0),be)
def band(n,fn,profile,m,d=0):
    strip(n,[[fn(x,val(profile,abs(x),i,True),d) for i in [1,2]] for x in sample(-profile[-1][0],profile[-1][0],200)],m,fn==nose)
def grill(n,fn,half,z0,z1,r,d):
    vs=[];fs=[]
    for i in range(int((z1-z0)/(1.5*r))):
        for j in range(int(half*2/(1.732*r))):
            x=-half+1.732*r*(j+.5+(i%2)/2);z=z0+1.5*r*i+r
            q=len(vs)
            for R in [r,r*.78]:
                vs.extend([fn(x+R*sin(k*pi/3),z+R*cos(k*pi/3),d) for k in range(6)])
            fs.extend([(q+k,q+(k+1)%6,q+6+(k+1)%6,q+6+k) for k in range(6)])
    cage=mesh(n,vs,fs,metal)
    depth=cage.modifiers.new('Folded mesh','SOLIDIFY');depth.thickness=.0032
for fn,y in [(nose,-2.31),(rear,2.224)]:
    h=.426 if fn==nose else .748
    patch('Fascia core',lambda t,u:fn(t,.123+(h-.123)*u,-.032),sample(-.976,.976,58),[0,1],gap)

    for s in [-1,1]:
        strip('Bumper return',[[flank(s,y,.12+(val(hull,y,4)-.12)*t),fn(s*W(y),.12+(val(hull,y,4)-.12)*t,-.016)] for t in sample(0,1,9)],paint)
        # Continuous folded shut face at the bumper corners
        strip('Bumper radius',[[fn(s*x,.122+(val(hull,y,4)-.124)*t,.011-.031*((x-.903)/.084)**5) for x in sample(.903,W(y),21)] for t in sample(0,1,16)],paint)
        if fn==rear:
            strip('Deck trailing seal',[[deck(s*t,2.224),rear(s*t*W(y),deck(s*t,y)[2]-.004,.013),rear(s*t*W(y),deck(s*t,y)[2]-.01,.012)] for t in sample(0,1,80)],paint)
band('Nose',nose,[(0,.337,.434),(.35,.326,.432),(.44,.301,.43),(.504,.273,.433),(.61,.365,.439),(.824,.379,.453),(.978,.316,.45)],paint,.012)
mouth=[(-.513,.119),(.513,.119),(.479,.279),(.421,.337),(.239,.356),(-.239,.356),(-.421,.337),(-.479,.279)]
loft('Central intake shoulder',mouth,nose,[(1.104,.006),(1.079,.015),(1.04,.024),(.985,.025),(.969,.022)],paint,.064)
loft('Radiator shroud',mouth,nose,[(.99,.026),(.953,.027),(.931,.018),(.893,-.014)],cf,.063)
grill('Intercooler',nose,.467,.126,.331,.0106,-.021)
for j in range(14):
    z=.14+.0135*j
    line('Core fins',[nose(x,z,-.026) for x in sample(-.437,.437,32)],.0019,gun)
for s in [-1,1]:
    def face(fn,pts,m,d=.019):panel('Bumper blade',fn,[(s*x,z) for x,z in pts],m,d,.055,.005)
    def front(x,z,d):return nose(s*x,z,d)
    aperture=[(.501,.113),(.838,.119),(.909,.193),(.905,.363),(.868,.4),(.617,.378),(.536,.328)]
    loft('Side scoop surround',aperture,front,[(1.19,.004),(1.14,.013),(1.04,.024),(.985,.025),(.925,.022),(.892,.012)],paint,.063)
    loft('Brake cooling duct',aperture,front,[(.934,.021),(.894,.021),(.814,-.003),(.72,-.009),(.62,-.012),(.05,-.017)],cf,.06,True)
    loft('Duct shadow liner',aperture,front,[(.889,.019),(.852,.016),(.76,.013),(.69,.012),(.48,.004),(.25,.003),(.02,.002)],gap,.062,True)
    for z in [.198,.262,.323]:
        strip('Brake duct guide',[[front(x,z+.042*(x-.64)+dz,d) for x in sample(.564,.88,29)] for dz,d in [(-.014,-.012),(-.005,.024),(.003,.029),(.009,.022),(.012,-.016)]],gun)
    for x in [.647,.686,.725,.764,.803]:
        trace('Intake fins',[(x,.149),(x+.025,.334)],lambda u,v:front(u,v,.015),.0026,gun)
    strip('Intake bridge',[[front(x,z,d) for x,d in row] for row,z in [
        ([(.499,.012),(.505,.012),(.508,.004)],.115),
        ([(.485,.013),(.506,.014),(.514,.006)],.255),
        ([(.457,.013),(.513,.014),(.59,.008)],.322),
        ([(.403,.009),(.511,.01),(.594,.009)],.39)]],paint)
    face(nose,[(.895,.375),(.976,.417),(.978,.125),(.896,.121),(.917,.172),(.927,.331)],paint,.013)
    for i in range(2):
        strip('Carbon canard',[[ (s*(.965+(.098-.026*i)*v*sin(t*pi*.85)), -2.159+.305*t+.055*i+.048*v,.152+.067*i+.122*t*t+.018*v) for v in sample(0,1,6)] for t in sample(0,1,20)],cf).modifiers.new('Blade gauge','SOLIDIFY').thickness=.008
    tie0=V(nose(s*.37,.105,.066));tie1=V(nose(s*.404,.329,.022))
    for p in [tie0,tie1]:
        box('Splitter lug',p,(.032,.032,.021),gun,.007)
        bolt(p+V((0,-.016,0)),NY,.005)
    for a,b,r,m in [(0,1,.0045,silver),(0,.16,.007,metal),(.837,1,.007,metal)]:cyl('Splitter turnbuckle',tie0.lerp(tie1,a),tie0.lerp(tie1,b),r,m,16,.001)
    for x in (.59,.792,.94):bolt(nose(s*x,.111,.05),Z,.0045)
    line('Split lip highlight',[nose(s*t,.093,.083) for t in sample(.48,.98,48)],.004,hi)
strip('Wraparound front splitter',[[nose(x,z,d) for z,d in [(.061,-.12),(.06,.072),(.068,.083),(.098,.083),(.111,.069),(.116,-.106)]] for x in sample(-1.015,1.015,138)],cf)
box('Front undertray',(0,-1.928,.089),(1.908,.505,.052),cf,.024)
for d,m,scale in [(.023,silver,1.0),(.026,black,.86)]:
    poly('Cloisonne badge',[nose(x*scale,.393+z*scale,d) for x,z in [(-.047,.023),(0,.028),(.047,.023),(.028,-.014),(0,-.03),(-.028,-.014)]],m,(0,.011,0),.002)
label('Badge','A',(0,-2.345,.394),X,Z,.042,hi)

# Tail. Twin-outlet exhausts, Y-shaped light pipes, race fog and exposed floor.
band('Kamm lip',rear,[(0,.659,.767),(.47,.652,.761),(.86,.67,.754),(.95,.64,.744),(.973,.633,.728)],paint,.012)
band('Tail mask',rear,[(0,.488,.671),(.82,.5,.678),(.972,.546,.673)],black,.019)
band('Bumper shoulder',rear,[(0,.453,.49),(.49,.448,.494),(.821,.453,.512),(.973,.293,.568)],paint,.026)
grill('Engine outlet • hex cells',rear,.826,.213,.458,.0115,-.015)
loft('Hot air exit return',[(-.839,.46),(-.697,.202),(.697,.202),(.839,.46),(.641,.459),(0,.421),(-.641,.459)],rear,[(1.046,.034),(1.01,.037),(.972,.04),(.921,-.004)],cf,.043)
for s in [-1,1]:
    face(rear,[(.7,.208),(.813,.413),(.901,.515),(.973,.575),(.976,.152),(.888,.124)],paint,.03)
    face(rear,[(.887,.188),(.931,.409),(.963,.449),(.947,.218)],black,.044)
    def aft(x,z,d):return rear(s*x,z,d)
    lens=[(.252,.6),(.32,.629),(.544,.626),(.705,.679),(.931,.682),(.942,.583),(.87,.505),(.692,.501),(.529,.543),(.32,.549)]
    loft('Rear lens bezel',lens,aft,[(1.024,.018),(1,.026),(.968,.033),(.922,.029),(.84,.023),(.58,.022),(.12,.022)],gun,.031,True)
    loft('Rear optical cover',lens,aft,[(.974,.034),(.93,.053),(.68,.06),(.44,.061),(.07,.061)],smoke,.031,True)
    for branch in [[(.303,.583),(.558,.582),(.728,.638),(.903,.646)],[(.552,.582),(.702,.534),(.851,.546),(.878,.571)]]:
        for r,m,d in [(.018,ruby,.033),(.008,tail,.046)]:
            trace('Y | light guide',branch,lambda x,z:aft(x,z,d),r,m,.03)
        for a,b in zip(branch,branch[1:]):
            diff=V(b)-V(a);normal=V((-diff.y,diff.x)).normalized()
            for k in range(1,int(diff.length/.014)):
                p=V(a)+diff.normalized()*.014*k
                line('Lamp microprism',[aft(*(p+normal*h),.042) for h in (-.014,.014)],.00145,rib)
    for j in range(8):
        x=.703+.021*j
        trace('Turn array',[(x,.578),(x+.012,.602)],lambda u,v:aft(u,v,.036),.0046,ruby)
    for j in range(4):
        y=.242+.043*j
        trace('Vertical outlet',[(.89+j*.009,y),(.961,y+.034)],lambda a,b:aft(a,b,.046),.005,gun)

    strip('Diffuser lip return',[[rear(s*x,.093-.015*u,.063-.23*u) for u in sample(0,1,9)] for x in sample(.802,.994,32)],cf).modifiers.new('Return gauge','SOLIDIFY').thickness=.016
    for x in [.337,.563,.749,.88]:
        shape=[(1.83,.062),(2.325,.055),(2.36,.094),(2.368,.147),(2.302,.211),(2.233,.238),(1.87,.167)]
        poly('Venturi fence',[(s*(x+.09*(y-2.29)),y-stern(x),z) for y,z in fillet(shape,.026)],cf,(-s*.014,0,0),.004)
        line('Fence glint',[(s*x,y-stern(x),z) for y,z in [(2.34,.079),(2.352,.099),(2.359,.146)]],.0027,gun)
    p=V((s*.208,2.185,.337))
    cyl('Exhaust shroud',p,p+V((0,.067,0)),.104,cf,64,.003)
    def outlet(r,y):
        return [p+V((r*cos(a),y+.012*sin(a),r*sin(a))) for a in sample(0,2*pi,72)]
    strip('Titanium exhaust',[outlet(r,y) for r,y in [(.088,.061),(.085,.136),(.081,.14),(.074,.14),(.072,.135)]],silver)
    strip('Inner pipe',[outlet(.072,.135),outlet(.07,.045)],gap)
    for offset,radius,m in [(.077,.088,brass),(.098,.087,burnt),(.121,.086,gun)]:
        strip('Tempered tip',[outlet(radius,offset-.012),outlet(radius+.0009,offset+.009)],m)
    for j in range(28):
        a=2*pi*j/28
        cyl('Heat shield perforation',p+V((.09*cos(a),.067,.09*sin(a))),p+V((.09*cos(a),.07,.09*sin(a))),.0044,gap,10,.0003)
    for x in (.335,.574,.742):
        bolt(rear(s*x,.185,.073),Y,.0055)

band('Rear diffuser',rear,[(0,.088,.212),(.642,.098,.239),(.914,.083,.203),(.998,.067,.115)],cf,.068)
line('Venturi lip',[rear(x,.098,.075) for x in sample(-.947,.947,50)],.006,hi)
box('Central rain lamp',(0,2.292,.235),(.114,.037,.132),black,.01)
for i in range(5):
    for j in range(4):
        p=V((.021*(j-1.5),2.313,.235+(i-2)*.021))
        cyl('Rain lamp reflector',p,p+V((0,.003,0)),.009,metal,16,.001)
        cyl('Rain lamp optic',p,p+V((0,.005,0)),.0074,rib,16,.001)

label('Rear script','A P E X',(0,2.26,.611),NX,Z,.347,white,'bold',.057)
label('Race ID','01',(0,2.262,.53),NX,Z,.083,white,'num',.054)
box('Stop bar',(0,2.249,.722),(.348,.027,.026),gun,.01)
for i in range(-10,11):box('Stop bar elements',(i*.0155,2.263,.722),(.013,.006,.012),rib,.002)
for s in [-1,1]:
    # Hollow machined uprights, separate top brackets and mounting feet
    for offset in (.541,.581):
        def support(y,z,d):return (s*(offset+d),y,z)
        outline=[(1.713,.785),(1.973,.818),(2.244,1.055),(2.036,1.042),(1.952,.943)]
        for zone,m in [([(1,-.006),(1,.006),(.963,.01),(.551,.01),(.476,.007),(.461,-.006),(1,-.006)],cf),([(.53,.0101),(.492,.011)],metal)]:
            loft('Hollow wing upright',outline,support,zone,m,.023)
    for y,z in [(1.847,.822),(2.094,1.021)]:
        cyl('Cross bushing',(s*.523,y,z),(s*.601,y,z),.016,gun)
        bolt((s*.601,y,z),(s,0,0),.009)
    box('Wing mount',(s*.561,1.836,.8),(.146,.259,.042),cf,.016,( -.076,0,0))
    box('Wing saddle',(s*.561,2.123,1.04),(.138,.268,.038),gun,.016,(.112,0,0))
    for x in (.512,.61):
        for y in (1.739,1.922):bolt((s*x,y,.821-(y-1.84)*.076),Z,.0095)
    edge=[(1.837,1.046),(1.951,1.165),(2.346,1.207),(2.318,1.023),(2.249,.968),(1.998,1.006)]
    poly('Wing endplate',[(s*1.031,y,z) for y,z in fillet(edge,.029)],cf,(s*.017,0,0),.004)
    trace('Endplate keyline',[(1.871,1.059),(1.966,1.145),(2.327,1.185)],lambda y,z:(s*1.05,y,z),.005,hi)
    for y,z in [(1.97,1.055),(2.281,1.11),(2.27,1.068)]:bolt((s*1.049,y,z),(s,0,0),.006)
    label('Wing ID','01',(s*1.051,2.121,1.086),(0,s,0),Z,.121,white,'num',.078)
    label('Wing sponsor','VOLTERRA',(s*1.051,2.118,1.023),(0,s,0),Z,.153,white,'thin',.016)
# Cambered main foil. The logo follows the skin instead of being suspended above it.
def foil(x,y,h=0):
    u=max(0,min(1,(y-1.894)/.399))
    return (x,y,1.06+.072*u**2+.019*sqrt(4*u*(1-u))+.01*x*x+h)
# Matte carbon upper foil keeps the lettering legible under the studio strip lights.
wing_skin=cf.copy()
wing_skin.name='Satin carbon • sponsor panel'
surface=wing_skin.node_tree.nodes.get('Principled BSDF')
surface.inputs['Roughness'].default_value=.535
surface.inputs['Coat Weight'].default_value=.025
strip('Wing suction surface',[[foil(x,y) for x in sample(-1.039,1.039,42)] for y in sample(1.894,2.293,62)],wing_skin)
strip('Wing pressure surface',[[foil(x,y,-.055*sqrt(max(0,1-((y-2.0935)/.1995)**2))) for x in sample(-1.039,1.039,42)] for y in sample(1.894,2.293,62)],cf,True)
line('Gurney return',[foil(x,2.292,.005) for x in sample(-1.036,1.036,42)],.009,gun)

for s in [-1,1]:
    for x,width,m in [(.893,.062,hi),(.95,.012,white)]:
        strip('Wing chevron',[[foil(s*x+.211*(y-2.09)+u,y,.0025) for u in (-width/2,width/2)] for y in sample(1.949,2.251,40)],m)

# Side graphics & inlets
C=collection('40   /   Livery',team)
for s in [-1,1]:
    def side(n,p,m,d=.006):
        rows=[]
        for (a,b,c),(e,f,g) in zip(p,p[1:]):
            for t in sample(0,1,9)[:-1]:
                rows.append([flank(s,a+t*(e-a),(b+t*(f-b))*(1-u)+(c+t*(g-c))*u,d) for u in sample(0,1,9)])
        strip(n,rows,m,s>0)
    side('Sweep', [(-.891,.126,.229),(-.55,.124,.19),(-.101,.121,.223),(.347,.126,.437),(.781,.138,.652),(.856,.161,.663)],black)
    side('Sweep edge',[(-.743,.189,.213),(-.118,.202,.234),(.756,.637,.675),(.862,.645,.664)],white,.01)
    side('Sweep accent',[(-.55,.159,.168),(-.126,.17,.183),(.799,.605,.621)],hi,.012)
    inlet=[(.293,.241),(.665,.18),(.768,.224),(.824,.595),(.682,.561),(.41,.36)]
    def sideport(y,z,d):return flank(s,y,z,d)
    loft('Ram-air duct',inlet,sideport,[(1.012,.013),(.94,.044),(.87,.046),(.795,.016),(.64,.014),(.49,.013),(.17,.012)],cf,.062,True)
    loft('Intake depth',inlet,sideport,[(.803,.018),(.616,.017),(.43,.017),(.23,.017),(.018,.017)],gap,.062,True)
    for j in range(6):
        y=.423+j*.052
        trace('Side inlet vane',[(y,.249),(y+.049,.319+.036*j)],lambda a,b:sideport(a,b,.023),.0055,gun)
    trace('Door shut',[(-.671,.631),(-.672,.528),(-.683,.404),(-.688,.277),(-.609,.176),(-.495,.146),(.164,.149),(.22,.177),(.341,.389),(.4,.575),(.406,.654)],lambda y,z:flank(s,y,z,.008),.0026,gap,.042)
    trace('Flush door handle',[(.194,.58),(.315,.585)],lambda y,z:flank(s,y,z,.006),.012,gun)
    trace('Pull tab',[(.206,.583),(.293,.586)],lambda y,z:flank(s,y,z,.016),.003,metal)
    side('Roundel header',[(-.639,.579,.619),(-.328,.579,.619)],black,.011)
    decal('Class','GT   /   PRO',.218,.022,lambda x,y:flank(s,-.481+s*x,.598+y,.015),hi,'thin')
    trace('Rocker return',[(-.882,.132),(-.757,.157),(-.249,.131),(.522,.141),(.867,.161)],lambda y,z:flank(s,y,z,.009),.005,gun)

    side('Number roundel',[(-.639,.291,.577),(-.328,.291,.577)],white,.014)
    for digits in ('01','02'):
        id_plate=decal('Door ID',digits,.229,.213,lambda x,y:flank(s,-.481+s*x,.433+y,.016),black,'num')
    skin_twos[skin_numbers[-1]]=id_plate.data
    B.data.objects.remove(id_plate,do_unlink=True)
    decal('Team signature','APEX',.157,.046,lambda x,y:flank(s,-.783+s*x,.46+y,.008))
    decal('Team name','RACING',.146,.022,lambda x,y:flank(s,-.783+s*x,.409+y,.008),white,'thin',.14,1.2)

    # Flush fuel lid with perimeter fasteners
    def filler(a,b,d):return deck(s*(.836+a*.079),1.596+b*.083,d)
    ring=[(cos(t),sin(t)) for t in sample(0,2*pi,48)[:-1]]
    loft('Dry break filler',ring,filler,[(1,.003),(.963,.009),(.886,.012),(.76,.012),(.728,.006),(.05,.006)],gun,.001,True)
    loft('Filler surround',ring,filler,[(.98,.008),(.91,.014),(.81,.014)],metal,.001)
    for a in sample(0,pi*2,8)[:-1]:
        bolt(filler(.868*cos(a),.868*sin(a),.014),(.034*s,.105,1),.0037)
    trace('Filler lever',[(-.432,0),(.43,0)],lambda a,b:filler(a,b,.013),.007,silver)
    for i in range(3):
        a=.882+i*.081
        on_deck('Fender slash',s,[(a,.764,.784),(a+.11,.773,.977),(a+.147,.986,.992)],hi if i==0 else black,.006)
# Centre-lock running gear
for s in [-1,1]:
    for axle in [-1,1]:
        name=('Front' if axle<0 else 'Rear')+('.L' if s<0 else '.R')
        C=collection('50   /   '+name,team)
        hub=V((s*.868,axle*1.37,.356))
        pivot=obj('Steer '+name);pivot.location=hub
        spin=obj('Spin '+name);spin.parent=pivot
        def polar(x,r,t):return hub+V((s*x,r*cos(t),r*sin(t)))
        def lathe(n,profile,m,k=144):
            strip(n,[[polar(x,r,a) for a in sample(0,2*pi,k)[:-1]] for x,r in profile],m,s<0,True,True)
        lathe('Semi slick',[(.153,.251),(.162,.269),(.164,.297),(.159,.321),(.147,.345),(.127,.354),(.115,.356),(.083,.356),(.08,.35),(.075,.35),(.073,.356),(-.066,.356),(-.069,.35),(-.074,.35),(-.077,.356),(-.131,.353),(-.15,.337),(-.158,.301),(-.15,.241),(.153,.251)],tyre)
        for r in [.267,.323]:lathe('Bead',[(.158,r-.003),(.164,r),(.158,r+.003)],rubber)
        lathe('Forged rim',[(-.14,.249),(.145,.252),(.157,.25),(.159,.235),(.138,.232),(-.139,.237),(-.14,.249)],metal)
        lathe('Machined edge',[(.158,.239),(.161,.243),(.159,.246)],silver)
        for a,txt in [(pi/2,'VOLTERRA'),(pi*1.5,'R • GT')]:
            for k,ch in enumerate(txt):
                if ch==' ':continue
                orient=1 if a<pi else -1
                t=a-s*orient*(k-(len(txt)-1)/2)*.123
                label('Sidewall type',ch,polar(.165,.294,t),(0,orient*s*sin(t),-orient*s*cos(t)),(0,orient*cos(t),orient*sin(t)),.024,white if a<pi else hi,'bold',.03,.08)
        # Paired forged spokes, variable-width cross-sections and milled outer lips
        for k in range(5):
            a=k*2*pi/5
            for hand in (-1,1):
                def spoke(x,r,theta):return polar(x,r,a+hand*theta)
                section=[(-1,-.022),(-1,-.005),(-.83,-.001),(-.64,0),(-.42,-.004),(.48,-.004),(.68,0),(.9,-.001),(1,-.005),(1,-.026),(.69,-.03),(-.74,-.03)]
                rails=[(.124,.046,.171,.257),(.113,.079,.131,.184),(.116,.12,.105,.112),(.129,.164,.126,.071),(.145,.208,.193,.047),(.15,.228,.23,.05),(.153,.245,.239,.067)]
                strip('Split Y forged spokes',[[spoke(x+depth,r,theta+t*w) for t,depth in section] for x,r,theta,w in rails],metal,False,True,True)
                line('Milled facet',[spoke(x,r,theta+.69*w) for x,r,theta,w in rails],.00135,silver)
            for theta in (-.42,.42):
                p=polar(.156,.226,a+theta)
                cyl('Rim pocket',p-V((s*.032,0,0)),p-V((s*.017,0,0)),.007,gun,16)
        for r in [.2585,.272,.315,.33]:
            x=.16 if r<.321 else .154
            lathe('Tire casing seam',[(x,r-.0015),(x+.0045,r),(x,r+.0013)],rubber)
        for start,end,m in [(.03,.87,rubber),(2.26,3.02,rubber),(3.32,4.14,white),(5.24,6.08,white)]:
            for t in [start,end]:
                trace('Sidewall bars',[(.281,t),(.301,t+.059)],lambda r,a:polar(.165,r,a),.002,m)
            line('Mould keyline',[polar(.165,.287,a) for a in sample(start+.04,end-.015,32)],.0017,m)
        for j in range(3):
            t=.043+j*.047
            line('Compound code',[polar(.165,r,t+.028*(r-.279)/.027) for r in [.279,.308]],.0033,hi)

        def disc(n,x,d,r,m):return cyl(n,hub+V((s*x,0,0)),hub+V((s*(x+d),0,0)),r,m,64,.003)
        disc('Bell',.056,.035,.114,gun);disc('Spline',.086,.041,.073,metal)
        for j in range(12):
            a=j*pi/6
            cyl('Rotor bobbin',polar(.059,.122,a),polar(.067,.122,a),.008,silver,18,.001)
            cyl('Retainer',polar(.067,.122,a),polar(.068,.122,a),.004,gun,6,0)
        for j in range(5):
            a=(j+.5)*2*pi/5
            cyl('Hub recess',polar(.126,.057,a),polar(.129,.057,a),.0095,black,18,.001)
            cyl('Seat',polar(.129,.057,a),polar(.131,.057,a),.005,brass,10,.001)
        disc('Center lock',.122,.023,.047,black);disc('Lock collar',.145,.01,.035,paint)
        cyl('Hex nut',polar(.154,0,0),polar(.171,0,0),.026,silver,6)
        disc('Bolt',.169,.005,.013,gap)
        disc('Ceramic rotor',.034,.022,.208,iron)
        for r in [.132,.145,.161,.185,.202]:
            lathe('Turned braking surface',[(.056,r-.00065),(.0563,r),(.056,r+.00065)],metal)
        for j in range(14):
            a=j*pi/7
            line('Slotted rotor',[polar(.0566,r,a+(r-.16)*2.04) for r in sample(.137,.197,9)],.0014,gun)
        lathe('Nut safety ring',[(.154,.034),(.156,.036),(.154,.039)],silver)
        for t in sample(0,2*pi,18)[:-1]:
            line('Serration',[polar(.156,r,t) for r in (.031,.043)],.0012,gun)
        cyl('Valve',polar(.128,.205,2.83),polar(.158,.232,2.83),.006,brass,18)
        cyl('Valve cap',polar(.148,.223,2.83),polar(.161,.235,2.83),.007,black,14)
        for k in range(32):
            for r in [.169,.191]:
                a=k*pi/16+(r-.169)*3
                cyl('Drilled',polar(.056,r,a),polar(.057,r,a),.005,gap,8,0)
        moving=list(C.objects)
        ca=0 if axle<0 else pi
        strip('Six piston caliper',[[polar(x,r,t) for x,r in [(.014,.151),(.071,.15),(.083,.156),(.09,.174),(.092,.191),(.083,.21),(.072,.215),(.005,.215),(.002,.16)]] for t in sample(ca-.552,ca+.552,36)],caliper,False,True,True)
        for da in (-.443,-.278,.278,.443):
            cyl('Caliper boss',polar(.083,.181,ca+da),polar(.094,.181,ca+da),.016,caliper,28,.002)
            cyl('Caliper pin',polar(.094,.181,ca+da),polar(.096,.181,ca+da),.006,gun,8,.001)
        for t in (ca-.55,ca+.55):
            cyl('Caliper bridge',polar(.019,.183,t),polar(.08,.183,t),.031,caliper,24,.006)
        label('Caliper lettering','APEX',polar(.094,.18,ca),Z,(0,-s,0),.066,black,'bold',.016)
        fixed=set(C.objects)-set(moving)
        for o in C.objects:
            if o not in [pivot,spin]:
                o.parent=pivot if o in fixed else spin;o.location-=hub

# Convert type to editable outlines so there are no linked fonts.
def outline(o,graph):
    d=B.data.meshes.new_from_object(o.evaluated_get(graph));q=obj(o.name+' • outlines',d)
    q.parent=o.parent;q.matrix_basis=o.matrix_basis.copy();return q
graph=B.context.evaluated_depsgraph_get()
titles=[o for o in team.all_objects if o.type=='FONT']
ones={}
for o in titles:
    if o in number_objects:ones[o]=outline(o,graph);o.data.body='02'
B.context.view_layer.update()
twos=skin_twos
for o in titles:
    if o in number_objects:
        twos[ones[o]]=B.data.meshes.new_from_object(o.evaluated_get(graph))
        twos[ones[o]].transform(Matrix.Scale(.964,4,X))
    else:outline(o,graph)
    B.data.objects.remove(o,do_unlink=True)
for o in team.all_objects:
    if o!=base and not o.parent:o.parent=base
other=collection('02   /   AZURE')
copies={}
for c in [team]+list(team.children):
    dst=other if c==team else collection(c.name,other)
    for o in c.objects:
        q=o.copy();copies[o]=q;dst.objects.link(q)
        if o in twos:q.data=twos[o]
        if o.data and o.data.materials and o.data.materials[0]==paint:
            q.material_slots[0].link='OBJECT';q.material_slots[0].material=blue
for o,q in copies.items():
    if o.parent:q.parent=copies[o.parent]
car2=copies[base];car2.name='02 | chassis origin'
# Fictional in-game liveries. Keep the source paths local and embed the finished geometry.
def vector_mark(company):
    import bmesh
    before=set(B.data.objects)
    path=os.path.join(root,'marks',company+'.svg')
    assert B.ops.import_curve.svg(filepath=path)=={'FINISHED'}
    curves=sorted(set(B.data.objects)-before,key=lambda o:o.name)
    assert curves
    for o in curves:o.data.resolution_u=16
    B.context.view_layer.update()
    graph=B.context.evaluated_depsgraph_get()
    vertices=[];faces=[]
    for o in curves:
        evaluated=o.evaluated_get(graph);source=evaluated.to_mesh()
        origin=len(vertices)
        vertices.extend(o.matrix_world@v.co for v in source.vertices)
        faces.extend([origin+i for i in f.vertices] for f in source.polygons)
        evaluated.to_mesh_clear()
    for o in curves:B.data.objects.remove(o,do_unlink=True)
    mid=V(tuple((max(v[k] for v in vertices)+min(v[k] for v in vertices))/2 for k in range(3)))
    span=max(v.x for v in vertices)-min(v.x for v in vertices)
    assert abs((max(v.y for v in vertices)-min(v.y for v in vertices))/span-
               (.269 if company=='OpenAI' else .1123))<.003
    temp=B.data.meshes.new(company+' vector template')
    temp.from_pydata([(v-mid)/span for v in vertices],[],faces);temp.update()
    bm=bmesh.new();bm.from_mesh(temp)
    # Subdivide large triangles only so that letters follow the panel curvature.
    for _ in range(6):
        edges=[e for e in bm.edges if e.calc_length()>.023]
        if not edges:break
        bmesh.ops.subdivide_edges(bm,edges=edges,cuts=1,use_grid_fill=True)
        bmesh.ops.triangulate(bm,faces=[f for f in bm.faces if len(f.verts)>3])
    bm.to_mesh(temp);bm.free()
    return temp
def place_mark(company,template,surface,width,fn,parent):
    data=template.copy();data.name=company+' / '+surface
    for vert in data.vertices:
        vert.co=fn(vert.co.x*width,vert.co.y*width)
    data.update()
    o=obj(company+' | '+surface,data,white)
    o.parent=parent;o.visible_shadow=False;o.visible_glossy=False
    o['livery']='Fictional racing concept'
    return o
for company,group,car,side_width,hood_width,foil_width in [
        ('Anthropic',team,base,.564,.575,1.39),
        ('OpenAI',other,car2,.488,.525,.943)]:
    C=collection('45   /   '+company,group)
    logo=vector_mark(company)
    for s in [-1,1]:
        place_mark(company,logo,'Door L' if s<0 else 'Door R',side_width,
                   lambda x,y:flank(s,-.006+s*x,.483+y,.0038),car)
    place_mark(company,logo,'Bonnet',hood_width,
               lambda x,y:deck((x+.186)/W(y-2.025),y-2.025,.003),car)
    place_mark(company,logo,'Rear wing',foil_width,lambda x,y:foil(-x,2.09-y,.002),car)
    B.data.meshes.remove(logo)
C=collection('STUDIO   /   lighting & cameras')
floor=mat('Basalt',(.068,.078,.095),.27,.34)
box('Cyclorama',(0,0,-.055),(1800,1800,.109),floor,0)
def light(n,p,target,power,w,h,col):
    d=B.data.lights.new(n,'AREA');d.energy=power;d.shape='RECTANGLE';d.size=w;d.size_y=h;d.color=col
    o=obj(n,d);o.location=p;o.rotation_euler=(V(target)-V(p)).to_track_quat('-Z','Y').to_euler();o.visible_camera=False
light('Softbox edge',(-4.36,1.85,1.2),(0,.33,.44),54,3.5,.155,(.6,.78,1))
light('Softbox front',(-1.4,-4.5,1.1),(0,-1.8,.45),59,2.1,.25,(.78,.88,1))
light('Ceiling bank',(1,-1,6),(0,0,0),460,5,2.8,(1,.97,.92))
light('Soft wall',(-4,-1,3.4),(0,0,.58),520,5,.91,(.87,.92,1))
light('Strip',(-.6,4.2,3.3),(0,0,.4),480,4,.51,(.83,.9,1))
light('Key',(3.7,-3.6,2.87),(0,0,.56),440,3.5,2,(1,.9,.82))
light('Rim',(3.2,2.6,2.09),(0,0,.56),245,3.2,.42,(.74,.84,1))
S.world=B.data.worlds.new('Twilight');S.world.use_nodes=True;S.world.node_tree.nodes['Background'].inputs[0].default_value=(.13,.16,.21,1)
S.world.node_tree.nodes['Background'].inputs[1].default_value=.4
cams={}
def camera(n,p,t,lens,ortho=0):
    d=B.data.cameras.new(n);d.lens=lens;d.clip_end=1400
    if ortho:d.type='ORTHO';d.ortho_scale=ortho
    o=obj(n,d);o.location=p;o.rotation_euler=(V(t)-V(p)).to_track_quat('-Z','Y').to_euler();cams[n]=o
camera('red-door',(6.34,-1.04,1.52),(.87,-.027,.469),90)
camera('blue-door',(-6.34,-1.04,1.52),(-.87,-.027,.469),90)
camera('lineup',(-5.72,-11.38,6.32),(0,-.02,.53),54)
camera('red-side',(-18.5,-.6,2.56),(0,0,.57),56,5.87)
camera('blue-side',(-18.5,-.6,2.56),(0,0,.57),56,5.87)
camera('wings',(0,8.49,5.82),(0,.68,.47),51)
camera('fender',(1.455,-.91,1.626),(.758,-1.324,.781),71)
camera('bonnet',(0,-2.411,3.6),(0,-1.52,.68),46)
camera('wheel',(-2.688,-2.152,.745),(-1,-1.341,.382),48)
camera('optics',(-1.716,-4.159,1.67),(-.56,-2.065,.44),58)
camera('wing',(2.193,3.842,1.512),(.46,2.076,.775),56)
camera('front',(-5.2,-7.05,2.47),(0,-.19,.546),58)
camera('rear',(5.18,7.32,2.39),(0,.17,.556),58)
camera('tail',(0,6.565,1.61),(0,1.56,.57),58)
camera('overhead',(0,0,10),(0,0,0),50,5.93)
camera('grid',(-4.94,-10.9,3.8),(0,-.02,.54),54)
camera('profile',(-18.5,0,2.52),(0,0,.58),56,6.13)
camera('chase',(0,6.6,2.82),(0,.42,.35),43)
cams['overhead'].rotation_euler.z=pi
S.render.engine='CYCLES'
prefs=B.context.preferences.addons['cycles'].preferences
if prefs.get_devices_for_type('METAL'):
    prefs.compute_device_type='METAL'
    for dev in prefs.devices:dev.use=dev.type=='METAL'
    S.cycles.device='GPU'
S.cycles.samples=52;S.cycles.use_denoising=True;S.cycles.max_bounces=5
S.cycles.transparent_max_bounces=5
S.render.resolution_percentage=100;S.render.image_settings.file_format='PNG'
S.render.image_settings.color_mode='RGB';S.render.image_settings.compression=22
S.view_settings.exposure=-.55;S.view_settings.view_transform='AgX';S.view_settings.look='AgX - Medium High Contrast'
# Studio presets keep both cars independently editable via their roots.
def shot(n):
    base.location=(0,0,0);car2.location=(0,0,0);car2.rotation_euler.z=0
    team.hide_render=False;other.hide_render=True
    if n=='grid':
        other.hide_render=False
        base.location=(-1.55,-.35,0);car2.location=(1.55,.35,0);car2.rotation_euler.z=pi
    if n=='overhead':
        other.hide_render=False;base.location=(-1.28,0,0);car2.location=(1.28,0,0)
    if n in ('lineup','wings'):
        other.hide_render=False
        base.location=(-1.425,.42 if n=='lineup' else 0,0)
        car2.location=(1.425,-.42 if n=='lineup' else 0,0)
    if n in ('chase','profile','wheel','fender','blue-side','blue-door'):
        other.hide_render=False;team.hide_render=True
    S.camera=cams[n]
    S.render.resolution_x,S.render.resolution_y=(2400,1500) if n!='overhead' else (2400,2160)
def render(n,quick=False):
    shot(n)
    S.cycles.samples=6 if quick else 52
    S.render.resolution_percentage=38 if quick else 100
    S.render.filepath='/private/tmp/apex4-'+n+'.png' if quick else os.path.join(root,'previews',n+'.png')
    B.ops.render.render(write_still=True)
if mode.startswith('test-'):
    for n in mode[5:].split(','):render(n,True)
elif mode=='draft':
    for n in cams:render(n,True)
elif mode=='publish':
    shot('lineup')
    S.render.filepath='//previews/lineup.png'
    B.context.view_layer.update()
    for area in B.context.screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.region_3d.view_perspective='CAMERA'
            area.spaces.active.shading.color_type='MATERIAL'
    for font in list(B.data.fonts):
        if font.users==0 and font.filepath:B.data.fonts.remove(font)
    B.ops.wm.save_as_mainfile(filepath=os.path.join(root,'APEX-GT3-v4.blend'),compress=True)
    for n in ['wings','lineup','red-side','blue-side','grid','overhead','red-door','blue-door']:render(n)
else:
    for n in mode.split(','):render(n)
result={'scene':S.name,'object_count':len(S.objects),'device':S.cycles.device,'mode':mode}
