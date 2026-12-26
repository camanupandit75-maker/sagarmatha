import numpy as np,gzip,json
from PIL import Image
from scipy.ndimage import map_coordinates,gaussian_filter,gaussian_filter1d
from scipy.spatial import cKDTree
rng=np.random.default_rng(7)
def T(n): return np.frombuffer(gzip.open(f'source/dem/{n}.hgt.gz').read(),'>i2').reshape(3601,3601).astype(np.float32)
top=np.hstack([T('N28E086'),T('N28E087')[:,1:]]); bot=np.hstack([T('N27E086'),T('N27E087')[:,1:]])
D=np.vstack([top,bot[1:]])   # row0 = lat29, col0 = lon86
# paint out the void artefact at the lip of the Cwm
def rc(la,lo): return (29-la)*3600,(lo-86)*3600
yy,xx=np.mgrid[0:D.shape[0],0:D.shape[1]] if False else (None,None)
r,c=map(int,rc(27.9795,86.8772)); R=60
sub=D[r-R:r+R,c-R:c+R].copy(); Y,X=np.mgrid[-R:R,-R:R]; m=np.exp(-((np.hypot(X,Y)/33.)**6))
from scipy.interpolate import griddata
ring=(np.hypot(X,Y)>30)&(np.hypot(X,Y)<44)
from scipy.interpolate import RBFInterpolator
ring=(np.hypot(X,Y)>34)&(np.hypot(X,Y)<58)&((X+Y)%3==0)
fill=RBFInterpolator(np.c_[Y[ring],X[ring]].astype(float),sub[ring],smoothing=2000,neighbors=400 if ring.sum()>400 else None)(np.c_[Y.ravel(),X.ravel()].astype(float)).reshape(Y.shape)
D[r-R:r+R,c-R:c+R]=sub*(1-m)+fill*m
D=D+np.clip((D-6000)/2748,0,1)*101.
LA0,LO0=27.985,86.898; KM=111320.; S=8.
cl=np.cos(np.radians(LA0))
def w(la,lo): return ((lo-LO0)*KM*cl/S,-(la-LA0)*KM/S)   # x east, z south (units)
def dem(x,z,o=3):
    la=LA0-z*S/KM; lo=LO0+x*S/(KM*cl)
    return map_coordinates(D,[(29-la)*3600,(lo-86)*3600],order=o,mode='nearest')
A=lambda x,z:float(dem(np.array([x]),np.array([z]),1)[0])
N=1024; W=1250.
ax=(np.arange(N)+.5)/N*W-W/2; Xn,Zn=np.meshgrid(ax,ax); H=dem(Xn,Zn)
# ---- ridge trace South Col -> summit
i=np.unravel_index((H*(np.hypot(Xn-w(27.9881,86.925)[0],Zn-w(27.9881,86.925)[1])<60)).argmax(),H.shape); summit=(Xn[i],Zn[i]); print('summit',summit,H[i])
col=w(27.9735,86.9295); 
P=[]; K=14
a=np.array(col);b=np.array(summit);d=b-a;L=np.hypot(*d);d/=L;n=np.array([-d[1],d[0]])
off=np.linspace(-70,70,141); prev=0
cost=[]
ts=np.linspace(0,L,60); V=np.array([[A(*(a+d*t+n*o)) for o in off] for t in ts])
# DP: highest smooth line
s=V[0]-1e4*(np.abs(off)>1); back=[]
for k in range(1,60):
    best=np.full(141,-1e18);bi=np.zeros(141,int)
    for sh in range(-4,5):
        q=np.roll(s,sh)-abs(sh)*3; 
        if sh>0:q[:sh]=-1e18
        if sh<0:q[sh:]=-1e18
        u=q>best;best[u]=q[u];bi[u]=(np.arange(141)-sh)[u]
    s=best+V[k];back.append(bi)
j=70;js=[j]
for bi in back[::-1]: j=bi[j];js.append(j)
ridge=[a+d*t+n*off[j] for t,j in zip(ts,js[::-1])]
way=[w(28.0045,86.8590),w(28.0005,86.8640),w(27.9955,86.8690),w(27.9905,86.8735),w(27.9865,86.8800),w(27.9838,86.8890),w(27.9800,86.9000),w(27.9760,86.9085),w(27.9722,86.9150),w(27.9702,86.9205),w(27.9712,86.9258),col]
print([round(A(*p)) for p in way]); print('ridge',[round(A(*p)) for p in ridge[::4]])
from scipy.interpolate import splprep,splev
pts=np.array(way+[tuple(p) for p in ridge[6::6]]+[summit]); 
_,ix=np.unique(np.round(pts,2),axis=0,return_index=True); pts=pts[np.sort(ix)]
tck,_=splprep(pts.T,s=len(pts)*3,k=3); c=np.array(splev(np.linspace(0,1,6000),tck)).T
sl=np.r_[0,np.cumsum(np.hypot(*np.diff(c,axis=0).T))]; Lr=sl[-1]; ds=1.0; q=np.arange(0,Lr,ds)
c=np.c_[np.interp(q,sl,c[:,0]),np.interp(q,sl,c[:,1])]
h=dem(c[:,0],c[:,1],1); h=gaussian_filter1d(h,7,mode='nearest'); h[-1]=max(h[-1],h.max())
print('route len',Lr,'alts',h[::60].round())
# landmark altitude fit
def near(p): return int(np.hypot(c[:,0]-p[0],c[:,1]-p[1]).argmin())
n_=len(c); 
def firstalt(a0,lo=0): 
    k=np.nonzero(h[lo:]>=a0)[0]; return lo+int(k[0]) if len(k) else n_-1
kc=near(col)
marks={'Base Camp':(12,5364),'Camp 1':(near(w(27.9865,86.8800)),6065),'Camp 2':(near(w(27.9790,86.9025)),6400),'Camp 3':(near(w(27.9702,86.9205)),7200),'Camp 4':(kc,7920),'Balcony':(kc+int((n_-kc)*.5),8400),'South Summit':(kc+int((n_-kc)*.86),8749),'Summit':(n_-6,8849)}
print({k:(v[0],round(float(h[v[0]])),v[1]) for k,v in marks.items()})
ks=[v[0] for v in marks.values()]; dv=[v[1]-h[v[0]] for v in marks.values()]
from scipy.interpolate import PchipInterpolator
corr=PchipInterpolator([0]+ks+[n_],[dv[0]]+dv+[dv[-1]])(np.arange(n_)); hr=h+corr
hr=gaussian_filter1d(hr,3,mode='nearest'); hr[-10:]=np.maximum(hr[-10:],8848)
g=np.diff(hr)/S; print('max slope deg',np.degrees(np.arctan(g.max())),'min',np.degrees(np.arctan(g.min())))
# ---- near heights
def vnoise(X,Z,f,seed):
    r=np.random.default_rng(seed).random((256,256)); return map_coordinates(r,[(Z*f)%256,(X*f)%256],order=3,mode='grid-wrap')*2-1
def fbm(X,Z,f,o,seed,ridg=False):
    s=0;a=1;t=0
    for k in range(o):
        v=vnoise(X+k*31.7,Z-k*17.3,f,seed+k); v=1-2*np.abs(v) if ridg else v
        s=s+v*a;t+=a;a*=.5;f*=2.03
    return s/t
Hu=H/S
gz,gx=np.gradient(gaussian_filter(Hu,4),W/N); sm=np.hypot(gx,gz)+1e-6; ux,uz=gx/sm,gz/sm
steep=np.clip((sm-.45)/.6,0,1)
tree=cKDTree(c); dist,ri=tree.query(np.c_[Xn.ravel(),Zn.ravel()]); dist=dist.reshape(N,N); ri=ri.reshape(N,N)
corrn=corr[ri]/S*np.exp(-(dist/45)**2); Hu=Hu+corrn
side=Xn*-uz+Zn*ux
relief=fbm(Xn,Zn,1/26,5,1,True)*2.6*steep + fbm(Xn,Zn,1/9,3,9,True)*.9*steep + fbm(Xn,Zn,1/60,3,20)*.8
away=np.clip((dist-5)/22,0,1)
Hu=Hu+relief*away
kI0,kI1=30,marks['Camp 1'][0]-14
ice=np.exp(-((ri-(kI0+kI1)/2)/((kI1-kI0)/2))**8)*np.clip(1-(dist-55)/45,0,1)*(1-np.clip((sm-.9)/.5,0,1))
# blocky seracs from voronoi cells
pc=np.c_[rng.uniform(-W/2,W/2,16000),rng.uniform(-W/2,W/2,16000)]; t2=cKDTree(pc)
wx=Xn+fbm(Xn,Zn,1/12,2,40)*2.5; wz=Zn+fbm(Xn,Zn,1/12,2,44)*2.5
dd,ii=t2.query(np.c_[wx.ravel(),wz.ravel()],k=2); off2=rng.random(16000)
cell=(off2[ii[:,0]]**1.6*7-1.2).reshape(N,N); edge=np.clip((dd[:,1]-dd[:,0])/2.4,0,1).reshape(N,N)
Hu+=ice*(cell*edge-(1-edge)*2.4)*np.clip((dist-6)/9,0,1)
# carve route
hw=np.interp(np.arange(n_),[0,kI0,kI1,kI1+30,marks['Camp 2'][0]+30,marks['Camp 3'][0]-10,kc-40,kc,kc+30,n_-20,n_],[14,6,6,11,11,5.5,5,14,3.2,2.6,2.6])
for k in ('Camp 3',): hw=np.maximum(hw,7*np.exp(-((np.arange(n_)-marks[k][0])/9.)**2))
hw=np.maximum(hw,6*np.exp(-((np.arange(n_)-marks['Balcony'][0])/7.)**2)); hw=np.maximum(hw,4.5*np.exp(-((np.arange(n_)-n_)/7.)**2))
hw=gaussian_filter1d(hw,4)
hwn=hw[ri]; rh=hr[ri]/S
b=np.clip((dist-hwn)/(hwn*1.1+3),0,1); b=b*b*(3-2*b)
soft=fbm(Xn,Zn,1/7,3,60)*.22
Hu=Hu*b+(rh+soft)*(1-b)
# ridge drop-offs
rid=(ri>kc+22)&(ri<n_-2); dro=np.clip((dist-hwn-2)/16,0,1)*rid; dro=dro*np.exp(-(dist/48)**4)*np.clip((ri-kc-22)/25,0,1)*np.clip((n_-2-ri)/8,0,1); Hu-=dro**1.3*9
# crevasses
crev=[]
for k,ang in [(kI0+int((kI1-kI0)*.27),.18),(kI0+int((kI1-kI0)*.55),-.22),(kI0+int((kI1-kI0)*.86),.1),(kI1+60,-.12)]:
    p=c[k]; t=c[k+2]-c[k-2]; t/=np.hypot(*t); th=np.arctan2(t[1],t[0])+ang; tx,tz=np.cos(th),np.sin(th)
    u=(Xn-p[0])*tx+(Zn-p[1])*tz; v=-(Xn-p[0])*tz+(Zn-p[1])*tx
    wob=fbm(v[...,None][...,0],Zn*0+k,1/6,2,80+k)*.8
    lens=np.clip(1-(np.abs(v)/34)**2,0,1); half=2.5*lens**.6
    # level both lips
    lip=np.exp(-(u/7)**4)*np.exp(-(v/12)**4); yk=hr[k]/S; Hu=Hu*(1-lip)+(yk+soft*.4)*lip
    dep=1/(1+np.exp((np.abs(u+wob)-half)/.18)); dep*=lens>0
    Hu-=dep*15; crev.append(dict(k=int(k),x=float(p[0]),z=float(p[1]),tx=float(tx),tz=float(tz),half=2.5,y=float(yk)))
    ice=np.maximum(ice,dep)
Y0=5000./S; Hn=Hu-Y0
# rebuild route y from the final field (skip crevasses)
ry=map_coordinates(Hn,[(c[:,1]+W/2)/W*N-.5,(c[:,0]+W/2)/W*N-.5],order=1)
for q_ in crev:
    lo,hi=q_['k']-6,q_['k']+6; ry[lo:hi]=np.interp(np.arange(lo,hi),[lo,hi],[ry[lo],ry[hi]]); q_['y']-=Y0
print('H range',Hn.min(),Hn.max(),'summit y*8',ry[-1]*S+5000)
FW=9000.;FN=512; af=(np.arange(FN)+.5)/FN*FW-FW/2; Xf,Zf=np.meshgrid(af,af)
Df=gaussian_filter(D,1.6); D_=D;D=Df; F=dem(Xf,Zf,1)/S-Y0; D=D_
lo,hi=-600.,560.
def save(a,fn,B=None):
    q=np.clip((a-lo)/(hi-lo),0,1)*65535; q=q.round().astype(np.uint16)
    im=np.dstack([(q>>8).astype('u1'),(q&255).astype('u1'),(np.clip(B,0,1)*255).astype('u1') if B is not None else np.zeros(a.shape,'u1')]); Image.fromarray(im).save(fn)
save(Hn,'assets/near.png',ice); save(F,'assets/far.png')
json.dump(dict(S=S,Y0=5000,lo=lo,hi=hi,W=W,N=N,FW=FW,FN=FN,ds=ds,route=[[round(float(v),2) for v in r] for r in np.c_[c,ry,hw]],marks={k:v[0] for k,v in marks.items()},crev=crev,ice=[kI0,kI1]),open('assets/route.json','w'))
np.save('source/out/Hn.npy',Hn)
gz,gx=np.gradient(Hn,W/N); s=(1+gx*.6+gz*.6)/np.sqrt(1+gx**2+gz**2)/1.5
im=np.dstack([np.clip(s,0,1)*255]*3).astype('u1'); 
for x,z in c: 
    a_,b_=int((z+W/2)/W*N),int((x+W/2)/W*N); im[a_-1:a_+1,b_-1:b_+1]=[255,30,30]
Image.fromarray(im).save('source/out/near_hs.png')
