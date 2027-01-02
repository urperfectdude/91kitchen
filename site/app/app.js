import{resend}from'../js/resend.js';
import{track}from'../js/track.js';
import { DISHES, WEEK, NUTRIENTS } from '../js/dishes.js';
import { AREAS, nearest } from '../js/areas.js';
import { CHEF } from '../js/chef.js';
import { was } from '../js/cards.js';
import { menuOf, SL, SN, WIN, PLATES, CHEF_PLANS, OLD_PLANS, iso, pd, addD, today, t12, esc, listed, creditsText, plainChef } from '../js/menu.js';
import { install, isInstalled, whenInstalled } from '../js/pwa.js';

const $=s=>document.querySelector(s);
// LIVE: the Droplet build, backed by /api. Otherwise everything is simulated in this browser (GitHub Pages).
const LIVE=document.documentElement.dataset.backend==='api';
const CONSOLE=LIVE&&document.body.dataset.console==='chef'; // served on the chef address, where the app is only the chef console
const apart=()=>LIVE&&!!S.hosts?.chef; // the console has its own address, and one sign-in covers both
const ME='Aarav M.';
const isMine=o=>LIVE?o.mine:o.cust===ME;
const preview=()=>!LIVE||S.payments==='simulated';
const fd=s=>pd(s).toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
const rel=s=>{const k=Math.round((pd(s)-today())/864e5);return k===0?'Today':k===1?'Tomorrow':k===-1?'Yesterday':fd(s)};
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');

const DOTS=['#F4D35E','#C9D88A','#E2B56B','#FF9F7A','#7FD8C2'];
const src=p=>p.startsWith('data:')?p:'../'+p;
const pic=m=>`<img src="${esc(src(m.photo))}" width="900" height="1200" decoding="sync" alt="${esc(m.n)}">`;
const nut=m=>`<div class="nut"><div class="nh"><span class="hw" style="font-size:17px">Nutrition per portion</span><b>${m.kcal} kcal</b></div>${NUTRIENTS.map(([l,max,c],i)=>`<div class="nr"><span>${l}</span><i><b style="width:${Math.min(100,m.mac[i]/max*100)}%;background:${c}"></b></i><em>${m.mac[i]}g</em></div>`).join('')}${m.sample?'<small class="hint" style="margin:0">Sample values</small>':''}</div>`;
const logo=s=>`<span class="wm" style="font-size:${Math.round(s*0.55)}px"><span>91</span>kitchen</span>`;
const ico=p=>`<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const IC={menu:'<path d="M3 12h18a9 9 0 0 1-18 0zM8 8c0-2 2-2 2-4M13 8c0-2 2-2 2-4"/>',plans:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',orders:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',acct:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',edit:'<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'};

// ---- state
const ST={placed:'Awaiting chef',accepted:'Accepted',preparing:'Preparing',out:'Out for delivery',delivered:'Delivered',cancelled:'Cancelled',declined:'Declined'};
const DEAD=['cancelled','declined'];
function seed(){
  const o=[];let id=1001;const t=today(),s='breakfast';
  const add=(off,cust,qty,status,x={})=>{const d=iso(addD(t,off)),m=DISHES.find(y=>y.id===(x.dish||WEEK[pd(d).getDay()][0]));o.push({demo:true,id:'91K-'+(id++),cust,date:d,slot:s,dish:m.id,qty,amt:m.p*qty,status,at:Date.now()-864e5*Math.max(1,2-off),...x})};
  const others=['Neha K.','Rohit S.','Fatima A.','Vikram P.','Ishita R.','Kabir D.','Meera J.','Arjun T.'];
  for(let off=-6;off<0;off++)others.slice(0,4+((off+9)%4)).forEach((c,k)=>add(off,c,1+(k%2),'delivered'));
  add(-5,ME,2,'delivered');add(-3,ME,1,'declined',{refund:'Chef ran short of rava, so this one was declined.'});add(-1,ME,1,'delivered');
  add(-2,'Neha K.',1,'cancelled');
  add(0,ME,1,'out');add(0,'Neha K.',2,'out');add(0,'Rohit S.',1,'preparing');
  add(1,'Fatima A.',1,'placed');add(1,'Meera J.',2,'accepted');add(1,'Kabir D.',1,'placed',{dish:'paratha'});
  add(2,ME,2,'placed');add(2,'Neha K.',2,'placed');add(3,'Ishita R.',1,'placed');
  return o;
}
const fresh=()=>({v:8,chef:CHEF,areas:AREAS,dishes:DISHES,week:WEEK,role:'customer',ctab:'menu',day:0,slot:'breakfast',cart:[],orders:LIVE?[]:seed(),plansOn:[],credits:0,cut:{breakfast:'20:00'},ahead:7,paused:false,closed:{},edits:{},ktab:'orders',kday:1,kmday:0,authed:false,otp:false,otab:'up',addr:LIVE?{line:'',area:null}:{line:'Flat 402, B wing',area:1},plan:{id:null,start:0,pick:{}},seq:1200});
let S=fresh();

// Saved per deployment path, because every github.io project shares one localStorage.
const STORE='91kitchen:'+new URL('../',location.href).pathname;
const KEEP=['v','chef','dishes','week','cart','plan','edits','closed','booked','cut','ahead','areas','paused','payments']; // nothing personal stays on the device
const SIGNED_IN=STORE+':in'; // only says that someone is signed in: js/enter.js then skips the landing page
const save=()=>{syncCart();try{localStorage.setItem(STORE,JSON.stringify({...(LIVE?Object.fromEntries(KEEP.map(k=>[k,S[k]])):S),authed:false,otp:false,savedOn:iso(today())}))}catch(e){console.warn('Could not save',e)}};
function load(){
  try{
    const d=JSON.parse(localStorage.getItem(STORE));
    if(!d||d.v!==8||(!LIVE&&!Array.isArray(d.orders))||!Array.isArray(d.cart))return;
    S={...fresh(),...d,role:'customer',ctab:'menu'};if(!LIVE){S.chef=CHEF;if(!S.weekSet)S.week=WEEK} // the preview follows the starting menu until the visitor changes it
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
// A cart key is "date|slot|dish". Without the dish it means the dish of the day.
// Every dish draws on the same number of plates the kitchen cooks that day.
const dishOf=id=>S.dishes.find(x=>x.id===id);
const dayMenu=d=>menuOf(d,S.week,S.edits).map(dishOf).filter(x=>x?.on);
const dayDish=d=>dayMenu(d)[0]||S.dishes.find(x=>x.on);
function meal(key){
  const[d,s,id]=key.split('|'),sk=d+'|'+s;
  const m={...((id&&dishOf(id))||dayDish(d)),key,sk,date:d,slot:s};
  m.portions=S.edits[sk]?.portions??PLATES;m.booked=booked(sk);m.left=Math.max(0,m.portions-m.booked);return m;
}
const oname=o=>o.name||meal(okey(o)).n;
const dishKey=(d,id)=>d+'|breakfast|'+id;
const slotInCart=key=>S.cart.filter(c=>sameSlot(c.key,key)).reduce((a,c)=>a+c.qty,0);
const cutAt=(d,s)=>{const[h,mi]=S.cut[s].split(':').map(Number);const x=pd(d);return new Date(x.getFullYear(),x.getMonth(),x.getDate()-1,h,mi)};
const cutLabel=(d,s)=>{const c=iso(cutAt(d,s));const r=rel(c);return `${t12(S.cut[s])} ${r==='Today'?'tonight':r==='Tomorrow'?'tomorrow':'on '+fd(c)}`};
function status(m){
  if(S.paused)return['paused','The kitchen has paused new orders for now.'];
  if(!m.on)return['off','This dish is no longer on the menu.'];
  if(!dayMenu(m.date).some(x=>x.id===m.id))return['off',`Not on the menu for ${rel(m.date).toLowerCase()}.`];
  if(S.closed[m.sk])return['closed','Chef isn’t taking orders for this meal.'];
  if(Date.now()>=cutAt(m.date,m.slot))return['cutoff',`Pre-orders closed at ${t12(S.cut[m.slot])}.`];
  if(m.left<=0)return['soldout','All plates are booked. Try another day.'];
  return['open',''];
}
const dur=ms=>{if(ms<=0)return'closed';const d=Math.floor(ms/864e5),h=Math.floor(ms%864e5/36e5),m=Math.floor(ms%36e5/6e4);return d?`${d}d ${h}h`:h?`${h}h ${m}m`:`${m}m`};
const inCart=key=>S.cart.find(c=>c.key===key);
const cartN=()=>S.cart.reduce((a,c)=>a+c.qty,0);
const cartSub=()=>S.cart.reduce((a,c)=>a+meal(c.key).p*c.qty,0);
// Meal credits: one is one breakfast, any dish. They cover the dearest meals in the cart first; the server works it out the same way.
const credits=()=>LIVE?S.user?.credits||0:S.credits;
function cartPay(){
  const each=S.cart.flatMap(c=>Array(c.qty).fill(meal(c.key).p)).sort((a,b)=>b-a),used=Math.min(credits(),each.length),sum=l=>l.reduce((a,p)=>a+p,0);
  return{used,covered:sum(each.slice(0,used)),tot:sum(each.slice(used))};
}
const payLabel=p=>p.tot||!p.used?`Pay ${inr(p.tot)}`:`Book with ${creditsText(p.used)}`;
const creditBox=()=>credits()?`<div class="box"><h3>${creditsText(credits())}</h3><p class="hint" style="margin:0">One credit is one breakfast, any dish. ${credits()===1?'It’s':'They’re'} used first when you check out, and ${credits()===1?'never expires':'never expire'}.</p></div>`:'';
// Orders paid for before meal credits existed go back as money.
const cash=o=>o.back==='money';
const canCancel=o=>o.back!=='none'&&['placed','accepted'].includes(o.status)&&Date.now()<cutAt(o.date,o.slot);
const vg='<span class="vg" role="img" aria-label="Veg"></span>'; // the whole menu is vegetarian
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
  const d=ds[S.day],list=dayMenu(d),m=meal(d+'|breakfast'),[st,why]=list.length?status(m):['off','The chef hasn’t planned this day yet. Try another day.'];
  return `<section class="hero">
    <div class="hrow"><button class="loc" data-act="${myArea()?'tab':'locate'}" data-t="account">${ico('<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>')} ${myArea()?esc(myArea().name):'Find my location'}</button><span class="hw" style="font-size:18px">${LIVE?(S.user?.name?'Hi, '+esc(S.user.name.split(' ')[0]):''):'Hi, Aarav'}</span></div>${LIVE&&!myArea()?`<p class="hint">${ROUGH}</p>`:''}
    <p class="hw eb">Ghar ka nashta, made fresh <svg width="30" height="18" viewBox="0 0 34 20" fill="none" aria-hidden="true"><path d="M2 6c8-4 18-4 26 6M28 12l-1-7M28 12l-7 0" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></p>
    <h1>${rel(d)}’s healthy, <span class="hl">homely</span> breakfast</h1>
    <span class="cd"><i></i>${st==='cutoff'?'Pre-orders closed':`Closes in <b data-cd="${+cutAt(d,'breakfast')}"></b> · ${cutLabel(d,'breakfast')}`}</span>
  </section>
  <div class="dates scroll" role="group" aria-label="Day">${ds.map((x,i)=>{const dt=pd(x);return `<button data-act="day" data-i="${i}" aria-pressed="${i===S.day}"><small>${i===0?'Tmrw':dt.toLocaleDateString('en-IN',{weekday:'short'})}</small><b>${dt.getDate()}</b></button>`}).join('')}</div>
  <section class="menu"><div class="menuh"><h2>${list.length>1?'Pick your breakfast':'On the menu'}</h2>${st==='open'?`<span class="left${m.left<=5?' low':''}">${m.left} of ${m.portions} plates left</span>`:''}</div>
    ${st==='open'?'':`<div class="closed">${why}</div>`}
    <div class="dishes">${list.map(x=>dishCard(dishKey(d,x.id),st==='open')).join('')}</div>
  </section>
  <section class="chefc"><div class="av">${ico('<path d="M6 13a4 4 0 0 1 1-7.9 5 5 0 0 1 10 0A4 4 0 0 1 18 13v7H6zM6 17h12"/>')}</div><div><b>Cooked by Chef ${esc(plainChef(S.chef.name))}</b><p>${S.chef.about?esc(S.chef.about):'Every plate made fresh the morning of delivery, with its nutrients calculated.'}</p>${mapLink()}</div></section>
  <section class="how"><p class="hw" style="margin:0 0 2px;font-size:18px">Healthy, homely breakfast</p><h3>Fresh every morning, at your door.</h3><ol>
    <li><b>1</b>Pick a healthy breakfast. Every dish shows its calories and macros.</li>
    <li><b>2</b>Orders close at ${t12(S.cut.breakfast)} the night before, so the chef can shop fresh.</li>
    <li><b>3</b>It’s cooked that morning and brought to you warm.</li></ol></section>
  ${LIVE?'':'<p class="sample">Photos are real; prices and nutrition are samples.</p>'}`;
}
const ROUGH='If we don’t deliver where you are, we save the rough spot, without your name, to plan new areas.';
const myArea=()=>S.areas.find(a=>a.id===S.addr.area);
const addrFields=id=>`<label class="fld"><span>Delivery location</span><select id="area${id}" data-ch="area"><option value="">Choose a location</option>${S.areas.map(a=>`<option value="${a.id}" ${a.id===S.addr.area?'selected':''}>${esc(a.name)}</option>`).join('')}</select></label>
    <button class="btn sm ghost" data-act="locate">${ico('<circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>')}Use my location</button>
    <label class="fld"><span>Flat and wing, or desk</span><input id="addr${id}" data-ch="addr" maxlength="300" autocomplete="address-line1" placeholder="Flat 402, B wing" value="${esc(S.addr.line)}"></label>
    <p class="hint">${myArea()?`<span class="okt">✓ We deliver here</span>, free. ${esc(myArea().address)}, ${esc(myArea().pincode)}.`:'We deliver only inside '+(listed(S.areas.map(a=>esc(a.name)))||'our delivery area')+' for now.'}</p>${LIVE?`<p class="hint">${ROUGH}</p><button class="btn sm ghost" data-act="ask">Ask us to deliver in your area</button>`:''}`;
// Compared with our delivery areas here. Only when it is outside all of them does a rough version (about 100 m) go to the server.
const position=()=>new Promise((ok,no)=>navigator.geolocation?navigator.geolocation.getCurrentPosition(p=>ok({lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy}),no,{enableHighAccuracy:true,timeout:15000,maximumAge:60000}):no());
async function locate(){
  toast('Finding you…');
  const here=await position().catch(()=>null);
  if(!here)track('nolocation');
  if(!here)return toast('We couldn’t get your location. Choose a location from the list.');
  const n=nearest(S.areas,here);
  if(n?.inside){track('located');S.addr.area=n.area.id;render();saveAddr();return toast(`You’re at ${n.area.name}. We deliver here.`)}
  const rough=x=>Math.round(x*1000)/1000;track('elsewhere',{lat:rough(here.lat),lng:rough(here.lng)});
  const km=n&&(n.away<1000?Math.round(n.away/10)*10+' m':(n.away/1000).toFixed(n.away<1e4?1:0)+' km');
  sheet(`<h3>We don’t deliver where you are yet</h3><p class="hint">${n?`The nearest place we deliver to is ${esc(n.area.name)}, about ${km} away.`:'No delivery areas are open right now.'}</p>${n?`<button class="btn" data-act="pickarea" data-id="${n.area.id}">Deliver to ${esc(n.area.name)}</button>`:''}${LIVE?'<button class="btn ghost" data-act="ask" style="margin-top:8px">Ask us to deliver in your area</button>':''}<button class="btn ghost" data-act="close" style="margin-top:8px">Close</button>`);
}
function askArea(){
  sheet(`<h3>Ask us to deliver in your area</h3><p class="hint">The more people ask, the sooner we come.</p><label class="fld"><span>Society or building, and area</span><input id="rplace" maxlength="160" placeholder="Green Park, Sector 5, Kharghar"></label><label class="fld"><span>Pincode</span><input id="rpin" inputmode="numeric" maxlength="6" autocomplete="postal-code"></label><label class="fld"><span>Mobile number (optional)</span><input id="rphone" type="tel" inputmode="tel" autocomplete="tel-national" value="${esc(S.user?.phone||'')}"></label><p class="hint">We’ll use your number only to tell you when we start there.</p><button class="btn" data-act="asksend">Send request</button><button class="btn ghost" data-act="close" style="margin-top:8px">Close</button>`);
  $('#rplace').focus();
}
const staffLinks=()=>LIVE&&S.user?.role!=='chef'?'':`<div class="box"><h3>Kitchen</h3><p class="hint">${LIVE?'Only chefs see this.':'In this preview anyone can look around.'}</p>${apart()?`<a class="btn sm" href="${esc(S.hosts.chef)}/">Chef console</a>`:'<button class="btn sm" data-act="role" data-role="chef">Chef console</button>'}</div>`;
const siteApp=(tab='account')=>`${esc(S.hosts.site)}/app/?tab=${tab}`;
const backLink=()=>CONSOLE?`<a class="btn sm ghost" href="${siteApp()}">Customer app</a>`:'<button class="btn sm ghost" data-act="role" data-role="customer">Back to the app</button>';
const mapLink=()=>S.areas.length?`<p>Delivering to ${listed(S.areas.map(a=>a.map?`<a href="${esc(a.map)}" target="_blank" rel="noopener" style="color:var(--ink);font-weight:600">${esc(a.name)}</a>`:esc(a.name)))}</p>`:'';
// Every dish of the day gets the same card. The photo and the nutrition line open the full details.
function dishCard(k,open){
  const m=meal(k),c=inCart(k),name=esc(m.n);
  return `<article class="dish"><button class="ph" data-act="detail" data-k="${k}" aria-label="See what’s in ${name}">${pic(m)}</button><div class="db">
    <div class="dn">${vg}<h3>${name}</h3></div>${m.mr?`<p class="hw" lang="mr">${esc(m.mr)}</p>`:''}
    <button class="more" data-act="detail" data-k="${k}" data-from="text" aria-label="${m.kcal} kcal, ${m.mac[0]}g protein. All details of ${name}">${m.kcal} kcal · ${m.mac[0]}g protein</button>
    <div class="df"><span class="pr">${was(m)}${inr(m.p)}</span>${!open?'':c?`<div class="step sm"><button data-act="dec" data-k="${k}" aria-label="Remove one ${name}">−</button><b>${c.qty}</b><button data-act="inc" data-k="${k}" aria-label="Add one ${name}">+</button></div>`:`<button class="btn sm" data-act="inc" data-k="${k}" aria-label="Add ${name}">Add</button>`}</div>
  </div></article>`;
}
function cCart(){
  if(!S.cart.length)return `<div class="pt"><h1>Your cart</h1></div><div class="empty"><h3>Nothing here yet</h3><p>Pick a day and a healthy breakfast.</p><button class="btn" data-act="tab" data-t="menu">Browse the menu</button></div>`;
  const sub=cartSub(),p=cartPay(),off=S.cart.reduce((a,c)=>a+(meal(c.key).off||0)*c.qty,0),ok=!!myArea();
  return `<div class="pt"><h1>Your cart</h1><p>${cartN()} ${cartN()>1?'meals':'meal'} ${(n=>n>1?`across ${n} days`:'on '+fd(S.cart[0].key.split('|')[0]))(new Set(S.cart.map(c=>c.key.split('|')[0])).size)}</p></div>
  <div class="box">${S.cart.map(c=>{const m=meal(c.key),[st,why]=status(m);return `<div class="line"><div class="mini">${pic(m)}</div><div class="grow"><b>${esc(m.n)}</b><small>${rel(m.date)} · ${SN[m.slot]} · ${inr(m.p)}</small>${st!=='open'?`<small class="bad"><br>${why}</small>`:''}</div><div class="step sm"><button data-act="dec" data-k="${c.key}" aria-label="Remove one">−</button><b>${c.qty}</b><button data-act="inc" data-k="${c.key}" aria-label="Add one">+</button></div></div>`}).join('')}</div>
  <div class="box"><h3>Deliver to</h3>${addrFields('')}</div>
  <div class="box"><h3>Payment</h3>
    <p class="hint">${preview()?'<b>Preview: no money is taken.</b> ':'Pay by UPI, card or netbanking on the next screen. '}All orders are prepaid. If you cancel before the cutoff, or the chef can’t take an order, each meal comes back as a meal credit.</p></div>
  <div class="box"><div class="row"><span>Meals</span><span>${inr(sub+off)}</span></div>${off?`<div class="row okt"><span>Introductory discount</span><span>−${inr(off)}</span></div>`:''}<div class="row"><span>Delivery</span><span class="okt">Free</span></div>${p.used?`<div class="row okt"><span>${creditsText(p.used)}</span><span>−${inr(p.covered)}</span></div>`:''}<div class="row tot"><span>To pay</span><span>${inr(p.tot)}</span></div></div>
  <div style="padding:4px 16px 16px"><button class="btn" data-act="pay" ${ok?'':'disabled'}>${payLabel(p)}</button></div>`;
}
const planList=()=>LIVE?S.chefPlans||[]:CHEF_PLANS;
const planStarts=()=>days().filter(d=>Date.now()<cutAt(d,'breakfast')); // a plan starts on a day still taking orders
// The days a plan covers: from the start, each day the chef is cooking, until it has enough. The server counts them the same way.
function planDays(start,n){const out=[];for(let i=0;out.length<n&&i<n+60;i++){const d=iso(addD(pd(start),i)),m=dayMenu(d);if(!S.closed[d+'|breakfast']&&m.length)out.push({date:d,menu:m})}return out}
function planCalc(){
  const L=planList(),P=L.find(p=>p.id===S.plan.id)||L[0],ds=planStarts(),start=ds[Math.min(S.plan.start,ds.length-1)];
  const list=planDays(start,P.n).map(x=>({...x,dish:x.menu.find(m=>m.id===S.plan.pick?.[x.date])||x.menu[0]}));
  const menu=list.reduce((a,x)=>a+x.dish.p,0);
  return{P,start,list,n:list.length,menu,save:Math.max(0,menu-P.price),tot:P.price};
}
const planName=p=>p.name||OLD_PLANS[p.type]||'Plan';
function cPlans(){
  const mine=S.plansOn.filter(p=>!LIVE||p.mine).map(p=>`<div class="line"><div class="mini">${ico(IC.plans)}</div><div class="grow"><b>${esc(planName(p))}</b><small>From ${fd(p.start)} · ${p.status==='active'?'Active':'Cancelled'}</small></div>${p.status==='active'?`<button class="btn sm ghost" data-act="planoff" data-id="${p.id}">Cancel</button>`:''}</div>`).join('');
  const head=`<div class="pt"><h1>Meal plans</h1><p>Book a run of breakfasts from the chef and pick the dish for each day. Skip any day before its cutoff and that meal comes back as a meal credit.</p></div>
  ${mine?`<div class="box"><h3>Your plans</h3>${mine}</div>`:''}`;
  if(!planList().length)return head+`<div class="box"><p class="hint" style="margin:0">The chef hasn’t set up any plans yet. Order day by day from the menu.</p></div>`;
  const c=planCalc(),ds=planStarts(),wk=c.list.slice(0,7).map(x=>x.dish),sum=[0,0,0,0];let kc=0;wk.forEach(m=>{kc+=m.kcal;m.mac.forEach((g,i)=>sum[i]+=g)});
  const totals=`<div class="box"><h3>Your ${wk.length===7?'first week':'breakfasts'}, added up</h3><p class="hint">${wk.length} breakfasts, one portion a day.${wk.some(m=>m.sample)?' Sample values.':''}</p><div class="row"><span>Energy</span><b>${kc.toLocaleString('en-IN')} kcal</b></div>${NUTRIENTS.map(([l],i)=>`<div class="row"><span>${l}</span><b>${sum[i]}g</b></div>`).join('')}</div>`;
  const short=c.n<c.P.n;
  return head+`
  <div class="plans" role="group" aria-label="Plan">${planList().map(p=>`<button class="plan" data-act="ptype" data-p="${p.id}" aria-pressed="${c.P.id===p.id}"><b>${esc(p.name)}</b><small>${inr(p.price)} · ${inr(Math.round(p.price/p.n))} a breakfast</small><em>${esc(p.chefName||S.chef.name)}</em></button>`).join('')}</div>
  <div class="box"><label class="fld"><span>Start on</span><select id="pstart" data-ch="pstart">${ds.map((d,i)=>`<option value="${i}" ${i===S.plan.start?'selected':''}>${rel(d)==='Tomorrow'?'Tomorrow, ':''}${fd(d)}</option>`).join('')}</select></label></div>
  <div class="box"><h3>Choose your breakfasts</h3><p class="hint">Pick a dish for each day. You can change any of them later in Orders, until ${t12(S.cut.breakfast)} the night before.</p>
  ${c.list.map(x=>`<label class="row pick"><span>${rel(x.date)==='Tomorrow'?'Tomorrow':fd(x.date)}</span>${x.menu.length>1?`<select data-ch="ppick" data-d="${x.date}">${x.menu.map(m=>`<option value="${m.id}" ${m.id===x.dish.id?'selected':''}>${esc(m.n)}</option>`).join('')}</select>`:`<b>${esc(x.dish.n)}</b>`}</label>`).join('')}
  ${short?`<p class="hint bad">The chef isn’t cooking on enough days after this start. Pick another start day.</p>`:''}</div>
  ${totals}<div class="box"><div class="row"><span>${c.n} breakfasts at menu price</span><span>${inr(c.menu)}</span></div>${c.save?`<div class="row okt"><span>Plan saving</span><span>−${inr(c.save)}</span></div>`:''}<div class="row tot"><span>Pay now</span><span>${inr(c.tot)}</span></div>
  <p class="hint">Plates are reserved for you, so a plan never sells out.</p></div>
  <div style="padding:4px 16px 16px"><button class="btn" data-act="subscribe" ${short?'disabled':''}>Pay ${inr(c.tot)} & start</button></div>`;
}
function ocard(o,me=true){
  const m=meal(okey(o)),i={placed:0,accepted:1,preparing:2,out:3,delivered:4}[o.status];
  const steps=[direct(o)?'Booked':'Paid','Accepted','Cooking','On the way','Delivered'];
  return `<article class="oc"><div class="top"><div class="mini">${pic(m)}</div><div class="grow"><b>${esc(oname(o))}${o.qty>1?' ×'+o.qty:''}</b><small>${rel(o.date)} · ${SN[o.slot]} · ${WIN[o.slot]}</small><br>${pill(o.status)}</div><b class="disp" style="font-size:20px">${o.credits&&!o.amt?creditsText(o.credits):inr(o.amt)}</b></div>
  ${i!==undefined&&o.status!=='delivered'?`<div class="tl">${steps.map((s,j)=>`<div class="${j<=i?'on':''}">${s}</div>`).join('')}</div>${o.status==='placed'?`<p class="hint">Chef confirms after ${t12(S.cut[o.slot])} cutoff.</p>`:''}${o.status==='out'?`<p class="hint">${LIVE?'Your rider':'Ramesh'} is on the way with your food.</p>`:''}`:''}
  ${DEAD.includes(o.status)?`<div class="refund">${direct(o)?'Cancelled by the chef.':cash(o)?`${inr(o.amt)} ${o.refunded==='pending'?'is on its way back':'refunded'} to the way you paid.`:`${creditsText(o.qty)} added to your account.`}${o.refund?' '+esc(o.refund):''}</div>`:''}
  <div class="acts"><small class="hint" style="flex:1">Order ${esc(o.id)} · ${direct(o)?'pay the chef':o.credits?`paid with ${creditsText(o.credits)}${o.amt?' and online':''}`:'paid online'}${o.plan?' · plan':''}</small>${me&&o.plan&&canCancel(o)&&dayMenu(o.date).length>1?`<button class="btn sm ghost" data-act="newdish" data-id="${o.id}">Change dish</button>`:''}${me&&canCancel(o)?`<button class="btn sm warn" data-act="cancel" data-id="${o.id}">Cancel</button>`:''}${me&&o.status==='delivered'?`<button class="btn sm ghost" data-act="again">Order again</button>`:''}</div>${me&&o.status==='delivered'?rateRow(o):''}</article>`;
}
// Stars on a delivered order: for two weeks, or for as long as there's a review to show.
const starBtns=(act,id,n)=>`<div class="stars" role="group" aria-label="Your rating">${[1,2,3,4,5].map(i=>`<button data-act="${act}" data-id="${id}" data-n="${i}" aria-pressed="${n===i}" aria-label="${i} out of 5"${i<=n?' class="on"':''}>★</button>`).join('')}</div>`;
const rateRow=o=>o.rating?`<div class="rated"><div class="grow"><b>You gave it ${o.rating} out of 5</b>${o.review?`<small>“${esc(o.review)}”</small>`:''}</div><button class="btn sm ghost" data-act="rate" data-id="${o.id}" data-n="${o.rating}" aria-label="Change your review of ${esc(oname(o))}">Change</button></div>`
  :o.date>=iso(addD(today(),-14))?`<div class="rated"><b class="grow">How was it?</b>${starBtns('rate',o.id,0)}</div>`:'';
function rateSheet(id,n){
  const o=find(id);
  sheet(`<h3>How was your ${esc(oname(o))}?</h3>${starBtns('star',id,n)}<label class="fld"><span>Tell us more (optional)</span><textarea id="rtext" maxlength="500">${esc(o.review||'')}</textarea></label><p class="hint">The chef sees this without your name.</p><button class="btn" data-act="saverate" data-id="${id}">Send review</button><button class="btn ghost" data-act="close" style="margin-top:8px">Close</button>`);
}
const starsIn=()=>+$('#sheet .stars [aria-pressed=true]').dataset.n;
const direct=o=>o.back==='none'; // added by the chef; the customer pays the chef
function cOrders(){
  const t=iso(today()),mine=S.orders.filter(isMine);
  const up=mine.filter(o=>live(o)&&o.status!=='delivered'&&o.date>=t).sort((a,b)=>(a.date+SL.indexOf(a.slot)).localeCompare(b.date+SL.indexOf(b.slot)));
  const past=mine.filter(o=>!up.includes(o)).sort((a,b)=>b.date.localeCompare(a.date)||SL.indexOf(b.slot)-SL.indexOf(a.slot));
  const list=S.otab==='up'?up:past,spent=past.filter(o=>o.status==='delivered').reduce((a,o)=>a+o.amt,0);
  return `<div class="pt"><h1>Orders</h1><p>${past.filter(o=>o.status==='delivered').length} meals delivered · ${inr(spent)} spent</p></div>
  <div class="seg" style="--n:2"><button data-act="otab" data-t="up" aria-pressed="${S.otab==='up'}">Upcoming (${up.length})</button><button data-act="otab" data-t="past" aria-pressed="${S.otab==='past'}">History (${past.length})</button></div>
  ${creditBox()}${list.length?list.map(o=>ocard(o)).join(''):`<div class="empty"><h3>${S.otab==='up'?'No upcoming meals':'No past orders'}</h3><button class="btn" data-act="tab" data-t="menu">Pre-order for tomorrow</button></div>`}`;
}
// ?about: the landing page otherwise sends signed-in customers and the installed app back here.
let onDevice=false; // installed on this device, but open in the browser now
const appBox=()=>`<div class="box">${isInstalled()?'':onDevice?`<h3>You have the app</h3><p class="hint">91kitchen is installed on this device.</p><a class="btn ghost" href="./" target="_blank" rel="noopener">Open app</a>`:`<h3>Get the app</h3><p class="hint">91kitchen installs from the browser: no app store, about 1 MB.</p><button class="btn ghost" data-act="install">Add to home screen</button>`}<p class="hint"${isInstalled()?'':' style="margin:12px 0 0"'}><a href="../?about">About 91kitchen</a> · <a href="../policies/">Policies</a></p></div>`;
function cAcct(){
  if(LIVE)return cAcctLive();
  return `<div class="pt"><h1>Account</h1></div>
  <div class="chefc"><div class="av">A</div><div><b>Aarav M.</b><p>+91 98765 55501</p></div></div>
  ${creditBox()}<div class="box"><h3>Delivery address</h3>${addrFields('2')}</div>
  ${appBox()}
  ${staffLinks()}
  <p class="sample">Sample customer profile.</p>`;
}

// ---- chef
function chef(){
  if(LIVE)S.authed=staffed();
  if(!S.authed&&LIVE)return `<div class="phone"><section class="hero k" style="flex:1;padding-top:40px">${logo(72)}<h1 style="font-size:40px;margin:16px 0 8px">Chef login</h1><p style="opacity:.85;margin:0 0 20px">Manage orders, menus and cutoff times.</p>
    ${S.user?`<p class="hint" style="color:#1F2A2E">+91 ${esc(S.user.phone)} isn’t a chef’s number. Sign out, then sign in with the number the admin added.</p><button class="btn" data-act="logout">Sign out</button>`
      :`<button class="btn" data-act="login" style="background:#FFC21A;color:#1F2A2E">Sign in with your mobile</button><button class="btn ghost" data-act="pwlogin" style="margin-top:8px">Use your chef ID and password</button>`}
    <p class="hint" style="color:#56666B">Only a chef’s number can sign in. You stay signed in on the customer app too.</p>${backLink()}</section></div>`;
  if(!S.authed)return `<div class="phone"><section class="hero k" style="flex:1;padding-top:40px">${logo(72)}<h1 style="font-size:40px;margin:16px 0 8px">Chef login</h1><p style="opacity:.85;margin:0 0 20px">Manage orders, menus and cutoff times.</p>
    <label class="fld"><span>Mobile number</span><input id="kphone" inputmode="tel" value="+91 98765 55500" style="background:#fff;color:#1F2A2E"></label>
    ${S.otp?`<label class="fld"><span>6-digit code sent by SMS</span><input id="kcode" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="Any 6 digits in this prototype" style="background:#fff;color:#1F2A2E"></label><button class="btn" data-act="verify" style="background:#FFC21A;color:#1F2A2E">Verify & continue</button>`:`<button class="btn" data-act="sendotp" style="background:#FFC21A;color:#1F2A2E">Send code</button>`}
    <p class="hint" style="color:#56666B">Only the registered chef number can sign in. Customers see their usual app.</p>${backLink()}</section></div>`;
  const v={orders:kOrders,menu:kMenu,settings:kSet}[S.ktab]();
  const pend=S.orders.filter(o=>o.status==='placed'&&o.date>=iso(today())).length;
  return `<div class="phone"><div class="main">${v}</div><nav class="nav" style="--n:3" aria-label="Chef">${[['orders','Orders',IC.orders],['menu','Menu',IC.edit],['settings','Cutoffs',IC.clock]].map(([t,n,i])=>`<button data-act="ktab" data-t="${t}" aria-pressed="${S.ktab===t}">${ico(i)}${n}${t==='orders'&&pend?`<em>${pend}</em>`:''}</button>`).join('')}</nav></div>`;
}
const NEXT={accepted:['preparing','Start cooking'],preparing:['out','Out for delivery'],out:['delivered','Delivered']};
function kOrders(){
  const ds=[iso(today()),...days()];if(S.kday>=ds.length)S.kday=0;const d=ds[S.kday];
  const os=S.orders.filter(o=>o.date===d),pend=os.filter(o=>o.status==='placed');
  const day=meal(d+'|breakfast'),count={};
  os.filter(live).forEach(o=>{const n=oname(o);count[n]=(count[n]||0)+o.qty});
  const tiles=`<div><b>${day.booked}<span style="font-size:15px;opacity:.7">/${day.portions}</span></b><small>Plates booked</small></div>`+Object.entries(count).map(([n,q])=>`<div><b>${q}</b><small>${esc(n)}</small></div>`).join('');
  return `<section class="hero k"><div class="hrow"><span class="hw" style="font-size:18px">Chef console</span>${backLink()}</div><div class="hrow" style="margin-top:8px"><span class="loc">${S.paused?'⏸ Orders paused':'● Taking orders'}</span></div>
    <h1 style="font-size:32px;margin:12px 0 0">${rel(d)}: ${(n=>n+(n===1?' plate':' plates'))(os.filter(live).reduce((a,o)=>a+o.qty,0))} to cook</h1>${pend.length?`<p style="margin:6px 0 0;opacity:.9">${pend.length} waiting for you to accept</p>`:''}<div class="tiles">${tiles}</div></section>
  <div class="dates scroll">${ds.map((x,i)=>{const dt=pd(x),n=S.orders.filter(o=>o.date===x&&o.status==='placed').length;return `<button data-act="kday" data-i="${i}" aria-pressed="${i===S.kday}"><small>${i===0?'Today':dt.toLocaleDateString('en-IN',{weekday:'short'})}${n?' •':''}</small><b>${dt.getDate()}</b></button>`}).join('')}</div>
  <div style="padding:8px 16px 0"><button class="btn ghost" data-act="korder">Add an order for a customer</button></div>
  ${pend.length?`<div style="padding:8px 16px"><button class="btn" data-act="acceptall" data-d="${d}">${pend.length>1?`Accept all ${pend.length} pending`:'Accept the pending order'}</button></div>`:''}
  ${SL.map(s=>{const l=os.filter(o=>o.slot===s);if(!l.length)return'';return `<div class="box"><h3>${SN[s]} orders</h3><p class="hint" style="margin-top:-4px">Deliver ${WIN[s]} · cutoff ${cutLabel(d,s)}</p>${l.map(o=>{const n=NEXT[o.status];return `<div class="kord${live(o)?'':' dim'}"><div class="grow"><b>${esc(o.cust)} · ${o.qty} plate${o.qty>1?'s':''}</b><small>${esc(oname(o))} · ${esc(o.id)} · ${inr(o.amt)} ${direct(o)?'to collect':'paid'}</small>${o.phone?`<small><br>${o.address?esc(o.address):'No address saved'} · <a href="tel:+91${esc(o.phone)}">${esc(o.phone)}</a></small>`:''}<br>${pill(o.status)}</div><div class="acts" style="margin:0;flex-direction:column">${o.status==='placed'?`<button class="btn sm" data-act="accept" data-id="${o.id}">Accept</button><button class="btn sm warn" data-act="decline" data-id="${o.id}">Decline</button>`:n?`<button class="btn sm ghost" data-act="adv" data-id="${o.id}">${n[1]}</button>${direct(o)&&o.status==='accepted'?`<button class="btn sm warn" data-act="decline" data-id="${o.id}">Cancel</button>`:''}`:''}</div></div>`}).join('')}</div>`}).join('')||'<div class="empty"><h3>No orders for this day yet</h3><p>Orders show up here as customers book.</p></div>'}
  ${S.reviews?.length?`<div class="box"><h3>What customers said</h3>${S.reviews.map(r=>`<div class="line"><div class="grow"><b>${esc(r.dish)}</b>${r.review?`<small>“${esc(r.review)}”</small>`:''}</div><b>${r.rating} out of 5</b></div>`).join('')}</div>`:''}
  <p class="sample">${LIVE?'':'Sample orders. '}Declining gives the customer their meals back as credits. For an order you added yourself, the customer pays you, so there’s no credit.</p>`;
}
// An order for someone who phoned or asked in person.
const orderDays=()=>[iso(today()),...days()].filter(d=>!S.closed[d+'|breakfast']&&dayMenu(d).length);
const menuOpts=d=>dayMenu(d).map(x=>`<option value="${esc(x.id)}">${esc(x.n)} · ${inr(x.p)}</option>`).join('');
function orderForm(){
  const l=orderDays(),d=l.includes([iso(today()),...days()][S.kday])?[iso(today()),...days()][S.kday]:l[0];
  if(!d)return toast('No open days. Open one in Menu first.');
  sheet(`<h3>Add an order</h3><p class="hint">For a customer who called or asked you directly. They pay you, not the app.</p>
    <label class="fld"><span>Customer’s mobile number</span><input id="kophone" type="tel" inputmode="tel" autocomplete="off" maxlength="16" placeholder="98765 43210"></label>
    <label class="fld"><span>Customer’s name</span><input id="koname" autocomplete="off" maxlength="60"></label>
    <label class="fld"><span>Date</span><select id="kodate" data-ch="korder">${l.map(x=>`<option value="${x}" ${x===d?'selected':''}>${/^To/.test(rel(x))?rel(x)+', ':''}${fd(x)}</option>`).join('')}</select></label>
    <label class="fld"><span>Dish</span><select id="kodish" data-ch="korder">${menuOpts(d)}</select></label>
    <label class="fld"><span>Quantity</span><input id="koqty" data-ch="korder" type="number" inputmode="numeric" min="1" max="50" value="1"></label>
    <div class="row tot"><span>To collect</span><span id="kototal" role="status"></span></div>
    <button class="btn" data-act="saveorder" style="margin-top:12px">Add order</button><button class="btn ghost" data-act="close" style="margin-top:8px">Close</button>`);
  orderTotal();
}
const orderTotal=()=>{const q=+$('#koqty').value;$('#kototal').textContent=inr((dishOf($('#kodish').value)?.p||0)*(q>0?q:0))};
async function saveOrder(){
  const phone=$('#kophone').value.replace(/\D/g,''),name=$('#koname').value.trim(),date=$('#kodate').value,dish=$('#kodish').value,qty=Number($('#koqty').value);
  if(!/^(0|91)?[6-9]\d{9}$/.test(phone))return toast('Enter a 10-digit mobile number.');
  if(!name)return toast('Enter the customer’s name.');
  if(!Number.isInteger(qty)||qty<1||qty>50)return toast('The quantity should be between 1 and 50.');
  if(LIVE){if(!await call('kitchen/order',{phone,name,date,dish,qty}))return}
  else{const m=meal(date+'|breakfast');if(date>iso(today())&&qty>m.left)return toast(`Only ${m.left} plates left that day.`);S.orders.push({id:'91K-'+(++S.seq),cust:name,phone:phone.slice(-10),date,slot:'breakfast',dish,qty,amt:dishOf(dish).p*qty,back:'none',status:'accepted',at:Date.now()})}
  S.kday=[iso(today()),...days()].indexOf(date);close();render();toast('Order added.');
}
const WD=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const dishOpts=(id,none,not=[])=>(none?`<option value="">+ Add a dish</option>`:'')+S.dishes.filter(x=>x.on&&!not.includes(x.id)).map(x=>`<option value="${esc(x.id)}" ${x.id===id?'selected':''}>${esc(x.n)}</option>`).join('');
// One day's dishes, as many as the chef likes: a picker for each, and one more to add another. data says which day: k (a date) or i (a weekday).
const dayList=({k,i})=>(k?menuOf(k.split('|')[0],S.week,S.edits):[].concat(S.week[i])).filter(id=>dishOf(id)?.on);
const picks=(label,id,list,data)=>`<fieldset class="fld picks"><legend>${label}</legend>${list.map((x,j)=>`<div class="pickrow"><select id="${id}-${j}" aria-label="${esc(label)}, dish ${j+1}" data-ch="daydish" data-j="${j}" ${data}>${dishOpts(x)}</select>${list.length>1?`<button class="btn sm ghost" data-act="rmdish" data-j="${j}" ${data} aria-label="Remove ${esc(dishOf(x).n)}, ${esc(label)}">Remove</button>`:''}</div>`).join('')}${S.dishes.some(x=>x.on&&!list.includes(x.id))?`<select id="${id}-add" aria-label="${esc(label)}, add a dish" data-ch="daydish" data-j="${list.length}" ${data}>${dishOpts(null,true,list)}</select>`:''}</fieldset>`;
// Picking a dish that's already there swaps the two.
const picked=(t,old)=>{const l=[...old],j=+t.dataset.j,at=l.indexOf(t.value);if(at>=0)l[at]=l[j];l[j]=t.value;return l};
function saveDay({k,i},list){
  if(k)return setDay(k,{dishes:list});
  const week=S.week.map((l,n)=>n===+i?list:l);
  if(LIVE)return call('kitchen/settings',{week},'Saved. Customers see it now.');
  S.week=week;S.weekSet=true;render();toast('Saved. Customers see it now.');
}
function kMenu(){
  const ds=days();if(S.kmday>=ds.length)S.kmday=0;const d=ds[S.kmday],key=d+'|breakfast',m=meal(key),open=!S.closed[key];
  return `<div class="pt"><h1>Menu</h1><p>Changes show up right away in the app${LIVE?' and on the website':''}.</p></div>
  <div class="box"><h3>Dishes</h3>${S.dishes.map(x=>`<div class="line${x.on?'':' dim'}"><div class="mini">${pic(x).replace('.webp','-480.webp')}</div><div class="grow"><b>${esc(x.n)}</b><small>${was(x)}${inr(x.p)} · ${x.kcal} kcal${x.on?'':' · off the menu'}</small></div><button class="btn sm ghost" data-act="dish" data-id="${esc(x.id)}" aria-label="Edit ${esc(x.n)}">Edit</button></div>`).join('')}
    <button class="btn" data-act="dish" style="margin-top:12px">Add a dish</button></div>
  <div class="box"><h3>Weekly menu</h3><p class="hint">Add as many dishes as you like for each day. Customers can order only these. The first is shown first, and is what a plan customer gets unless they pick another.</p>${[1,2,3,4,5,6,0].map(i=>picks(WD[i],`wk${i}`,dayList({i}),`data-i="${i}"`)).join('')}</div>
  <div class="pt"><h2>Change one day</h2><p>For a holiday, a special, or more plates than usual.</p></div>
  <div class="dates scroll">${ds.map((x,i)=>{const dt=pd(x);return `<button data-act="kmday" data-i="${i}" aria-pressed="${i===S.kmday}"><small>${dt.toLocaleDateString('en-IN',{weekday:'short'})}${S.closed[x+'|breakfast']?' off':''}</small><b>${dt.getDate()}</b></button>`}).join('')}</div>
  <div class="box"><button class="tog" data-act="kopen" data-k="${key}" aria-pressed="${open}"><span><b>${open?'Taking orders':'Not taking orders'}</b><br><small class="hint">${fd(d)} · ${m.booked} booked</small></span><i></i></button>
    ${picks(`Dishes on ${fd(d)}`,'kd',dayList({k:key}),`data-k="${key}"`)}${S.edits[key]?.dishes?`<button class="btn sm ghost" data-act="kweekly" data-k="${key}">Use the ${WD[pd(d).getDay()]} menu</button>`:''}
    <label class="fld"><span>Plates to cook</span><input id="kpor" type="number" min="0" max="1000" data-ch="kpor" data-k="${key}" value="${m.portions}"></label></div>`;
}
let photo=null; // picked in the open dish form, not saved yet
function dishForm(id){
  const x=dishOf(id)||{n:'',mr:'',note:'',items:[],p:'',kcal:'',mac:['','','',''],sp:1,sample:true};photo=null;
  const num=(i,label,v)=>`<label class="fld"><span>${label}</span><input id="${i}" type="number" inputmode="numeric" min="0" value="${v}"></label>`;
  sheet(`<h3>${id?'Edit '+esc(x.n):'Add a dish'}</h3>
    <div class="pic" id="dprev" ${x.photo?'':'hidden'}>${x.photo?pic(x):''}</div>
    <label class="fld"><span>Photo</span><input type="file" id="dphoto" data-ch="photo" accept="image/*"></label>
    <label class="fld"><span>Name</span><input id="dn" maxlength="60" value="${esc(x.n)}"></label>
    <label class="fld"><span>Name in Marathi (optional)</span><input id="dmr" lang="mr" maxlength="60" value="${esc(x.mr)}"></label>
    <label class="fld"><span>Short description</span><input id="dnote" maxlength="200" value="${esc(x.note)}"></label>
    <label class="fld"><span>What’s in the box (one per line)</span><textarea id="ditems">${esc(x.items.join('\n'))}</textarea></label>
    <div class="two">${num('dp','Regular price (₹)',id?x.p+(x.off||0):'')}${num('doff','Introductory discount (₹)',x.off||0)}</div><p class="hint">Customers pay the regular price minus the discount.</p>
    <div class="two"><label class="fld"><span>Spice</span><select id="dsp">${['Mild','Medium','Hot'].map((n,i)=>`<option value="${i+1}" ${x.sp===i+1?'selected':''}>${n}</option>`).join('')}</select></label></div>
    <h4>Nutrition per portion</h4><div class="two">${num('dkcal','Calories (kcal)',x.kcal)}${NUTRIENTS.map(([l],i)=>num('dm'+i,l+' (g)',x.mac[i])).join('')}</div>
    <label class="chk"><input type="checkbox" id="dreal" ${x.sample?'':'checked'}><span>Worked out from our real recipe. Until you tick this, customers see “Sample values”.</span></label>
    <button class="btn" data-act="savedish" data-id="${esc(id||'')}">${id?'Save dish':'Add to the menu'}</button>
    ${id?`<button class="btn ${x.on?'warn':'ghost'}" data-act="dishon" data-id="${esc(id)}" style="margin-top:8px">${x.on?'Take off the menu':'Put back on the menu'}</button>`:''}<button class="btn ghost" data-act="close" style="margin-top:8px">Close</button>`);
}
async function saveDish(id){
  const n=i=>{const v=$('#'+i).value.trim();return v===''?NaN:Number(v)},x={n:$('#dn').value.trim(),mr:$('#dmr').value.trim(),note:$('#dnote').value.trim(),items:$('#ditems').value.split('\n').map(v=>v.trim()).filter(Boolean),p:n('dp')-(n('doff')||0),off:n('doff')||0,sp:n('dsp'),kcal:n('dkcal'),mac:[0,1,2,3].map(i=>n('dm'+i)),sample:!$('#dreal').checked,...(photo&&{photo})};
  if(!id&&!photo)return toast('Add a photo of the dish.');
  if(!x.n||!x.note||!x.items.length)return toast('Fill in the name, the description and what’s in the box.');
  if(!(x.p>0))return toast('The price should be more than the discount.');
  if(!Number.isInteger(x.p)||![x.off,x.kcal,...x.mac].every(v=>Number.isInteger(v)&&v>=0))return toast('Price and nutrition need whole numbers.');
  if(LIVE){if(!await call('kitchen/dish',id?{id,...x}:x))return}
  else{S.dishes=id?S.dishes.map(d=>d.id===id?{...d,...x}:d):[...S.dishes,{...x,id:'d'+Date.now(),on:true}];render()}
  close();toast('Saved. Customers see it now.');
}
async function toggleDish(id){
  const on=!dishOf(id).on;
  if(LIVE){if(!await call('kitchen/dish',{id,on}))return}
  else{
    if(!on&&(S.week.some(l=>[].concat(l).includes(id))||Object.values(S.edits).some(e=>e.dishes?.includes(id))))return toast('It’s on the menu for a day. Take it off that day first.');
    S.dishes=S.dishes.map(d=>d.id===id?{...d,on}:d);render();
  }
  close();toast(on?'Back on the menu.':'Taken off the menu. Orders already placed stay.');
}
function setDay(k,patch){
  if(LIVE)return plateCall(k,patch,'Saved. Customers see it now.');
  S.edits[k]={...S.edits[k],...patch};render();toast('Saved. Customers see it now.');
}
function kSet(){
  return `<div class="pt"><h1>Cutoffs & availability</h1><p>Orders for a day close at this time the evening before, so you know exactly what to buy and cook.</p></div>
  <div class="box"><h3>Last order time (night before)</h3>${SL.map(s=>`<label class="fld"><span>${SN[s]} · delivered ${WIN[s]}</span><input type="time" id="cut-${s}" data-ch="cut" data-s="${s}" value="${S.cut[s]}"></label>`).join('')}</div>
  <div class="box"><label class="fld"><span>Open the menu how far ahead</span><select id="ahead" data-ch="ahead">${[1,3,7].map(n=>`<option value="${n}" ${S.ahead===n?'selected':''}>${n===1?'Only tomorrow':n+' days'}</option>`).join('')}</select></label></div>
  <div class="box"><button class="tog" data-act="pause" aria-pressed="${!S.paused}"><span><b>${S.paused?'New orders paused':'Accepting new orders'}</b><br><small class="hint">Pause for holidays or a sick day. Existing orders stay.</small></span><i></i></button></div>
  <div class="box"><h3>Delivery</h3><p class="hint" style="margin:0">${LIVE?'':'Own rider: Ramesh · +91 98765 55502<br>'}Serving ${listed(S.areas.map(a=>esc(a.name)))}</p></div>
  ${LIVE?`<div class="box"><h3>Chef profile</h3><p class="hint">Customers see this on the menu.</p>
    <label class="fld"><span>Name</span><input id="cname" maxlength="60" value="${esc(S.chef.name)}"></label>
    <label class="fld"><span>About</span><textarea id="cabout" maxlength="400">${esc(S.chef.about)}</textarea></label>
    <button class="btn" data-act="savechef">Save profile</button></div>`:''}
  <div style="padding:4px 16px 16px"><button class="btn ghost" data-act="logout">Log out</button></div>`;
}

// ---- shell
const VIEWS={customer:cust,chef};
let lastView='';
function render(){
  const a=document.activeElement,sx=$('#app .dates')?.scrollLeft||0;
  const sel=a?.id?'#'+CSS.escape(a.id):a?.dataset?.act?`[data-act="${a.dataset.act}"]`+Object.entries(a.dataset).filter(([k])=>k!=='act').map(([k,v])=>`[data-${k}="${CSS.escape(v)}"]`).join(''):'';
  const view=[S.role,S.ctab,S.day,'breakfast',S.ktab].join();
  $('#app').classList.toggle('still',view===lastView&&!!S.cart.length===hadCart);
  $('#app').innerHTML=VIEWS[S.role]();
  lastView=view;hadCart=!!S.cart.length;
  if($('#app .dates'))$('#app .dates').scrollLeft=sx;
  if(sel&&!$('#sheet').open)(document.querySelector(sel)||document.querySelector(sel.replace('"dec"','"inc"')))?.focus({preventScroll:true});
  // The URL keeps the open tab, so a reload stays put and a landing-page hand-off is never applied twice.
  const url=location.pathname+(S.ctab==='menu'?'':'?tab='+S.ctab);
  if(url!==location.pathname+location.search)history.replaceState(null,'',url);
  if(S.role==='customer'&&(S.ctab==='plans'||S.ctab==='cart'&&S.cart.length))track(S.ctab);
  tick();save();
}
let hadCart=false;
function tick(){document.querySelectorAll('[data-cd]').forEach(e=>e.textContent=dur(+e.dataset.cd-Date.now()))}
setInterval(()=>{if([...document.querySelectorAll('[data-cd]')].some(e=>+e.dataset.cd<=Date.now())&&!S.paused)render();tick()},15000);
let busy=false; // a payment is running: its sheet can't be dismissed
function sheet(h){const s=$('#sheet');s.innerHTML=`<div class="grab"></div>${h}`;if(!s.open)s.showModal();const t=s.querySelector('h3');if(t){t.id='sheett';s.setAttribute('aria-labelledby','sheett')}s.scrollTop=0}
const close=()=>{if(!busy)$('#sheet').close()};
let tt;function toast(t){const e=$('#toast');e.textContent=t;e.showPopover?.();clearTimeout(tt);tt=setTimeout(()=>e.hidePopover?.(),2600)}
function paySheet(amt,done){
  if(!navigator.onLine)return toast('You’re offline. Connect to the internet to pay.');
  busy=true;
  sheet(`<div class="paying"><div class="spin"></div><h3>Paying ${inr(amt)}</h3><p class="hint">Getting your order ready…</p></div><p class="sample">Simulated payment. No money is taken.</p>`);
  setTimeout(()=>{busy=false;const msg=done();render();sheet(`<div class="tick">✓</div><h3 style="text-align:center">Paid ${inr(amt)}</h3><p class="hint" style="text-align:center">${msg}</p><p class="hint" style="text-align:center">This is a preview: no money was taken.</p><button class="btn" data-act="gotoorders">Track my orders</button>`)},1500);
}
function detail(key){
  const m=meal(key),[st,why]=status(m);
  sheet(`<div class="meal" style="margin:0 0 12px"><div class="pic">${pic(m)}</div></div><div class="mt">${vg}<h3 style="flex:1">${esc(m.n)}</h3><span class="disp" style="font-size:24px;font-weight:800">${was(m)}${inr(m.p)}</span></div><p class="hint">${esc(m.note)}</p>
  ${m.mr?`<p class="hw" style="margin:0;font-size:18px">${esc(m.mr)}</p>`:''}${nut(m)}<div class="box" style="margin:10px 0">${m.items.map((n,i)=>`<div class="row"><span style="display:flex;gap:8px;align-items:center"><i style="width:14px;height:14px;border-radius:50%;background:${DOTS[i%5]};box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)"></i>${esc(n)}</span></div>`).join('')}</div>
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
  case'detail':return detail(k);
  case'close':return close();
  case'addclose':close();// fallthrough
  case'inc':{const m=meal(k),c=inCart(k);if(status(m)[0]!=='open')return toast(status(m)[1]);if(slotInCart(k)>=m.left)return toast('That’s all the plates left.');c?c.qty++:S.cart.push({key:k,qty:1});track('add');if(a==='addclose')toast('Added to cart');break}
  case'dec':{const c=inCart(k);if(c&&--c.qty<=0)S.cart=S.cart.filter(x=>x!==c);break}
  case'pay':{
    const bad=S.cart.find(c=>status(meal(c.key))[0]!=='open');if(bad)return toast('Remove items that are closed first.');
    const p=cartPay(),n=S.cart.length;
    const book=()=>{let left=p.used;[...S.cart].sort((a,b)=>meal(b.key).p-meal(a.key).p).forEach(c=>{const[d,s,dish]=c.key.split('|'),free=Math.min(left,c.qty);left-=free;S.orders.push({id:'91K-'+(++S.seq),cust:ME,date:d,slot:s,dish,qty:c.qty,credits:free,amt:meal(c.key).p*(c.qty-free),status:'placed',at:Date.now()})});S.credits-=p.used;S.cart=[];S.otab='up';return `${n} order${n>1?'s':''} sent to the kitchen. The chef confirms after the cutoff; if they can’t, you get your meal credits.`};
    if(p.tot)return paySheet(p.tot,book);
    const msg=book();render();return bookedSheet(p.used,msg);
  }
  case'gotoorders':if(CONSOLE)return void(location.href=siteApp('orders'));close();S.role='customer';S.ctab='orders';S.otab='up';break;
  case'otab':S.otab=b.dataset.t;break;
  case'pwlogin':sheet(`<h3>Chef sign in</h3><p class="hint">For when the SMS code doesn’t arrive. The admin gives you your ID and password.</p><label class="fld"><span>Chef ID</span><input id="pwid" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="30"></label><label class="fld"><span>Password</span><input id="pwpass" type="password" autocomplete="current-password" maxlength="100"></label><button class="btn" data-act="pwgo">Sign in</button>`);$('#pwid').focus();return;
  case'rate':return rateSheet(b.dataset.id,+b.dataset.n);
  case'star':return b.parentNode.childNodes.forEach(x=>{x.setAttribute('aria-pressed',x===b);x.classList.toggle('on',+x.dataset.n<=+b.dataset.n)});
  case'saverate':{const o=find(b.dataset.id);o.rating=starsIn();o.review=$('#rtext').value.trim();close();toast('Thank you for your review.');break}
  case'again':S.ctab='menu';S.day=0;window.scrollTo(0,0);break;
  case'cancel':{const o=find(b.dataset.id);return sheet(`<h3>Cancel this order?</h3><p class="hint">${esc(oname(o))} · ${rel(o.date)} ${SN[o.slot].toLowerCase()}. You can cancel until ${cutLabel(o.date,o.slot)}.</p><div class="refund">${cash(o)?`${inr(o.amt)} goes back to the way you paid automatically.`:`You get ${creditsText(o.qty)}, to use on any breakfast.`}</div><div style="display:grid;gap:8px;margin-top:14px"><button class="btn warn" data-act="docancel" data-id="${o.id}">${cash(o)?'Yes, cancel and refund':'Yes, cancel'}</button><button class="btn ghost" data-act="close">Keep my order</button></div>`)}
  case'docancel':{const o=find(b.dataset.id);if(canCancel(o)){o.status='cancelled';S.credits+=o.qty;toast(`Cancelled. ${creditsText(o.qty)} added.`)}close();break}
  case'ptype':S.plan.id=+b.dataset.p;break;
  case'subscribe':{
    const c=planCalc();
    return paySheet(c.tot,()=>{const pid='PL-'+(++S.seq);S.plansOn.push({id:pid,name:c.P.name,slots:['breakfast'],start:c.start,status:'active'});S.plan.pick={};
      c.list.forEach(x=>S.orders.push({id:'91K-'+(++S.seq),cust:ME,date:x.date,slot:'breakfast',dish:x.dish.id,qty:1,amt:Math.round(c.tot/c.n),status:'placed',plan:pid,at:Date.now()}));
      return `${c.P.name} started from ${fd(c.start)}. All ${c.n} breakfasts are booked.`});
  }
  case'newdish':{const o=find(b.dataset.id);return sheet(`<h3>Change ${rel(o.date).toLowerCase()==='tomorrow'?'tomorrow’s':fd(o.date)+'’s'} breakfast</h3><p class="hint">Pick another dish from that day’s menu. You can change it until ${cutLabel(o.date,o.slot)}.</p><div class="opts">${dayMenu(o.date).map(m=>`<button class="opt" data-act="setdish" data-id="${o.id}" data-d="${m.id}" aria-pressed="${m.id===o.dish}"><span class="dot"></span><span class="grow"><b>${esc(m.n)}</b></span></button>`).join('')}</div>`)}
  case'setdish':{const o=find(b.dataset.id);if(o.plan&&canCancel(o))o.dish=b.dataset.d;close();toast('Dish changed.');break}
  case'planoff':{const p=S.plansOn.find(x=>x.id===b.dataset.id);p.status='cancelled';let r=0;S.orders.forEach(o=>{if(o.plan===p.id&&canCancel(o)){o.status='cancelled';r+=o.qty}});S.credits+=r;toast(`Plan cancelled. ${creditsText(r)} added.`);break}
  case'install':track('install');return install(()=>sheet(`<h3>Add 91kitchen to your home screen</h3><div style="display:flex;gap:16px;align-items:center;margin:12px 0"><img src="../icons/icon-192.png" width="56" height="56" alt="" style="flex:none;border-radius:14px"><div class="grow"><b>91kitchen</b><p class="hint" style="margin:0">Opens full screen, works offline for menus.</p></div></div><ol class="plain spec" style="padding-left:20px"><li><b>Android (Chrome):</b> tap Install app when the banner shows, or ⋮ → Install app.</li><li><b>iPhone (Safari):</b> tap Share → Add to Home Screen.</li></ol><button class="btn" data-act="close" style="margin-top:12px">Got it</button>`));
  case'sendotp':S.otp=true;break;
  case'verify':{const v=$('#kcode')?.value||'';if(!/^\d{6}$/.test(v))return toast('Enter the 6-digit code');S.authed=true;S.otp=false;break}
  case'logout':S.authed=false;S.otp=false;break;
  case'ktab':S.ktab=b.dataset.t;window.scrollTo(0,0);break;
  case'kday':S.kday=+b.dataset.i;break;
  case'kmday':S.kmday=+b.dataset.i;break;
  case'accept':find(b.dataset.id).status='accepted';toast('Accepted. Customer notified.');break;
  case'acceptall':S.orders.forEach(o=>{if(o.date===b.dataset.d&&o.status==='placed')o.status='accepted'});toast('All accepted.');break;
  case'decline':{const o=find(b.dataset.id);return sheet(`<h3>${direct(o)?'Cancel':'Decline'} ${esc(o.cust)}’s order?</h3><p class="hint">${o.qty} × ${esc(oname(o))}, ${rel(o.date)}. ${direct(o)?'You added this order, so tell the customer yourself.':cash(o)?`${inr(o.amt)} is refunded to them automatically.`:`They get ${creditsText(o.qty)} automatically.`}</p><div class="opts">${['Ran short of ingredients','Too many orders to cook well','Can’t deliver to this address'].map((r,i)=>`<button class="opt" data-act="dodecline" data-id="${o.id}" data-r="${i}"><span class="dot"></span><span class="grow"><b>${r}</b></span></button>`).join('')}</div><button class="btn ghost" data-act="close" style="margin-top:12px">Keep order</button>`)}
  case'dodecline':{const o=find(b.dataset.id);o.status='declined';if(isMine(o))S.credits+=o.qty;o.refund='Reason from chef: '+['ran short of ingredients.','too many orders that day.','address outside delivery area.'][+b.dataset.r];close();toast(direct(o)?'Cancelled. Please tell the customer.':'Declined. The customer has been told.');break}
  case'adv':{const o=find(b.dataset.id);o.status=NEXT[o.status][0];break}
  case'kopen':S.closed[k]=!S.closed[k];break;
  case'rmdish':return void saveDay(b.dataset,dayList(b.dataset).filter((_,j)=>j!==+b.dataset.j));
  case'kweekly':return setDay(k,{dishes:null});
  case'korder':return void orderForm();
  case'saveorder':return void saveOrder();
  case'dish':return dishForm(b.dataset.id);
  case'savedish':return void saveDish(b.dataset.id);
  case'dishon':return void toggleDish(b.dataset.id);
  case'pause':S.paused=!S.paused;break;
  case'locate':return void locate();
  case'ask':return askArea();
  case'pickarea':S.addr.area=+b.dataset.id;close();saveAddr();break;
  default:return;
  }
  render();
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b&&!b.disabled)act(b.dataset.act,b)});
$('#sheet').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('#sheet').addEventListener('click',e=>{if(e.target===e.currentTarget)close()});
document.addEventListener('input',e=>{if(e.target.id==='koqty')orderTotal()}); // as they type, not only on leaving the box
document.addEventListener('change',e=>{
  const t=e.target,c=t.dataset.ch;if(!c)return;
  if(c==='name')call('profile',{name:t.value},'Saved.');
  else if(c==='addr'){S.addr.line=t.value;save();saveAddr()}
  else if(c==='area'){S.addr.area=+t.value||null;render();saveAddr()}
  else if(c==='pstart'){S.plan.start=+t.value;render()}
  else if(c==='ppick'){(S.plan.pick||={})[t.dataset.d]=t.value;render()}
  else if(c==='korder'){if(t.id==='kodate')$('#kodish').innerHTML=menuOpts(t.value);orderTotal()}
  else if(c==='cut'&&LIVE){if(t.value)call('kitchen/settings',{cut:{...S.cut,[t.dataset.s]:t.value}},`${SN[t.dataset.s]} orders now close at ${t12(t.value)} the night before.`)}
  else if(c==='ahead'&&LIVE)call('kitchen/settings',{ahead:+t.value},'Saved.');
  else if(c==='cut'){if(t.value){S.cut[t.dataset.s]=t.value;toast(`${SN[t.dataset.s]} orders now close at ${t12(t.value)} the night before.`)}render()}
  else if(c==='ahead'){S.ahead=+t.value;render()}
  else if(c==='daydish'){if(t.value)saveDay(t.dataset,picked(t,dayList(t.dataset)))}
  else if(c==='kpor'){const v=parseInt(t.value);if(!(v>=0&&v<=1000))return render();setDay(t.dataset.k,{portions:Math.max(v,booked(t.dataset.k))})}
  else if(c==='photo'&&t.files?.[0]){
    const url=URL.createObjectURL(t.files[0]),img=new Image();
    img.onload=()=>{const cv=document.createElement('canvas'),w=Math.min(900,img.width);cv.width=w;cv.height=img.height*w/img.width;cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);photo=cv.toDataURL('image/jpeg',.8);URL.revokeObjectURL(url);const p=$('#dprev');if(p){p.innerHTML=`<img src="${photo}" alt="New photo">`;p.hidden=false}};
    img.onerror=()=>{URL.revokeObjectURL(url);t.value='';toast('This browser can’t open that photo. Use a JPG or PNG.')};
    img.src=url;
  }
});
// ---- live mode: the server owns orders, menu and settings; every reply carries the fresh state
const staffed=()=>S.user?.role==='chef';
let cartSent=null,cartTimer=0;
// Signed in: the cart is kept on the server too, so the evening message can mention what's left in it.
function syncCart(){
  if(!LIVE||!S.user||S.role!=='customer')return;
  const items=S.cart.map(({key,qty})=>({key,qty})),j=JSON.stringify(items);
  if(j===cartSent)return;
  if(cartSent===null&&!items.length){cartSent=j;return} // an empty cart on arrival says nothing new
  cartSent=j;clearTimeout(cartTimer);
  cartTimer=setTimeout(()=>fetch('../api/cart',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({items})}).catch(()=>{}),1500);
}
let flight=false,started=false,offMenu=null; // offMenu: a menu change waiting for the chef to confirm the cancelled orders
async function call(path,body,done){
  if(flight&&body)return null; // ignore a double tap
  if(body)flight=true;
  try{
    const r=await fetch('../api/'+path,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{signal:AbortSignal.timeout(8000)});
    const d=await r.json();
    if(!r.ok)throw Object.assign(new Error(d.error),{known:true,status:r.status,offMenu:d.offMenu});
    if(d.state){
      const {user,...rest}=d.state;
      Object.assign(S,rest,{user});
      try{user?localStorage.setItem(SIGNED_IN,'1'):localStorage.removeItem(SIGNED_IN)}catch{/* storage is off: they see the landing page */}
      if(user)S.addr={line:user.addr.line||S.addr.line,area:user.addr.area??S.addr.area};
      if(CONSOLE)S.role='chef';else if(!staffed()||apart())S.role='customer'; // on the shop's address the console is a link away
      if(started)render();
    }
    if(done)toast(done);
    return d;
  }catch(e){
    if(e.offMenu&&body){offMenu={path,body};sheet(`<h3>Take it off the menu?</h3><p class="hint">${esc(e.message)}</p><p class="hint">They’re told on WhatsApp and in the app, and can pick another dish.</p><button class="btn" data-act="offmenu-yes">Take it off</button><button class="btn ghost" data-act="close" style="margin-top:8px">Keep it on</button>`);render();return null}
    if(body)toast(e.known?e.message:'We couldn’t reach the kitchen. Check your connection and try again.');
    if(e.status===401&&S.user){S.user=null;S.orders=[];S.plansOn=[];render()}
    return null;
  }finally{if(body)flight=false}
}
const plateCall=(k,patch,msg)=>{const[date,slot]=k.split('|');return call('kitchen/plate',{date,slot,...patch},msg)};
let addrTimer=0;
// call() drops a second request while one is running, so an address changed meanwhile waits its turn. The newest one wins.
const saveAddr=(addr={...S.addr})=>{if(!LIVE||!S.user)return;clearTimeout(addrTimer);if(flight)addrTimer=setTimeout(saveAddr,100,addr);else call('profile',addr)};
let afterLogin=null;
function login(next){
  afterLogin=next||null;
  sheet(`<h3>Sign in</h3><p class="hint">We’ll text you a 6-digit code.</p><label class="fld"><span>Mobile number</span><input id="lphone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="98765 43210"></label><button class="btn" data-act="lsend">Send code</button>`);
  $('#lphone').focus();
}
const bookedSheet=(n,msg)=>sheet(`<div class="tick">✓</div><h3 style="text-align:center">Booked with ${creditsText(n)}</h3><p class="hint" style="text-align:center">${msg}</p>${waOffer()}<button class="btn" data-act="gotoorders">Track my orders</button>`);
const waOffer=()=>S.notify?.whatsapp&&S.user&&!S.user.waOrders?'<button class="btn ghost" data-act="waorders-on" style="margin-bottom:8px">Get updates for this order on WhatsApp</button>':'';
function checkout(payload,amount,doneMsg){
  if(!navigator.onLine)return toast('You’re offline. Connect to the internet to pay.');
  if(!S.user)return login(()=>S.ctab==='cart'&&!S.addr.line.trim()?toast('Now add your flat and wing, or desk.'):S.ctab==='cart'&&credits()?toast(`You have ${creditsText(credits())}. Check the new total.`):checkout(payload,amount,doneMsg));
  if(!S.addr.line.trim()||!myArea()){if(S.ctab!=='cart'){S.ctab='account';render()}return toast('Choose a delivery location and add your flat and wing, or desk.')}
  return pay(payload,amount,doneMsg);
}
async function pay(payload,amount,doneMsg){
  const wait=t=>sheet(`<div class="paying"><div class="spin"></div><h3>${amount?`Paying ${inr(amount)}`:'Booking your breakfast'}</h3><p class="hint">${t}</p></div>${preview()&&amount?'<p class="sample">Simulated payment. No money is taken.</p>':''}`);
  const stop=()=>{busy=false;close()};
  if(!await call('profile',S.addr))return;
  busy=true;wait('Getting your order ready…');
  const r=await call('checkout',{...payload,expected:Math.round(amount)});
  if(!r)return stop();
  if(!r.amount){busy=false;track('paid');S.cart=[];S.otab='up';render();return bookedSheet(payload.credits,doneMsg)}
  track('pay');
  if(r.cashfree){
    wait('Opening the secure payment page…');
    const x=await cashfree(r.cashfree).catch(error=>({error}));
    if(x?.error){stop();toast('The payment page didn’t open. You haven’t been charged. Try again.')}
    return; // Cashfree brings them back to ?payment=…
  }
  if(r.razorpay){
    wait('Opening the secure payment window…');
    const x=await razorpay(r.razorpay,stop).catch(error=>({error}));
    if(x.error){stop();return toast('The payment window didn’t open. You haven’t been charged. Try again.')}
    if(x.closed)return unpaid(x.why);
    return confirmPay(r.payment,doneMsg,x);
  }
  return confirmPay(r.payment,doneMsg);
}
const unpaid=why=>{track('unpaid');sheet(`<h3>Payment not completed</h3><p class="hint">${why?esc(why)+' ':''}Your cart is still here. If money did leave your account, your order will show up under Orders within a few minutes, so check there before paying again.</p><button class="btn" data-act="close">Back</button>`)};
// Answers with Razorpay's signed proof of payment, or {closed,why} when the customer gives up. The window lets them retry a failed payment itself.
async function razorpay(o,opening){
  if(!window.Razorpay)await new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://checkout.razorpay.com/v1/checkout.js';s.onload=ok;s.onerror=no;document.head.append(s)});
  save();
  return new Promise(ok=>{
    let why='';
    const w=new window.Razorpay({...o,name:'91kitchen',theme:{color:'#FFC21A'},timeout:900,handler:ok,modal:{ondismiss:()=>ok({closed:true,why})}}); // 15 minutes, as long as the plates are held
    w.on('payment.failed',e=>{why=e.error?.description||'The payment failed.'});
    opening();w.open(); // our own sheet would cover it
  });
}
async function cashfree({session,mode}){
  if(!window.Cashfree)await new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://sdk.cashfree.com/js/v3/cashfree.js';s.onload=ok;s.onerror=no;document.head.append(s)});
  save();
  return window.Cashfree({mode}).checkout({paymentSessionId:session,redirectTarget:'_self'});
}
async function confirmPay(payment,doneMsg,proof){
  busy=true;sheet('<div class="paying"><div class="spin"></div><h3>Checking your payment</h3><p class="hint">This takes a few seconds.</p></div>');
  let c=null;
  for(let i=0;i<4&&(!c||c.result==='unpaid');i++){if(i)await new Promise(f=>setTimeout(f,1500*i));c=await call('checkout/confirm',{...proof,payment})}
  busy=false;
  if(!c)return sheet(`<h3>We’re still confirming your payment</h3><p class="hint">If money left your account, your order will show up under Orders within a few minutes. You don’t need to pay again.</p><button class="btn" data-act="gotoorders">See my orders</button>`);
  if(c.result==='unpaid')return unpaid();
  if(c.result!=='paid')return sheet(`<h3>${c.credits?'We couldn’t book those plates':'Those plates sold out while you were paying'}</h3><p class="hint">${c.credits?`They sold out, or your credits were used, while you were paying. We’ve added ${creditsText(c.credits)} to your account for the money you paid.`:`${inr(c.amount)} is on its way back to the UPI or card you paid with.`}</p><button class="btn" data-act="close">Back to the menu</button>`);
  track('paid');
  if(!c.plan)S.cart=[];
  S.otab='up';render();
  sheet(`<div class="tick">✓</div><h3 style="text-align:center">Paid ${inr(c.amount)}</h3><p class="hint" style="text-align:center">${doneMsg||(c.plan?'Your plan has started and every breakfast is booked.':'Your order is with the kitchen. If the chef can’t take it, you get your meals back as credits.')}</p>${preview()?'<p class="hint" style="text-align:center">This is a preview: no money was taken.</p>':''}${waOffer()}<button class="btn" data-act="gotoorders">Track my orders</button>`);
}
const remote={
  pushtog(){pushToggle()},
  async watog(){const on=!S.user.whatsapp;if(await call('whatsapp',{on}))toast(on?'Done. Tomorrow’s menu comes on WhatsApp in the evening.':'Menu messages are off.')},
  async waorders(){const orders=!S.user.waOrders;if(await call('whatsapp',{orders}))toast(orders?'Done. Updates on your orders come on WhatsApp.':'Order updates on WhatsApp are off.')},
  async 'waorders-on'(b){if(await call('whatsapp',{orders:true})){b.disabled=true;b.textContent='Done. Updates come on WhatsApp.'}},
  async wafreq(b){if(b.getAttribute('aria-pressed')!=='true'&&await call('whatsapp',{freq:b.dataset.f}))toast(b.dataset.f==='daily'?'You’ll get tomorrow’s menu every evening.':'You’ll get the week’s menu on Sunday evenings.')},
  'offmenu-yes'(){const p=offMenu;offMenu=null;close();if(p)call(p.path,{...p.body,refund:true},'Saved. Those customers have been told.')},
  pay(){const bad=S.cart.find(c=>status(meal(c.key))[0]!=='open');if(bad)return toast('Remove items that are closed first.');
    const p=cartPay();checkout({items:S.cart.map(c=>({key:c.key,qty:c.qty})),credits:p.used},p.tot,'Your order is with the kitchen. If the chef can’t take it, you get your meals back as credits.')},
  subscribe(){const c=planCalc();checkout({plan:{id:c.P.id,start:c.start,dishes:c.list.map(x=>x.dish.id)}},c.tot,`${c.P.name} started from ${fd(c.start)}. All ${c.n} breakfasts are booked.`);S.plan.pick={}},
  async setdish(b){close();await call('orders/dish',{id:b.dataset.id,dish:b.dataset.d},'Dish changed. The chef will see it.')},
  login(){login()},
  async pwgo(){if(await call('login/password',{login:$('#pwid').value,password:$('#pwpass').value})){close();toast('You’re signed in.')}},
  async lsend(){const phone=$('#lphone').value;if(await call('login/code',{phone})){if(afterLogin)track('code');sheet(`<h3>Enter the code</h3><p class="hint">Sent by SMS to ${esc(phone)}.</p><label class="fld"><span>6-digit code</span><input id="lcode" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label><button class="btn" data-act="lverify" data-p="${esc(phone)}">Verify & continue</button><button class="btn ghost" id="lresend" style="margin-top:8px"></button><button class="btn ghost" data-act="login" style="margin-top:8px">Use another number</button>`);$('#lcode').focus();resend($('#lresend'),()=>call('login/code',{phone},'New code sent.'))}},
  async lverify(b){if(!await call('login/verify',{phone:b.dataset.p,code:$('#lcode').value.trim()}))return;close();const f=afterLogin;afterLogin=null;if(f){track('signin');f()}else toast('You’re signed in.')},
  async logout(){if(await call('logout',{})){S.addr={line:'',area:null};S.role=CONSOLE?'chef':'customer';S.ctab='menu';render()}},
  async docancel(b){const o=find(b.dataset.id);close();if(await call('orders/cancel',{id:o.id},cash(o)?'Cancelled. Refund started.':`Cancelled. ${creditsText(o.qty)} added.`))track('cancel')},
  async asksend(){if(await call('area-request',{place:$('#rplace').value,pincode:$('#rpin').value.trim(),phone:$('#rphone').value},'Thank you. We’ve saved your request.'))close()},
  async saverate(b){if(await call('orders/rate',{id:b.dataset.id,rating:starsIn(),text:$('#rtext').value},'Thank you for your review.'))close()},
  async planoff(b){const r=await call('plans/cancel',{id:b.dataset.id});if(r)toast(`Plan cancelled. ${r.result.refund!==undefined?`${inr(r.result.refund)} is on its way back to you.`:`${creditsText(r.result.credits)} added.`}`)},
  accept(b){call('kitchen/move',{id:b.dataset.id,status:'accepted'},'Accepted.')},
  acceptall(b){call('kitchen/accept-all',{date:b.dataset.d},'All accepted.')},
  dodecline(b){const d=direct(find(b.dataset.id));close();call('kitchen/move',{id:b.dataset.id,status:'declined',reason:+b.dataset.r},d?'Cancelled. Please tell the customer.':'Declined. The customer has been told.')},
  adv(b){call('kitchen/move',{id:b.dataset.id,status:NEXT[find(b.dataset.id).status][0]})},
  kopen(b){plateCall(b.dataset.k,{closed:!S.closed[b.dataset.k]})},
  savechef(){call('kitchen/chef',{name:$('#cname').value,about:$('#cabout').value},'Saved. Customers see it now.')},
  pause(){call('kitchen/settings',{paused:!S.paused})},
};
function cAcctLive(){
  const u=S.user;
  if(!u)return `<div class="pt"><h1>Account</h1><p>Sign in to order, track deliveries and manage plans.</p></div><div class="box"><button class="btn" data-act="login">Sign in with your mobile</button></div>${appBox()}`;
  return `<div class="pt"><h1>Account</h1></div>
  <div class="chefc"><div class="av">${esc((u.name||'9')[0].toUpperCase())}</div><div><b>${esc(u.name||'Welcome')}</b><p>+91 ${esc(u.phone)}</p></div></div>
  ${creditBox()}<div class="box"><h3>Your details</h3><label class="fld"><span>Name</span><input id="uname" data-ch="name" maxlength="60" autocomplete="name" value="${esc(u.name)}"></label>${addrFields('2')}</div>
  ${notifyBox()}${staffLinks()}${appBox()}<div style="padding:4px 16px 16px"><button class="btn ghost" data-act="logout">Sign out</button></div>`;
}
// ---- notifications: this browser's push subscription, and the WhatsApp reminder
const canPush=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
const iosBrowser=()=>/iPhone|iPad/.test(navigator.userAgent)&&!isInstalled();
let pushOn=false;
const checkPush=()=>canPush()&&navigator.serviceWorker.ready.then(r=>r.pushManager.getSubscription()).then(s=>{if(pushOn!==!!s){pushOn=!!s;render()}}).catch(()=>{});
function notifyBox(){
  const n=S.notify||{},cut=t12(S.cut.breakfast).replace(':00','');
  const push=!n.push?'':iosBrowser()?`<p class="hint">On iPhone, add 91kitchen to your home screen first. Then open it from there and turn on notifications here.</p>`
    :!canPush()?`<p class="hint">This browser can’t show notifications.</p>`
    :Notification.permission==='denied'?`<p class="hint">Notifications are blocked for this site. Allow them in your browser’s site settings, then come back.</p>`
    :`<button class="tog" data-act="pushtog" aria-pressed="${pushOn}"><span><b>Notifications on this phone</b><br><small class="hint">Order updates, and tomorrow’s menu at 7 PM</small></span><i></i></button>`;
  const u=S.user,freq=f=>`<button data-act="wafreq" data-f="${f}" aria-pressed="${u.waFreq===f}">${f==='daily'?'Every evening':'Sundays only'}</button>`;
  const wa=n.whatsapp?`<button class="tog" data-act="waorders" aria-pressed="${!!u.waOrders}"><span><b>Order updates on WhatsApp</b><br><small class="hint">When your order is booked, on its way or can’t be made, to +91 ${esc(u.phone)}</small></span><i></i></button>
    <button class="tog" data-act="watog" aria-pressed="${!!u.whatsapp}"><span><b>Menu and news on WhatsApp</b><br><small class="hint">Tomorrow’s menu in the evening if you haven’t ordered, a nudge if something’s left in your cart, and news like a new dish. At most one a day.</small></span><i></i></button>
    ${u.whatsapp?`<div class="seg" style="--n:2;margin:4px 0 8px" role="group" aria-label="How often to send the menu">${freq('daily')}${freq('weekly')}</div>`:''}`:'';
  return push||wa?`<div class="box"><h3>Reminders</h3>${push}${wa}<p class="hint" style="margin-top:8px">Orders close at ${cut} the night before.${n.whatsapp?' Reply STOP on WhatsApp to end all messages.':''}</p></div>`:'';
}
async function pushToggle(){
  const reg=await navigator.serviceWorker.ready,cur=await reg.pushManager.getSubscription();
  if(cur){await call('push/off',{endpoint:cur.endpoint});await cur.unsubscribe();pushOn=false;render();return toast('Notifications are off on this phone.')}
  if(await Notification.requestPermission()!=='granted'){render();return toast('Allow notifications to get reminders.')}
  try{
    const key=Uint8Array.from(atob(S.notify.push.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    const sub=(await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})).toJSON();
    if(!await call('push',{endpoint:sub.endpoint,keys:sub.keys}))return;
    pushOn=true;render();toast('Notifications are on. We’ll tell you when your order moves.');
  }catch(e){console.warn(e);toast('This browser couldn’t turn on notifications.')}
}

// ---- start: restore, then apply a hand-off from the landing page (?cart=pohe,idli&date=… · ?plan=weekly · ?tab=orders)
load();
if(CONSOLE){S.role='chef';document.title='91kitchen chef console'}
if(LIVE)await call('state',null); // falls back to the saved menu when offline
const open1=days().findIndex(d=>status(meal(d+'|breakfast'))[0]==='open');
S.day=Math.max(0,open1);
const q=new URLSearchParams(location.search);
if(q.has('cart')){
  const d=days().includes(q.get('date'))?q.get('date'):days()[S.day];
  q.get('cart').split(',').filter(id=>dishOf(id)?.on).forEach(id=>{const key=dishKey(d,id);if(!inCart(key)&&status(meal(key))[0]==='open'&&slotInCart(key)<meal(key).left)S.cart.push({key,qty:1})});
  S.ctab='cart';
}else if(q.has('plan')){
  // ?plan=<id>; the old links (weekly, monthly) open the shortest or the longest plan.
  const L=[...planList()].sort((a,b)=>a.n-b.n),v=q.get('plan'),P=L.find(p=>String(p.id)===v)||(v==='weekly'?L[0]:v==='monthly'?L.at(-1):null);
  S.plan={id:P?.id??null,start:0,pick:{}};S.ctab='plans';
}else if(['menu','plans','orders','account','cart'].includes(q.get('tab')))S.ctab=q.get('tab');
started=true;
track('visit');
if(!S.addr.area)navigator.permissions?.query({name:'geolocation'}).then(async p=>{if(p.state!=='granted')return;const n=nearest(S.areas,await position());if(n?.inside&&!S.addr.area){S.addr.area=n.area.id;render();saveAddr()}}).catch(()=>{});
const net=()=>{$('#offline').hidden=navigator.onLine};
addEventListener('online',net);addEventListener('offline',net);net();
render();
whenInstalled(()=>{onDevice=true;if(S.role==='customer'&&S.ctab==='account'&&!document.activeElement?.matches('input,select,textarea'))render()});
if(LIVE)checkPush();
if(LIVE&&q.has('payment'))confirmPay(q.get('payment'));
else if(LIVE&&q.has('request'))askArea();
// Coming back with the Back button shows the page as it was left: still waiting to open the payment page.
addEventListener('pageshow',e=>{if(e.persisted&&busy)location.reload()});
// Keep order and menu screens current, but never redraw over someone who is typing or paying.
if(LIVE)setInterval(()=>{
  if(document.hidden||!navigator.onLine||busy||flight||$('#sheet').open||document.activeElement?.matches('input,select,textarea'))return;
  if(['menu','orders'].includes(S.role==='customer'?S.ctab:S.ktab))call('state',null);
},20000);
