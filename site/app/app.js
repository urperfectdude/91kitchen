import { DISHES, NUTRIENTS } from '../js/dishes.js';
import { AREAS, nearest } from '../js/areas.js';
import { CHEF } from '../js/chef.js';
import { SL, SN, WIN, POR, MENU, PLANS, planTotal, useDishes, iso, pd, addD, today, pad } from '../js/menu.js';
import { install } from '../js/pwa.js';

const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// LIVE: the Droplet build, backed by /api. Otherwise everything is simulated in this browser (GitHub Pages).
const LIVE=document.documentElement.dataset.backend==='api';
const ME='Aarav M.';
const isMine=o=>LIVE?o.mine:o.cust===ME;
const preview=()=>!LIVE||S.payments==='simulated';
const fd=s=>pd(s).toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
const rel=s=>{const k=Math.round((pd(s)-today())/864e5);return k===0?'Today':k===1?'Tomorrow':k===-1?'Yesterday':fd(s)};
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const t12=hm=>{let[h,m]=hm.split(':').map(Number);const ap=h>=12?'PM':'AM';h=h%12||12;return `${h}:${pad(m)} ${ap}`};

// ---- thali illustration
const f=n=>n.toFixed(1);
const shadow=(x,y,r)=>`<circle cx="${f(x+2)}" cy="${f(y+3)}" r="${f(r)}" fill="#000" opacity=".18"/>`;
const katori=(x,y,r,c)=>shadow(x,y,r)+`<circle cx="${x}" cy="${y}" r="${r}" fill="url(#gSteel)" stroke="#949ba4" stroke-width=".8"/><circle cx="${x}" cy="${y}" r="${f(r*.78)}" fill="${c}"/><ellipse cx="${f(x-r*.3)}" cy="${f(y-r*.32)}" rx="${f(r*.3)}" ry="${f(r*.14)}" fill="#fff" opacity=".4"/>`;
const mound=(x,y,r,c)=>shadow(x,y,r)+`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="rgba(0,0,0,.12)"/><ellipse cx="${f(x-r*.25)}" cy="${f(y-r*.3)}" rx="${f(r*.5)}" ry="${f(r*.3)}" fill="#fff" opacity=".35"/>`+[[.2,.1],[-.3,.25],[.35,-.25],[-.05,-.4],[.05,.45]].map(([a,b])=>`<circle cx="${f(x+a*r)}" cy="${f(y+b*r)}" r="1.8" fill="#4c8b2b"/>`).join('');
const roti=(x,y,r,c)=>`<ellipse cx="${f(x+4)}" cy="${f(y+4)}" rx="${r}" ry="${f(r*.9)}" fill="#000" opacity=".15"/><ellipse cx="${f(x+3)}" cy="${f(y+2)}" rx="${r}" ry="${f(r*.9)}" fill="#c98f43"/><ellipse cx="${x}" cy="${y}" rx="${r}" ry="${f(r*.9)}" fill="${c}" stroke="#b98034"/>`+[[.3,-.2],[-.35,.15],[.1,.4],[-.1,-.45],[.45,.25]].map(([a,b])=>`<circle cx="${f(x+a*r)}" cy="${f(y+b*r)}" r="${f(r*.07)}" fill="#9c5d22" opacity=".55"/>`).join('');
function thali(items){
  const isMain=i=>i[2]==='c'||i[2]==='r';
  const mains=items.filter(isMain),first=mains.shift();
  const q=[...items.filter(i=>i[2]==='b'),...mains,...items.filter(i=>i[2]==='s')];
  const slots=[[62,60,24],[114,44,22],[156,84,22],[154,136,17],[122,166,15]];
  const draw=([,c,t],x,y,r)=>t==='r'?roti(x,y,r,c):t==='c'?mound(x,y,r,c):katori(x,y,r,c);
  let g=first?draw(first,82,124,40):'';
  q.slice(0,5).forEach((it,i)=>{const[x,y,r]=slots[i];g+=draw(it,x,y,r)});
  return `<svg class="thali" viewBox="0 0 200 200" role="img" aria-label="${esc('Thali with '+items.map(i=>i[0]).join(', '))}"><circle cx="105" cy="108" r="93" fill="#000" opacity=".14"/><circle cx="100" cy="100" r="94" fill="url(#gSteel)"/><circle cx="100" cy="100" r="82" fill="url(#gPlate)" stroke="#a3aab3"/><path d="M40 52a75 75 0 0 1 40-30" stroke="#fff" stroke-width="3" opacity=".6" fill="none" stroke-linecap="round"/>${g}</svg>`;
}
const pic=m=>m.photo||m.img?`<img src="${esc(m.photo||m.img)}" width="900" height="1200" decoding="sync" alt="${esc(m.n)}">`:thali(m.it);
const nut=m=>m.mac?`<div class="nut"><div class="nh"><span class="hw" style="font-size:17px">Nutrition per portion</span><b>${m.kcal} kcal</b></div>${NUTRIENTS.map(([l,max,c],i)=>`<div class="nr"><span>${l}</span><i><b style="width:${Math.min(100,m.mac[i]/max*100)}%;background:${c}"></b></i><em>${m.mac[i]}g</em></div>`).join('')}<small class="hint" style="margin:0">Sample values</small></div>`:'';
const logo=s=>`<span class="wm" style="font-size:${Math.round(s*0.55)}px"><span>91</span>kitchen</span>`;
const ico=p=>`<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const IC={menu:'<path d="M3 12h18a9 9 0 0 1-18 0zM8 8c0-2 2-2 2-4M13 8c0-2 2-2 2-4"/>',plans:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',orders:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',acct:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',edit:'<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'};

// ---- state
const PAY=[['gpay','Google Pay','UPI'],['phonepe','PhonePe','UPI'],['paytm','Paytm','UPI'],['card','Credit or debit card','Visa, Mastercard, RuPay'],['nb','Netbanking','All major banks']];
const payName=id=>{const p=PAY.find(x=>x[0]===id)||PAY[0];return p[2]==='UPI'?p[1]+' UPI':p[1]};
const ST={placed:'Awaiting chef',accepted:'Accepted',preparing:'Preparing',out:'Out for delivery',delivered:'Delivered',cancelled:'Cancelled · refunded',declined:'Declined · refunded'};
const DEAD=['cancelled','declined'];
function seed(){
  const o=[];let id=1001;const t=today();
  const add=(off,s,cust,qty,status,x={})=>{const d=iso(addD(t,off));const m=MENU[s][pd(d).getDay()];o.push({demo:true,id:'91K-'+(id++),cust,date:d,slot:s,qty,amt:Math.round(m.p*qty*1.05),status,pay:x.pay||'Google Pay UPI',at:Date.now()-864e5*Math.max(1,2-off),...x})};
  const others=['Neha K.','Rohit S.','Fatima A.','Vikram P.','Ishita R.','Kabir D.','Meera J.','Arjun T.'];
  for(let off=-6;off<0;off++)SL.forEach((s,j)=>others.slice(0,3+((off+j+9)%4)).forEach((c,k)=>add(off,s,c,1+(k%2),'delivered')));
  add(-6,'lunch',ME,1,'delivered');add(-5,'dinner',ME,2,'delivered');
  add(-3,'lunch',ME,1,'declined',{refund:'Chef ran short of rajma, so this one was declined.'});
  add(-2,'breakfast',ME,1,'delivered');add(-1,'lunch',ME,1,'delivered');
  add(-2,'dinner','Neha K.',1,'cancelled');
  add(0,'dinner',ME,1,'out');add(0,'dinner','Neha K.',2,'out');add(0,'dinner','Rohit S.',1,'preparing');add(0,'dinner','Arjun T.',1,'preparing');
  add(1,'lunch',ME,1,'accepted');add(2,'dinner',ME,2,'placed');
  [['breakfast','Fatima A.',1,'placed'],['breakfast','Meera J.',2,'accepted'],['breakfast','Kabir D.',1,'placed'],['lunch','Neha K.',2,'placed'],['lunch','Rohit S.',1,'accepted'],['lunch','Ishita R.',1,'placed'],['lunch','Vikram P.',3,'accepted'],['lunch','Arjun T.',2,'placed'],['dinner','Vikram P.',3,'placed'],['dinner','Kabir D.',1,'accepted'],['dinner','Meera J.',2,'placed']].forEach(([s,c,q,st])=>add(1,s,c,q,st,{pay:q>1?'PhonePe UPI':'Google Pay UPI'}));
  add(2,'lunch','Neha K.',2,'placed');add(2,'lunch','Fatima A.',1,'placed');add(3,'lunch','Rohit S.',1,'placed');add(3,'breakfast','Ishita R.',1,'placed');
  return o;
}
const fresh=()=>({v:4,chef:CHEF,areas:AREAS,role:'customer',ctab:'menu',day:0,slot:'breakfast',cart:[],orders:LIVE?[]:seed(),plansOn:[],cut:{breakfast:'20:00',lunch:'21:00',dinner:'21:00'},ahead:7,paused:false,closed:{},edits:{},ktab:'orders',kday:1,kmday:0,kslot:'breakfast',authed:false,otp:false,otab:'up',addr:LIVE?{line:'',area:null}:{line:'Flat 402, B wing',area:1},payM:'gpay',plan:{type:'weekly',slots:['breakfast'],start:0},remind:true,seq:1200});
let S=fresh();

// Saved per deployment path, because every github.io project shares one localStorage.
const STORE='91kitchen:'+new URL('../',location.href).pathname;
const KEEP=['v','chef','dishes','cart','payM','plan','edits','closed','booked','cut','ahead','areas','paused','payments']; // nothing personal stays on the device
const save=()=>{try{localStorage.setItem(STORE,JSON.stringify({...(LIVE?Object.fromEntries(KEEP.map(k=>[k,S[k]])):S),authed:false,otp:false,savedOn:iso(today())}))}catch(e){console.warn('Could not save',e)}};
function load(){
  try{
    const d=JSON.parse(localStorage.getItem(STORE));
    if(!d||d.v!==4||(!LIVE&&!Array.isArray(d.orders))||!Array.isArray(d.cart))return;
    S={...fresh(),...d,role:'customer',ctab:'menu'};if(!LIVE)S.chef=CHEF;if(S.dishes)useDishes(S.dishes);
    // Sample orders are dated relative to today, so refresh them when the day changes. The visitor's own stay.
    if(!LIVE&&d.savedOn!==iso(today()))S.orders=[...seed(),...d.orders.filter(o=>!o.demo)];
    S.cart=S.cart.filter(c=>c.key.split('|')[0]>iso(today()));
  }catch(e){console.warn('Starting fresh',e);S=fresh()}
}

// ---- model
const days=()=>Array.from({length:S.ahead},(_,i)=>iso(addD(today(),i+1)));
const live=o=>!DEAD.includes(o.status);
const okey=o=>o.date+'|'+o.slot+(o.dish?'|'+o.dish:'');
const sameSlot=(a,b)=>a.split('|').slice(0,2).join()===b.split('|').slice(0,2).join();
const booked=key=>LIVE?S.booked?.[key.split('|').slice(0,2).join('|')]||0:S.orders.filter(o=>sameSlot(okey(o),key)&&live(o)).reduce((a,o)=>a+o.qty,0);
// A key is "date|slot" for the plate of the day, or "date|breakfast|dish" for another dish on the breakfast menu.
// Both draw on the same number of plates the kitchen cooks for that slot.
function meal(key){
  const[d,s,dish]=key.split('|'),sk=d+'|'+s,e=S.edits[sk]||{};
  const own=dish&&MENU.breakfast.find(x=>x.id===dish);
  const m={...(own||{...MENU[s][pd(d).getDay()],...e}),key,sk,date:d,slot:s};
  m.portions=e.portions??POR[s];m.booked=booked(sk);m.left=Math.max(0,m.portions-m.booked);return m;
}
const dishKey=(d,id)=>d+'|breakfast'+(MENU.breakfast[pd(d).getDay()].id===id?'':'|'+id);
const slotInCart=key=>S.cart.filter(c=>sameSlot(c.key,key)).reduce((a,c)=>a+c.qty,0);
const cutAt=(d,s)=>{const[h,mi]=S.cut[s].split(':').map(Number);const x=pd(d);return new Date(x.getFullYear(),x.getMonth(),x.getDate()-1,h,mi)};
const cutLabel=(d,s)=>{const c=iso(cutAt(d,s));const r=rel(c);return `${t12(S.cut[s])} ${r==='Today'?'tonight':r==='Tomorrow'?'tomorrow':'on '+fd(c)}`};
function status(m){
  if(S.paused)return['paused','The kitchen has paused new orders for now.'];
  if(S.closed[m.sk])return['closed','Chef isn’t taking orders for this meal.'];
  if(Date.now()>=cutAt(m.date,m.slot))return['cutoff',`Pre-orders closed at ${t12(S.cut[m.slot])}.`];
  if(m.left<=0)return['soldout','All plates are booked. Try another day.'];
  return['open',''];
}
const dur=ms=>{if(ms<=0)return'closed';const d=Math.floor(ms/864e5),h=Math.floor(ms%864e5/36e5),m=Math.floor(ms%36e5/6e4);return d?`${d}d ${h}h`:h?`${h}h ${m}m`:`${m}m`};
const inCart=key=>S.cart.find(c=>c.key===key);
const cartN=()=>S.cart.reduce((a,c)=>a+c.qty,0);
const cartSub=()=>S.cart.reduce((a,c)=>a+meal(c.key).p*c.qty,0);
const canCancel=o=>['placed','accepted'].includes(o.status)&&Date.now()<cutAt(o.date,o.slot);
const vg=m=>`<span class="vg${m.nv?' nv':''}" role="img" aria-label="${m.nv?'Non-veg':'Veg'}"></span>`;
const pill=s=>`<span class="pill p-${s}">${ST[s]}</span>`;
const spice=n=>'Spice '+['mild','medium','hot'][n-1];

// ---- customer
function cust(){
  const v={menu:cMenu,plans:cPlans,orders:cOrders,account:cAcct,cart:cCart}[S.ctab]();
  return `<div class="phone"><div class="main">${v}</div>${S.cart.length&&S.ctab!=='cart'?`<button class="cartbar" data-act="tab" data-t="cart"><span>${cartN()} ${cartN()>1?'meals':'meal'} · ${inr(cartSub())}</span><span>View cart →</span></button>`:''}${cnav()}</div>`;
}
function cnav(){
  const up=S.orders.filter(o=>isMine(o)&&live(o)&&o.status!=='delivered').length;
  return `<nav class="nav" aria-label="Customer">${[['menu','Menu',IC.menu],['plans','Plans',IC.plans],['orders','Orders',IC.orders],['account','Account',IC.acct]].map(([t,n,i])=>`<button data-act="tab" data-t="${t}" aria-pressed="${S.ctab===t||(t==='menu'&&S.ctab==='cart')}">${ico(i)}${n}${t==='orders'&&up?`<em>${up}</em>`:''}</button>`).join('')}</nav>`;
}
function cMenu(){
  const ds=days();if(S.day>=ds.length)S.day=0;
  const d=ds[S.day],key=d+'|'+S.slot,m=meal(key),[st,why]=status(m),c=inCart(key);
  const cta=st!=='open'?`<div class="closed">${why}</div>`:c?`<div class="step"><button data-act="dec" data-k="${key}" aria-label="Remove one">−</button><b>${c.qty} in cart · ${inr(m.p*c.qty)}</b><button data-act="inc" data-k="${key}" aria-label="Add one">+</button></div>`:`<button class="btn" data-act="inc" data-k="${key}">Add to cart · ${inr(m.p)}</button>`;
  return `<section class="hero">
    <div class="hrow"><button class="loc" data-act="${myArea()?'tab':'locate'}" data-t="account">${ico('<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>')} ${myArea()?esc(myArea().name):'Find my society'}</button><span class="hw" style="font-size:18px">${LIVE?(S.user?.name?'Hi, '+esc(S.user.name.split(' ')[0]):''):'Hi, Aarav'}</span></div>
    <p class="hw eb">${S.slot==='breakfast'?'Ghar ka nashta, a day ahead':'Homely food, a day ahead'} <svg width="30" height="18" viewBox="0 0 34 20" fill="none" aria-hidden="true"><path d="M2 6c8-4 18-4 26 6M28 12l-1-7M28 12l-7 0" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></p>
    <h1>${rel(d)}’s <span class="hl">${SN[S.slot].toLowerCase()}</span>, made fresh that morning</h1>
    <span class="cd"><i></i>${st==='cutoff'?'Pre-orders closed':`Closes in <b data-cd="${+cutAt(d,S.slot)}"></b> · ${cutLabel(d,S.slot)}`}</span>
  </section>
  <div class="dates scroll" role="group" aria-label="Day">${ds.map((x,i)=>{const dt=pd(x);return `<button data-act="day" data-i="${i}" aria-pressed="${i===S.day}"><small>${i===0?'Tmrw':dt.toLocaleDateString('en-IN',{weekday:'short'})}</small><b>${dt.getDate()}</b></button>`}).join('')}</div>
  <div class="seg" role="group" aria-label="Meal">${SL.map(s=>`<button data-act="slot" data-s="${s}" aria-pressed="${S.slot===s}">${SN[s]}<small>${WIN[s].split('–')[0]}${s==='breakfast'?' AM':s==='lunch'?' PM':' PM'}</small></button>`).join('')}</div>
  <article class="meal">
    <button class="pic" data-act="detail" data-k="${key}" aria-label="See what’s in ${esc(m.n)}">${pic(m)}<span class="left${m.left<=5?' low':''}">${m.left} of ${m.portions} plates left</span></button>
    <div class="mb">
      <div class="mt">${vg(m)}<h2>${esc(m.n)}</h2><span class="pr">${inr(m.p)}</span></div>
      ${m.mr?`<p class="hw" style="margin:2px 0 0;font-size:18px">${esc(m.mr)}</p>`:''}<p>${esc(m.note)}</p>
      <ul class="chips">${m.it.map(i=>`<li><i style="background:${esc(i[1])}"></i>${esc(i[0])}</li>`).join('')}</ul>
      <div class="meta"><span>${m.kcal} kcal</span><span>${spice(m.sp)}</span><span>Arrives ${WIN[S.slot]}</span></div>
      ${nut(m)}<div class="bar" title="${m.booked} booked"><i style="width:${Math.min(100,m.booked/m.portions*100)}%"></i></div>
      ${cta}
    </div>
  </article>
  ${S.slot==='breakfast'?others(d):''}
  <section class="chefc"><div class="av">${ico('<path d="M6 13a4 4 0 0 1 1-7.9 5 5 0 0 1 10 0A4 4 0 0 1 18 13v7H6zM6 17h12"/>')}</div><div><b>Cooked by Chef ${esc(S.chef.name)}</b><p>${S.chef.about?esc(S.chef.about):'Every plate made fresh the morning of delivery, with its nutrients calculated.'}</p>${mapLink()}</div></section>
  <section class="how"><p class="hw" style="margin:0 0 2px;font-size:18px">Why a day early?</p><h3>Zero leftovers. That’s the whole idea.</h3><ol>
    <li><b>1</b>Book and pay by ${t12(S.cut[S.slot])} the night before.</li>
    <li><b>2</b>Chef shops and cooks only the plates that were booked, so nothing goes to waste.</li>
    <li><b>3</b>Our own rider brings it warm in your ${SN[S.slot].toLowerCase()} window.</li></ol></section>
  <p class="sample">${LIVE?'Nutrition values are samples.':'Breakfast photos are real; prices, nutrition and lunch and dinner menus are samples.'}</p>`;
}
const myArea=()=>S.areas.find(a=>a.id===S.addr.area);
const addrFields=id=>`<label class="fld"><span>Society</span><select id="area${id}" data-ch="area"><option value="">Choose your society</option>${S.areas.map(a=>`<option value="${a.id}" ${a.id===S.addr.area?'selected':''}>${esc(a.name)}</option>`).join('')}</select></label>
    <button class="btn sm ghost" data-act="locate">${ico('<circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>')}Use my location</button>
    <label class="fld"><span>Flat and wing</span><input id="addr${id}" data-ch="addr" maxlength="300" autocomplete="address-line1" placeholder="Flat 402, B wing" value="${esc(S.addr.line)}"></label>
    <p class="hint">${myArea()?`<span class="okt">✓ We deliver here</span>, free. ${esc(myArea().address)}, ${esc(myArea().pincode)}.`:'We deliver only inside '+S.areas.map(a=>esc(a.name)).join(', ')+' for now.'}</p>`;
// The position is used here and then dropped. It is never sent to the server.
const position=()=>new Promise((ok,no)=>navigator.geolocation?navigator.geolocation.getCurrentPosition(p=>ok({lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy}),no,{enableHighAccuracy:true,timeout:15000,maximumAge:60000}):no());
async function saveAreaHere(a){
  if(!a.name||!a.address||!/^[1-9]\d{5}$/.test(a.pincode))return toast('Fill in the society, its address and pincode.');
  toast('Finding you…');
  const here=await position().catch(()=>null);
  if(!here)return toast('We couldn’t get your location. Allow it in the browser and try again.');
  if(here.accuracy>150)return toast('The location isn’t precise enough. Try again outdoors.');
  const n={...a,lat:here.lat,lng:here.lng};
  if(LIVE)return call('kitchen/area',n,`Saved ${a.name}.`);
  S.areas=a.id?S.areas.map(x=>x.id===a.id?n:x):[...S.areas,{...n,id:Math.max(0,...S.areas.map(x=>x.id))+1}];render();toast(`Saved ${a.name}.`);
}
async function locate(){
  toast('Finding you…');
  const here=await position().catch(()=>null);
  if(!here)return toast('We couldn’t get your location. Choose your society from the list.');
  const n=nearest(S.areas,here);
  if(n?.inside){S.addr.area=n.area.id;render();saveAddr();return toast(`You’re at ${n.area.name}. We deliver here.`)}
  const km=n&&(n.away<1000?Math.round(n.away/10)*10+' m':(n.away/1000).toFixed(n.away<1e4?1:0)+' km');
  sheet(`<h3>We don’t deliver where you are yet</h3><p class="hint">${n?`The nearest society we serve is ${esc(n.area.name)}, about ${km} away.`:'No delivery areas are open right now.'}</p>${n?`<button class="btn" data-act="pickarea" data-id="${n.area.id}">Deliver to ${esc(n.area.name)}</button>`:''}<button class="btn ghost" data-act="close" style="margin-top:8px">Close</button>`);
}
const mapLink=()=>S.areas[0]?.map?`<p><a href="${esc(S.areas[0].map)}" target="_blank" rel="noopener" style="color:var(--ink);font-weight:600">Delivering in ${esc(S.areas[0].name)}, New Panvel</a></p>`:'';
function others(d){
  const today=meal(d+'|breakfast').id;
  return `<section class="more"><p class="hw" style="margin:0;font-size:18px">Something else?</p><h3>Also on the breakfast menu</h3>${DISHES.filter(x=>x.id!==today).map(x=>{const k=dishKey(d,x.id),m=meal(k),c=inCart(k),open=status(m)[0]==='open';
    return `<div class="line"><button class="mini" data-act="detail" data-k="${k}" aria-label="See what’s in ${esc(m.n)}">${pic(m).replace('.webp','-480.webp')}</button><div class="grow"><b>${esc(m.n)}</b><small>${inr(m.p)} · ${m.kcal} kcal · ${m.mac[0]}g protein</small></div>${c?`<div class="step sm"><button data-act="dec" data-k="${k}" aria-label="Remove one ${esc(m.n)}">−</button><b>${c.qty}</b><button data-act="inc" data-k="${k}" aria-label="Add one ${esc(m.n)}">+</button></div>`:`<button class="btn sm" data-act="inc" data-k="${k}" aria-label="Add ${esc(m.n)}" ${open?'':'disabled'}>Add</button>`}</div>`}).join('')}</section>`;
}
function cCart(){
  if(!S.cart.length)return `<div class="pt"><h1>Your cart</h1></div><div class="empty"><h3>Nothing booked yet</h3><p>Pick a day and meal to pre-order.</p><button class="btn" data-act="tab" data-t="menu">Browse the menu</button></div>`;
  const sub=cartSub(),gst=sub*.05,ok=!!myArea();
  return `<div class="pt"><h1>Your cart</h1><p>${cartN()} ${cartN()>1?'meals':'meal'} ${(n=>n>1?`across ${n} days`:'on '+fd(S.cart[0].key.split('|')[0]))(new Set(S.cart.map(c=>c.key.split('|')[0])).size)}</p></div>
  <div class="box">${S.cart.map(c=>{const m=meal(c.key),[st,why]=status(m);return `<div class="line"><div class="mini">${pic(m)}</div><div class="grow"><b>${esc(m.n)}</b><small>${rel(m.date)} · ${SN[m.slot]} · ${inr(m.p)}</small>${st!=='open'?`<small class="bad"><br>${why}</small>`:''}</div><div class="step sm"><button data-act="dec" data-k="${c.key}" aria-label="Remove one">−</button><b>${c.qty}</b><button data-act="inc" data-k="${c.key}" aria-label="Add one">+</button></div></div>`}).join('')}</div>
  <div class="box"><h3>Deliver to</h3>${addrFields('')}</div>
  <div class="box"><h3>Pay now</h3><div class="opts">${PAY.map(p=>`<button class="opt" data-act="paym" data-p="${p[0]}" aria-pressed="${S.payM===p[0]}"><span class="dot"></span><span class="grow"><b>${p[1]}</b><small>${p[2]}</small></span></button>`).join('')}</div>
    <p class="hint">${preview()?'<b>Preview: no money is taken.</b> ':''}All orders are prepaid. Cancel before the cutoff, or if the chef declines, and the full amount goes back to the same UPI or card automatically.</p></div>
  <div class="box"><div class="row"><span>Meals</span><span>${inr(sub)}</span></div><div class="row"><span>GST (5%)</span><span>${inr(gst)}</span></div><div class="row"><span>Delivery</span><span class="okt">Free</span></div><div class="row tot"><span>To pay</span><span>${inr(sub+gst)}</span></div></div>
  <div style="padding:4px 16px 16px"><button class="btn" data-act="pay" ${ok?'':'disabled'}>Pay ${inr(sub+gst)} with ${PAY.find(p=>p[0]===S.payM)[1]}</button></div>`;
}
function planCalc(){
  const P=PLANS[S.plan.type],ds=days(),start=ds[Math.min(S.plan.start,ds.length-1)];let sub=0,n=0;
  for(let i=0;i<P.days;i++){const d=iso(addD(pd(start),i));S.plan.slots.forEach(s=>{sub+=MENU[s][pd(d).getDay()].p;n++})}
  const disc=sub*P.disc,gst=(sub-disc)*.05;return{P,start,sub,n,disc,gst,tot:planTotal(sub,S.plan.type)};
}
function cPlans(){
  const c=planCalc(),ds=days();
  const wk=[0,0,0,0];let kc=0;MENU.breakfast.forEach(m=>{kc+=m.kcal;m.mac.forEach((g,i)=>wk[i]+=g)});
  const totals=S.plan.slots.includes('breakfast')?`<div class="box"><h3>Your week, added up</h3><p class="hint">Seven breakfasts, one portion a day. Sample values.</p><div class="row"><span>Energy</span><b>${kc.toLocaleString('en-IN')} kcal</b></div>${NUTRIENTS.map(([l],i)=>`<div class="row"><span>${l}</span><b>${wk[i]}g</b></div>`).join('')}</div>`:'';
  const mine=S.plansOn.filter(p=>!LIVE||p.mine).map(p=>`<div class="line"><div class="mini">${ico(IC.plans)}</div><div class="grow"><b>${PLANS[p.type].n} · ${p.slots.map(s=>SN[s]).join(' + ')}</b><small>From ${fd(p.start)} · ${p.status==='active'?'Active':'Cancelled'}</small></div>${p.status==='active'?`<button class="btn sm ghost" data-act="planoff" data-id="${p.id}">Cancel</button>`:''}</div>`).join('');
  return `<div class="pt"><h1>Meal plans</h1><p>Set it once and home food keeps coming. Skip any day before its cutoff and that day is refunded to source.</p></div>
  ${mine?`<div class="box"><h3>Your plans</h3>${mine}</div>`:''}
  <div class="plans" role="group" aria-label="Plan">${Object.entries(PLANS).map(([k,p])=>`<button class="plan" data-act="ptype" data-p="${k}" aria-pressed="${S.plan.type===k}"><b>${p.n}</b><small>${p.sub}</small><em>${p.tag}</em></button>`).join('')}</div>
  <div class="box"><h3>Which meals?</h3><div class="opts">${SL.map(s=>{const a=Math.round(MENU[s].reduce((x,m)=>x+m.p,0)/7);return `<button class="opt" data-act="pslot" data-s="${s}" aria-pressed="${S.plan.slots.includes(s)}"><span class="dot"></span><span class="grow"><b>${SN[s]}</b><small>${WIN[s]} · about ${inr(a)} a meal</small></span></button>`}).join('')}</div>
    <label class="fld"><span>Start on</span><select id="pstart" data-ch="pstart">${ds.map((d,i)=>`<option value="${i}" ${i===S.plan.start?'selected':''}>${rel(d)==='Tomorrow'?'Tomorrow, ':''}${fd(d)}</option>`).join('')}</select></label></div>
  ${totals}<div class="box">${c.n?`<div class="row"><span>${c.n} meals × menu price</span><span>${inr(c.sub)}</span></div>${c.disc?`<div class="row okt"><span>${c.P.tag}</span><span>−${inr(c.disc)}</span></div>`:''}<div class="row"><span>GST (5%)</span><span>${inr(c.gst)}</span></div><div class="row tot"><span>${S.plan.type==='daily'?'Charged each day, about':'Pay now'}</span><span>${inr(c.tot)}</span></div>`:'<p class="hint">Pick at least one meal.</p>'}
  <p class="hint">${S.plan.type==='daily'?'Each evening before the cutoff we book tomorrow’s meal and debit it through a UPI Autopay mandate. Pause or stop anytime.':'Menu changes daily; you get whatever the chef cooks that day. Plates are reserved for you, so plans never sell out.'}</p></div>
  <div style="padding:4px 16px 16px"><button class="btn" data-act="subscribe" ${c.n?'':'disabled'}>${S.plan.type==='daily'?'Set up UPI Autopay':'Pay '+inr(c.tot)+' & start'}</button></div>`;
}
function ocard(o,me=true){
  const m=meal(okey(o)),i={placed:0,accepted:1,preparing:2,out:3,delivered:4}[o.status];
  const steps=['Paid','Accepted','Cooking','On the way','Delivered'];
  return `<article class="oc"><div class="top"><div class="mini">${pic(m)}</div><div class="grow"><b>${esc(m.n)}${o.qty>1?' ×'+o.qty:''}</b><small>${rel(o.date)} · ${SN[o.slot]} · ${WIN[o.slot]}</small><br>${pill(o.status)}</div><b class="disp" style="font-size:20px">${inr(o.amt)}</b></div>
  ${i!==undefined&&o.status!=='delivered'?`<div class="tl">${steps.map((s,j)=>`<div class="${j<=i?'on':''}">${s}</div>`).join('')}</div>${o.status==='placed'?`<p class="hint">Chef confirms after ${t12(S.cut[o.slot])} cutoff.</p>`:''}${o.status==='out'?`<p class="hint">${LIVE?'Your rider':'Ramesh'} is on the way with your food.</p>`:''}`:''}
  ${DEAD.includes(o.status)?`<div class="refund">${inr(o.amt)} ${o.refunded==='pending'?'is on its way back':'refunded'} to your ${esc(o.pay)}.${o.refund?' '+esc(o.refund):''}</div>`:''}
  <div class="acts"><small class="hint" style="flex:1">${esc(o.id)} · paid with ${esc(o.pay)}${o.plan?' · plan':''}</small>${me&&canCancel(o)?`<button class="btn sm warn" data-act="cancel" data-id="${o.id}">Cancel</button>`:''}${me&&o.status==='delivered'?`<button class="btn sm ghost" data-act="again" data-s="${o.slot}">Order again</button>`:''}</div></article>`;
}
function cOrders(){
  const t=iso(today()),mine=S.orders.filter(isMine);
  const up=mine.filter(o=>live(o)&&o.status!=='delivered'&&o.date>=t).sort((a,b)=>(a.date+SL.indexOf(a.slot)).localeCompare(b.date+SL.indexOf(b.slot)));
  const past=mine.filter(o=>!up.includes(o)).sort((a,b)=>b.date.localeCompare(a.date)||SL.indexOf(b.slot)-SL.indexOf(a.slot));
  const list=S.otab==='up'?up:past,spent=past.filter(o=>o.status==='delivered').reduce((a,o)=>a+o.amt,0);
  return `<div class="pt"><h1>Orders</h1><p>${past.filter(o=>o.status==='delivered').length} meals delivered · ${inr(spent)} spent</p></div>
  <div class="seg" style="--n:2"><button data-act="otab" data-t="up" aria-pressed="${S.otab==='up'}">Upcoming (${up.length})</button><button data-act="otab" data-t="past" aria-pressed="${S.otab==='past'}">History (${past.length})</button></div>
  ${list.length?list.map(o=>ocard(o)).join(''):`<div class="empty"><h3>${S.otab==='up'?'No upcoming meals':'No past orders'}</h3><button class="btn" data-act="tab" data-t="menu">Pre-order for tomorrow</button></div>`}`;
}
function cAcct(){
  if(LIVE)return cAcctLive();
  return `<div class="pt"><h1>Account</h1></div>
  <div class="chefc"><div class="av">A</div><div><b>Aarav M.</b><p>+91 98765 55501</p></div></div>
  <div class="box"><h3>Delivery address</h3>${addrFields('2')}</div>
  <div class="box"><button class="tog" data-act="remind" aria-pressed="${S.remind}"><span><b>Remind me before cutoff</b><br><small class="hint">A push notice 1 hour before orders close</small></span><i></i></button></div>
  <div class="box"><h3>Get the app</h3><p class="hint">91kitchen installs from the browser: no app store, about 1 MB.</p><button class="btn ghost" data-act="install">Add to home screen</button></div>
  <div class="box"><h3>Are you the chef?</h3><p class="hint">Chefs sign in to this same app to accept orders and set cutoffs.</p><button class="btn" data-act="role" data-role="chef">Chef login</button></div>
  <p class="sample">Sample customer profile.</p>`;
}

// ---- chef
function chef(){
  if(LIVE)S.authed=staffed();
  if(!S.authed)return `<div class="phone"><section class="hero k" style="flex:1;padding-top:40px">${logo(72)}<h1 style="font-size:40px;margin:16px 0 8px">Chef login</h1><p style="opacity:.85;margin:0 0 20px">Manage orders, menus and cutoff times.</p>
    <label class="fld"><span>Mobile number</span><input id="kphone" inputmode="tel" value="+91 98765 55500" style="background:#fff;color:#1F2A2E"></label>
    ${S.otp?`<label class="fld"><span>6-digit code sent by SMS</span><input id="kcode" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="Any 6 digits in this prototype" style="background:#fff;color:#1F2A2E"></label><button class="btn" data-act="verify" style="background:#FFC21A;color:#1F2A2E">Verify & continue</button>`:`<button class="btn" data-act="sendotp" style="background:#FFC21A;color:#1F2A2E">Send code</button>`}
    <p class="hint" style="color:#56666B">Only the registered chef number can sign in. Customers see their usual app.</p></section></div>`;
  const v={orders:kOrders,menu:kMenu,settings:kSet}[S.ktab]();
  const pend=S.orders.filter(o=>o.status==='placed'&&o.date>=iso(today())).length;
  return `<div class="phone"><div class="main">${v}</div><nav class="nav" style="--n:3" aria-label="Chef">${[['orders','Orders',IC.orders],['menu','Menu',IC.edit],['settings','Cutoffs',IC.clock]].map(([t,n,i])=>`<button data-act="ktab" data-t="${t}" aria-pressed="${S.ktab===t}">${ico(i)}${n}${t==='orders'&&pend?`<em>${pend}</em>`:''}</button>`).join('')}</nav></div>`;
}
const NEXT={accepted:['preparing','Start cooking'],preparing:['out','Out for delivery'],out:['delivered','Delivered']};
function kOrders(){
  const ds=[iso(today()),...days()];if(S.kday>=ds.length)S.kday=0;const d=ds[S.kday];
  const os=S.orders.filter(o=>o.date===d),pend=os.filter(o=>o.status==='placed');
  const tiles=SL.map(s=>{const m=meal(d+'|'+s);return `<div><b>${m.booked}<span style="font-size:15px;opacity:.7">/${m.portions}</span></b><small>${SN[s]} plates</small></div>`}).join('');
  return `<section class="hero k"><div class="hrow"><span class="hw" style="font-size:18px">Chef console</span><span class="loc">${S.paused?'⏸ Orders paused':'● Taking orders'}</span></div>
    <h1 style="font-size:32px;margin:12px 0 0">${rel(d)}: ${(n=>n+(n===1?' plate':' plates'))(os.filter(live).reduce((a,o)=>a+o.qty,0))} to cook</h1>${pend.length?`<p style="margin:6px 0 0;opacity:.9">${pend.length} waiting for you to accept</p>`:''}<div class="tiles">${tiles}</div></section>
  <div class="dates scroll">${ds.map((x,i)=>{const dt=pd(x),n=S.orders.filter(o=>o.date===x&&o.status==='placed').length;return `<button data-act="kday" data-i="${i}" aria-pressed="${i===S.kday}"><small>${i===0?'Today':dt.toLocaleDateString('en-IN',{weekday:'short'})}${n?' •':''}</small><b>${dt.getDate()}</b></button>`}).join('')}</div>
  ${pend.length?`<div style="padding:8px 16px"><button class="btn" data-act="acceptall" data-d="${d}">${pend.length>1?`Accept all ${pend.length} pending`:'Accept the pending order'}</button></div>`:''}
  ${SL.map(s=>{const l=os.filter(o=>o.slot===s);if(!l.length)return'';const m=meal(d+'|'+s);return `<div class="box"><h3>${SN[s]} · ${esc(m.n)}</h3><p class="hint" style="margin-top:-4px">Deliver ${WIN[s]} · cutoff ${cutLabel(d,s)}</p>${l.map(o=>{const n=NEXT[o.status];return `<div class="kord${live(o)?'':' dim'}"><div class="grow"><b>${esc(o.cust)} · ${o.qty} plate${o.qty>1?'s':''}</b><small>${o.dish?esc(meal(okey(o)).n)+' · ':''}${esc(o.id)} · ${inr(o.amt)} paid</small>${o.address?`<small><br>${esc(o.address)} · <a href="tel:+91${esc(o.phone)}">${esc(o.phone)}</a></small>`:''}<br>${pill(o.status)}</div><div class="acts" style="margin:0;flex-direction:column">${o.status==='placed'?`<button class="btn sm" data-act="accept" data-id="${o.id}">Accept</button><button class="btn sm warn" data-act="decline" data-id="${o.id}">Decline</button>`:n?`<button class="btn sm ghost" data-act="adv" data-id="${o.id}">${n[1]}</button>`:''}</div></div>`}).join('')}</div>`}).join('')||'<div class="empty"><h3>No orders for this day yet</h3><p>Orders show up here as customers book.</p></div>'}
  <p class="sample">${LIVE?'':'Sample orders. '}Declining refunds the customer automatically.</p>`;
}
function kMenu(){
  const ds=days();if(S.kmday>=ds.length)S.kmday=0;const d=ds[S.kmday],key=d+'|'+S.kslot,m=meal(key),open=!S.closed[key];
  return `<div class="pt"><h1>Menu</h1><p>Set each day’s plate up to ${S.ahead} days ahead. Customers see changes right away.</p></div>
  <div class="dates scroll">${ds.map((x,i)=>{const dt=pd(x);return `<button data-act="kmday" data-i="${i}" aria-pressed="${i===S.kmday}"><small>${dt.toLocaleDateString('en-IN',{weekday:'short'})}</small><b>${dt.getDate()}</b></button>`}).join('')}</div>
  <div class="seg">${SL.map(s=>`<button data-act="kslot" data-s="${s}" aria-pressed="${S.kslot===s}">${SN[s]}${S.closed[d+'|'+s]?'<small>Off</small>':''}</button>`).join('')}</div>
  <div class="box"><button class="tog" data-act="kopen" data-k="${key}" aria-pressed="${open}"><span><b>${open?'Taking orders':'Not taking orders'}</b><br><small class="hint">${fd(d)} ${SN[S.kslot].toLowerCase()} · ${m.booked} booked</small></span><i></i></button></div>
  <div class="meal" style="margin-top:0"><div class="pic">${pic(m)}</div></div>
  <div class="box"><h3>Edit this plate</h3>
    <label class="fld"><span>Photo of the plate</span><input type="file" id="fphoto" data-ch="photo" data-k="${key}" accept="image/*"></label>
    ${m.photo?'<button class="btn sm ghost" data-act="nophoto" data-k="'+key+'">Use illustration instead</button>':''}
    <label class="fld"><span>Name</span><input id="fname" value="${esc(m.n)}"></label>
    <label class="fld"><span>What’s on the plate (one per line)</span><textarea id="fitems">${esc(m.it.map(i=>i[0]).join('\n'))}</textarea></label>
    <label class="fld"><span>Short description</span><input id="fnote" value="${esc(m.note)}"></label>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><label class="fld"><span>Price (₹)</span><input id="fprice" inputmode="numeric" value="${m.p}"></label><label class="fld"><span>Plates to cook</span><input id="fpor" inputmode="numeric" value="${m.portions}"></label></div>
    <label class="fld"><span>Type</span><select id="fnv"><option value="0" ${m.nv?'':'selected'}>Veg</option><option value="1" ${m.nv?'selected':''}>Non-veg</option></select></label>
    <button class="btn" data-act="save" data-k="${key}">Save plate</button></div>`;
}
function kSet(){
  return `<div class="pt"><h1>Cutoffs & availability</h1><p>Orders for a day close at these times the evening before, so you know exactly what to buy and cook.</p></div>
  <div class="box"><h3>Last order time (night before)</h3>${SL.map(s=>`<label class="fld"><span>${SN[s]} · delivered ${WIN[s]}</span><input type="time" id="cut-${s}" data-ch="cut" data-s="${s}" value="${S.cut[s]}"></label>`).join('')}</div>
  <div class="box"><label class="fld"><span>Open the menu how far ahead</span><select id="ahead" data-ch="ahead">${[1,3,7].map(n=>`<option value="${n}" ${S.ahead===n?'selected':''}>${n===1?'Only tomorrow':n+' days'}</option>`).join('')}</select></label></div>
  <div class="box"><button class="tog" data-act="pause" aria-pressed="${!S.paused}"><span><b>${S.paused?'New orders paused':'Accepting new orders'}</b><br><small class="hint">Pause for holidays or a sick day. Existing orders stay.</small></span><i></i></button></div>
  <div class="box"><h3>Delivery</h3><p class="hint" style="margin:0">${LIVE?'':'Own rider: Ramesh · +91 98765 55502<br>'}Serving ${S.areas.map(a=>esc(a.name)).join(', ')}</p></div>
  ${LIVE?`<div class="box"><h3>Chef profile</h3><p class="hint">Customers see this on the menu.</p>
    <label class="fld"><span>Name</span><input id="cname" maxlength="60" value="${esc(S.chef.name)}"></label>
    <label class="fld"><span>About</span><textarea id="cabout" maxlength="400">${esc(S.chef.about)}</textarea></label>
    <button class="btn" data-act="savechef">Save profile</button></div>`:''}
  <div style="padding:4px 16px 16px"><button class="btn ghost" data-act="logout">Log out</button></div>`;
}

// ---- admin
function admin(){
  const t=iso(today()),ds=days(),fut=S.orders.filter(o=>o.date>t&&live(o));
  const paid=S.orders.filter(live).reduce((a,o)=>a+o.amt,0),ref=S.orders.filter(o=>!live(o));
  const cap=ds.reduce((a,d)=>a+SL.reduce((b,s)=>b+meal(d+'|'+s).portions,0),0),bk=fut.reduce((a,o)=>a+o.qty,0);
  const deliv=S.orders.filter(o=>o.status==='delivered').reduce((a,o)=>a+o.amt,0);
  const pend=S.orders.filter(o=>o.status==='placed').length;
  const rows=[...S.orders].sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id)).slice(0,30);
  const col={breakfast:'#FFC21A',lunch:'#FF9F7A',dinner:'#1F2A2E'};
  return `<div class="wide bg"><div class="ah"><h1>${bk} plates booked for the next ${S.ahead} days</h1><p>One kitchen, cooking to order. ${pend} orders waiting for the chef.</p></div>
  <div class="kpis"><div class="kpi hi"><b>${inr(paid)}</b><small>Prepaid, net of refunds</small></div><div class="kpi"><b>${Math.round(bk/cap*100)}%</b><small>Of ${cap} plates of capacity booked</small></div><div class="kpi"><b>${inr(ref.reduce((a,o)=>a+o.amt,0))}</b><small>${ref.length} auto-refunds</small></div><div class="kpi"><b>${S.plansOn.filter(p=>p.status==='active').length}</b><small>Active meal plans</small></div><div class="kpi"><b>0</b><small>Unsold plates cooked (made to order)</small></div></div>
  <div class="grid2"><section class="panel"><h2>Bookings by day</h2>${ds.map(d=>`<div class="drow"><b>${rel(d)==='Tomorrow'?'Tomorrow':fd(d)}</b><div class="bars">${SL.map(s=>{const m=meal(d+'|'+s);return `<div class="hb"><span>${s[0].toUpperCase()}</span><div><i style="width:${m.booked/m.portions*100}%;background:${col[s]}"></i></div><em>${m.booked}/${m.portions}</em></div>`}).join('')}</div></div>`).join('')}<p class="hint">B breakfast, L lunch, D dinner · booked / plates the chef plans to cook</p></section>
  <section class="panel"><h2>Kitchen</h2><div class="line"><div class="av">91</div><div class="grow"><b>Chef ${esc(S.chef.name)}</b><small>${S.paused?'Paused':'Live'} · cutoffs ${SL.map(s=>t12(S.cut[s])).join(', ')}</small></div></div>
    <div class="row"><span>Delivered sales</span><b>${inr(deliv)}</b></div><div class="row"><span>Platform fee (15%)</span><span>−${inr(deliv*.15)}</span></div><div class="row tot"><span>Chef payout due</span><span>${inr(deliv*.85)}</span></div>
    <h2 style="margin-top:18px">Delivery areas</h2><div class="pins">${S.areas.map(a=>`<span>${esc(a.name)} · ${esc(a.pincode)}<button data-act="rmarea" data-id="${a.id}" aria-label="Remove ${esc(a.name)}">×</button></span>`).join('')}</div>
    <details><summary>Add a society</summary><label class="fld"><span>Society</span><input id="aname" maxlength="80"></label><label class="fld"><span>Street and locality</span><input id="aaddr" maxlength="160"></label><label class="fld"><span>Pincode</span><input id="apin" inputmode="numeric" maxlength="6"></label>
    <p class="hint">Stand in the middle of the society, then add it. Its position is taken from this phone, and it covers 500 m around you.</p><button class="btn sm" data-act="addarea">Add from here</button></details>
    ${S.areas.length?`<p class="hint" style="margin-top:12px">Is “Use my location” wrong for a society? Stand in the middle of it and reset its position.</p>${S.areas.map(a=>`<button class="btn sm ghost" data-act="movearea" data-id="${a.id}">Reset ${esc(a.name)}</button>`).join(' ')}`:''}<p class="sample" style="margin:10px 0 0">Sample fee and payout figures.</p></section></div>
  <section class="panel" style="margin-top:16px"><h2>Latest orders</h2><div class="scroll"><table class="stack"><thead><tr><th>Order</th><th>Customer</th><th>Meal</th><th>Day</th><th>Qty</th><th>Paid</th><th>Status</th></tr></thead><tbody>${rows.map(o=>`<tr><td>${esc(o.id)}</td><td>${esc(o.cust)}</td><td>${SN[o.slot]} · ${esc(meal(okey(o)).n)}</td><td>${rel(o.date)}</td><td>${o.qty}</td><td>${inr(o.amt)}</td><td>${pill(o.status)}</td></tr>`).join('')}</tbody></table></div></section></div>`;
}

// ---- brand
function brand(){
  const sw=[['Turmeric','#FFC21A','Primary buttons, highlights, selected states'],['Ink','#1F2A2E','Text, dark buttons, cart bar'],['Turmeric tint','#FFF6D9','Soft panels, photo grounds'],['Mist','#F2F5F4','Chips, inactive tabs'],['Line','#E6EBE9','Dividers and field borders'],['Peach','#FF9F7A','Fat in nutrition bars'],['Mint','#7FD8C2','Fibre in nutrition bars'],['Leaf','#1E9E5A','Veg mark, confirmed states']];
  const ph=['kaande-pohe','idli-chutney','aappe-chutney'];
  const demo=meal(days()[0]+'|breakfast');
  return `<div style="background:var(--bg)"><section class="bhero"><div><p class="hw" style="font-size:22px;margin:0">Ghar ka nashta, a day ahead</p><h1 style="margin:10px 0 16px"><span class="wm" style="font-size:clamp(56px,10vw,104px)"><span>91</span>kitchen</span></h1><p><b>+91</b> is India’s calling code; <b>kitchen</b> is the home kitchen down the road. Homely food, pre-ordered a day ahead so nothing is wasted, with the nutrients of every dish calculated.</p></div>
  <div style="position:relative;height:340px">${ph.map((p,i)=>`<img src="../img/${p}-480.webp" alt="" style="position:absolute;width:44%;aspect-ratio:3/4;object-fit:cover;border-radius:22px;border:5px solid #fff;box-shadow:0 14px 36px rgba(31,42,46,.18);left:${[4,30,54][i]}%;top:${[8,0,10][i]}%;transform:rotate(${[-6,2,7][i]}deg)">`).join('')}</div></section>
  <div class="wide"><div class="grid2" style="margin-top:0">
   <section class="panel"><h2>Colour</h2><div class="sw">${sw.map(([n,c,u])=>`<div><i style="background:${c}"></i><p><b>${n}</b>${c} · ${u}</p></div>`).join('')}</div><p class="hint">White ground, ink text and one turmeric accent. Light theme only, on every device.</p></section>
   <section class="panel"><h2>Type</h2><p class="disp" style="font-size:52px;margin:0">Figtree 800</p><p class="hint" style="margin-top:0">Headings and numbers · tight tracking (−3%) · body in Figtree 400–600</p><p class="hw" style="font-size:30px;margin:16px 0 0">Kalam, handwritten</p><p class="hint" style="margin-top:0">Small labels, eyebrows and Marathi dish names · कांदे पोहे · never for body text</p>
    <div style="margin-top:14px;display:grid;gap:6px"><span class="disp" style="font-size:42px">Title 42</span><span class="disp" style="font-size:26px">Dish name 26</span><span style="font-size:17px">Body 16–17 · Flattened rice with onion and peanuts</span><span style="font-size:13px;color:var(--mute)">Caption 13 · 18 of 20 plates left</span></div></section>
   <section class="panel"><h2>Components</h2><div style="display:grid;gap:10px"><button class="btn">Add to cart · ₹79</button><button class="btn ghost">Order again</button><button class="btn warn">Cancel</button><div class="step"><button aria-label="Remove one">−</button><b>2 in cart · ₹158</b><button aria-label="Add one">+</button></div><div class="closed">Pre-orders closed at 8:00 PM.</div><div style="display:flex;flex-wrap:wrap;gap:6px">${Object.keys(ST).map(pill).join('')}</div><div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">${vg({})} Veg ${vg({nv:1})} Non-veg <span class="cd"><i></i>Closes in 1h 26m</span></div></div></section>
   <section class="panel"><h2>Nutrition card</h2><p class="hint" style="margin-top:0">The selling point for health-conscious customers, shown on every dish before payment. Protein in ink, carbs in turmeric, fat in peach, fibre in mint.</p>${nut(demo)}</section>
   <section class="panel"><h2>Micro-interactions</h2><ul class="plain spec"><li>Buttons lift 2px on hover and press to 96% on tap.</li><li>Adding to cart swaps the button for a stepper that pops in; the cart bar slides up from below.</li><li>Nutrition bars grow from zero when a dish appears.</li><li>The cutoff dot pulses; the heading highlight draws itself in.</li><li>Sheets slide up; the payment tick bounces in.</li><li>Dish photos zoom slightly on hover.</li><li>All motion turns off when the device asks for reduced motion.</li></ul></section>
   <section class="panel"><h2>Photography</h2><p class="hint" style="margin-top:0">Real dishes in the real delivery box, shot top-down in daylight on a plain light surface. Rounded 24px corners; a white border and slight tilt when photos are stacked.</p><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">${['kaande-pohe','upma','aaloo-paratha'].map(p=>`<img src="../img/${p}-480.webp" alt="" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:18px">`).join('')}</div></section>
   <section class="panel"><h2>Voice</h2><ul class="plain spec"><li>Warm and plain: “Your pohe is on the way.”</li><li>Always say the time: “Orders for Monday breakfast close at 8:00 PM tonight.”</li><li>Money is never vague: “₹83 refunded to your Google Pay UPI.”</li><li>Name the person cooking: “Cooked by Chef ${esc(S.chef.name)}.”</li></ul></section>
   <section class="panel"><h2>Order lifecycle</h2><div class="flow"><span>Cart</span><i>→</i><span>Prepaid</span><i>→</i><span>Awaiting chef</span><i>→</i><span>Accepted</span><i>→</i><span>Cooking</span><i>→</i><span>Out for delivery</span><i>→</i><span>Delivered</span></div><p class="hint">Customer cancels before cutoff, or the kitchen declines → automatic refund to the original UPI or card through the gateway’s refund API.</p></section>
   <section class="panel"><h2>PWA build notes</h2><ul class="plain spec"><li><b>Manifest:</b> name “91kitchen”, display standalone, theme #1F2A2E, background #FFFFFF, maskable 192 and 512 icons of the tilted “91” mark.</li><li><b>Service worker:</b> cache the app shell, dish photos and the next 7 days of menu so it opens offline; nothing payment-related offline.</li><li><b>Push:</b> cutoff reminder 1 hour before, accepted or declined, out for delivery. Ask after the first order.</li><li><b>Payments:</b> UPI intent and cards through a gateway such as Razorpay or Cashfree; UPI Autopay for daily plans.</li><li><b>One app, three roles:</b> phone OTP login decides customer, chef or admin.</li></ul></section>
   <section class="panel"><h2>Screen map</h2><ul class="plain spec"><li><b>Customer:</b> Menu (day, meal, photo, nutrition) · Cart & prepaid checkout · Plans · Orders (tracking, history, cancel) · Account</li><li><b>Chef:</b> OTP login · Orders (accept, decline, status) · Menu editor with photo · Cutoffs, lookahead, pause</li><li><b>Admin:</b> Bookings vs capacity · Kitchen and payout · Delivery areas · All orders</li></ul></section>
  </div></div></div>`;
}

// ---- shell
const VIEWS={customer:cust,chef,admin,brand};
let lastView='';
function render(){
  const a=document.activeElement,sx=$('#app .dates')?.scrollLeft||0;
  const sel=a?.id?'#'+CSS.escape(a.id):a?.dataset?.act?`[data-act="${a.dataset.act}"]`+Object.entries(a.dataset).filter(([k])=>k!=='act').map(([k,v])=>`[data-${k}="${CSS.escape(v)}"]`).join(''):'';
  const view=[S.role,S.ctab,S.day,S.slot,S.ktab].join();
  document.querySelectorAll('.roles button').forEach(b=>{b.setAttribute('aria-pressed',b.dataset.role===S.role);if(LIVE)b.hidden=!roles().includes(b.dataset.role)});
  $('.roles').hidden=LIVE&&roles().length<2;
  $('#app').classList.toggle('still',view===lastView&&!!S.cart.length===hadCart);
  $('#app').innerHTML=VIEWS[S.role]();
  lastView=view;hadCart=!!S.cart.length;
  if($('#app .dates'))$('#app .dates').scrollLeft=sx;
  if(sel&&!$('#sheet').open)(document.querySelector(sel)||document.querySelector(sel.replace('"dec"','"inc"')))?.focus({preventScroll:true});
  // The URL keeps the open tab, so a reload stays put and a landing-page hand-off is never applied twice.
  const url=location.pathname+(S.ctab==='menu'?'':'?tab='+S.ctab);
  if(url!==location.pathname+location.search)history.replaceState(null,'',url);
  tick();save();
}
let hadCart=false;
function tick(){document.querySelectorAll('[data-cd]').forEach(e=>e.textContent=dur(+e.dataset.cd-Date.now()))}
setInterval(()=>{if([...document.querySelectorAll('[data-cd]')].some(e=>+e.dataset.cd<=Date.now())&&!S.paused)render();tick()},15000);
let busy=false; // a payment is running: its sheet can't be dismissed
function sheet(h){const s=$('#sheet');s.innerHTML=`<div class="grab"></div>${h}`;if(!s.open)s.showModal();const t=s.querySelector('h3');if(t){t.id='sheett';s.setAttribute('aria-labelledby','sheett')}s.scrollTop=0}
const close=()=>{if(!busy)$('#sheet').close()};
let tt;function toast(t){const e=$('#toast');e.textContent=t;e.showPopover?.();clearTimeout(tt);tt=setTimeout(()=>e.hidePopover?.(),2600)}
function paySheet(amt,label,done){
  if(!navigator.onLine)return toast('You’re offline. Connect to the internet to pay.');
  busy=true;
  sheet(`<div class="paying"><div class="spin"></div><h3>Paying ${inr(amt)}</h3><p class="hint">Waiting for ${esc(label)} to confirm…</p></div><p class="sample">Simulated payment. No money is taken.</p>`);
  setTimeout(()=>{busy=false;const msg=done();render();sheet(`<div class="tick">✓</div><h3 style="text-align:center">Paid ${inr(amt)}</h3><p class="hint" style="text-align:center">${msg}</p><p class="hint" style="text-align:center">This is a preview: no money was taken.</p><button class="btn" data-act="gotoorders">Track my orders</button>`)},1500);
}
function detail(key){
  const m=meal(key),[st,why]=status(m);
  sheet(`<div class="meal" style="margin:0 0 12px"><div class="pic">${pic(m)}</div></div><div class="mt">${vg(m)}<h3 style="flex:1">${esc(m.n)}</h3><span class="disp" style="font-size:24px;font-weight:800">${inr(m.p)}</span></div><p class="hint">${esc(m.note)}</p>
  ${m.mr?`<p class="hw" style="margin:0;font-size:18px">${esc(m.mr)}</p>`:''}${nut(m)}<div class="box" style="margin:10px 0">${m.it.map(i=>`<div class="row"><span style="display:flex;gap:8px;align-items:center"><i style="width:14px;height:14px;border-radius:50%;background:${esc(i[1])};box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)"></i>${esc(i[0])}</span></div>`).join('')}</div>
  <div class="row"><span>Delivery</span><b>${rel(m.date)}, ${WIN[m.slot]}</b></div><div class="row"><span>Order by</span><b>${cutLabel(m.date,m.slot)}</b></div><div class="row"><span>Plates left</span><b>${m.left} of ${m.portions}</b></div><div class="row"><span>Energy · spice</span><b>${m.kcal} kcal · ${spice(m.sp).slice(6)}</b></div>
  <div style="margin-top:14px">${st==='open'?`<button class="btn" data-act="addclose" data-k="${key}">Add to cart · ${inr(m.p)}</button>`:`<div class="closed">${why}</div>`}</div>`);
}
const find=id=>S.orders.find(o=>o.id===id);
function act(a,b){
  const k=b.dataset.k;
  if(LIVE&&Object.hasOwn(remote,a))return void remote[a](b);
  switch(a){
  case'role':S.role=b.dataset.role;window.scrollTo(0,0);break;
  case'tab':S.ctab=b.dataset.t;window.scrollTo(0,0);break;
  case'day':S.day=+b.dataset.i;break;
  case'slot':S.slot=b.dataset.s;break;
  case'detail':return detail(k);
  case'close':return close();
  case'addclose':close();// fallthrough
  case'inc':{const m=meal(k),c=inCart(k);if(status(m)[0]!=='open')return toast(status(m)[1]);if(slotInCart(k)>=m.left)return toast('That’s all the plates left.');c?c.qty++:S.cart.push({key:k,qty:1});if(a==='addclose')toast('Added to cart');break}
  case'dec':{const c=inCart(k);if(c&&--c.qty<=0)S.cart=S.cart.filter(x=>x!==c);break}
  case'paym':S.payM=b.dataset.p;break;
  case'pay':{
    const bad=S.cart.find(c=>status(meal(c.key))[0]!=='open');if(bad)return toast('Remove items that are closed first.');
    const amt=cartSub()*1.05,pay=payName(S.payM),n=S.cart.length;
    return paySheet(amt,pay,()=>{S.cart.forEach(c=>{const[d,s,dish]=c.key.split('|');S.orders.push({id:'91K-'+(++S.seq),cust:ME,date:d,slot:s,...(dish&&{dish}),qty:c.qty,amt:Math.round(meal(c.key).p*c.qty*1.05),status:'placed',pay,at:Date.now()})});S.cart=[];S.otab='up';return `${n} order${n>1?'s':''} sent to the kitchen. The chef confirms after the cutoff; if they can’t, you’re refunded automatically.`});
  }
  case'gotoorders':close();S.role='customer';S.ctab='orders';S.otab='up';break;
  case'otab':S.otab=b.dataset.t;break;
  case'again':S.ctab='menu';S.slot=b.dataset.s;S.day=0;window.scrollTo(0,0);break;
  case'cancel':{const o=find(b.dataset.id);return sheet(`<h3>Cancel this order?</h3><p class="hint">${esc(meal(okey(o)).n)} · ${rel(o.date)} ${SN[o.slot].toLowerCase()}. You can cancel until ${cutLabel(o.date,o.slot)}.</p><div class="refund">${inr(o.amt)} goes back to your ${esc(o.pay)} automatically.</div><div style="display:grid;gap:8px;margin-top:14px"><button class="btn warn" data-act="docancel" data-id="${o.id}">Yes, cancel and refund</button><button class="btn ghost" data-act="close">Keep my order</button></div>`)}
  case'docancel':{const o=find(b.dataset.id);if(canCancel(o)){o.status='cancelled';toast('Cancelled. Refund started.')}close();break}
  case'ptype':S.plan.type=b.dataset.p;break;
  case'pslot':{const s=b.dataset.s,l=S.plan.slots;S.plan.slots=l.includes(s)?l.filter(x=>x!==s):SL.filter(x=>x===s||l.includes(x));break}
  case'subscribe':{
    const c=planCalc(),P=c.P,first=c.start,amt=S.plan.type==='daily'?c.tot:c.tot,lbl=payName(S.payM);
    return paySheet(amt,S.plan.type==='daily'?lbl+' Autopay':lbl,()=>{const pid='PL-'+(++S.seq);S.plansOn.push({id:pid,type:S.plan.type,slots:[...S.plan.slots],start:first,status:'active'});
      const horizon=days(),n=Math.min(P.days,horizon.length-horizon.indexOf(first));let made=0;
      for(let i=0;i<n;i++){const d=iso(addD(pd(first),i));S.plan.slots.forEach(s=>{const p=MENU[s][pd(d).getDay()].p;S.orders.push({id:'91K-'+(++S.seq),cust:ME,date:d,slot:s,qty:1,amt:Math.round(p*(1-P.disc)*1.05),status:'placed',pay:lbl,plan:pid,at:Date.now()});made++})}
      return `${P.n} plan started from ${fd(first)}. ${made} meal${made>1?'s are':' is'} booked so far; the rest are added as the chef publishes each day’s menu.`});
  }
  case'planoff':{const p=S.plansOn.find(x=>x.id===b.dataset.id);p.status='cancelled';let r=0;S.orders.forEach(o=>{if(o.plan===p.id&&canCancel(o)){o.status='cancelled';r+=o.amt}});toast(`Plan cancelled. ${inr(r)} refunded to source.`);break}
  case'remind':S.remind=!S.remind;break;
  case'install':return install(()=>sheet(`<h3>Add 91kitchen to your home screen</h3><div style="display:flex;gap:16px;align-items:center;margin:12px 0">${logo(64)}<div><b>91kitchen</b><p class="hint" style="margin:0">Opens full screen, works offline for menus.</p></div></div><ol class="plain spec" style="padding-left:20px"><li><b>Android (Chrome):</b> tap Install app when the banner shows, or ⋮ → Install app.</li><li><b>iPhone (Safari):</b> tap Share → Add to Home Screen.</li></ol><button class="btn" data-act="close" style="margin-top:12px">Got it</button>`));
  case'sendotp':S.otp=true;break;
  case'verify':{const v=$('#kcode')?.value||'';if(!/^\d{6}$/.test(v))return toast('Enter the 6-digit code');S.authed=true;S.otp=false;break}
  case'logout':S.authed=false;S.otp=false;break;
  case'ktab':S.ktab=b.dataset.t;window.scrollTo(0,0);break;
  case'kday':S.kday=+b.dataset.i;break;
  case'kmday':S.kmday=+b.dataset.i;break;
  case'kslot':S.kslot=b.dataset.s;break;
  case'accept':find(b.dataset.id).status='accepted';toast('Accepted. Customer notified.');break;
  case'acceptall':S.orders.forEach(o=>{if(o.date===b.dataset.d&&o.status==='placed')o.status='accepted'});toast('All accepted.');break;
  case'decline':{const o=find(b.dataset.id);return sheet(`<h3>Decline ${esc(o.cust)}’s order?</h3><p class="hint">${o.qty} × ${esc(meal(okey(o)).n)}, ${rel(o.date)}. ${inr(o.amt)} is refunded to their ${esc(o.pay)} automatically.</p><div class="opts">${['Ran short of ingredients','Too many orders to cook well','Can’t deliver to this address'].map((r,i)=>`<button class="opt" data-act="dodecline" data-id="${o.id}" data-r="${i}"><span class="dot"></span><span class="grow"><b>${r}</b></span></button>`).join('')}</div><button class="btn ghost" data-act="close" style="margin-top:12px">Keep order</button>`)}
  case'dodecline':{const o=find(b.dataset.id);o.status='declined';o.refund='Reason from chef: '+['ran short of ingredients.','too many orders that day.','address outside delivery area.'][+b.dataset.r];close();toast('Declined. Refund sent to customer.');break}
  case'adv':{const o=find(b.dataset.id);o.status=NEXT[o.status][0];break}
  case'kopen':S.closed[k]=!S.closed[k];break;
  case'nophoto':if(S.edits[k])delete S.edits[k].photo;break;
  case'save':{
    const base=meal(k),names=$('#fitems').value.split('\n').map(x=>x.trim()).filter(Boolean),pal=['#C9822B','#E9A21B','#7DB24A','#C8442C','#F1EEE4','#8B2E1F'];
    const it=names.map((n,i)=>{const o=base.it.find(x=>x[0]===n)||base.it[i];return o?[n,o[1],o[2]]:[n,pal[i%6],'b']});
    const p=Math.max(1,parseInt($('#fprice').value)||base.p),por=Math.max(base.booked,parseInt($('#fpor').value)||base.portions);
    const patch={n:$('#fname').value.trim()||base.n,note:$('#fnote').value.trim(),it:it.length?it:base.it,p,portions:por,nv:$('#fnv').value==='1'};
    if(LIVE)return void plateCall(k,patch,'Saved. Customers see it now.');
    S.edits[k]={...(S.edits[k]||{}),...patch};
    toast(por>parseInt($('#fpor').value)?`Saved. Plates kept at ${por}: that many are already booked.`:'Saved. Customers see it now.');break}
  case'pause':S.paused=!S.paused;break;
  case'locate':return void locate();
  case'pickarea':S.addr.area=+b.dataset.id;close();saveAddr();break;
  case'rmarea':{const a=S.areas.find(x=>x.id===+b.dataset.id);return sheet(`<h3>Stop delivering to ${esc(a.name)}?</h3><p class="hint">New orders from there stop. Orders already placed stay.</p><button class="btn warn" data-act="dormarea" data-id="${a.id}">Stop delivering</button><button class="btn ghost" data-act="close" style="margin-top:8px">Keep it</button>`)}
  case'dormarea':close();if(LIVE)return void call('kitchen/area',{remove:+b.dataset.id},'Removed.');S.areas=S.areas.filter(a=>a.id!==+b.dataset.id);break;
  case'addarea':return void saveAreaHere({name:$('#aname').value.trim(),address:$('#aaddr').value.trim(),pincode:$('#apin').value.trim(),radius:500});
  case'movearea':return void saveAreaHere(S.areas.find(a=>a.id===+b.dataset.id));
  default:return;
  }
  render();
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b&&!b.disabled)act(b.dataset.act,b)});
$('#sheet').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('#sheet').addEventListener('click',e=>{if(e.target===e.currentTarget)close()});
document.addEventListener('change',e=>{
  const t=e.target,c=t.dataset.ch;if(!c)return;
  if(c==='name')call('profile',{name:t.value},'Saved.');
  else if(c==='addr'){S.addr.line=t.value;save();saveAddr()}
  else if(c==='area'){S.addr.area=+t.value||null;render();saveAddr()}
  else if(c==='pstart'){S.plan.start=+t.value;render()}
  else if(c==='cut'&&LIVE){if(t.value)call('kitchen/settings',{cut:{...S.cut,[t.dataset.s]:t.value}},`${SN[t.dataset.s]} orders now close at ${t12(t.value)} the night before.`)}
  else if(c==='ahead'&&LIVE)call('kitchen/settings',{ahead:+t.value},'Saved.');
  else if(c==='cut'){if(t.value){S.cut[t.dataset.s]=t.value;toast(`${SN[t.dataset.s]} orders now close at ${t12(t.value)} the night before.`)}render()}
  else if(c==='ahead'){S.ahead=+t.value;render()}
  else if(c==='photo'){const file=t.files?.[0];if(!file)return;const k=t.dataset.k;const r=new FileReader();r.onload=()=>{const img=new Image();img.onload=()=>{const cv=document.createElement('canvas'),w=Math.min(900,img.width);cv.width=w;cv.height=img.height*w/img.width;cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);const photo=cv.toDataURL('image/jpeg',.8);if(LIVE)return void plateCall(k,{photo},'Photo added. Customers see it on the menu.');S.edits[k]={...(S.edits[k]||{}),photo};render();toast('Photo added. Customers see it on the menu.')};img.src=r.result};r.readAsDataURL(file)}
});
// ---- live mode: the server owns orders, menu and settings; every reply carries the fresh state
const staffed=()=>!!S.user&&S.user.role!=='customer';
const roles=()=>['customer',...(staffed()?['chef']:[]),...(S.user?.role==='admin'?['admin']:[])];
let flight=false,started=false;
async function call(path,body,done){
  if(flight&&body)return null; // ignore a double tap
  if(body)flight=true;
  try{
    const r=await fetch('../api/'+path,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{signal:AbortSignal.timeout(8000)});
    const d=await r.json();
    if(!r.ok)throw Object.assign(new Error(d.error),{known:true,status:r.status});
    if(d.state){
      const {user,...rest}=d.state;
      Object.assign(S,rest,{user});useDishes(S.dishes);
      if(user)S.addr={line:user.addr.line||S.addr.line,area:user.addr.area??S.addr.area};
      if(!roles().includes(S.role))S.role='customer';
      if(started)render();
    }
    if(done)toast(done);
    return d;
  }catch(e){
    if(body)toast(e.known?e.message:'We couldn’t reach the kitchen. Check your connection and try again.');
    if(e.status===401&&S.user){S.user=null;S.orders=[];S.plansOn=[];render()}
    return null;
  }finally{if(body)flight=false}
}
const plateCall=(k,patch,msg)=>{const[date,slot]=k.split('|');return call('kitchen/plate',{date,slot,...patch},msg)};
const saveAddr=()=>{if(LIVE&&S.user)call('profile',S.addr)};
let afterLogin=null;
function login(next){
  afterLogin=next||null;
  sheet(`<h3>Sign in</h3><p class="hint">We’ll text you a 6-digit code.</p><label class="fld"><span>Mobile number</span><input id="lphone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="98765 43210"></label><button class="btn" data-act="lsend">Send code</button>`);
  $('#lphone').focus();
}
function checkout(payload,amount,doneMsg){
  if(!navigator.onLine)return toast('You’re offline. Connect to the internet to pay.');
  if(!S.user)return login(()=>S.ctab==='cart'&&!S.addr.line.trim()?toast('Now add your flat and wing.'):checkout(payload,amount,doneMsg));
  if(!S.addr.line.trim()||!myArea()){if(S.ctab!=='cart'){S.ctab='account';render()}return toast('Choose your society and add your flat and wing.')}
  return pay(payload,amount,doneMsg);
}
async function pay(payload,amount,doneMsg){
  const label=payName(S.payM),wait=t=>sheet(`<div class="paying"><div class="spin"></div><h3>Paying ${inr(amount)}</h3><p class="hint">${t}</p></div>${preview()?'<p class="sample">Simulated payment. No money is taken.</p>':''}`);
  const stop=()=>{busy=false;close()};
  if(!await call('profile',S.addr))return;
  busy=true;wait(`Waiting for ${esc(label)} to confirm…`);
  const r=await call('checkout',{...payload,method:S.payM,expected:Math.round(amount)});
  if(!r)return stop();
  let proof={};
  if(r.razorpay){
    stop(); // Razorpay opens its own window, which a modal sheet would cover
    proof=await razorpay(r.razorpay).catch(()=>null);
    if(!proof)return toast('Payment not completed. Your cart is still here.');
    busy=true;wait('Confirming with the kitchen…');
  }
  let c=null;
  for(let i=0;i<4&&!c;i++){if(i)await new Promise(f=>setTimeout(f,1500*i));c=await call('checkout/confirm',{payment:r.payment,...proof})}
  busy=false;
  if(!c)return sheet(`<h3>We’re still confirming your payment</h3><p class="hint">If money left your account, your order will show up under Orders within a few minutes. You don’t need to pay again.</p><button class="btn" data-act="gotoorders">See my orders</button>`);
  if(c.result!=='paid')return sheet(`<h3>Those plates sold out while you were paying</h3><p class="hint">${inr(amount)} is on its way back to your ${esc(label)}.</p><button class="btn" data-act="close">Back to the menu</button>`);
  if(payload.items)S.cart=[];
  S.otab='up';render();
  sheet(`<div class="tick">✓</div><h3 style="text-align:center">Paid ${inr(amount)}</h3><p class="hint" style="text-align:center">${doneMsg}</p>${preview()?'<p class="hint" style="text-align:center">This is a preview: no money was taken.</p>':''}<button class="btn" data-act="gotoorders">Track my orders</button>`);
}
async function razorpay(o){
  if(!window.Razorpay)await new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://checkout.razorpay.com/v1/checkout.js';s.onload=ok;s.onerror=no;document.head.append(s)});
  return new Promise((ok,no)=>new window.Razorpay({...o,name:'91kitchen',theme:{color:'#FFC21A'},handler:ok,modal:{ondismiss:no}}).open());
}
const remote={
  pay(){const bad=S.cart.find(c=>status(meal(c.key))[0]!=='open');if(bad)return toast('Remove items that are closed first.');
    checkout({items:S.cart.map(c=>({key:c.key,qty:c.qty}))},Math.round(cartSub()*1.05),'Your order is with the kitchen. If the chef can’t take it, you’re refunded automatically.')},
  subscribe(){if(S.plan.type==='daily')return toast('Daily plans need UPI Autopay, which isn’t set up yet. Weekly and monthly plans are open.');
    const c=planCalc();checkout({plan:{type:S.plan.type,slots:S.plan.slots,start:c.start}},c.tot,`${c.P.n} plan started from ${fd(c.start)}. All ${c.n} meals are booked.`)},
  login(){login()},
  async lsend(){const phone=$('#lphone').value;if(await call('login/code',{phone})){sheet(`<h3>Enter the code</h3><p class="hint">Sent by SMS to ${esc(phone)}.</p><label class="fld"><span>6-digit code</span><input id="lcode" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label><button class="btn" data-act="lverify" data-p="${esc(phone)}">Verify & continue</button><button class="btn ghost" data-act="login" style="margin-top:8px">Use another number</button>`);$('#lcode').focus()}},
  async lverify(b){if(!await call('login/verify',{phone:b.dataset.p,code:$('#lcode').value.trim()}))return;close();const f=afterLogin;afterLogin=null;if(f)f();else toast('You’re signed in.')},
  async logout(){if(await call('logout',{})){S.addr={line:'',area:null};S.role='customer';S.ctab='menu';render()}},
  async docancel(b){close();await call('orders/cancel',{id:b.dataset.id},'Cancelled. Refund started.')},
  async planoff(b){const r=await call('plans/cancel',{id:b.dataset.id});if(r)toast(`Plan cancelled. ${inr(r.result)} is on its way back to you.`)},
  accept(b){call('kitchen/move',{id:b.dataset.id,status:'accepted'},'Accepted.')},
  acceptall(b){call('kitchen/accept-all',{date:b.dataset.d},'All accepted.')},
  dodecline(b){close();call('kitchen/move',{id:b.dataset.id,status:'declined',reason:+b.dataset.r},'Declined. The customer is being refunded.')},
  adv(b){call('kitchen/move',{id:b.dataset.id,status:NEXT[find(b.dataset.id).status][0]})},
  kopen(b){plateCall(b.dataset.k,{closed:!S.closed[b.dataset.k]})},
  nophoto(b){plateCall(b.dataset.k,{photo:null})},
  savechef(){call('kitchen/chef',{name:$('#cname').value,about:$('#cabout').value},'Saved. Customers see it now.')},
  pause(){call('kitchen/settings',{paused:!S.paused})},
};
function cAcctLive(){
  const u=S.user;
  const app=`<div class="box"><h3>Get the app</h3><p class="hint">91kitchen installs from the browser: no app store, about 1 MB.</p><button class="btn ghost" data-act="install">Add to home screen</button></div>`;
  if(!u)return `<div class="pt"><h1>Account</h1><p>Sign in to order, track deliveries and manage plans.</p></div><div class="box"><button class="btn" data-act="login">Sign in with your mobile</button></div>${app}`;
  return `<div class="pt"><h1>Account</h1></div>
  <div class="chefc"><div class="av">${esc((u.name||'9')[0].toUpperCase())}</div><div><b>${esc(u.name||'Welcome')}</b><p>+91 ${esc(u.phone)}</p></div></div>
  <div class="box"><h3>Your details</h3><label class="fld"><span>Name</span><input id="uname" data-ch="name" maxlength="60" autocomplete="name" value="${esc(u.name)}"></label>${addrFields('2')}</div>
  ${app}<div style="padding:4px 16px 16px"><button class="btn ghost" data-act="logout">Sign out</button></div>`;
}

// ---- start: restore, then apply a hand-off from the landing page (?cart=pohe,idli&date=… · ?plan=weekly · ?tab=orders)
load();
if(LIVE)await call('state',null); // falls back to the saved menu when offline
const open1=days().findIndex(d=>status(meal(d+'|breakfast'))[0]==='open');
S.day=Math.max(0,open1);
const q=new URLSearchParams(location.search);
if(q.has('cart')){
  const d=days().includes(q.get('date'))?q.get('date'):days()[S.day];
  q.get('cart').split(',').filter(id=>DISHES.some(x=>x.id===id)).forEach(id=>{const key=dishKey(d,id);if(!inCart(key)&&status(meal(key))[0]==='open'&&slotInCart(key)<meal(key).left)S.cart.push({key,qty:1})});
  S.ctab='cart';
}else if(Object.hasOwn(PLANS,q.get('plan')||'')){
  S.plan={type:q.get('plan'),slots:['breakfast'],start:S.day};S.ctab='plans';
}else if(['menu','plans','orders','account','cart'].includes(q.get('tab')))S.ctab=q.get('tab');
started=true;
if(!S.addr.area)navigator.permissions?.query({name:'geolocation'}).then(async p=>{if(p.state!=='granted')return;const n=nearest(S.areas,await position());if(n?.inside&&!S.addr.area){S.addr.area=n.area.id;render();saveAddr()}}).catch(()=>{});
const net=()=>{$('#offline').hidden=navigator.onLine};
addEventListener('online',net);addEventListener('offline',net);net();
render();
// Keep order and menu screens current, but never redraw over someone who is typing or paying.
if(LIVE)setInterval(()=>{
  if(document.hidden||!navigator.onLine||busy||flight||$('#sheet').open||document.activeElement?.matches('input,select,textarea'))return;
  if(['menu','orders'].includes(S.role==='customer'?S.ctab:S.ktab)||S.role==='admin')call('state',null);
},20000);
