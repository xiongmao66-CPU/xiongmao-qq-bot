// Sample in memory. No frame export, storage, remote captioning or content guesses.
export function frameTone(rgba) {
  if (!rgba?.length || rgba.length % 4) return null;
  let n=0, sum=0, squared=0, temperature=0;
  for (let i=0;i<rgba.length;i+=4) {
    if (rgba[i+3] < 128) continue;
    const r=rgba[i], g=rgba[i+1], b=rgba[i+2];
    const y=.2126*r+.7152*g+.0722*b;
    if (y<6) continue;
    n++; sum+=y; squared+=y*y; temperature+=r-b;
  }
  if (n < rgba.length/40) return null;
  const y=sum/n, contrast=Math.sqrt(Math.max(0,squared/n-y*y));
  if (y<53) return {key:'dark',text:'光线好暗，这段得凑近点看'};
  if (y>207) return {key:'bright',text:'这画面好亮，眼睛得适应一下'};
  if (temperature/n>25) return {key:'warm',text:'这层暖色挺舒服，像傍晚从窗外照进来的光'};
  if (temperature/n < -22) return {key:'cool',text:'这抹冷色我喜欢，有点像海水'};
  if (contrast>62) return {key:'contrast',text:'亮的地方和暗的地方分得好开'};
  return {key:'soft',text:'这一帧的颜色挺柔和的'};
}
