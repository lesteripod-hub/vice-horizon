(() => {
  "use strict";
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
  const mini = document.getElementById("minimap");
  const mctx = mini.getContext("2d");
  const stick = document.getElementById("moveStick");
  const stickThumb = document.getElementById("stickThumb");
  const touchState = {x:0,y:0,stickId:null,lookId:null,lastLookX:0};
  let W = 0, H = 0, renderScale = 1, started = false, time = 0, cash = 2500;
  const keys = {}, mouse = {x:0,y:0,down:false};
  const world = {size:3600,edge:1680};
  const player = {x:0,z:0,y:0,angle:Math.PI,health:100,armor:100,speed:0,inVehicle:null};
  const camera = {height:62,dist:150,shake:0};
  const touchDevice = matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
  const isTouchInterface = () => touchDevice || matchMedia("(max-width: 760px)").matches;
  const colors = ["#f2484b","#24a8dc","#f5b83f","#ececec","#3fca78","#9c62d5","#e36c3f"];

  const buildings = [];
  const palms = [];
  const cars = [];
  const pedestrians = [];
  const shots = [];
  const particles = [];
  const cashDrops = [-1120,-840,-560,-280,280,560,840,1120]
    .map((x,i)=>({x,z:0,phase:i*.8,collected:false}));
  const pickupEffects = [];
  let pickupsCollected = 0;

  function rand(seed) {
    let x = Math.sin(seed * 999.91) * 43758.5453;
    return x - Math.floor(x);
  }

  function resize() {
    W = innerWidth;
    H = innerHeight;
    const cores = navigator.hardwareConcurrency || 4;
    const memory = navigator.deviceMemory || 4;
    const hardwareScale = cores <= 4 || memory <= 4 ? 1 : 1.35;
    const pixelBudgetScale = Math.sqrt(1800000 / Math.max(1, W * H));
    renderScale = Math.min(window.devicePixelRatio || 1, hardwareScale, pixelBudgetScale);
    canvas.width = Math.max(1, Math.round(W * renderScale));
    canvas.height = Math.max(1, Math.round(H * renderScale));
    canvas.style.width = innerWidth + "px";
    canvas.style.height = innerHeight + "px";
    document.body.classList.toggle("touch-device", isTouchInterface());
  }
  addEventListener("resize", resize); resize();

  function updateStick(event) {
    const rect=stick.getBoundingClientRect();
    const maxX=rect.width*.34, maxY=rect.height*.34;
    const dx=event.clientX-(rect.left+rect.width/2);
    const dy=event.clientY-(rect.top+rect.height/2);
    const length=Math.hypot(dx,dy), limit=Math.min(maxX,maxY);
    const factor=length>limit?limit/length:1;
    const x=dx*factor, y=dy*factor;
    touchState.x=x/limit;
    touchState.y=y/limit;
    stickThumb.style.transform=`translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  }

  function resetStick() {
    touchState.x=0;touchState.y=0;touchState.stickId=null;
    stickThumb.style.transform="translate(-50%, -50%)";
  }

  stick.addEventListener("pointerdown",event=>{
    event.preventDefault();
    touchState.stickId=event.pointerId;
    stick.setPointerCapture(event.pointerId);
    updateStick(event);
  });
  stick.addEventListener("pointermove",event=>{
    if(event.pointerId===touchState.stickId) updateStick(event);
  });
  stick.addEventListener("pointerup",event=>{
    if(event.pointerId===touchState.stickId) resetStick();
  });
  stick.addEventListener("pointercancel",resetStick);

  canvas.addEventListener("pointerdown",event=>{
    if(event.pointerType==="touch"&&started&&event.clientX>W*.48) {
      touchState.lookId=event.pointerId;
      touchState.lastLookX=event.clientX;
      canvas.setPointerCapture(event.pointerId);
    }
  });
  canvas.addEventListener("pointermove",event=>{
    if(event.pointerType==="touch"&&event.pointerId===touchState.lookId) {
      player.angle+=(event.clientX-touchState.lastLookX)*.009;
      if(player.inVehicle) player.inVehicle.angle=player.angle;
      touchState.lastLookX=event.clientX;
    }
  });
  const endTouchLook=event=>{
    if(event.pointerId===touchState.lookId) touchState.lookId=null;
  };
  canvas.addEventListener("pointerup",endTouchLook);
  canvas.addEventListener("pointercancel",endTouchLook);

  function toggleVehicle() {
    if(player.inVehicle) {
      const car=player.inVehicle;
      player.inVehicle=null;
      player.angle=car.angle;
      player.x=car.x+Math.cos(car.angle)*28;
      player.z=car.z-Math.sin(car.angle)*28;
    } else {
      let nearest=null,dist=55;
      for(const car of cars) {
        const distance=Math.hypot(car.x-player.x,car.z-player.z);
        if(distance<dist){nearest=car;dist=distance;}
      }
      if(nearest) {
        player.inVehicle=nearest;
        player.angle=nearest.angle;
      }
    }
    document.getElementById("touchAction").textContent=player.inVehicle?"EXIT":"ENTER";
    document.getElementById("vehiclePrompt").textContent="";
  }

  document.getElementById("touchAction").addEventListener("click",()=>{
    if(started) toggleVehicle();
  });
  document.getElementById("touchFire").addEventListener("click",()=>{
    if(started&&!player.inVehicle) fireWeapon();
  });
  const sprintButton=document.getElementById("touchSprint");
  sprintButton.addEventListener("pointerdown",event=>{
    event.preventDefault();
    keys.ShiftLeft=true;
    sprintButton.classList.add("active");
    sprintButton.setPointerCapture(event.pointerId);
  });
  const releaseSprint=()=>{
    keys.ShiftLeft=false;
    sprintButton.classList.remove("active");
  };
  sprintButton.addEventListener("pointerup",releaseSprint);
  sprintButton.addEventListener("pointercancel",releaseSprint);
  sprintButton.addEventListener("lostpointercapture",releaseSprint);

  // A procedural coastal city grid.
  for (let gx=-12; gx<=12; gx++) for (let gz=-12; gz<=12; gz++) {
    const cx=gx*140, cz=gz*140;
    if (Math.abs(gx)<2 && gz>1) continue;
    if (gx===0 || gz===0) continue;
    const n=gx*31+gz*17+50;
    const bw=70+rand(n)*28, bd=70+rand(n+2)*28;
    const bh=55+rand(n+4)*210;
    if (Math.abs(gx)>3 || Math.abs(gz)>3) buildings.push({x:cx,y:0,z:cz,w:bw,d:bd,h:bh,color:`hsl(${190+rand(n)*35} 22% ${18+rand(n+5)*16}%)`,roof:rand(n+8)>.5});
    else buildings.push({x:cx,y:0,z:cz,w:bw,d:bd,h:bh,color:`hsl(${190+rand(n)*30} 25% ${22+rand(n+5)*18}%)`,roof:rand(n+8)>.5});
  }
  for (let i=0;i<240;i++) {
    const side=i%2?1:-1;
    palms.push({x:side*(150+rand(i)*1250),z:-1600+rand(i+99)*3200});
  }
  for (let i=0;i<48;i++) {
    const axis=i%2;
    cars.push(makeCar(axis ? (rand(i)*3000-1500) : (i%4?1:-1)*62,
                      axis ? (i%4?1:-1)*62 : (rand(i+50)*3000-1500),
                      axis, i));
  }
  for (let i=0;i<100;i++) pedestrians.push({x:rand(i)*3000-1500,z:rand(i+8)*3000-1500,a:rand(i+3)*6.28,walk:rand(i+6),shirt:["#426578","#76534a","#526448","#8c714d"][i%4],alive:true});

  function makeCar(x,z,axis,i) {
    return {x,z,y:0,axis,speed:(12+rand(i)*18)*(i%2?1:-1),angle:axis? (rand(i)>0.5?Math.PI/2:-Math.PI/2): (rand(i)>0.5?0:Math.PI),color:colors[i%colors.length],ai:true};
  }

  function cameraSpace(x,y,z) {
    const cameraX=player.x-Math.sin(player.angle)*camera.dist;
    const cameraZ=player.z-Math.cos(player.angle)*camera.dist;
    let dx=x-cameraX, dz=z-cameraZ;
    let ca=Math.cos(player.angle), sa=Math.sin(player.angle);
    let rx=dx*ca-dz*sa, rz=dx*sa+dz*ca;
    return {x:rx,y,z:rz};
  }

  function project(x,y,z) {
    const view=cameraSpace(x,y,z);
    if (view.z < 8) return null;
    const focal=H*.78;
    let sx=W/2+view.x*focal/view.z;
    let sy=H*.47-(view.y-camera.height)*focal/view.z;
    return {x:sx,y:sy,scale:focal/view.z,z:view.z};
  }

  function poly(points, fill, stroke) {
    let view=points.map(p=>cameraSpace(p.x,p.y,p.z));
    const near=8;
    const clipped=[];
    for(let i=0;i<view.length;i++) {
      const current=view[i], previous=view[(i+view.length-1)%view.length];
      const currentInside=current.z>=near, previousInside=previous.z>=near;
      if(currentInside!==previousInside) {
        const t=(near-previous.z)/(current.z-previous.z);
        clipped.push({x:previous.x+(current.x-previous.x)*t,y:previous.y+(current.y-previous.y)*t,z:near});
      }
      if(currentInside) clipped.push(current);
    }
    if(clipped.length<3) return;
    const focal=H*.78, projected=clipped.map(p=>({
      x:W/2+p.x*focal/p.z,
      y:H*.47-(p.y-camera.height)*focal/p.z
    }));
    ctx.beginPath(); ctx.moveTo(projected[0].x,projected[0].y);
    for(let i=1;i<projected.length;i++) ctx.lineTo(projected[i].x,projected[i].y);
    ctx.closePath(); ctx.fillStyle=fill; ctx.fill();
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();}
  }

  function drawGround() {
    const horizon=H*.47;
    let grad=ctx.createLinearGradient(0,0,0,horizon);
    grad.addColorStop(0,"#071c32"); grad.addColorStop(.75,"#e68b82"); grad.addColorStop(1,"#ffc58c");
    ctx.fillStyle=grad; ctx.fillRect(0,0,W,horizon);
    ctx.fillStyle="#ffb18a"; ctx.globalAlpha=.45;
    ctx.beginPath(); ctx.arc(W*.68,horizon*.68,Math.min(W,H)*.07,0,Math.PI*2); ctx.fill(); ctx.globalAlpha=1;
    for(let i=0;i<8;i++) {
      const x=((i*197+time*2)%(W+260))-130, y=H*(.07+(i%4)*.065);
      const cloud=ctx.createRadialGradient(x,y,2,x,y,55+i%3*18);
      cloud.addColorStop(0,"#ffd7bc38");cloud.addColorStop(1,"#ffd7bc00");
      ctx.fillStyle=cloud;ctx.fillRect(x-90,y-30,180,60);
    }
    const sea=ctx.createLinearGradient(0,horizon,0,H);
    sea.addColorStop(0,"#247f91"); sea.addColorStop(1,"#061c2d");
    ctx.fillStyle=sea;
    ctx.fillRect(0,horizon,W,H-horizon);

    const nearX=player.x, nearZ=player.z;
    ctx.fillStyle="#2b3332";
    // terrain plane and road grid
    const edge=world.edge+120;
    poly([{x:-edge,y:0,z:-edge},{x:edge,y:0,z:-edge},{x:edge,y:0,z:edge},{x:-edge,y:0,z:edge}],"#666653");
    poly([{x:-edge,y:0,z:world.edge-150},{x:edge,y:0,z:world.edge-150},{x:edge,y:0,z:world.edge-25},{x:-edge,y:0,z:world.edge-25}],"#c2a678");
    poly([{x:-edge,y:-1,z:world.edge-25},{x:edge,y:-1,z:world.edge-25},{x:edge,y:-1,z:edge+800},{x:-edge,y:-1,z:edge+800}],"#287f89");
    drawWater();
    for(let z=-world.edge;z<=world.edge;z+=140) drawRoadSegment(0,z,74,140);
    for(let x=-world.edge;x<=world.edge;x+=140) drawRoadSegment(x,0,140,74);
    drawRoadMarkings();
  }

  function drawWater() {
    ctx.save();
    for(let i=0;i<34;i++) {
      const z=585+i*14+Math.sin(time*1.3+i)*3;
      const a=project(-800,0,z), b=project(800,0,z);
      if(!a||!b) continue;
      ctx.globalAlpha=.12+((i%5)/30);
      ctx.strokeStyle=i%3?"#c5ece0":"#fff0c1";
      ctx.lineWidth=Math.max(.5,a.scale*2);
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
    }
    ctx.restore();
  }

  function drawRoadSegment(x,z,w,d) {
    poly([{x:x-w/2,y:1,z:z-d/2},{x:x+w/2,y:1,z:z-d/2},{x:x+w/2,y:1,z:z+d/2},{x:x-w/2,y:1,z:z+d/2}],"#343b3c");
    const curb="#9c9b88";
    poly([{x:x-w/2-3,y:1,z:z-d/2},{x:x-w/2,y:1,z:z-d/2},{x:x-w/2,y:1,z:z+d/2},{x:x-w/2-3,y:1,z:z+d/2}],curb);
    poly([{x:x+w/2,y:1,z:z-d/2},{x:x+w/2+3,y:1,z:z-d/2},{x:x+w/2+3,y:1,z:z+d/2},{x:x+w/2,y:1,z:z+d/2}],curb);
  }

  function drawRoadMarkings() {
    for(let p=-world.edge;p<=world.edge;p+=46) {
      poly([{x:-2,y:1.2,z:p},{x:2,y:1.2,z:p},{x:2,y:1.2,z:p+22},{x:-2,y:1.2,z:p+22}],"#d9d3a9");
      poly([{x:p,y:1.2,z:-2},{x:p+22,y:1.2,z:-2},{x:p+22,y:1.2,z:2},{x:p,y:1.2,z:2}],"#d9d3a9");
    }
  }

  function drawBox(b) {
    const {x,z,w,d,h}=b;
    const bl={x:x-w/2,y:0,z:z-d/2},br={x:x+w/2,y:0,z:z-d/2};
    const tl={x:x-w/2,y:h,z:z-d/2},tr={x:x+w/2,y:h,z:z-d/2};
    const fl={x:x-w/2,y:0,z:z+d/2},fr={x:x+w/2,y:0,z:z+d/2};
    const ftl={x:x-w/2,y:h,z:z+d/2},ftr={x:x+w/2,y:h,z:z+d/2};
    poly([
      {x:x-w/2,y:1,z:z-d/2},{x:x+w/2,y:1,z:z-d/2},
      {x:x+w/2+h*.42,y:1,z:z-d/2-h*.36},{x:x-w/2+h*.42,y:1,z:z-d/2-h*.36}
    ],"#17221e55");
    poly([fl,fr,ftr,ftl],b.color,"#ffffff08");
    poly([bl,tl,tr,br],"#1b2d37","#ffffff08");
    poly([tl,ftl,ftr,tr],"#394449");
    if(b.roof) poly([tl,ftl,ftr,tr],"#465154");
    // lit windows on visible face
    const p=project(x,z+h*.55,z+d/2);
    if(p&&p.scale>1.2) {
      ctx.fillStyle=(time%14<9?"#ffd56b88":"#56c3d477");
      const cols=Math.floor(w/14);
      for(let yy=.25;yy<.85;yy+=.18) for(let xx=-.4;xx<.45;xx+=.16) {
        const wp=project(x+xx*w,h-h*yy,z+d/2+.5);
        if(wp) ctx.fillRect(wp.x-wp.scale*2,wp.y-wp.scale*2,Math.max(1,wp.scale*3),Math.max(1,wp.scale*5));
      }
    }
  }

  function drawPalm(p) {
    const base=project(p.x,0,p.z), top=project(p.x,55,p.z);
    if(!base||!top) return;
    ctx.strokeStyle="#4d3a29"; ctx.lineWidth=Math.max(1,top.scale*3);
    ctx.beginPath();ctx.moveTo(base.x,base.y);ctx.lineTo(top.x,top.y);ctx.stroke();
    ctx.strokeStyle="#397d54";ctx.lineWidth=Math.max(1,top.scale*1.5);
    for(let i=0;i<7;i++){let a=i/7*Math.PI*2;let ex=top.x+Math.cos(a)*top.scale*16,ey=top.y+Math.sin(a)*top.scale*7;ctx.beginPath();ctx.moveTo(top.x,top.y);ctx.quadraticCurveTo(top.x+Math.cos(a)*top.scale*10,top.y-10,ex,ey);ctx.stroke();}
  }

  function drawCar(c) {
    const forward={x:Math.sin(c.angle),z:Math.cos(c.angle)};
    const right={x:Math.cos(c.angle),z:-Math.sin(c.angle)};
    const point=([x,y,z])=>({x:c.x+right.x*x+forward.x*z,y,z:c.z+right.z*x+forward.z*z});
    const faces=[];
    const face=(vertices,color)=>{
      const points=vertices.map(point);
      const depth=points.reduce((sum,p)=>sum+(cameraSpace(p.x,p.y,p.z).z),0)/points.length;
      faces.push({points,color,depth});
    };

    face([[-9,2,-19],[9,2,-19],[9,2,19],[-9,2,19]],"#191c1d");
    // Sculpted lower body, hood and trunk.
    face([[-9,2,-19],[-9,6,-18],[-9,7,-8],[-9,7,9],[-9,4,19],[-9,2,19]],"#" + c.color.slice(1));
    face([[9,2,-19],[9,6,-18],[9,7,-8],[9,7,9],[9,4,19],[9,2,19]],"#" + c.color.slice(1));
    face([[-9,4,19],[9,4,19],[8,7,9],[-8,7,9]],c.color);
    face([[-9,6,-18],[9,6,-18],[8,8,-8],[-8,8,-8]],c.color);
    face([[-8,7,-8],[8,7,-8],[8,7,9],[-8,7,9]],c.color);
    face([[-9,2,19],[9,2,19],[9,4,19],[-9,4,19]],"#9ca2a0");
    face([[-9,2,-19],[9,2,-19],[9,6,-18],[-9,6,-18]],"#777d7d");

    // Raised cabin with individual dark glazing and roof.
    face([[-8,7,-8],[8,7,-8],[7,14,-5],[-7,14,-5]],"#232d31");
    face([[-8,7,-8],[-7,14,-5],[-7,14,5],[-8,7,9]],"#303b3d");
    face([[8,7,-8],[8,7,9],[7,14,5],[7,14,-5]],"#313b3d");
    face([[-7,14,5],[7,14,5],[8,7,9],[-8,7,9]],"#253035");
    face([[-7,14,-5],[7,14,-5],[7,14,5],[-7,14,5]],c.color);
    face([[-6.3,12.7,-5.7],[6.3,12.7,-5.7],[6.3,12.7,-.4],[-6.3,12.7,-.4]],"#66828a");
    face([[-6.2,12.6,.6],[6.2,12.6,.6],[6.6,8.2,8],[ -6.6,8.2,8]],"#82979a");
    face([[-7.2,13.2,-5.4],[7.2,13.2,-5.4],[6.3,12.7,-5.7],[-6.3,12.7,-5.7]],"#aab4ae");
    face([[-6.3,12.7,-.4],[-5.7,12.7,.6],[-6.2,8.2,8],[-6.6,8.2,8]],"#313a3c");
    face([[6.3,12.7,-.4],[5.7,12.7,.6],[6.2,8.2,8],[6.6,8.2,8]],"#313a3c");
    face([[-8,7,-7.2],[-8,7,-.8],[-7.2,13.2,-.8],[-7.2,13.2,-5.4]],"#557077");
    face([[8,7,-7.2],[8,7,-.8],[7.2,13.2,-.8],[7.2,13.2,-5.4]],"#557077");
    face([[-8,7,.8],[-8,7,7.8],[-7.2,13.2,5.4],[-7.2,13.2,.8]],"#526970");
    face([[8,7,.8],[8,7,7.8],[7.2,13.2,5.4],[7.2,13.2,.8]],"#526970");

    // Door seams and chrome strips.
    for(const side of [-1,1]) {
      face([[side*9.15,4,-7],[side*9.15,4,7],[side*9.15,4.2,7],[side*9.15,4.2,-7]],"#abb0a9");
      face([[side*9.2,3,-1],[side*9.2,3,2],[side*9.2,3.5,2],[side*9.2,3.5,-1]],"#d1c9a9");
      face([[side*9.25,8,-.4],[side*9.25,8,.7],[side*9.25,8.4,.7],[side*9.25,8.4,-.4]],"#212729");
      face([[side*6,3,18.8],[side*8.6,3,18.8],[side*8.2,5,19],[side*6.2,5,19]],"#f9edc3");
      face([[side*6,3,-18.8],[side*8.6,3,-18.8],[side*8.2,5,-19],[side*6.2,5,-19]],"#f04437");
      for(const axle of [-12,12]) {
        const outerX=side*10.1, innerX=side*9.1;
        const ring=[];
        for(let i=0;i<10;i++) {
          const a=i/10*Math.PI*2;
          ring.push([outerX,3.3+Math.sin(a)*4.2,axle+Math.cos(a)*4.2]);
        }
        face(ring,"#151718");
        const hub=[];
        for(let i=0;i<10;i++) {
          const a=i/10*Math.PI*2;
          hub.push([outerX+side*.08,3.3+Math.sin(a)*2.1,axle+Math.cos(a)*2.1]);
        }
        face(hub,"#a4aaa7");
        const innerHub=[];
        for(let i=0;i<8;i++) {
          const a=i/8*Math.PI*2;
          innerHub.push([outerX+side*.12,3.3+Math.sin(a)*.8,axle+Math.cos(a)*.8]);
        }
        face(innerHub,"#505759");
        for(let i=0;i<10;i++) {
          const j=(i+1)%10;
          face([[innerX,3.3+Math.sin(i/10*Math.PI*2)*4.2,axle+Math.cos(i/10*Math.PI*2)*4.2],
            [innerX,3.3+Math.sin(j/10*Math.PI*2)*4.2,axle+Math.cos(j/10*Math.PI*2)*4.2],
            [outerX,3.3+Math.sin(j/10*Math.PI*2)*4.2,axle+Math.cos(j/10*Math.PI*2)*4.2],
            [outerX,3.3+Math.sin(i/10*Math.PI*2)*4.2,axle+Math.cos(i/10*Math.PI*2)*4.2]],"#25292a");
        }
      }
    }

    faces.sort((a,b)=>b.depth-a.depth);
    for(const item of faces) poly(item.points,item.color);
  }

  function drawOrientedBox(x,z,angle,cx,cy,cz,w,h,d,color) {
    const rightX=Math.cos(angle), rightZ=-Math.sin(angle);
    const forwardX=Math.sin(angle), forwardZ=Math.cos(angle);
    const vertex=(sx,sy,sz)=>({
      x:x+rightX*(cx+sx*w/2)+forwardX*(cz+sz*d/2),
      y:cy+sy*h/2,
      z:z+rightZ*(cx+sx*w/2)+forwardZ*(cz+sz*d/2)
    });
    const v=[
      vertex(-1,-1,-1),vertex(1,-1,-1),vertex(1,1,-1),vertex(-1,1,-1),
      vertex(-1,-1,1),vertex(1,-1,1),vertex(1,1,1),vertex(-1,1,1)
    ];
    const shade=(factor)=>{
      const value=parseInt(color.slice(1),16);
      const red=Math.min(255,Math.round((value>>16)*factor));
      const green=Math.min(255,Math.round(((value>>8)&255)*factor));
      const blue=Math.min(255,Math.round((value&255)*factor));
      return `rgb(${red} ${green} ${blue})`;
    };
    const faces=[
      {points:[v[0],v[1],v[2],v[3]],color:shade(.78)},
      {points:[v[4],v[5],v[6],v[7]],color},
      {points:[v[0],v[4],v[7],v[3]],color:shade(.62)},
      {points:[v[1],v[5],v[6],v[2]],color:shade(.88)},
      {points:[v[3],v[2],v[6],v[7]],color:shade(1.16)},
      {points:[v[0],v[1],v[5],v[4]],color:shade(.56)}
    ].map(face=>{
      const depth=face.points.reduce((sum,p)=>sum+cameraSpace(p.x,p.y,p.z).z,0)/4;
      return {...face,depth};
    }).sort((a,b)=>b.depth-a.depth);
    for(const face of faces) poly(face.points,face.color);
  }

  function drawPerson(p) {
    const base=project(p.x,0,p.z);
    if(!base) return;
    const dead=p.alive===false;
    if(dead) {
      ctx.save();
      ctx.globalAlpha=Math.max(.15,1-(time-p.deadAt)/12);
      ctx.fillStyle="#101b1a88";ctx.beginPath();
      ctx.ellipse(base.x,base.y,Math.max(2,base.scale*7),Math.max(1,base.scale*2),0,0,Math.PI*2);ctx.fill();
      drawOrientedBox(p.x,p.z,p.a||0,0,3,0,5,4,13,p.shirt||"#426578");
      drawOrientedBox(p.x,p.z,p.a||0,0,3,9,4,3,5,"#b98465");
      drawOrientedBox(p.x,p.z,p.a||0,-1.7,2,-9,2,3,8,"#272c30");
      drawOrientedBox(p.x,p.z,p.a||0,1.7,2,-9,2,3,8,"#272c30");
      ctx.restore();
      return;
    }

    const angle=p.a||0;
    const stride=Math.sin(time*7+p.walk*9)*2;
    ctx.fillStyle="#101b1a66";ctx.beginPath();
    ctx.ellipse(base.x,base.y,Math.max(1,base.scale*4),Math.max(1,base.scale*1.3),0,0,Math.PI*2);ctx.fill();

    drawOrientedBox(p.x,p.z,angle,0,8.5,0,5.4,9,4.4,p.shirt||"#426578");
    drawOrientedBox(p.x,p.z,angle,0,4.4,0,4.5,3.8,4,"#34363a");
    drawOrientedBox(p.x,p.z,angle,0,14.4,0,5.2,2.2,4.3,"#bd8868");
    drawOrientedBox(p.x,p.z,angle,0,18.3,.5,4.4,5.5,4.2,"#b98465");
    drawOrientedBox(p.x,p.z,angle,0,21.2,.7,4.5,1.6,4.3,"#302a27");
    for(const side of [-1,1]) {
      drawOrientedBox(p.x,p.z,angle,side*4.1,8.8,0,2.5,8,3.1,p.shirt||"#426578");
      drawOrientedBox(p.x,p.z,angle,side*4.1,4.5,0,2.1,2.5,2.8,"#b98465");
      drawOrientedBox(p.x,p.z,angle,side*1.45,1.9,stride*side,2.3,4,3.2,"#282b2e");
      drawOrientedBox(p.x,p.z,angle,side*1.45,5.1,stride*side*.4,2.2,4.2,3,"#34363a");
    }
    const head=project(p.x,20,p.z);
    if(head) {
      ctx.fillStyle="#b98465";ctx.beginPath();
      ctx.ellipse(head.x,head.y,Math.max(1,base.scale*2.3),Math.max(1,base.scale*2.8),0,0,Math.PI*2);
      ctx.fill();
    }
  }

  function fireWeapon() {
    const forwardX=Math.sin(player.angle), forwardZ=Math.cos(player.angle);
    const rightX=Math.cos(player.angle), rightZ=-Math.sin(player.angle);
    const range=460;
    let target=null, hitDistance=range;
    for(const person of pedestrians) {
      if(!person.alive) continue;
      const dx=person.x-player.x, dz=person.z-player.z;
      const distance=dx*forwardX+dz*forwardZ;
      const offset=dx*rightX+dz*rightZ;
      if(distance>12&&distance<hitDistance&&Math.abs(offset)<8) {
        target=person;
        hitDistance=distance;
      }
    }
    const endX=target?target.x:player.x+forwardX*range;
    const endZ=target?target.z:player.z+forwardZ*range;
    shots.push({x1:player.x,y1:16,z1:player.z,x2:endX,y2:target?12:16,z2:endZ,life:.12});
    if(target) {
      target.alive=false;
      target.deadAt=time;
      target.walk=0;
    }
  }

  function drawShots() {
    for(const shot of shots) {
      const from=project(shot.x1,shot.y1,shot.z1), to=project(shot.x2,shot.y2,shot.z2);
      if(!from||!to) continue;
      ctx.save();
      ctx.globalAlpha=Math.min(1,shot.life/.12);
      ctx.strokeStyle="#ffe7a2";
      ctx.lineWidth=2;
      ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();
      ctx.restore();
    }
  }

  function update(dt) {
    if(!started) return;
    time+=dt;
    const move={x:0,z:0};
    let forward=(keys.KeyW?1:0)-(keys.KeyS?1:0)-touchState.y;
    let strafe=(keys.KeyD?1:0)-(keys.KeyA?1:0)+touchState.x;
    forward=Math.max(-1,Math.min(1,forward));
    strafe=Math.max(-1,Math.min(1,strafe));

    const collidesWithBuilding=(x,z,radius)=>{
      for(const b of buildings) {
        if(x+radius>b.x-b.w/2&&x-radius<b.x+b.w/2&&
           z+radius>b.z-b.d/2&&z-radius<b.z+b.d/2) return true;
      }
      return false;
    };

    const collidesWithPerson=(x,z,radius)=>{
      for(const p of pedestrians) {
        if(p.alive&&Math.hypot(p.x-x,p.z-z)<radius+5) return p;
      }
      return null;
    };

    if(player.inVehicle) {
      const car=player.inVehicle;
      car.speed += forward*180*dt;
      car.speed*=Math.pow(.997,dt*60);
      car.speed=Math.max(-90,Math.min(220,car.speed));
      const steering=Math.min(1,Math.abs(car.speed)/55);
      car.angle += strafe*dt*1.2*steering*Math.sign(car.speed||1);
      const nextX=car.x+Math.sin(car.angle)*car.speed*dt;
      const nextZ=car.z+Math.cos(car.angle)*car.speed*dt;
      if(collidesWithBuilding(nextX,nextZ,12)) {
        car.speed=-Math.min(35,Math.abs(car.speed)*.35);
      } else {
        car.x=nextX;
        car.z=nextZ;
        for(const p of pedestrians) {
          if(p.alive&&Math.hypot(p.x-car.x,p.z-car.z)<17&&Math.abs(car.speed)>35) {
            p.alive=false;p.deadAt=time;p.walk=0;
            car.speed*=.55;
          }
        }
      }
      player.x=car.x;player.z=car.z;player.angle=car.angle;
    } else {
      if(forward||strafe) {
        const a=player.angle+(strafe*Math.PI/2);
        const f=(keys.KeyA||keys.KeyD)?(forward?forward*.7:0):forward;
        move.x=Math.sin(a)*f+(strafe*Math.cos(a));
        move.z=Math.cos(a)*f-(strafe*Math.sin(a));
        const len=Math.hypot(move.x,move.z)||1;
        const spd=(keys.ShiftLeft||keys.ShiftRight)?230:125;
        const nextX=player.x+move.x/len*spd*dt;
        const nextZ=player.z+move.z/len*spd*dt;
        if(!collidesWithBuilding(nextX,player.z,5)&&!collidesWithPerson(nextX,player.z,5)) player.x=nextX;
        if(!collidesWithBuilding(player.x,nextZ,5)&&!collidesWithPerson(player.x,nextZ,5)) player.z=nextZ;
      }
    }
    player.x=Math.max(-world.edge,Math.min(world.edge,player.x));player.z=Math.max(-world.edge,Math.min(world.edge,player.z));
    for(const pickup of cashDrops) {
      if(pickup.collected||Math.hypot(pickup.x-player.x,pickup.z-player.z)>(player.inVehicle?34:22)) continue;
      pickup.collected=true;
      pickupsCollected++;
      cash+=250;
      document.getElementById("cashValue").textContent=String(cash).padStart(6,"0");
      document.getElementById("missionText").textContent=pickupsCollected===cashDrops.length
        ? "All drops collected! +$2000"
        : `Cash drops: ${pickupsCollected}/${cashDrops.length} (+$250)`;
      pickupEffects.push({x:pickup.x,z:pickup.z,startedAt:time});
    }
    for(const c of cars) if(c!==player.inVehicle&&c.ai) {
      const nextX=c.x+Math.sin(c.angle)*c.speed*dt;
      const nextZ=c.z+Math.cos(c.angle)*c.speed*dt;
      if(collidesWithBuilding(nextX,nextZ,10)) {
        c.speed*=-.5;
        c.angle+=Math.PI*.25;
      } else {
        c.x=nextX;c.z=nextZ;
        for(const p of pedestrians) {
          if(p.alive&&Math.hypot(p.x-c.x,p.z-c.z)<14&&Math.abs(c.speed)>18) {
            p.alive=false;p.deadAt=time;p.walk=0;
          }
        }
      }
      if(c.x<-world.edge-50||c.x>world.edge+50)c.speed*=-1;if(c.z<-world.edge-50||c.z>world.edge+50)c.speed*=-1;
    }
    for(const p of pedestrians) {
      if(!p.alive) continue;
      p.a+=Math.sin(time+p.x)*dt*.2;
      const nextX=p.x+Math.cos(p.a)*p.walk*12*dt;
      const nextZ=p.z+Math.sin(p.a)*p.walk*12*dt;
      if(!collidesWithBuilding(nextX,p.z,4)) p.x=nextX; else p.a+=Math.PI*.5;
      if(!collidesWithBuilding(p.x,nextZ,4)) p.z=nextZ; else p.a+=Math.PI*.5;
      if(Math.abs(p.x)>world.edge-100||Math.abs(p.z)>world.edge-100)p.a+=Math.PI;
    }
    for(let i=pedestrians.length-1;i>=0;i--) {
      if(!pedestrians[i].alive&&time-pedestrians[i].deadAt>12) pedestrians.splice(i,1);
    }
    for(let i=shots.length-1;i>=0;i--){const s=shots[i];s.life-=dt;if(s.life<=0)shots.splice(i,1);}
    for(let i=pickupEffects.length-1;i>=0;i--) {
      if(time-pickupEffects[i].startedAt>1.2) pickupEffects.splice(i,1);
    }
  }

  function drawCashDrop(pickup) {
    const point=project(pickup.x,18+Math.sin(time*3+pickup.phase)*4,pickup.z);
    if(!point) return;
    const size=Math.max(4,Math.min(12,point.scale*20));
    ctx.save();
    ctx.globalAlpha=.78+Math.sin(time*4+pickup.phase)*.18;
    ctx.shadowColor="#ffcf3b";
    ctx.shadowBlur=14;
    ctx.fillStyle="#ffcf3b";
    ctx.translate(point.x,point.y);
    ctx.rotate(time*1.5+pickup.phase);
    ctx.beginPath();
    ctx.moveTo(0,-size*1.35);
    ctx.lineTo(size*.85,0);
    ctx.lineTo(0,size*1.35);
    ctx.lineTo(-size*.85,0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle="#fff6bb";
    ctx.font=`bold ${Math.max(8,Math.min(13,size))}px Arial`;
    ctx.textAlign="center";
    ctx.fillText("$250",point.x,point.y-size*1.8);
  }

  function drawPickupEffects() {
    for(const effect of pickupEffects) {
      const age=time-effect.startedAt;
      const point=project(effect.x,18+age*32,effect.z);
      if(!point) continue;
      ctx.save();
      ctx.globalAlpha=1-age/1.2;
      ctx.fillStyle="#ffdf72";
      ctx.font="bold 14px Arial";
      ctx.textAlign="center";
      ctx.fillText("+$250",point.x,point.y);
      ctx.restore();
    }
  }

  function render() {
    ctx.setTransform(renderScale,0,0,renderScale,0,0);
    drawGround();
    const objects=[];
    const addVisible=(x,z,radius,draw)=>{
      const view=cameraSpace(x,0,z);
      if(view.z<0||view.z>1450) return;
      const horizontalLimit=view.z*(W*.58)/(H*.78)+radius;
      if(Math.abs(view.x)>horizontalLimit) return;
      objects.push({depth:view.z,fn:draw});
    };
    for(const b of buildings) addVisible(b.x,b.z,Math.max(b.w,b.d),()=>drawBox(b));
    for(const p of palms) addVisible(p.x,p.z,55,()=>drawPalm(p));
    for(const c of cars) addVisible(c.x,c.z,22,()=>drawCar(c));
    for(const p of pedestrians) addVisible(p.x,p.z,12,()=>drawPerson(p));
    for(const pickup of cashDrops) if(!pickup.collected) {
      addVisible(pickup.x,pickup.z,18,()=>drawCashDrop(pickup));
    }
    if(!player.inVehicle) addVisible(player.x,player.z,12,()=>drawPerson({x:player.x,z:player.z,a:player.angle,walk:0,shirt:"#293e49",alive:true}));
    objects.sort((a,b)=>b.depth-a.depth);objects.forEach(o=>o.fn());
    drawShots();
    drawPickupEffects();
    drawMinimap();
  }

  function drawMinimap() {
    mctx.clearRect(0,0,190,190);mctx.save();mctx.translate(95,95);
    mctx.fillStyle="#18303b";mctx.beginPath();mctx.arc(0,0,92,0,Math.PI*2);mctx.fill();
    mctx.strokeStyle="#879a9d";mctx.lineWidth=1;
    for(let i=-6;i<=6;i++){mctx.beginPath();mctx.moveTo(i*12,-80);mctx.lineTo(i*12,80);mctx.stroke();mctx.beginPath();mctx.moveTo(-80,i*12);mctx.lineTo(80,i*12);mctx.stroke();}
    mctx.rotate(-player.angle);
    mctx.fillStyle="#ffcf3b";mctx.beginPath();mctx.moveTo(0,-8);mctx.lineTo(6,7);mctx.lineTo(-6,7);mctx.closePath();mctx.fill();
    mctx.fillStyle="#ffe27a";
    for(const pickup of cashDrops) if(!pickup.collected) {
      const dx=(pickup.x-player.x)/13,dz=(pickup.z-player.z)/13;
      if(Math.hypot(dx,dz)<86) mctx.fillRect(dx-2,dz-2,4,4);
    }
    mctx.fillStyle="#e95d58";
    for(const c of cars) {const dx=(c.x-player.x)/10,dz=(c.z-player.z)/10;if(Math.hypot(dx,dz)<80)mctx.fillRect(dx-1,dz-1,3,3);}
    mctx.restore();
  }

  let last=performance.now();
  function loop(now) {
    const dt=Math.min(.033,(now-last)/1000);last=now;
    update(dt);render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  addEventListener("keydown",e=>{
    keys[e.code]=true;
    if(e.code==="KeyE"&&started) toggleVehicle();
    if(e.code==="KeyR"){player.x=0;player.z=0;player.inVehicle=null;}
  });
  addEventListener("keyup",e=>keys[e.code]=false);
  canvas.addEventListener("mousedown",e=>{
    mouse.down=true;
    if(started&&e.button===0&&!player.inVehicle) {
      fireWeapon();
      document.getElementById("crosshair").style.transform="translate(-50%,-50%) scale(.7)";
      camera.shake=5;
    }
  });
  addEventListener("mouseup",()=>mouse.down=false);
  addEventListener("mousemove",e=>{
    if(document.pointerLockElement===canvas) player.angle+=e.movementX*.0025;
  });
  const startButton=document.getElementById("start");
  function startGame() {
    if(started) return;
    started=true;
    document.body.classList.add("game-started");
    document.getElementById("controls").classList.add("hidden");
    document.getElementById("crosshair").style.display="block";
    if(!isTouchInterface()) canvas.requestPointerLock?.();
  }
  startButton.addEventListener("pointerdown",event=>{
    if(event.button!==0) return;
    event.preventDefault();
    startGame();
  });
  startButton.addEventListener("click",startGame);
  canvas.addEventListener("click",()=>{
    if(started&&!isTouchInterface()&&!document.pointerLockElement) canvas.requestPointerLock?.();
  });
})();
