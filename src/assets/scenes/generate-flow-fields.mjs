import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Precompute two original soft fields. No live pixel shader, filters or frame callback.
const dir = dirname(fileURLToPath(import.meta.url)), side = 576;
const clamp = x => Math.max(0, Math.min(1, x)), ease = x => { x = clamp(x); return x*x*(3-2*x); };
const bell = (x,y,a,b,w,h) => Math.exp(-(((x-a)/w)**2+((y-b)/h)**2));
const crcTable = Array.from({length:256},(_,c)=>{for(let j=0;j<8;j++) c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0;});
function chunk(type, data) {
  const name=Buffer.from(type), out=Buffer.alloc(12+data.length); out.writeUInt32BE(data.length); name.copy(out,4); data.copy(out,8);
  let crc=-1; for(const b of [name,data])for(const x of b)crc=crcTable[(crc^x)&255]^(crc>>>8);
  out.writeUInt32BE((crc^-1)>>>0,data.length+8);return out;
}
function make(kind) {
  const isRose=kind==='rose', data=Buffer.alloc((side+1)*side);
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
    const x=(i+.5)/side,y=(j+.5)/side;
    // Warp the coordinate space rather than drawing arcs. The two solids share a soft contact edge.
    const u=x+.025*Math.sin(10*y+1.1)+.012*Math.sin(17*y-3*x);
    const v=y+.028*Math.sin(9*x+2.7)+.012*Math.sin(13*x-6*y);
    const cx=isRose?.478:.619,cy=isRose?.50:.543;
    const dx=u-cx,dy=v-cy,theta=Math.atan2(dy,dx);
    const spokes= .48*Math.pow(.5+.5*Math.cos(23*theta+.9*Math.sin(5*theta)),4)+
      .32*Math.pow(.5+.5*Math.sin(37*theta+.7*Math.cos(3*theta)),5)+.2*Math.pow(.5+.5*Math.cos(11*theta),6);
    let density, glow;
    if(isRose) {
      const field=1.09*bell(u,v,.47,.54,.271,.226)+.48*bell(u,v,.49,.35,.195,.133)+
        .32*bell(u,v,.37,.657,.127,.144)+.22*bell(u,v,.69,.52,.148,.176);
      density=ease((field-.115)/.68);
      glow=(1-density)*ease((field-.018)/.29)*(.13+.21*spokes);
    }else{
      const k=1.12*bell(u,v,.636,.526,.136,.172)+.55*bell(u,v,.595,.63,.115,.096)+
        .32*bell(u,v,.687,.422,.073,.105)-.53*bell(u,v,.513,.597,.085,.067)+
        .64*bell(u,v,.36,.655,.053,.063)+.46*bell(u,v,.504,.283,.046,.039);
      density=ease((k-.13)/.60);glow=(1-density)*ease((k-.034)/.30)*(.11+.12*spokes);
    }
    const edge=ease(Math.min(x,1-x,y,1-y)/.08);
    data[j*(side+1)+i+1]=Math.round(255*clamp((density+glow)*edge));
  }
  const pl=Buffer.alloc(768), al=Buffer.alloc(256);for(let n=0;n<256;n++){const q=n/255;
    const col=isRose?[239-5*q,5+2*q,138+9*(1-q)]:[255,164+57*q,2+1*q];
    for(let k=0;k<3;k++)pl[n*3+k]=Math.round(col[k]); al[n]=n;
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(side);header.writeUInt32BE(side,4);header[8]=8;header[9]=3;
  writeFileSync(join(dir,'luma-glow-'+kind+'.png'),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('PLTE',pl),chunk('tRNS',al),chunk('IDAT',deflateSync(data,{level:9})),chunk('IEND',Buffer.alloc(0))]));
}
make('rose');make('gold');
