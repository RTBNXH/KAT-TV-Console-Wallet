// Minimal QR encoder: byte mode, ECC level M, versions 1-6, fixed mask 0.
// Written for the KAT TV pairing screen so the QR renders offline with no
// third-party request (the pairing code must never leave the gateway/TV).
const ECC_M = { // version: [totalCodewords, eccPerBlock, numBlocks]
  1:[26,10,1], 2:[44,16,1], 3:[70,26,1], 4:[100,18,2], 5:[134,24,2], 6:[172,16,4] };
const ALIGN = {1:[],2:[6,18],3:[6,22],4:[6,26],5:[6,30],6:[6,34]};
const REMAINDER = {1:0,2:7,3:7,4:7,5:7,6:7};
// GF(256) tables, primitive 0x11d
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i=0,x=1;i<255;i++){ EXP[i]=x; LOG[x]=i; x<<=1; if(x&0x100)x^=0x11d; }
for (let i=255;i<512;i++) EXP[i]=EXP[i-255];
const gmul=(a,b)=>a&&b?EXP[LOG[a]+LOG[b]]:0;
function rsDivisor(deg){ const r=new Uint8Array(deg); r[deg-1]=1;
  for(let i=0;i<deg;i++){ for(let j=0;j<deg;j++){ r[j]=gmul(r[j],EXP[i]);
    if(j+1<deg) r[j]^=r[j+1]; } } return r; }
function rsRemainder(data,div){ const r=new Array(div.length).fill(0);
  for(const b of data){ const f=b^r.shift(); r.push(0);
    div.forEach((c,i)=>{ r[i]^=gmul(c,f); }); } return r; }

export function qrMatrix(text){
  const bytes=[...new TextEncoder().encode(text)];
  let version=0, dataCw=0;
  for(let v=1;v<=6;v++){ const [tot,ecc,blk]=ECC_M[v];
    const dcw=tot-ecc*blk; const cap=Math.floor((dcw*8-4-(v<10?8:16))/8);
    if(bytes.length<=cap){ version=v; dataCw=dcw; break; } }
  if(!version) throw new Error('QR payload too long');
  // bitstream: mode 0100, length, data, terminator, pad
  const bits=[]; const push=(val,len)=>{ for(let i=len-1;i>=0;i--) bits.push((val>>>i)&1); };
  push(0b0100,4); push(bytes.length,8); bytes.forEach(b=>push(b,8));
  push(0,Math.min(4,dataCw*8-bits.length));
  while(bits.length%8) bits.push(0);
  for(let pad=0xec; bits.length<dataCw*8; pad^=0xec^0x11) push(pad,8);
  const data=[]; for(let i=0;i<bits.length;i+=8)
    data.push(bits.slice(i,i+8).reduce((a,b)=>(a<<1)|b,0));
  // split blocks, ECC, interleave
  const [,eccLen,numBlk]=ECC_M[version];
  const shortLen=Math.floor(dataCw/numBlk), longCount=dataCw%numBlk;
  const blocks=[]; let k=0; const div=rsDivisor(eccLen);
  for(let i=0;i<numBlk;i++){ const len=shortLen+(i>=numBlk-longCount?1:0);
    const blk=data.slice(k,k+len); k+=len;
    blocks.push({data:blk, ecc:[...rsRemainder(blk,div)]}); }
  const out=[];
  for(let i=0;i<Math.max(...blocks.map(b=>b.data.length));i++)
    blocks.forEach(b=>{ if(i<b.data.length) out.push(b.data[i]); });
  for(let i=0;i<eccLen;i++) blocks.forEach(b=>out.push(b.ecc[i]));
  const finalBits=[]; out.forEach(b=>{ for(let i=7;i>=0;i--) finalBits.push((b>>>i)&1); });
  for(let i=0;i<REMAINDER[version];i++) finalBits.push(0);
  // matrix
  const size=version*4+17;
  const m=Array.from({length:size},()=>new Array(size).fill(null));
  const set=(x,y,v)=>{ if(x>=0&&x<size&&y>=0&&y<size) m[y][x]=v; };
  const finder=(x,y)=>{ for(let dy=-1;dy<8;dy++)for(let dx=-1;dx<8;dx++){
    const xx=x+dx, yy=y+dy; if(xx<0||xx>=size||yy<0||yy>=size) continue;
    m[yy][xx]= (dx>=0&&dx<7&&(dy===0||dy===6))||(dy>=0&&dy<7&&(dx===0||dx===6))
      ||(dx>=2&&dx<5&&dy>=2&&dy<5) ? 1:0; } };
  finder(0,0); finder(size-7,0); finder(0,size-7);
  for(let i=8;i<size-8;i++){ m[6][i]=m[i][6]= i%2===0?1:0; }
  for(const cy of ALIGN[version]) for(const cx of ALIGN[version]){
    if((cx<9&&cy<9)||(cx>size-10&&cy<9)||(cx<9&&cy>size-10)) continue;
    for(let dy=-2;dy<3;dy++)for(let dx=-2;dx<3;dx++)
      m[cy+dy][cx+dx]= Math.max(Math.abs(dx),Math.abs(dy))!==1?1:0; }
  // reserve format areas
  for(let i=0;i<9;i++){ if(m[8][i]===null)m[8][i]=0; if(m[i][8]===null)m[i][8]=0; }
  for(let i=0;i<8;i++){ if(m[8][size-1-i]===null)m[8][size-1-i]=0;
    if(m[size-1-i][8]===null)m[size-1-i][8]=0; }
  m[size-8][8]=1; // dark module
  // data placement, mask 0: (x+y)%2==0 flip
  let bi=0;
  for(let right=size-1;right>=1;right-=2){
    if(right===6) right=5;
    for(let vert=0;vert<size;vert++) for(let j=0;j<2;j++){
      const x=right-j, upward=((right+1)&2)===0, y=upward?size-1-vert:vert;
      if(m[y][x]===null){ let bit=bi<finalBits.length?finalBits[bi++]:0;
        if((x+y)%2===0) bit^=1; m[y][x]=bit; } } }
  // format info: ECC M = 00, mask 0 => data 00000, BCH + mask 0x5412
  let rem=0; const fdata=0;
  for(let i=0;i<10;i++) rem=(rem<<1)^(((rem>>>9)&1)?0x537:0);
  const fbits=((fdata<<10)|rem)^0x5412;
  const fb=i=>(fbits>>>i)&1;
  for(let i=0;i<=5;i++) m[8][i]=fb(i);
  m[8][7]=fb(6); m[8][8]=fb(7); m[7][8]=fb(8);
  for(let i=9;i<15;i++) m[14-i][8]=fb(i);
  for(let i=0;i<8;i++) m[size-1-i][8]=fb(i);
  for(let i=8;i<15;i++) m[8][size-15+i]=fb(i);
  m[size-8][8]=1;
  return m;
}
export function qrSvg(text, px=420){
  const m=qrMatrix(text), n=m.length, q=4, cell=px/(n+q*2);
  let d='';
  m.forEach((row,y)=>row.forEach((v,x)=>{ if(v)
    d+=`M${((x+q)*cell).toFixed(2)} ${((y+q)*cell).toFixed(2)}h${cell.toFixed(2)}v${cell.toFixed(2)}h-${cell.toFixed(2)}z`; }));
  return `<svg width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" role="img" aria-label="Pairing QR code"><rect width="${px}" height="${px}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
