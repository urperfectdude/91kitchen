// Meal times, plans and small helpers shared by the app, the landing page and the server.
// Launch is breakfast only. Orders still carry a slot, so another meal can be added later.
export const SL=['breakfast'];
export const SN={breakfast:'Breakfast'};
export const WIN={breakfast:'7:30–8:30 AM'};
export const PLATES=20; // cooked per day unless the chef sets another number
export const pad=n=>String(n).padStart(2,'0');
export const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
export const pd=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
export const addD=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
export const today=()=>{const n=new Date();return new Date(n.getFullYear(),n.getMonth(),n.getDate())};
export const t12=hm=>{let[h,m]=hm.split(':').map(Number);const ap=h>=12?'PM':'AM';h=h%12||12;return `${h}:${pad(m)} ${ap}`};
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export const PLANS={weekly:{n:'Weekly',days:7,disc:.05,sub:'7 days, paid upfront',tag:'Save 5%'},monthly:{n:'Monthly',days:30,disc:.12,sub:'30 days, paid upfront',tag:'Save 12%'}};
// One formula for both sides, so the price shown is always the price charged.
export const planTotal=(sub,type)=>Math.round(sub*(1-PLANS[type].disc));
export const listed=l=>new Intl.ListFormat('en-GB').format(l); // "A, B and C"
// A day's dishes: the chef's choice for that date if there is one, otherwise that weekday's. Older saves held one dish, not a list.
export const MAX_DISHES=3;
export const menuOf=(date,week,edits={})=>{const own=edits[date+'|breakfast'];return [].concat(own?.dishes??own?.dish??week[pd(date).getDay()]??[])};
