// SI units; y points downward. Position-based constraints approximate woven fabric.
const nx = 17, ny = 7, width = 1.5, height = 0.9, dt = 1 / 90;
const pitchX = width / (nx - 1), pitchY = height / (ny - 1);
const bits = [[1, 8], [2, 16], [4, 32], [64, 128]];
const colors = [[54,101,206],[244,244,248],[222,45,70],[222,45,70],[244,244,248],[54,101,206]];
const edges = [];
for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    for (const [dx,dy,bend] of [[1,0,false],[0,1,false],[1,1,false],[-1,1,false],[2,0,true],[0,2,true]]) {
        if (x+dx<0 || x+dx>=nx || y+dy>=ny) continue;
        edges.push({a:y*nx+x, b:(y+dy)*nx+x+dx, rest:Math.hypot(dx*pitchX,dy*pitchY), bend});
    }
}
export function createCloth() {
    let pos, old, next, elapsed = 0;
    function reset() {
        pos = Array.from({length:nx*ny}, (_,i)=>[(i%nx)*pitchX,Math.floor(i/nx)*pitchY,0]);
        old = pos.map(p=>p.slice()); next = pos.map(p=>p.slice()); elapsed=0;
    }
    reset();
    function step(settings) {
        const speed = 5 * settings.wind;
        for (let i=0;i<pos.length;i++) {
            const x=i%nx, y=Math.floor(i/nx);
            if (!x) continue;
            const p=pos[i], left=pos[i-1], right=pos[i+(x<nx-1?1:0)];
            const top=pos[i-(y?nx:0)], bottom=pos[i+(y<ny-1?nx:0)];
            const ax=right[0]-left[0], ay=right[1]-left[1], az=right[2]-left[2];
            const bx=bottom[0]-top[0], by=bottom[1]-top[1], bz=bottom[2]-top[2];
            const normal=[ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx];
            const length=Math.hypot(...normal)||1;
            const phase=4*p[0]-elapsed*(3+settings.wind);
            const air=[speed*(1+settings.gusts*.5*Math.sin(elapsed*1.6)),0,
                speed*(.22*Math.sin(phase)+settings.gusts*Math.sin(1.71*phase+.6*y/ny))];
            const rel=air.map((u,k)=>u-(p[k]-old[i][k])/dt);
            const vn=rel.reduce((sum,v,k)=>sum+v*normal[k]/length,0);
            // Dynamic pressure / surface density; a smaller drag acts along the sheet.
            const pressure=.5*1.225*1.1/.18*vn*Math.abs(vn);
            const skin=.035*Math.hypot(...rel);
            for(let k=0;k<3;k++) {
                const acceleration=pressure*normal[k]/length+skin*rel[k]+(k===1?9.81:0);
                next[i][k]=p[k]+.992*(p[k]-old[i][k])+dt*dt*acceleration;
            }
        }
        [old,pos,next]=[pos,next,old];
        for(let iter=0;iter<5;iter++) for(const {a,b,rest,bend} of edges) {
            const wa=a%nx?1:0, wb=b%nx?1:0;
            if(!wa&&!wb) continue;
            const pa=pos[a],pb=pos[b],dx=pb[0]-pa[0],dy=pb[1]-pa[1],dz=pb[2]-pa[2];
            const len=Math.hypot(dx,dy,dz)||rest;
            const strength=bend?.012+.50*settings.stiffness**2:.96;
            const f=strength*(len-rest)/(len*(wa+wb));
            pa[0]+=wa*f*dx;pa[1]+=wa*f*dy;pa[2]+=wa*f*dz;
            pb[0]-=wb*f*dx;pb[1]-=wb*f*dy;pb[2]-=wb*f*dz;
        }
        elapsed+=dt;
    }
    return {reset, step, get positions(){return pos;}};
}

// Orthographic projection with a depth buffer. Band color follows the original
// material coordinate even when triangles tilt, sag, or overlap on screen.
export function clothRows(points) {
    const W=42,H=40, pixels=new Array(W*H),depth=new Float64Array(W*H).fill(-Infinity);
    const projected=points.map(([x,y,z],i)=>[1+24*(x+.18*z),2+24*(y-.22*z),z,Math.floor(i/nx)/(ny-1)]);
    function triangle(a,b,c) {
        const [p,q,r]=[projected[a],projected[b],projected[c]];
        const area=(q[0]-p[0])*(r[1]-p[1])-(r[0]-p[0])*(q[1]-p[1]);
        if(Math.abs(area)<1e-6)return;
        const A=points[a],B=points[b],C=points[c];
        const u=B.map((v,i)=>v-A[i]),v=C.map((n,i)=>n-A[i]);
        const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
        const light=.50+.50*Math.abs((-.44*n[0]-.25*n[1]+.86*n[2])/(Math.hypot(...n)||1));
        for(let y=Math.max(0,Math.floor(Math.min(p[1],q[1],r[1])));y<Math.min(H,Math.ceil(Math.max(p[1],q[1],r[1])));y++){
            for(let x=Math.max(0,Math.floor(Math.min(p[0],q[0],r[0])));x<Math.min(W,Math.ceil(Math.max(p[0],q[0],r[0])));x++){
                const dx=x+.5-p[0],dy=y+.5-p[1];
                const j=(dx*(r[1]-p[1])-dy*(r[0]-p[0]))/area;
                const k=((q[0]-p[0])*dy-(q[1]-p[1])*dx)/area, i=1-j-k;
                if(Math.min(i,j,k)<0)continue;
                const z=i*p[2]+j*q[2]+k*r[2], index=y*W+x;
                if(z<depth[index])continue;
                depth[index]=z;
                const band=Math.min(5,Math.floor(6*(i*p[3]+j*q[3]+k*r[3])));
                pixels[index]=colors[band].map(channel=>channel*light);
            }
        }
    }
    for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){
        const i=y*nx+x; triangle(i,i+1,i+nx);triangle(i+1,i+nx+1,i+nx);
    }
    return Array.from({length:H/4},(_,y)=>{
        let row='';
        for(let x=0;x<W/2;x++){
            const rgb=[0,0,0];let count=0,mask=0;
            for(let r=0;r<4;r++)for(let c=0;c<2;c++){
                const p=pixels[(4*y+r)*W+2*x+c];if(!p)continue;
                mask|=bits[r][c];count++;p.forEach((v,i)=>rgb[i]+=v);
            }
            row+=count?'\x1b[38;2;'+rgb.map(v=>Math.round(v/count)).join(';')+'m'+String.fromCharCode(0x2800+mask)+'\x1b[0m':' ';
        }
        return row;
    });
}
export const clothStep=dt;
