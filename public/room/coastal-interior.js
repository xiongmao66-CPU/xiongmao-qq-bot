// Measured in metres, matching HOME_LAYOUT. Every built-in stays within
// the previous wall/furniture footprint, so walk routes do not need remapping.
import * as T from './vendor/three.module.js';

export function coastalInterior(world, {box, cyl, addMesh, canvasTex, rndFactory}) {
  const p=world.root, M=world.mats;
  const cloth=M.linen.clone(); cloth.side=T.DoubleSide; cloth.color.set(0xeee3d1);
  const slate=M.stone.clone(); slate.color.set(0xd0c5b6);
  const emit=new T.MeshBasicMaterial({color:0xffe0ad});
  const oak=M.oak, shadow=M.darkWood;
  const random=rndFactory(8301);
  const lit = (w,h,d,x,y,z) => {
    const mesh=box(p,w,h,d,emit,x,y,z);mesh.castShadow=false;mesh.receiveShadow=false;
    return mesh;
  };
  // Continuous plinth returns, but never across the clear span of a door.
  const trim=M.base.clone();trim.color.set(0x998573);trim.metalness=0;
  for (const {mesh,axis} of world.walls) {
    const {width,height,depth}=mesh.geometry.parameters;
    if (Math.abs(mesh.position.y-height/2)>.001 || height<.15) continue;
    const {x,z}=mesh.position;
    for (const sign of [-1,1]) {
      const dx=axis==='z'?sign*(width/2+.006):0;
      const dz=axis==='x'?sign*(depth/2+.006):0;
      if (x+dx<0 || x+dx>13.2 || z+dz<0 || z+dz>8.2) continue;
      if (axis==='x') box(p,width,.072,.012,trim,x,.036,z+dz);
      else box(p,.012,.072,depth,trim,x+dx,.036,z);
    }
  }
  // An oak-lined media niche with a limewashed reveal and recessed warm strip.
  box(p,3.64,2.67,.026,shadow,6.30,1.335,.095);
  box(p,2.32,2.52,.032,slate,6.30,1.305,.13);
  for(const sign of [-1,1]) for(let i=0;i<11;i++){
    box(p,.038,2.62,.045,i%3===0?M.oakLight:oak,6.3+sign*(1.221+.055*i),1.31,.131);
  }
  for(const x of [5.12,7.48]) lit(.014,2.47,.009,x,1.31,.132);
  box(p,3.65,.065,.09,oak,6.30,2.655,.129);
  box(p,1.6,.035,.12,M.walnut,6.3,2.005,.192);
  lit(1.54,.008,.014,6.3,1.985,.234);
  // Turned stoneware: actual profiles, a recessed mouth, different silhouettes.
  function vase(x,y,z,s,mat) {
    const profile=[[.0,0],[.064,0],[.075,.02],[.089,.132],[.08,.177],[.044,.208],[.037,.248],[.028,.248],[.028,.223],[.0,.205]];
    const geo=new T.LatheGeometry(profile.map(([u,v])=>new T.Vector2(u*s,v*s)),18);
    addMesh(p,geo,mat,x,y,z);
  }
  vase(5.75,2.023,.187,.60,M.ceramic);vase(5.90,2.023,.187,.46,M.terracotta);
  for(let i=0;i<3;i++) box(p,.21-i*.018,.032,.092,[M.teal,M.linen,M.walnut][i],6.85,2.039+i*.032,.187);
  // Aluminium dial with pivoting hands. The static batcher must leave the pivots live.
  const clockX=4.17;
  for(const [r,z,material] of [[.229,.105,M.walnut],[.213,.126,M.white]]) {
    cyl(p,r,r,.036,material,clockX,1.82,z,40).rotation.x=Math.PI/2;
  }
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6;
    box(p,.009,i%3?.018:.032,.006,M.dark,clockX+Math.sin(a)*.185,1.82+Math.cos(a)*.185,.147).rotation.z=-a;
  }
  for(const [len,width,z] of [[.103,.014,.154],[.15,.008,.161]]){
    const hand=box(p,width,len,.006,M.dark,clockX,1.82,z);
    hand.geometry.translate(0,len/2-.016,0);hand.userData.noMerge=true;
    world.clockHands.push(hand);
  }
  cyl(p,.014,.014,.02,M.brass,clockX,1.82,.167,12).rotation.x=Math.PI/2;
  // Window-length fabric with depth rather than two flat, token curtains.
  const drape=(z0,dir)=>{
    const geo=new T.PlaneGeometry(1,1,world.quality==='low'?24:48,8);
    const pos=geo.attributes.position;
    for(let i=0;i<pos.count;i++){
      const u=pos.getX(i)+.5,v=.5-pos.getY(i);
      const phase=u*12*Math.PI+v*.26;
      const x=13.018-.044*Math.cos(phase)-.011*Math.sin(phase*2)-.014*v*v;
      const y=2.49-v*(2.43+.009*Math.sin(phase));
      pos.setXYZ(i,x,y,z0+dir*(u*(.49+.08*v)+.016*v*Math.sin(phase)));
    }
    geo.computeVertexNormals(); addMesh(p,geo,cloth);
  };
  drape(.83,1);drape(3.17,-1);
  cyl(p,.014,.014,2.50,M.brass,13.015,2.51,2.0).rotation.x=Math.PI/2;
  for(const z of [.8,3.2]) box(p,.10,.025,.025,M.brass,13.065,2.51,z);
  // Quilt runner follows the mattress edge, with a folded hem on each side.
  const runner=M.fabricOchre.clone();runner.side=T.DoubleSide;runner.color.setHex(0x577e7a);
  const geo=new T.PlaneGeometry(2.66,.48,56,8),v=geo.attributes.position;
  for(let i=0;i<v.count;i++) {
    const u=v.getX(i), w=v.getY(i), extra=Math.max(0,Math.abs(u)-1.045);
    const lift=.009*Math.cos(20*u+2*w)+.005*Math.sin(11*u-4*w);
    const bend=Math.min(extra/.065,Math.PI/2);
    v.setXYZ(i,Math.sign(u)*(Math.min(Math.abs(u),1.045)+.065*Math.sin(bend)),
      .677+lift-.065*(1-Math.cos(bend))-Math.max(0,extra-.065*Math.PI/2), -w+.011*Math.cos(9*u));
  }
  geo.computeVertexNormals();addMesh(p,geo,runner,11.5,0,2.02);
  // Full height side panels behind bed; leave the north window unobstructed.
  for(const x of [9.99,12.66]){
    box(p,.38,1.28,.042,oak,x,.64,.105);
    for (let i=0;i<7;i++) box(p,.028,1.24,.018,M.walnut,x-.148+i*.049,.64,.135);
  }
  lit(2.20,.012,.025,11.50,1.13,.159);
  // Kitchen: hand-glazed kit-kat splashback; no geometry crossing the sink window.
  const tile=canvasTex(384,192,(ctx,w,h)=>{
    ctx.fillStyle='#e2ded3';ctx.fillRect(0,0,w,h);
    for(let i=0;i<16;i++) for(let j=0;j<2;j++){
      const x=i*24,y=j*96,lum=67+random()*6;
      const g=ctx.createLinearGradient(x,y,x+22,y+6);
      for(const [s,d] of [[0,-6],[.1,2],[.74,0],[1,-3]])g.addColorStop(s,'hsl(153,12%,'+(lum+d)+'%)');
      ctx.fillStyle=g;ctx.fillRect(x+1,y+1,22,94);
    }
  });
  const glaze=new T.MeshStandardMaterial({map:tile,roughness:.27,metalness:0});
  for (const x of [.695,3.40]) box(p,1.002,.57,.018,glaze,x,1.283,.096);
  lit(.93,.012,.024,.60,1.55,.52);lit(.30,.012,.024,3.72,1.55,.52);
  // Layered soft contact shadows are retained even on WebView2 without shadow maps.
  const soft=canvasTex(128,128,(ctx,w,h)=>{
    const g=ctx.createRadialGradient(64,64,0,64,64,64);
    g.addColorStop(0,'rgba(34,23,16,.64)');g.addColorStop(.63,'rgba(36,24,17,.34)');g.addColorStop(1,'rgba(35,23,18,0)');
    ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  });
  const shade=new T.MeshBasicMaterial({map:soft,transparent:true,opacity:.72,depthWrite:false,toneMapped:false});
  const pads=[[6.3,3.6,2.94,1.49],[6.3,2.38,1.6,.88],[6.3,.38,2.9,.79],[11.5,1.3,3.17,2.87],[2.1,3.35,2.45,2.13],[7.4,6.25,.79,.67],[2.1,.57,4.5,1.2],[4.75,4.62,.79,.76],[7.82,3.55,.6,.58],[10.4,6.15,1.02,.86],[12.6,7.78,1.34,.83]];
  const padsMesh=new T.InstancedMesh(new T.PlaneGeometry(1,1),shade,pads.length);
  const transform=new T.Object3D();
  pads.forEach(([x,z,w,d],i)=>{transform.position.set(x,.017,z);transform.rotation.x=-Math.PI/2;transform.scale.set(w,d,1);transform.updateMatrix();padsMesh.setMatrixAt(i,transform.matrix)});
  padsMesh.name='家具接地阴影';padsMesh.instanceMatrix.needsUpdate=true;p.add(padsMesh);
  world.lampMaterials.push(emit);
}
