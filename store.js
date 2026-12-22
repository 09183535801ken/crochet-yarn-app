// On-device records: rules for stock and money, plus saving to IndexedDB.
const VERSION='1.1.0', DAY=864e5, now=()=>new Date(), day0=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate());
const ago=(n)=>{const d=day0(now());d.setDate(d.getDate()-n);return d};
const FLOW=['Pending','Confirmed','Preparing','Ready','Completed'], STN={Ready:'Ready for pickup/delivery'};
const TABLES=['mats','prods','custs','orders','moves','made','audit','photos'];
const PREFIX={mats:'M',prods:'P',custs:'C',orders:'ORD',moves:'TX',made:'PR',audit:'LOG',photos:'IMG'};
const NEWEST=['orders','moves','made','audit'];
const blank=()=>({cats:['Crochet Flowers','Flower Bouquets','Keychains','Handmade Accessories','Customized Products','Others'],
 mats:[],prods:[],custs:[],orders:[],moves:[],made:[],audit:[],photos:[],seq:{M:0,P:0,C:0,ORD:1000,TX:0,PR:0,LOG:0,IMG:0},backup:null,since:null});
let db=blank(), dirty=false;
const me='Admin';
const nid=k=>{dirty=true;return k+'-'+String(++db.seq[k]).padStart(k==='ORD'?4:3,'0')};
const by=(l,id)=>db[l].find(x=>x.id===id);
const log=t=>db.audit.unshift({id:nid('LOG'),t,who:me,at:now()});
const r2=n=>Math.round((n+Number.EPSILON)*100)/100;
// The only place stock ever changes, so every change leaves a history row.
function move(kind,id,type,q,why){
 const it=by(kind,id),prev=it.stock,next=r2(prev+q);
 if(!(next>=0))throw new Error('Not enough stock of '+(kind==='mats'?mname(it):it.name));
 it.stock=next;db.moves.unshift({id:nid('TX'),kind,item:id,name:kind==='mats'?mname(it):it.name,type,q:r2(q),prev,next,why,who:me,at:now()})}
const mname=m=>m.color?m.type+' – '+m.color:m.name;
const total=o=>r2(o.items.reduce((s,i)=>s+i.q*i.price,0)-(o.disc||0)+(o.extra||0));
const paid=o=>r2(o.pays.reduce((s,p)=>s+(p.void?0:p.amt),0));
const bal=o=>o.status==='Cancelled'?0:Math.max(0,r2(total(o)-paid(o)));
const payst=o=>bal(o)<=0?'Paid':paid(o)<=0?'Unpaid':'Partial';
const recipeCost=p=>r2(p.recipe.reduce((s,[m,q])=>s+by('mats',m).cost*q,0));
const canMake=p=>p.recipe.length?Math.min(...p.recipe.map(([m,q])=>Math.floor(by('mats',m).stock/q+1e-9))):0;
const level=x=>x.stock<=0?'Out':x.stock<=x.min?'Low':'In';

/* ---- saving ---- */
const metaRows=()=>[{id:'cats',v:db.cats},{id:'seq',v:db.seq},{id:'backup',v:db.backup},{id:'since',v:db.since}];
const Store={
 h:null,snap:new Map(),q:Promise.resolve(),
 open(){return new Promise((ok,no)=>{const r=indexedDB.open('crochet-yarn',1);
  r.onupgradeneeded=()=>{for(const t of[...TABLES,'meta'])r.result.createObjectStore(t,{keyPath:'id'})};
  r.onsuccess=()=>{this.h=r.result;this.h.onversionchange=()=>this.h.close();ok()};r.onerror=()=>no(r.error);r.onblocked=()=>no(new Error('blocked'))})},
 async load(){const tx=this.h.transaction([...TABLES,'meta']),get=t=>new Promise((ok,no)=>{const r=tx.objectStore(t).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
  const rows=await Promise.all([...TABLES,'meta'].map(get)),d=blank(),n=x=>+x.id.split('-')[1];
  TABLES.forEach((t,i)=>d[t]=rows[i].sort((a,b)=>NEWEST.includes(t)?n(b)-n(a):n(a)-n(b)));
  for(const m of rows.at(-1))if(['cats','seq','backup','since'].includes(m.id))d[m.id]=m.v;
  db=d;dirty=false;this.q=Promise.resolve();this.mark()},
 *rows(){for(const t of TABLES)for(const r of db[t])yield[t,r];for(const r of metaRows())yield['meta',r]},
 key:(t,r)=>t==='photos'?r.id:JSON.stringify(r), // photos never change once saved
 mark(){this.snap=new Map();for(const[t,r]of this.rows())this.snap.set(t+r.id,this.key(t,r))},
 // Everything one action changed goes in a single transaction: all of it is saved, or none.
 save(){if(!dirty)return this.q;dirty=false;
  const ch=[],next=new Map();for(const[t,r]of this.rows()){const k=t+r.id,j=this.key(t,r);next.set(k,j);if(this.snap.get(k)!==j)ch.push([t,t==='photos'?r:structuredClone(r)])}
  const gone=[...this.snap.keys()].filter(k=>!next.has(k));this.snap=next;
  return this.q=this.q.then(()=>new Promise((ok,no)=>{const tx=this.h.transaction([...TABLES,'meta'],'readwrite',{durability:'strict'});
   for(const[t,r]of ch)tx.objectStore(t).put(r);
   for(const k of gone){const t=TABLES.find(t=>k.startsWith(t));if(t)tx.objectStore(t).delete(k.slice(t.length))}
   tx.oncomplete=()=>ok();tx.onerror=tx.onabort=()=>no(tx.error||new Error('save failed'))}))},
 replace(d){return new Promise((ok,no)=>{const tx=this.h.transaction([...TABLES,'meta'],'readwrite',{durability:'strict'});
  for(const t of TABLES){const s=tx.objectStore(t);s.clear();for(const r of d[t])s.put(r)}
  const m=tx.objectStore('meta');for(const k of['cats','seq','backup','since'])m.put({id:k,v:d[k]});
  tx.oncomplete=()=>ok();tx.onerror=tx.onabort=()=>no(tx.error)}).then(()=>this.load())},
 meta(id,v){return new Promise((ok,no)=>{const tx=this.h.transaction('meta',v===undefined?'readonly':'readwrite'),s=tx.objectStore('meta'),r=v===undefined?s.get(id):s.put({id,v});tx.oncomplete=()=>ok(v===undefined?r.result?.v:v);tx.onerror=tx.onabort=()=>no(tx.error)})}
};

/* ---- backup file ---- */
function backupText(){const d={};for(const t of TABLES)d[t]=db[t];return JSON.stringify({app:'crochet-yarn',format:1,version:VERSION,at:now(),cats:db.cats,seq:db.seq,since:db.since,...d})}
function readBackup(text){
 let j;try{j=JSON.parse(text,(k,v)=>['at','up','due','done','since'].includes(k)&&typeof v==='string'?new Date(v):v)}catch{throw new Error('That file is not a Crochet Yarn? backup.')}
 if(j?.app!=='crochet-yarn'||j.format!==1)throw new Error('That file is not a Crochet Yarn? backup.');
 const bad=()=>{throw new Error('This backup file is damaged, so nothing was changed.')},num=(...a)=>a.every(Number.isFinite)||bad(),d=blank();
 for(const t of TABLES){if(!Array.isArray(j[t]))bad();const seen=new Set();for(const r of j[t]){if(!new RegExp('^'+PREFIX[t]+'-\\d+$').test(r?.id)||seen.has(r.id))bad();seen.add(r.id);if(r.at!==undefined&&isNaN(r.at))bad()}d[t]=j[t]}
 const has=(t,id)=>d[t].some(x=>x.id===id)||bad(),hex=/^#[0-9a-f]{6}$/i;
 for(const m of d.mats){num(m.stock,m.min,m.cost);if(m.hex&&!hex.test(m.hex))bad()}
 for(const p of d.photos)if(!/^data:image\/(jpeg|png|webp);base64,[\w+/=]+$/.test(p.src))bad();
 for(const p of d.prods){num(p.stock,p.min,p.price);if(!Array.isArray(p.art)||!p.art.slice(1).every(c=>c==null||hex.test(c))||!Array.isArray(p.recipe))bad();p.recipe.forEach(([m,q])=>{has('mats',m);num(q)});if(p.photo)has('photos',p.photo)}
 for(const o of d.orders){if(![...FLOW,'Cancelled'].includes(o.status)||!Array.isArray(o.items)||!Array.isArray(o.pays)||!Array.isArray(o.hist)||isNaN(o.due))bad();has('custs',o.cust);o.items.forEach(i=>{has('prods',i.p);num(i.q,i.price,i.cost)});o.pays.forEach(p=>num(p.amt))}
 for(const m of d.moves)num(m.q,m.prev,m.next);for(const m of d.made)num(m.q,m.cost);
 if(!Array.isArray(j.cats)||!j.cats.every(c=>typeof c==='string'))bad();d.cats=j.cats;
 for(const k in d.seq)d.seq[k]=Math.max(d.seq[k],...d[Object.keys(PREFIX).find(t=>PREFIX[t]===k)].map(r=>+r.id.split('-')[1]),0);
 d.since=j.since||null;d.backup=j.at||now();d.made_at=j.at;return d}

/* ---- PIN ---- */
const hexs=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
async function hashPin(pin,salt){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);return hexs(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations:250000},k,256))}
const rnd=n=>hexs(crypto.getRandomValues(new Uint8Array(n)));
const Lock={
 async set(pin){const A='ABCDEFGHJKMNPQRSTUVWXYZ23456789',code=[...crypto.getRandomValues(new Uint8Array(12))].map(x=>A[x%A.length]).join(''),s=rnd(16),s2=rnd(16);
  await Store.meta('lock',{s,h:await hashPin(pin,s),s2,h2:await hashPin(code,s2),fails:0,until:0});return code.match(/.{4}/g).join('-')},
 async check(text,recovery){const l=await Store.meta('lock');const wait=l.until-Date.now();if(wait>0)return{wait:Math.ceil(wait/1000)};
  const v=recovery?text.toUpperCase().replace(/[^A-Z0-9]/g,''):text,ok=await hashPin(v,recovery?l.s2:l.s)===(recovery?l.h2:l.h);
  l.fails=ok?0:l.fails+1;l.until=!ok&&l.fails>=5?Date.now()+3e4*2**Math.min(l.fails-5,5):0;await Store.meta('lock',l);return{ok,wait:l.until?Math.ceil((l.until-Date.now())/1000):0}}
};
