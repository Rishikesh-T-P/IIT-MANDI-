/**
 * mess-menu-data.js — Default IIT Mandi mess menu (Mon → Sun).
 * Source: Mess_Menu_2026.pdf (institute weekly rotation).
 * Used as a fallback when `settings/messMenu` Firestore doc is empty.
 * Admins can override individual cells from /admin.html → Mess Menu editor.
 */

export const DEFAULT_MESS_MENU = {
  mon: {
    breakfast: "Aloo onion paratha · chutney · curd · cornflakes · milk · butter + jam · tea/coffee · sprouts",
    lunch:     "Rajma · cabbage-matar/seasonal veg · roti · jeera rice · curd · green salad · lemon + pickle",
    dinner:    "Mix veg · arhar dal · roti · rice · cold custard with 4 fruits · green salad"
  },
  tue: {
    breakfast: "Idli · sambhar + nariyal chutney · fruits · dalia · bread (4 pcs) + jam · milk · butter · tea/coffee · sprouts",
    lunch:     "Baigan bharta · black masoor · roti · rice · boondi raita · green salad",
    dinner:    "Manchurian/seasonal veg · dal makhni · roti · jeera rice · sewai kheer · green salad"
  },
  wed: {
    breakfast: "Upma · nariyal chutney · fruits/2 eggs · cornflakes · bread (4 pcs) + jam · milk · butter · tea/coffee · sprouts",
    lunch:     "Kadhi pakora · aloo zeera · roti · jeera rice · green salad · lemon + pickle",
    dinner:    "Paneer/chicken · daal fry · roti · rice · gulab jamun · green salad"
  },
  thu: {
    breakfast: "Plain paratha · aloo tamatar sabji · fruits/2 eggs · dalia · bread (4 pcs) + jam · milk · butter · tea/coffee · sprouts",
    lunch:     "Sitafal · white chole · poori · jeera rice · masala chaach · green salad",
    dinner:    "Mix veg · moong masoor dal · roti · rice · rice kheer · green salad"
  },
  fri: {
    breakfast: "Uttapam · sambhar + nariyal chutney · cornflakes · bread (4 pcs) + jam · milk · butter · tea/coffee · sprouts",
    lunch:     "Kaala chana · mix dal · roti · jeera rice · butter milk · green salad",
    dinner:    "Malai kofta/egg curry · chana dal · roti · rice · besan barfi · green salad"
  },
  sat: {
    breakfast: "Poha · green chutney · fruits · dalia · bread (4 pcs) + jam · milk · butter · tea/coffee · sprouts",
    lunch:     "Sepu badi · masoor dal · roti · rice · green salad · lemon + pickle",
    dinner:    "Lauki chana · dal tadka · roti · rice · boondi laddu · green salad"
  },
  sun: {
    breakfast: "Masala onion dosa · sambhar + nariyal chutney · cornflakes · milk · butter + jam · tea/coffee · sprouts",
    lunch:     "Bhature · chole · khichdi · fried mirch · butter milk · green salad",
    dinner:    "Veg biryani/chicken biryani · aloo soyabean · roti · rice · ice-cream · veg raita · green salad"
  }
};

/** Lookup helper used by home.js. Day index is 0=Sun … 6=Sat (JS native). */
export function messForDay(date = new Date()) {
  const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return DEFAULT_MESS_MENU[days[date.getDay()]] || null;
}
