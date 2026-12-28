# python3 regpairs.py <thư mục scan-ctc> <ra.json>. Cần numpy, scipy.
# Ghép cứng thận và cột sống thắt lưng giữa phim ngửa và phim sấp (ICP trên bề mặt nhãn 3 mm)
import json,glob,os,sys,numpy as np
from scipy import ndimage as N
from scipy.spatial import cKDTree as K
D,out=sys.argv[1].rstrip('/')+'/',sys.argv[2]
def load(t):
    j=json.load(open(D+t+'.json')); 
    if 'organ' not in j: return None
    d=j['organ']['dims']; a=np.fromfile(D+t+'.lab',np.uint8).reshape(d[::-1]); return j,a,np.array(j['organ']['origin'])
def surf(m,o):
    e=m&~N.binary_erosion(m); z,y,x=np.nonzero(e); return np.c_[x,y,z]*3.0+o
def fit(A,B):
    a,b=A.mean(0),B.mean(0); U,_,V=np.linalg.svd((A-a).T@(B-b)); d=np.sign(np.linalg.det(V.T@U.T)); R=V.T@np.diag([1,1,d])@U.T; return R,b-R@a
def icp(A,B,R,t,it=60,trim=.85):
    T=K(B)
    for _ in range(it):
        P=A@R.T+t; d,i=T.query(P,workers=1); k=d<=np.quantile(d,trim); R2,t2=fit(A[k],B[i[k]]); 
        if abs(R2-R).max()<1e-5 and abs(t2-t).max()<1e-3: break
        R,t=R2,t2
    d,_=T.query(A@R.T+t); d2,_=K(A@R.T+t).query(B); return R,t,float(np.median(d)),float(np.quantile(np.r_[d,d2],.9))
done=json.load(open(out)) if os.path.exists(out) else {}
ids=sorted({os.path.basename(f).split('_')[0] for f in glob.glob(D+'*_prone.json')})
for i in ids:
    if i in done or not os.path.exists(D+i+'_supine.json') or not os.path.exists(D+i+'_prone.lab'): continue
    a,b=load(i+'_supine'),load(i+'_prone')
    if not a or not b or not a[0]['pos'].endswith('S') or not b[0]['pos'].endswith('P'): continue
    r={}
    for side,l in(('R',2),('L',3)):
        ka,kb=a[1]==l,b[1]==l
        if ka.sum()*.027<60 or kb.sum()*.027<60 or not .75<ka.sum()/kb.sum()<1.33: continue
        A,B=surf(ka,a[2]),surf(kb,b[2]); best=None
        for g in(-15,0,15):
            c,s=np.cos(np.radians(g)),np.sin(np.radians(g)); R0=np.array([[1,0,0],[0,c,-s],[0,s,c]]); q=icp(A,B,R0,B.mean(0)-R0@A.mean(0)); 
            if best is None or q[3]<best[3]: best=q
        zc=A[:,2].mean(); la,lb=surf(a[1]==20,a[2]),surf(b[1]==20,b[2])
        if len(la)<800 or len(lb)<800: continue
        # đốt sống ngang mức thận (±45 mm); khởi đầu bằng ghép toàn bộ L1–L5 để không trượt một đốt
        R1,t1,_,_=icp(la,lb,np.eye(3),lb.mean(0)-la.mean(0),40); near=la[abs(la[:,2]-zc)<45]; Rs,ts,ms,qs=icp(near,lb,R1,t1,40,.8)
        r[side]=dict(Rk=best[0].tolist(),tk=best[1].tolist(),ek=best[2:],Rs=Rs.tolist(),ts=ts.tolist(),es=[ms,qs],slip=float(np.linalg.norm((near@Rs.T+ts).mean(0)-(near@R1.T+t1).mean(0))))
    done[i]=r; json.dump(done,open(out,'w'))
print(len(done),'cặp'); 
for i,r in list(done.items())[:6]: print(i,{s:([round(x,1) for x in v['ek']],[round(x,1) for x in v['es']],round(v['slip'],1)) for s,v in r.items()})
