/**
 * mess-menu-data.js — Default IIT Mandi mess menu (Mon → Sun).
 * Source: MESS MENU notice board sheet (institute weekly rotation, Aug 2026).
 * Used as a fallback when `settings/messMenu` Firestore doc is empty.
 * Admins can override individual cells from /admin.html → Mess Menu editor.
 *
 * Compulsory with every meal (per the notice, not repeated per cell):
 *   Breakfast — milk (200 ml), jam, sprouts (black chana + moong), coffee, tea bag
 *   Lunch & dinner — salad with beetroot, onion, carrot, tomato, cucumber, lemon + pickle
 */

export const DEFAULT_MESS_MENU = {
  mon: {
    breakfast: "Aloo onion paratha · chutney · curd · corn flakes · butter · milk + jam · sprouts · tea/coffee",
    lunch:     "Rajma · cabbage-matar/seasonal veg · roti · jeera rice · curd · salad · lemon + pickle",
    dinner:    "Mix veg · arhar dal · roti · rice · cold custard with 4 fruits · salad"
  },
  tue: {
    breakfast: "Poha · green chutney · fruits/2 eggs · dalia and butter · bread (4 pcs) · milk + jam · sprouts · tea/coffee",
    lunch:     "Aloo matar · black masoor · roti · rice · boondi raita · salad · lemon + pickle",
    dinner:    "Gravy manchurian · dal tadka · roti · fried rice · sewai kheer · salad"
  },
  wed: {
    breakfast: "Idli · sambhar & nariyal chutney · fruits/2 eggs · dalia and butter · bread (4 pcs) · milk + jam · sprouts · tea/coffee",
    lunch:     "Kadhi pakora · aloo zeera · roti · jeera rice · salad · lemon + pickle",
    dinner:    "Paneer/chicken · dal fry · roti · rice · gulab jamun · salad"
  },
  thu: {
    breakfast: "Mix paratha · dahi · fruits/2 eggs · corn flakes · butter · milk + jam · sprouts · tea/coffee",
    lunch:     "Sitafal · white chole · poori · khichdi · masala chaach · salad · lemon + pickle",
    dinner:    "Mix veg · moong masoor dal · roti · rice · rice kheer · salad"
  },
  fri: {
    breakfast: "Uttapam · sambhar & nariyal chutney · dalia and butter · fruits · bread (4 pcs) · milk + jam · sprouts · tea/coffee",
    lunch:     "Kaala chana · mix dal · roti · jeera rice · butter milk · salad · lemon + pickle",
    dinner:    "Matar paneer/egg curry · chana dal · roti · rice · besan barfi · salad"
  },
  sat: {
    breakfast: "Plain parantha · aloo tamatar sabji · dalia and butter · corn flakes · milk + jam · sprouts · tea/coffee",
    lunch:     "Malai kofta · masoor dal · roti · rice · salad · lemon + pickle",
    dinner:    "Lauki chana · dal makhani · roti · jeera rice · boondi laddu · salad"
  },
  sun: {
    breakfast: "Masala onion dosa · sambhar & nariyal chutney · dalia and butter · corn flakes · bread (4 pcs) · milk + jam · sprouts · tea/coffee",
    lunch:     "Bhature · chole · jeera rice · fried mirch · butter milk · salad · lemon + pickle",
    dinner:    "Veg biryani/chicken biryani · aloo soyabean · roti · rice · ice cream + veg raita · salad"
  }
};

/** Lookup helper used by home.js. Day index is 0=Sun … 6=Sat (JS native). */
export function messForDay(date = new Date()) {
  const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return DEFAULT_MESS_MENU[days[date.getDay()]] || null;
}
