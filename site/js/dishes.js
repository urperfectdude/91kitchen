// Single source of truth for the breakfast menu: the landing page, the app and the build all read this.
// mac = [protein, carbs, fat, fibre] in grams per portion. Sample values until the kitchen supplies real ones.
export const DISHES = [
  { id: 'pohe', n: 'Kaande Pohe', mr: 'कांदे पोहे', img: 'kaande-pohe', p: 79, kcal: 300, sp: 1, mac: [6, 50, 9, 3],
    alt: 'Kaande pohe', desc: 'Flattened rice with onion, peanuts and curry leaves',
    note: 'Flattened rice with onion, peanuts and curry leaves.', it: [['Kaande pohe', '#F4D35E', 'c'], ['Green chutney', '#C9D88A', 'b']] },
  { id: 'aappe', n: 'Aappe Chutney', mr: 'आप्पे चटणी', img: 'aappe-chutney', p: 89, kcal: 280, sp: 1, mac: [7, 42, 9, 3],
    alt: 'Aappe', desc: 'Crisp-edged aappe with green chutney',
    note: 'Crisp-edged aappe with green chutney.', it: [['Aappe ×6', '#E8B64A', 'c'], ['Green chutney', '#C9D88A', 'b']] },
  { id: 'idli', n: 'Idli Chutney', mr: 'इडली चटणी', img: 'idli-chutney', p: 89, kcal: 300, sp: 1, mac: [9, 55, 5, 4],
    alt: 'Idli', desc: 'Four soft steamed idlis with chutney',
    note: 'Four soft steamed idlis with coconut chutney.', it: [['Idli ×4', '#F6F1E4', 'c'], ['Coconut chutney', '#D8DFA0', 'b']] },
  { id: 'upma', n: 'Upma', mr: 'उपमा', img: 'upma', p: 79, kcal: 320, sp: 1, mac: [8, 48, 10, 4],
    alt: 'Upma', desc: 'Rava upma with peas, carrot and chutney',
    note: 'Rava upma with green peas, carrot and chutney.', it: [['Rava upma', '#EAD9A6', 'c'], ['Green chutney', '#C9D88A', 'b']] },
  { id: 'paratha', n: 'Aaloo Paratha', mr: 'आलू पराठा', img: 'aaloo-paratha', p: 99, kcal: 520, sp: 2, mac: [12, 70, 20, 6],
    alt: 'Aaloo paratha', desc: 'Two stuffed parathas off the tawa, with chutney',
    note: 'Two stuffed whole-wheat parathas off the tawa, with green chutney.', it: [['Aaloo paratha ×2', '#E2B56B', 'r'], ['Green chutney', '#C9D88A', 'b']] },
  { id: 'ghaavan', n: 'Ghaavan Chutney', mr: 'घावण चटणी', img: 'ghaavan-chutney', p: 89, kcal: 280, sp: 1, mac: [6, 50, 6, 3],
    alt: 'Ghaavan', desc: 'Lacy rice-flour ghaavan with chutney',
    note: 'Lacy rice-flour ghaavan with chutney.', it: [['Ghaavan ×2', '#EFE3C8', 'r'], ['Green chutney', '#C9D88A', 'b']] },
];
// Label, full-bar value in grams, colour.
export const NUTRIENTS = [['Protein', 30, '#1F2A2E'], ['Carbs', 80, '#FFC21A'], ['Fat', 30, '#FF9F7A'], ['Fibre', 10, '#7FD8C2']];
