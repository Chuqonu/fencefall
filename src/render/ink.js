// Shared ink edges and three-stop enamel shading for Canvas actors.
const TURN=Math.PI*2;
const INK='#09152a';

export function line(ctx,x,y,tx,ty,width,tint) {
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(tx,ty);
  ctx.lineWidth=width;ctx.strokeStyle=tint;ctx.stroke();
}

export function rim(ctx,x,y,r,from,length,width,tint) {
  if (!(length>.001)) return;
  ctx.beginPath();ctx.arc(x,y,r,from,from+length);
  ctx.lineWidth=width;ctx.strokeStyle=tint;ctx.stroke();
}

export function orb(ctx,x,y,r,tint,edge=null,width=.81) {
  ctx.beginPath();ctx.arc(x,y,r,0,TURN);
  ctx.fillStyle=tint;ctx.fill();
  if (edge) {ctx.strokeStyle=edge;ctx.lineWidth=width;ctx.stroke();}
}

export function panel(ctx,xy,colors,edge=INK,width=.84) {
  let top=xy[1],bottom=top;
  ctx.beginPath();
  ctx.moveTo(xy[0],xy[1]);
  for(let i=2;i<xy.length;i+=2) {
    ctx.lineTo(xy[i],xy[i+1]);
    top=Math.min(top,xy[i+1]);
    bottom=Math.max(bottom,xy[i+1]);
  }
  ctx.closePath();
  if (typeof colors==='string') ctx.fillStyle=colors;
  else {
    const g=ctx.createLinearGradient(0,top,0,Math.max(top+.1,bottom));
    g.addColorStop(0,colors[0]);g.addColorStop(.43,colors[1]);g.addColorStop(1,colors[2]);
    ctx.fillStyle=g;
  }
  ctx.fill();
  if (edge) {ctx.strokeStyle=edge;ctx.lineWidth=width;ctx.stroke();}
}
