// Starting menu. The server copies it into the database once; after that the chef edits it in the app.
// The GitHub Pages preview has no server, so it shows this list as is.
// p = what the customer pays, off = introductory discount already taken from the regular price (both in rupees).
// mac = [protein, carbs, fat, fibre] in grams per portion. sample: not yet worked out from the real recipe.
export const DISHES = [
  { id: 'pohe', n: 'Kaande Pohe', mr: 'कांदे पोहे', img: 'kaande-pohe', p: 49, off: 10, kcal: 300, sp: 1, mac: [6, 50, 9, 3],
    note: 'Flattened rice with onion, peanuts and curry leaves.', items: ['Kaande pohe', 'Green chutney'] },
  { id: 'aappe', n: 'Aappe Chutney', mr: 'आप्पे चटणी', img: 'aappe-chutney', p: 49, off: 10, kcal: 280, sp: 1, mac: [7, 42, 9, 3],
    note: 'Crisp-edged aappe with green chutney.', items: ['Aappe ×6', 'Green chutney'] },
  { id: 'idli', n: 'Idli Chutney', mr: 'इडली चटणी', img: 'idli-chutney', p: 49, off: 10, kcal: 300, sp: 1, mac: [9, 55, 5, 4],
    note: 'Four soft steamed idlis with coconut chutney.', items: ['Idli ×4', 'Coconut chutney'] },
  { id: 'upma', n: 'Upma', mr: 'उपमा', img: 'upma', p: 49, off: 10, kcal: 320, sp: 1, mac: [8, 48, 10, 4],
    note: 'Rava upma with green peas, carrot and chutney.', items: ['Rava upma', 'Green chutney'] },
  { id: 'paratha', n: 'Aaloo Paratha', mr: 'आलू पराठा', img: 'aaloo-paratha', p: 49, off: 10, kcal: 520, sp: 2, mac: [12, 70, 20, 6],
    note: 'Two stuffed whole-wheat parathas off the tawa, with green chutney.', items: ['Aaloo paratha ×2', 'Green chutney'] },
  { id: 'ghaavan', n: 'Ghaavan Chutney', mr: 'घावण चटणी', img: 'ghaavan-chutney', p: 49, off: 10, kcal: 280, sp: 1, mac: [6, 50, 6, 3],
    note: 'Lacy rice-flour ghaavan with chutney.', items: ['Ghaavan ×2', 'Green chutney'] },
  { id: 'palak', n: 'Palak Paratha', mr: 'पालक पराठा', img: 'palak-paratha', p: 49, off: 10, kcal: 460, sp: 1, mac: [13, 62, 17, 8],
    note: 'Two whole-wheat parathas with spinach in the dough, with green chutney.', items: ['Palak paratha ×2', 'Green chutney'] },
].map(({ img, ...d }) => ({ ...d, photo: `img/${img}.webp`, on: true, sample: true }));
// Starting dishes for each weekday, Sunday first. The chef can have any number a day. The first is the dish of the day, which plans get.
export const WEEK = [['upma', 'pohe', 'ghaavan'], ['idli', 'aappe', 'upma'], ['paratha', 'palak', 'pohe'], ['idli', 'ghaavan', 'paratha'], ['upma', 'pohe', 'aappe'], ['idli', 'aappe', 'palak'], ['paratha', 'palak', 'ghaavan']];
// Label, full-bar value in grams, colour.
export const NUTRIENTS = [['Protein', 30, '#1F2A2E'], ['Carbs', 80, '#FFC21A'], ['Fat', 30, '#FF9F7A'], ['Fibre', 10, '#7FD8C2']];
