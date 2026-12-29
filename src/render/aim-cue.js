// In tactical fights the reticle and the marked target can share a single
// row. Keep the short bonus visible on the back wall, clear of target pips.
export function wallAimCue(state) {
  return Boolean(state?.manualAim?.active && (state.systems?.frontier
    || state.endless || state.wave?.bossSpawned || state.preview));
}

export function drawWallAimCue(ctx,state,locked,lang) {
  if (!wallAimCue(state) || typeof ctx?.fillText!=='function') return;
  const red=locked?'#ff6256':'#6fe4ff';
  const zh=lang==='zh';
  const w=zh?75:85;
  const x=8,y=539;
  ctx.save();
  ctx.globalAlpha=.95;
  ctx.fillStyle='#071524';ctx.fillRect(x,y,w,15);
  ctx.fillStyle=red;
  ctx.fillRect(x,y,2,15);ctx.fillRect(x+w-2,y,2,15);
  for(const side of [-1,1]) {
    ctx.fillRect(x+10+side*4,y+6,2,3);
    ctx.fillRect(x+9,y+7+side*4,4,1);
  }
  ctx.fillStyle='#ffe199';ctx.fillRect(x+10,y+7,2,1);
  ctx.font='850 10px system-ui,sans-serif';
  ctx.textAlign='left';ctx.textBaseline='middle';
  ctx.fillText(zh?'+15% 暴击':'CRIT +15%',x+19,y+8,w-24);
  ctx.restore();
}
