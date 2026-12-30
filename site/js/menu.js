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

// Plans belong to a chef and are set in the admin panel. These are the preview's, and the first chef's to begin with.
export const CHEF_PLANS=[{id:1,name:'7 breakfasts',n:7,price:329},{id:2,name:'30 breakfasts',n:30,price:1299}];
// Plans bought before chef plans existed.
export const OLD_PLANS={weekly:'Weekly',monthly:'Monthly'};
export const creditsText=n=>`${n} meal credit${n===1?'':'s'}`;
export const plainChef=name=>name.replace(/^chef\s+/i,''); // some chefs type “Chef” into their name; the page says it already
export const listed=l=>new Intl.ListFormat('en-GB').format(l); // "A, B and C"
// A day's dishes: the chef's choice for that date if there is one, otherwise that weekday's. Older saves held one dish, not a list.
export const menuOf=(date,week,edits={})=>{const own=edits[date+'|breakfast'];return [].concat(own?.dishes??own?.dish??week[pd(date).getDay()]??[])};
