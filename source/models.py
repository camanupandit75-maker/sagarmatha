import bpy,numpy as np,math
from skimage.measure import marching_cubes
from mathutils import Vector
rng=np.random.default_rng(3)
def V(*a): return np.array(a,float)
def cap(p,a,b,r0,r1):
    a,b=V(*a),V(*b);d=b-a;t=np.clip(((p-a)@d)/(d@d),0,1); return np.linalg.norm(p-a-t[...,None]*d,axis=-1)-(r0+(r1-r0)*t),t
def ell(p,c,r): r=V(*r);q=(p-V(*c))/r;k=np.linalg.norm(q,axis=-1); return (k-1)*r.min()*1.0*np.clip(k,.6,1.6)**0
def box(p,c,h,r): q=np.abs(p-V(*c))-V(*h)+r; return np.linalg.norm(np.maximum(q,0),axis=-1)+np.minimum(q.max(-1),0)-r
def smin(a,b,k): h=np.clip(.5+.5*(b-a)/k,0,1); return b*(1-h)+a*h-k*h*(1-h)
def grid3(seed,n=24): return np.random.default_rng(seed).random((n,n,n))
from scipy.ndimage import map_coordinates
G=grid3(5)
def noise(p,f): q=np.moveaxis(p*f,-1,0)%24; return map_coordinates(G,q.reshape(3,-1),order=1,mode='grid-wrap').reshape(p.shape[:-1])*2-1
def fbm(p,f,o): return sum(noise(p+i*3.3,f*2**i)/2**i for i in range(o))
def mesh(name,f,lo,hi,vx,col,smooth=0,target=None,aoR=.12,flat=False):
    lo,hi=V(*lo),V(*hi); ax=[np.arange(lo[i],hi[i]+vx,vx) for i in range(3)]
    P=np.stack(np.meshgrid(*ax,indexing='ij'),-1); d=f(P); v,t,_,_=marching_cubes(d,0,spacing=(vx,)*3); v=v+lo
    me=bpy.data.meshes.new(name); me.from_pydata([(a,-c,b) for a,b,c in v],[],t[:,::-1].tolist() if False else t.tolist()); me.update()
    ob=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(ob); bpy.context.view_layer.objects.active=ob; ob.select_set(True)
    if smooth: m=ob.modifiers.new('s','SMOOTH'); m.iterations=smooth; m.factor=.5
    if target: m=ob.modifiers.new('d','DECIMATE'); m.ratio=min(1,target/len(t))
    for m in list(ob.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    me=ob.data; n=len(me.vertices); co=np.empty(n*3);me.vertices.foreach_get('co',co);co=co.reshape(-1,3); p=np.c_[co[:,0],co[:,2],-co[:,1]]
    no=np.empty(n*3);me.vertices.foreach_get('normal',no);no=no.reshape(-1,3); nn=np.c_[no[:,0],no[:,2],-no[:,1]]
    ao=np.ones(n)
    for k,s in enumerate([.25,.5,1.]): ao-=np.clip(1-f(p+nn*aoR*s)/(aoR*s),0,1)*[.3,.3,.25][k]
    ao=np.clip(ao,.15,1)
    c=col(p,nn); c=np.c_[c,np.ones(n)] if c.shape[1]==3 else c
    c[:,:3]*=ao[:,None]
    a=me.color_attributes.new('Col','FLOAT_COLOR','POINT'); a.data.foreach_set('color',c.astype(np.float32).ravel())
    me.polygons.foreach_set('use_smooth',[not flat]*len(me.polygons)); ob.select_set(False)
    return ob,p
def C(*c):
    c=V(*c); return lambda p,n: np.tile(c,(len(p),1))
def skin(ob,p,bones,limit):
    # bones: name->(a,b,parent)
    names=list(bones); W=np.zeros((len(p),len(names)))
    for i,k in enumerate(names):
        a,b,_=bones[k]; d,_t=cap(p,a,b,0,0); d=np.maximum(d-limit.get(k,0),.004); w=d**-5.
        if k.endswith('L'): w=w*(p[:,0]>-.0)*np.clip(p[:,0]/.03,0,1)
        if k.endswith('R'): w=w*np.clip(-p[:,0]/.03,0,1)
        W[:,i]=w
    W/=W.sum(1,keepdims=True); o=np.argsort(-W,1)[:,:4]; 
    for i,k in enumerate(names):
        g=ob.vertex_groups.new(name=k)
        idx=np.nonzero((o==i).any(1)&(W[:,i]>.01))[0]
        q=np.round(W[idx,i],2)
        for w in np.unique(q): g.add(idx[q==w].tolist(),float(w),'REPLACE')
def rigid(ob,k):
    g=ob.vertex_groups.new(name=k); g.add(list(range(len(ob.data.vertices))),1.,'REPLACE')
def arm(name,bones):
    ar=bpy.data.armatures.new(name);o=bpy.data.objects.new(name,ar);bpy.context.collection.objects.link(o);bpy.context.view_layer.objects.active=o;o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); B={}
    for k,(a,b,p) in bones.items():
        e=ar.edit_bones.new(k);e.head=(a[0],-a[2],a[1]);e.tail=(b[0],-b[2],b[1]);B[k]=e
        if p:e.parent=B[p]
    bpy.ops.object.mode_set(mode='OBJECT');o.select_set(False);return o
def bind(obs,ar):
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active=obs[0]
    if len(obs)>1: bpy.ops.object.join()
    o=obs[0]; o.parent=ar; m=o.modifiers.new('a','ARMATURE'); m.object=ar; o.select_set(False); return o
def mat(name,r,m=0.):
    x=bpy.data.materials.new(name);
    try:x.use_nodes=True
    except Exception:pass
    b=x.node_tree.nodes['Principled BSDF'];b.inputs['Roughness'].default_value=r;b.inputs['Metallic'].default_value=m
    a=x.node_tree.nodes.new('ShaderNodeVertexColor');a.layer_name='Col';x.node_tree.links.new(a.outputs[0],b.inputs['Base Color']);return x
def export(fn):
    bpy.ops.export_scene.gltf(filepath=fn,export_format='GLB',export_yup=True,export_apply=False,export_animations=False,export_vertex_color='ACTIVE',export_texcoords=False,export_all_influences=False)
def reset(): bpy.ops.wm.read_factory_settings(use_empty=True)
mir=lambda q:(-q[0],q[1],q[2])
# ============ CLIMBER
reset()
B={'hips':((0,.95,0),(0,1.12,0),None),'spine':((0,1.12,0),(0,1.32,0),'hips'),'chest':((0,1.32,0),(0,1.52,0),'spine'),'head':((0,1.55,.0),(0,1.82,.02),'chest')}
for s,f in (('L',lambda q:q),('R',mir)):
    B['armU'+s]=(f((.20,1.45,-.01)),f((.33,1.20,-.01)),'chest');B['armF'+s]=(f((.33,1.20,-.01)),f((.42,.97,.02)),'armU'+s);B['hand'+s]=(f((.42,.97,.02)),f((.45,.85,.04)),'armF'+s)
    B['legU'+s]=(f((.105,.93,0)),f((.125,.52,.02)),'hips');B['legF'+s]=(f((.125,.52,.02)),f((.135,.12,-.02)),'legU'+s);B['foot'+s]=(f((.135,.10,-.02)),f((.15,.04,.18)),'legF'+s)
M=lambda p:np.stack([np.abs(p[...,0]),p[...,1],p[...,2]],-1)
def puff(t,L,n): return .010*np.sqrt(np.abs(np.sin(np.pi*t*n))+1e-6)
def suit(p):
    q=M(p)
    d,t=cap(p,(0,.97,0),(0,1.42,-.005),.175,.185); d-=puff((p[...,1]-.97)/.45,0,6)
    d=smin(d,ell(p,(0,1.40,-.01),(.23,.16,.165)),.07)
    d=smin(d,cap(p,(0,1.44,0),(0,1.60,0),.11,.10)[0],.05)
    a,t=cap(q,(.20,1.44,-.01),(.33,1.20,-.01),.092,.080);a-=puff(t,0,4);d=smin(d,a,.05)
    a,t=cap(q,(.33,1.20,-.01),(.415,.985,.02),.080,.062);a-=puff(t,0,4);d=smin(d,a,.025)
    a,t=cap(q,(.10,.93,0),(.125,.52,.02),.125,.092);a-=puff(t,0,5);d=smin(d,a,.05)
    a,t=cap(q,(.125,.52,.02),(.135,.20,-.015),.092,.082);a-=puff(t,0,4);d=smin(d,a,.03)
    h=ell(p,(0,1.70,-.005),(.142,.165,.155)); h-=.006*np.sqrt(np.abs(np.sin((p[...,1])*42))+1e-6); h=np.maximum(h,-(ell(p,(0,1.69,.17),(.098,.125,.13))))
    d=smin(d,h,.03)
    return d+.0035*fbm(p,18,2)
RED=V(.42,.030,.014);DK=V(.035,.038,.045)
def suitc(p,n):
    c=np.tile(RED,(len(p),1));q=np.abs(p[:,0])
    k=((p[:,1]>1.47)&(p[:,1]<1.60)&(q>.07)&(q<.36))|((p[:,1]<.60)&(p[:,1]>.42)&(p[:,2]>.01))|((p[:,1]<1.26)&(p[:,1]>1.12)&(q>.26)&(p[:,2]<-.02))|((p[:,1]<.92)&(q<.05))|((q>.36)&(p[:,1]<1.03))
    c[k]=DK; return c*(1+.12*fbm(p,9,2))[:,None]
parts=[]
o,p=mesh('suit',suit,(-.58,.1,-.3),(.58,1.92,.3),.0125,suitc,1,21000);skin(o,p,B,{'spine':.13,'chest':.14,'hips':.12,'head':.08});parts.append(o)
cloth=mat('cloth',.72);o.data.materials.append(cloth)
def addr(name,f,lo,hi,vx,col,bone,m,tgt,**k):
    o,p=mesh(name,f,lo,hi,vx,col,1,tgt,aoR=.05,**k);rigid(o,bone);o.data.materials.append(m);parts.append(o)
gear=mat('gear',.5);glass=mat('glass',.08,.6);metal=mat('metal',.32,.85)
for s,sg in (('L',1),('R',-1)):
    f=lambda q,sg=sg:(q[0]*sg,q[1],q[2])
    boot=lambda p,f=f:smin(cap(p,f((.135,.24,-.02)),f((.137,.10,-.02)),.088,.080)[0],np.maximum(cap(p,f((.137,.075,-.04)),f((.15,.065,.15)),.072,.062)[0],-(p[...,1]-.02)),.05)
    bc=lambda p,n:np.where((p[:,1]<.055)[:,None],V(.02,.02,.022),np.where((p[:,1]>.20)[:,None],V(.03,.03,.035),V(.72,.24,.01)))
    x0,x1=sorted((sg*.03,sg*.26)); addr('boot'+s,boot,(x0,-.01,-.16),(x1,.36,.26),.011,bc,'foot'+s,gear,1800)
    def cr(p,f=f):
        d=np.full(p.shape[:-1],9.)
        for z in (-.08,-.04,.04,.09,.14,.19):
            for dx in (-.04,.04): d=np.minimum(d,cap(p,f((.143+dx,.02,z)),f((.143+dx*1.1,-.028,z+(.03 if z>.15 else 0))),.008,.003)[0])
        return np.minimum(d,box(p,f((.143,.016,.05)),(.05,.006,.14),.005))
    addr('cramp'+s,cr,(x0,-.04,-.16),(x1,.05,.27),.0065,C(.35,.36,.38),'foot'+s,metal,900)
    gl=lambda p,f=f:smin(smin(cap(p,f((.41,1.0,.015)),f((.425,.93,.025)),.066,.056)[0],cap(p,f((.43,.92,.03)),f((.45,.84,.045)),.052,.040)[0],.03),cap(p,f((.405,.93,.05)),f((.41,.87,.085)),.022,.018)[0],.02)
    x0,x1=sorted((sg*.33,sg*.52)); addr('glove'+s,gl,(x0,.78,-.08),(x1,1.08,.13),.01,C(.03,.031,.036),'hand'+s,gear,900)
hel=lambda p:np.maximum(np.maximum(ell(p,(0,1.735,-.012),(.158,.155,.182)),-(p[...,1]-1.735-.10*np.clip(p[...,2],-.1,.3)-.01)),-ell(p,(0,1.725,-.012),(.145,.145,.168)))
addr('helmet',hel,(-.2,1.6,-.23),(.2,1.95,.2),.0085,C(.80,.80,.78),'head',gear,2600)
addr('goggle',lambda p:np.maximum(ell(p,(0,1.735,.055),(.108,.055,.112)),-(p[...,2]-.055)),(-.14,1.65,0),(.14,1.82,.2),.007,C(.9,.32,.03),'head',glass,1200)
addr('gframe',lambda p:np.maximum(np.maximum(ell(p,(0,1.735,.05),(.118,.066,.110)),-ell(p,(0,1.735,.09),(.095,.045,.2))),-(p[...,2]-.03)),(-.15,1.65,0),(.15,1.82,.2),.007,C(.02,.02,.022),'head',gear,1200)
addr('mask',lambda p:np.minimum(smin(ell(p,(0,1.645,.10),(.068,.062,.075)),cap(p,(0,1.63,.14),(0,1.60,.165),.030,.024)[0],.02),cap(p,(0,1.60,.16),(.12,1.50,.17),.013,.013)[0]),(-.12,1.44,0),(.18,1.74,.22),.0075,C(.045,.05,.055),'head',gear,1500)
face=lambda p:ell(p,(0,1.70,.03),(.092,.12,.095))
addr('face',face,(-.13,1.55,-.1),(.13,1.85,.15),.012,C(.30,.15,.09),'head',cloth,500)
def pack(p):
    d=box(p,(0,1.27,-.265),(.165,.25,.105),.06);d-=.012*np.sqrt(np.abs(np.sin(p[...,1]*22))+1e-6)
    d=smin(d,box(p,(0,1.555,-.25),(.15,.055,.115),.05),.02); d=smin(d,box(p,(.19,1.17,-.26),(.035,.11,.06),.03),.02);d=smin(d,box(p,(-.19,1.17,-.26),(.035,.11,.06),.03),.02);return d+.004*fbm(p,16,2)
addr('pack',pack,(-.26,.96,-.42),(.26,1.66,-.12),.0125,lambda p,n:np.where(((np.abs(np.abs(p[:,0])-.09)<.012)|(p[:,1]>1.51))[:,None],V(.03,.03,.034),V(.018,.10,.22)),'chest',cloth,4200)
strap=lambda p:np.minimum.reduce([np.abs(cap(M(p),(.12,1.52,-.12),(.125,1.05,.02),.0,.0)[0])*0+9,cap(M(p),(.115,1.555,-.10),(.13,1.50,.115),.018,.018)[0],cap(M(p),(.13,1.50,.115),(.135,1.27,.175),.018,.016)[0],cap(M(p),(.135,1.27,.175),(.185,1.06,.06),.014,.012)[0],cap(M(p),(0,1.40,.185),(.13,1.40,.165),.010,.010)[0]])
addr('straps',strap,(-.26,1.0,-.16),(.26,1.62,.24),.0095,C(.02,.02,.022),'chest',gear,2200)
def harn(p):
    q=np.sqrt((p[...,0]/1.0)**2+(p[...,2]/.92)**2); d=np.hypot(np.maximum(np.abs(q-.198)-.004,0),np.maximum(np.abs(p[...,1]-1.0)-.022,0))-.008
    return np.minimum(d,box(p,(0,1.0,.20),(.028,.03,.012),.008))
addr('harness',harn,(-.28,.8,-.26),(.28,1.08,.27),.009,C(.75,.42,.02),'hips',gear,2600)
addr('bottle',lambda p:np.minimum(smin(cap(p,(.10,1.18,-.41),(.10,1.55,-.41),.058,.058)[0],cap(p,(.10,1.60,-.41),(.10,1.66,-.41),.02,.02)[0],.03),box(p,(.10,1.675,-.41),(.03,.016,.03),.01)),(0,1.08,-.5),(.2,1.72,-.3),.009,lambda p,n:np.where((p[:,1]>1.58)[:,None],V(.4,.4,.42),V(.85,.40,.02)),'chest',metal,1500)
addr('hose',lambda p:np.minimum.reduce([cap(p,(.10,1.66,-.41),(.20,1.62,-.25),.011,.011)[0],cap(p,(.20,1.62,-.25),(.21,1.55,.02),.011,.011)[0],cap(p,(.21,1.55,.02),(.12,1.50,.17),.011,.011)[0]]),(.05,1.44,-.45),(.26,1.72,.2),.008,C(.03,.03,.03),'chest',gear,900)
A_=arm('Climber',B); bind(parts,A_); export('assets/climber.glb')
# ============ YETI  (2.7 m, hunched)
reset()
Y={'hips':((0,1.12,-.10),(0,1.42,-.10),None),'spine':((0,1.42,-.10),(0,1.80,-.02),'hips'),'chest':((0,1.80,-.02),(0,2.15,.10),'spine'),'head':((0,2.18,.18),(0,2.55,.34),'chest')}
for s,f in (('L',lambda q:q),('R',mir)):
    Y['armU'+s]=(f((.44,2.05,.05)),f((.68,1.55,.02)),'chest');Y['armF'+s]=(f((.68,1.55,.02)),f((.78,1.02,.14)),'armU'+s);Y['hand'+s]=(f((.78,1.02,.14)),f((.79,.74,.22)),'armF'+s)
    Y['legU'+s]=(f((.22,1.10,-.08)),f((.30,.60,.06)),'hips');Y['legF'+s]=(f((.30,.60,.06)),f((.31,.14,-.06)),'legU'+s);Y['foot'+s]=(f((.31,.12,-.06)),f((.34,.06,.26)),'legF'+s)
def yeti(p):
    q=M(p);c=lambda a,b,r0,r1:cap(q,a,b,r0,r1)[0]
    d=ell(p,(0,1.92,.0),(.50,.42,.36));d=smin(d,ell(p,(0,1.45,-.06),(.38,.42,.33)),.16);d=smin(d,ell(p,(0,1.15,-.10),(.34,.24,.28)),.12)
    d=smin(d,c((.12,2.16,.02),(.40,2.06,.02),.20,.20),.14)
    d=smin(d,c((.44,2.05,.05),(.68,1.55,.02),.200,.150),.12);d=smin(d,c((.68,1.55,.02),(.78,1.02,.14),.160,.105),.07)
    d=smin(d,c((.78,1.0,.145),(.79,.84,.19),.095,.085),.05)
    for i,(dx,dz) in enumerate(((-.055,.03),(-.02,.055),(.02,.055),(.055,.03))): d=smin(d,c((.79+dx,.84,.18+dz),(.785+dx*1.1,.66,.22+dz),.033,.024),.02)
    d=smin(d,c((.73,.92,.20),(.70,.78,.30),.035,.026),.03)
    d=smin(d,c((.22,1.10,-.08),(.30,.60,.06),.225,.165),.12);d=smin(d,c((.30,.60,.06),(.31,.16,-.06),.160,.110),.06)
    d=smin(d,np.maximum(c((.31,.09,-.12),(.345,.075,.20),.115,.105),-(p[...,1]-.0)),.06)
    for dx in(-.075,-.03,.012,.055): d=smin(d,c((.35+dx,.05,.26),(.36+dx,.04,.33),.036,.03),.02)
    # head
    p0,q0=p,q; hc=V(0,2.26,.22); p=(p-hc)/1.22+hc; q=M(p); c=lambda a,b,r0,r1:cap(q,a,b,r0,r1)[0]
    h=ell(p,(0,2.40,.24),(.185,.235,.215));h=smin(h,ell(p,(0,2.60,.17),(.115,.12,.13)),.09)
    h=smin(h,ell(p,(0,2.30,.40),(.115,.088,.095)),.055);h=smin(h,c((.0,2.435,.425),(.10,2.43,.385),.036,.032),.022)
    h=smin(h,c((.0,2.40,.43),(0,2.345,.475),.02,.032),.02);h=smin(h,c((.07,2.36,.40),(.12,2.36,.36),.04,.04),.03)
    h=np.maximum(h,-(c((.068,2.385,.462),(.072,2.385,.45),.026,.026)))
    mo=cap(q,(0,2.262,.50),(.075,2.268,.455),.013,.008)[0]; h=np.maximum(h,-mo)*1.22; p=p0
    d=smin(d,h,.12); return d+.010*fbm(p,5,3)
def yc(p,n):
    q=np.abs(p[:,0]);y=p[:,1];ph=(p-V(0,2.26,.22))/1.22+V(0,2.26,.22);x,yh,z=ph.T
    fac=np.clip(1-np.sqrt((x/.125)**2+((yh-2.35)/.135)**2+(np.minimum(z-.42,0)/.10)**2)**4,0,1)*(z>.28)
    hand=np.clip((.90-y)/.10,0,1)*(q>.60); foot=np.clip((.11-y)/.05,0,1)*np.clip((p[:,2]-.08)/.08,0,1)
    b=np.clip(np.maximum.reduce([fac*1.6,hand,foot]),0,1)
    fur=V(.60,.575,.53)*(1+.22*fbm(p,2.2,3))[:,None]; fur=fur*(1-.35*np.clip((1.0-y)/.9,0,1))[:,None]
    sk=V(.055,.045,.045)*(1+.35*fbm(p,14,2))[:,None]
    ln=(1-b)*np.clip(.55+.45*np.clip((2.1-y)/.6,0,1)+.25*(q>.5),0,1.0); ln*=np.where((y>2.2)&(z>.30),.45,1)
    return np.c_[fur*(1-b[:,None])+sk*b[:,None],ln]
o,p=mesh('yeti',yeti,(-1.05,-.02,-.55),(1.05,3.0,.80),.022,yc,1,14000,aoR=.2);skin(o,p,Y,{'spine':.28,'chest':.30,'hips':.24,'head':.14,'legUL':.1,'legUR':.1,'armUL':.1,'armUR':.1})
o.data.materials.append(mat('fur',.95)); ys=[o]
em=bpy.data.materials.new('eye');
try: em.use_nodes=True
except Exception: pass
em.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.5,.28,.05,1);em.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=.05
eye,p=mesh('eyes',lambda p:np.linalg.norm(M(p)-V(.0854,2.4125,.483),axis=-1)-.029,(-.15,2.34,.40),(.15,2.48,.56),.007,C(1,1,1),1,500);rigid(eye,'head');eye.data.materials.append(em);ys.append(eye)
A_=arm('Yeti',Y);bind(ys,A_);export('assets/yeti.glb')
# ============ PROPS
reset()
stone=mat('stone',.9);icem=mat('ice',.35);cl=mat('cloth',.7);me_=mat('metal',.35,.85);pl=mat('plain',.6)
def planes(seed,n,squash=(1,1,1)):
    r=np.random.default_rng(seed);N_=r.normal(size=(n,3));N_/=np.linalg.norm(N_,axis=1,keepdims=True);D=r.uniform(.62,1.0,n)
    return lambda p:np.max((p/V(*squash))@N_.T-D,-1)*min(squash)
for i,sq in enumerate(((1,.8,1),(1.3,1.1,.8),(.9,1.5,.9))):
    f0=planes(20+i,13,sq);f=lambda p:f0(p)+.07*fbm(p,2.1,4)+.012*np.sin(p[...,1]*15+p[...,0]*3)
    o,_=mesh(f'rock{i}',f,(-1.7,-1.9,-1.7),(1.7,1.9,1.7),.06,lambda p,n:np.tile(V(.21,.185,.165),(len(p),1))*(1+.3*fbm(p,3,3))[:,None]*np.where(np.sin(p[:,1]*7+p[:,0])[:,None]>.6,1.35,1),0,620,aoR=.5);o.data.materials.append(stone)
for i,sq in enumerate(((1,1.6,.9),(1.4,1.2,1),(.7,2.1,.8))):
    f1=planes(50+i,9,sq);f=lambda p:np.maximum(f1(p),box(p,(0,0,0),(sq[0]*.85,sq[1]*.95,sq[2]*.85),.08))+.06*fbm(p,1.6,3)+.02*np.sin(p[...,1]*16+fbm(p,1.4,2)*2)
    o,_=mesh(f'serac{i}',f,(-1.7,-2.3,-1.5),(1.7,2.3,1.5),.075,lambda p,n:(V(.30,.52,.66)*(1-np.clip(n[:,1:2]*1.3,0,1))+V(.86,.90,.94)*np.clip(n[:,1:2]*1.3,0,1))*np.where(np.sin(p[:,1:2]*9)>.5,1.08,.95),1,620,aoR=.6);o.data.materials.append(icem)
def tent(p):
    r=np.sqrt((p[...,0]/1.5)**2+(p[...,2]/1.25)**2+(p[...,1]/1.15)**2);d=(r-1)*1.1
    for a in(.6,-.6): d-=.035*np.exp(-((p[...,0]*np.cos(a)+p[...,2]*np.sin(a))/.045)**2)
    d-=.03*np.exp(-((p[...,1]-.02)/.05)**2);d=smin(d,np.maximum(cap(p,(0,.0,1.0),(0,.0,1.65),.75,.62)[0],-(p[...,2]-.4)),.1);d=np.maximum(d,-cap(p,(0,-.05,1.5),(0,-.05,2.6),.52,.52)[0])
    return np.maximum(d,-p[...,1]-.05)+.012*fbm(p,2.5,2)
def tc(p,n):
    c=np.tile(V(.86,.42,.015),(len(p),1));c[p[:,1]<.22]=V(.10,.10,.11);k=np.minimum(np.abs(p[:,0]*np.cos(.6)+p[:,2]*np.sin(.6)),np.abs(p[:,0]*np.cos(.6)-p[:,2]*np.sin(.6)))<.05;c[k&(p[:,1]>.2)]=V(.08,.08,.09);return c
o,_=mesh('tent',tent,(-1.8,-.12,-1.5),(1.8,1.4,2.5),.04,tc,1,9000,aoR=.4);o.data.materials.append(cl)
def ladder(p):
    d=np.minimum(box(p,(.2,0,0),(.018,.035,3.6),.01),box(p,(-.2,0,0),(.018,.035,3.6),.01))
    zz=(p[...,2]+3.5)%.3-.15; return np.minimum(d,np.maximum(np.hypot(p[...,1],zz)-.016,np.maximum(np.abs(p[...,0])-.2,np.abs(p[...,2])-3.55)))
o,_=mesh('ladder',ladder,(-.26,-.07,-3.65),(.26,.07,3.65),.0155,C(.62,.64,.66),0,3500,aoR=.05,flat=True);o.data.materials.append(me_)
o,_=mesh('bottle',lambda p:np.minimum(smin(cap(p,(0,.07,0),(0,.46,0),.075,.075)[0],cap(p,(0,.5,0),(0,.58,0),.024,.024)[0],.04),box(p,(0,.6,0),(.04,.02,.04),.01)),(-.12,-.03,-.12),(.12,.66,.12),.011,lambda p,n:np.where((p[:,1]>.52)[:,None],V(.45,.45,.47),np.where((np.abs(p[:,1]-.3)<.05)[:,None],V(.8,.8,.78),V(.85,.36,.015))),1,1500,aoR=.05);o.data.materials.append(me_)
def axe(p):
    d=cap(p,(0,-.42,0),(0,.20,0),.012,.013)[0];d=np.minimum(d,cap(p,(0,-.42,0),(0,-.53,0),.011,.002)[0]);d=np.minimum(d,cap(p,(0,.215,-.02),(0,.225,.10),.012,.011)[0]);d=np.minimum(d,cap(p,(0,.225,.10),(0,.165,.21),.011,.003)[0]);return np.minimum(d,box(p,(0,.212,-.085),(.035,.006,.045),.004))
o,_=mesh('axe',axe,(-.06,-.56,-.16),(.06,.26,.24),.0062,lambda p,n:np.where((p[:,1]<.19)[:,None]&(p[:,1]>-.42)[:,None],V(.05,.16,.42),V(.5,.51,.53)),0,1500,aoR=.03);o.data.materials.append(me_)
export('assets/props.glb')
