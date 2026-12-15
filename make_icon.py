import struct, zlib, math
S=1024; F=4; W=256
img=[[(0,0,0,0) for _ in range(S)] for _ in range(S)]
r=56
for y in range(S):
    for x in range(S):
        cx=min(max(x,r),S-1-r); cy=min(max(y,r),S-1-r)
        d=math.hypot(x-cx,y-cy)
        a=max(0.0,min(1.0,(r+1-d)))
        if a<=0: continue
        t=y/S
        col=(int(150-45*t), int(115-40*t), int(255-10*t))
        img[y][x]=(col[0],col[1],col[2],int(255*a))
def blend(x,y,c,a=1.0):
    if 0<=x<S and 0<=y<S:
        r0,g0,b0,a0=img[y][x]
        na=min(1.0,a)
        img[y][x]=(int(c[0]*na+r0*(1-na)),int(c[1]*na+g0*(1-na)),int(c[2]*na+b0*(1-na)),max(a0,int(255*na)))
def rect(x0,y0,x1,y1,c,a=1.0):
    for y in range(int(y0),int(y1)):
        for x in range(int(x0),int(x1)):
            blend(x,y,c,a)
WHT=(245,243,255)
def T(v): return int(v*S/W)
rect(T(17),T(19),T(47),T(22),WHT)
rect(T(30.5),T(14),T(33.5),T(49),WHT)
rect(T(14),T(45),T(50),T(48),WHT)
for sx in (17,47):
    for dx in range(-7,8):
        h=int(6*(1-(abs(dx)/8)**2))
        for dy in range(0,max(1,h)):
            blend(T(sx+dx),T(30+dy),WHT)
    rect(T(sx-0.8),T(22),T(sx+0.8),T(30),WHT)
out=bytearray()
for y in range(W):
    out.append(0)
    for x in range(W):
        rs=gs=bs=as_=0
        for yy in range(F):
            for xx in range(F):
                rr,gg,bb,aa=img[y*F+yy][x*F+xx]
                rs+=rr*aa; gs+=gg*aa; bs+=bb*aa; as_+=aa
        if as_:
            out += bytes((rs//as_, gs//as_, bs//as_, as_//(F*F)))
        else:
            out += bytes((0,0,0,0))
def chunk(t,d):
    c=struct.pack('>I',len(d))+t+d
    return c+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',W,W,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(bytes(out),9))+chunk(b'IEND',b'')
open('assets/icon.png','wb').write(png)
print('icon', len(png))
