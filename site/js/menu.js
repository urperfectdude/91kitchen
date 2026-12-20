// Menu, plans and date helpers shared by the app and the server.
import { DISHES } from './dishes.js';

export const SL=['breakfast','lunch','dinner'];
export const SN={breakfast:'Breakfast',lunch:'Lunch',dinner:'Dinner'};
export const WIN={breakfast:'7:30–8:30 AM',lunch:'12:30–1:30 PM',dinner:'7:30–8:30 PM'};
export const POR={breakfast:20,lunch:30,dinner:25};
export const pad=n=>String(n).padStart(2,'0');
export const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
export const pd=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
export const addD=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
export const today=()=>{const n=new Date();return new Date(n.getFullYear(),n.getMonth(),n.getDate())};
// ---- sample menu: index = weekday (0 Sunday)
const K={rice:'#F6F1E4',roti:'#E2B56B',dal:'#E9A21B',curd:'#FAF7F0',salad:'#7DB24A',pickle:'#C23B22',chai:'#B07A4A',papad:'#E9D9A0',raita:'#F1EEE4',chut:'#EFEBDD'};
const mk=(n,it,p,kcal,sp,note,nv)=>({n,it,p,kcal,sp,note,nv:!!nv});
const plate=id=>{const x=DISHES.find(y=>y.id===id);return{...x,img:'../img/'+x.img+'.webp',nv:false}};
export const MENU={
breakfast:['paratha','pohe','idli','upma','aappe','ghaavan','pohe'].map(plate),
lunch:[
 mk('Sunday special thali',[['Veg pulao','#EBCB7A','c'],['Dal makhani','#6E2A1A','b'],['Paneer butter masala','#E26A2C','b'],['Raita',K.raita,'b'],['Phulka ×2',K.roti,'r'],['Gajar halwa','#E0762B','s']],199,820,2,'The weekend plate: slow-cooked dal makhani and gajar halwa.'),
 mk('Rajma chawal thali',[['Jeera rice',K.rice,'c'],['Rajma','#8B2E1F','b'],['Aloo gobhi','#D9A23A','b'],['Boondi raita',K.raita,'b'],['Phulka ×2',K.roti,'r'],['Salad',K.salad,'s']],169,720,2,'Overnight-soaked rajma, slow simmered the Punjabi way.'),
 mk('Dal tadka thali',[['Steamed rice',K.rice,'c'],['Dal tadka',K.dal,'b'],['Bhindi fry','#5E8C31','b'],['Dahi',K.curd,'b'],['Phulka ×3',K.roti,'r'],['Papad',K.papad,'s']],149,680,2,'Yellow dal with a ghee, garlic and jeera tadka.'),
 mk('Chole thali',[['Jeera rice',K.rice,'c'],['Pindi chole','#A0521D','b'],['Aloo tamatar','#C8442C','b'],['Onion salad','#D88BA0','b'],['Phulka ×2',K.roti,'r'],['Gulab jamun','#7A2E1A','s']],179,760,3,'Dark, tangy pindi chole with a gulab jamun to finish.'),
 mk('Kadhi pakoda thali',[['Steamed rice',K.rice,'c'],['Kadhi pakoda','#F2C94C','b'],['Aloo jeera','#D9A23A','b'],['Salad',K.salad,'b'],['Phulka ×2',K.roti,'r'],['Pickle',K.pickle,'s']],159,700,2,'Tangy besan kadhi with soft onion pakodas.'),
 mk('Paneer thali',[['Jeera rice',K.rice,'c'],['Matar paneer','#E8742A','b'],['Dal fry',K.dal,'b'],['Raita',K.raita,'b'],['Phulka ×2',K.roti,'r'],['Kheer','#F0E2C0','s']],189,780,2,'Homemade paneer with green peas, and rice kheer.'),
 mk('Sambar rice thali',[['Rice',K.rice,'c'],['Sambar','#C0641E','b'],['Beans poriyal',K.salad,'b'],['Rasam','#B8401F','b'],['Curd',K.curd,'s']],149,650,2,'South Indian lunch: sambar, rasam, poriyal and curd.')],
dinner:[
 mk('Veg biryani & raita',[['Veg biryani','#E3A43A','c'],['Boondi raita',K.raita,'b'],['Mirchi salan','#7A8F2E','b'],['Salad',K.salad,'s']],169,700,2,'Dum-cooked vegetable biryani with mirchi salan.'),
 mk('Khichdi kadhi',[['Moong khichdi','#E6C562','c'],['Kadhi','#F2C94C','b'],['Papad',K.papad,'b'],['Ghee & pickle',K.pickle,'s']],139,560,1,'A light, comforting dinner after a long Monday.'),
 mk('Palak paneer & roti',[['Phulka ×3',K.roti,'r'],['Palak paneer','#3F7A2E','b'],['Dal',K.dal,'b'],['Salad',K.salad,'s']],169,640,2,'Fresh spinach gravy with paneer, phulkas off the tawa.'),
 mk('Egg curry & rice',[['Steamed rice',K.rice,'c'],['Egg curry','#D98A1E','b'],['Cabbage sabzi','#A8C46A','b'],['Salad',K.salad,'s']],159,620,2,'Two eggs in an onion-tomato curry, home style.',1),
 mk('Mix veg & dal',[['Phulka ×3',K.roti,'r'],['Mix veg','#C9822B','b'],['Dal tadka',K.dal,'b'],['Raita',K.raita,'s']],149,600,2,'Seasonal vegetables, dal and phulkas.'),
 mk('Lauki chana dal',[['Phulka ×3',K.roti,'r'],['Chana dal lauki','#D7B84A','b'],['Jeera aloo','#D9A23A','b'],['Salad',K.salad,'s']],139,560,1,'Bottle gourd with chana dal, easy on the stomach.'),
 mk('Chicken curry & rice',[['Jeera rice',K.rice,'c'],['Chicken curry','#9E3A1C','b'],['Onion salad','#D88BA0','b'],['Phulka ×2',K.roti,'r']],199,780,3,'Home-style chicken curry, bone-in, medium spicy.',1)]
};

export const PLANS={daily:{n:'Daily',days:1,disc:0,sub:'Auto-orders each evening',tag:'UPI Autopay'},weekly:{n:'Weekly',days:7,disc:.05,sub:'7 days, paid upfront',tag:'Save 5%'},monthly:{n:'Monthly',days:30,disc:.12,sub:'30 days, paid upfront',tag:'Save 12%'}};
// One formula for both sides, so the price shown is always the price charged.
export const planTotal=(sub,type)=>Math.round(sub*(1-PLANS[type].disc)*1.05);
// Puts the dishes stored in the database over the built-in ones, on the server and in the app.
export const useDishes=rows=>MENU.breakfast.forEach(m=>Object.assign(m,rows.find(r=>r.id===m.id)));
