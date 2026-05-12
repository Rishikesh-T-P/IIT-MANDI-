/**
 * mess-menu-data.js — Default IIT Mandi mess menu (Mon → Sun).
 * Source: Mess_Menu_2026.pdf (institute weekly rotation).
 * Used as a fallback when `settings/messMenu` Firestore doc is empty.
 * Admins can override individual cells from /admin.html → Mess Menu editor.
 */

export const DEFAULT_MESS_MENU = {
  mon: {
    breakfast: "Aloo onion paratha · chutney · curd · milk · bread + jam · cornflakes/tea/coffee · sprouts",
    lunch:     "Rajma · cabbage-matar · jeera rice · roti · curd · green salad · lemon + pickle",
    dinner:    "Aloo gobhi masala · arhar dal · white rasgulla · roti · rice · green salad"
  },
  tue: {
    breakfast: "Poori chana · halwa · fruits/2 eggs · daliya/milk · bread + jam · tea/coffee · sprouts",
    lunch:     "Aloo gajar gobhi · moong masoor dal · rice · roti · bundi raita · green salad",
    dinner:    "Gravy manchurian · dal makhni · motichoor laddu · roti · rice · green salad"
  },
  wed: {
    breakfast: "Mix paratha · dhaniya chutney · curd · fruits/2 eggs · milk · bread + jam · cornflakes · sprouts",
    lunch:     "Kadhi pakora · aloo zeera · masala papad/fryums · roti · rice · green salad",
    dinner:    "Paneer/chicken · dal fry · shahi tukda + rabdi · roti · rice · green salad"
  },
  thu: {
    breakfast: "Idli · sambhar + chutney · fruits/2 omelette · daliya/milk · bread + jam · tea/coffee · sprouts",
    lunch:     "Sitaphal · white chole · poori · masala chaach · rice · green salad",
    dinner:    "Mix veg (gajar+paneer / mushroom+beans+gobi+matar) · black masoor dal · gulab jamun · roti · rice · green salad"
  },
  fri: {
    breakfast: "Uttapam · sambhar · chutney · daliya/milk · bread + jam · tea/coffee · sprouts",
    lunch:     "Mix dal · dum aloo / kala chana · roti · rice · green salad",
    dinner:    "Paneer/egg curry · roongi dal · balushahi · roti · rice · green salad"
  },
  sat: {
    breakfast: "Methi/palak paratha · aloo tamatar sabji · 2 banana/2 eggs · milk · bread + jam · cornflakes · sprouts",
    lunch:     "Dry paneer bhurji / egg bhurji · chana dal · roti · rice · green salad",
    dinner:    "Gajar matar shimla mirch · dal tadka · rice kheer · roti · rice · green salad"
  },
  sun: {
    breakfast: "Masala onion dosa · sambhar · coconut chutney · daliya/milk · bread + jam · cornflakes · sprouts",
    lunch:     "Bhature · chole · green chutney · fried mirch · khichdi · butter milk · salad",
    dinner:    "Paneer biryani / chicken biryani · aloo soyabean · ice-cream · roti · veg-raita · green salad"
  }
};

/** Lookup helper used by home.js. Day index is 0=Sun … 6=Sat (JS native). */
export function messForDay(date = new Date()) {
  const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return DEFAULT_MESS_MENU[days[date.getDay()]] || null;
}
