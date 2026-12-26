import numpy as np
from PIL import Image
n=512
def spec(seed,b,lo=0,ax=1.,az=1.):
    r=np.random.default_rng(seed).normal(size=(n,n)); f=np.fft.fftfreq(n)*n; fx,fy=np.meshgrid(f*ax,f*az); k=np.hypot(fx,fy);k[0,0]=1
    a=np.where(k>lo,k**-b,0);a[0,0]=0; x=np.fft.ifft2(np.fft.fft2(r)*a).real; return x/x.std()
def nrm(h,s): 
    gx=(np.roll(h,-1,1)-np.roll(h,1,1))*s;gy=(np.roll(h,-1,0)-np.roll(h,1,0))*s; l=np.sqrt(1+gx**2+gy**2); return -gx/l,-gy/l
def save(h,s,b,fn):
    x,y=nrm(h,s); Image.fromarray((np.dstack([x*.5+.5,y*.5+.5,np.clip(b,0,1)])*255).astype('u1')).save(fn,quality=90,subsampling=0)
rid=lambda x:1-np.abs(x)
h=rid(spec(1,1.7,2))*.55+rid(spec(2,1.5,6,.45,1.8))*.5+spec(3,1.35,4)*.22
crack=np.exp(-(np.abs(spec(4,1.8,3))/.05)); h=h-crack*.7
b=.5+.16*spec(5,1.2,3)+.12*(h-h.mean())-.28*crack
save(h,1.5,b,'assets/rock.jpg')
s=spec(6,1.9,3,.5,1.5)*.6+spec(7,1.4,20)*.12+rid(spec(8,2.,4,.4,1.6))*.4
save(s,1.6,.5+.2*spec(9,1.3,4,.35,1.5),'assets/snow.jpg')
