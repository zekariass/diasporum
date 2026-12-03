/**
 * Home-country data — the small cultural layer behind the feed header's
 * localized greeting and the "back home" strip (home time + next holiday).
 *
 * Curated static datasets keyed by ISO-3166 alpha-2. Unmapped countries
 * simply fall back (greeting → "Hello", time/holiday → omitted), so coverage
 * can grow over time without code changes.
 */

/** Native-script greeting assembled from code points — keeps this file ASCII-safe. */
function greet(...codes: number[]): string {
  return String.fromCodePoint(...codes);
}

/** Greeting in the origin country's dominant language (native script where used). */
const GREETING_BY_ISO2: Record<string, string> = {
  ET: "ሰላም", ER: "ሰላም", SO: "Salaam", DJ: "Salaam",
  NG: "How far", GH: "Akwaaba", KE: "Habari", TZ: "Habari", UG: "Oli otya",
  ZA: "Sawubona", ZW: "Mhoro", RW: "Muraho",
  EG: "السلام", MA: "السلام", DZ: "السلام", TN: "السلام", SD: "السلام",
  LY: "السلام", SA: "السلام", AE: "السلام", QA: "السلام", KW: "السلام",
  BH: "السلام", OM: "السلام", YE: "السلام", JO: "السلام", LB: "السلام",
  SY: "السلام", IQ: "السلام", PS: "السلام", AF: "سلام", IR: "سلام", PK: "السلام",
  TR: "Merhaba", CY: "Γεια", GR: "Γεια",
  FR: "Bonjour", BE: "Bonjour", CH: "Bonjour", SN: "Bonjour", CI: "Bonjour",
  ML: "Bonjour", CM: "Bonjour", CD: "Bonjour", BF: "Bonjour", NE: "Bonjour",
  TD: "Bonjour", GA: "Bonjour", CG: "Bonjour", GN: "Bonjour", BJ: "Bonjour",
  TG: "Bonjour", HT: "Bonjou", MU: "Bonzur",
  ES: "Hola", MX: "Hola", CO: "Hola", AR: "Hola", VE: "Hola", PE: "Hola",
  CL: "Hola", DO: "Hola", CU: "Hola", GT: "Hola", HN: "Hola", SV: "Hola",
  NI: "Hola", CR: "Hola", PA: "Hola", EC: "Hola", BO: "Hola", PY: "Hola",
  UY: "Hola", GQ: "Hola",
  PT: "Olá", BR: "Olá", AO: "Olá", MZ: "Olá", CV: "Olá", GW: "Olá",
  IT: "Ciao", DE: "Hallo", AT: "Hallo", NL: "Hoi",
  SE: "Hej", NO: "Hei", DK: "Hej", FI: "Hei",
  PL: "Cześć", CZ: "Ahoj", SK: "Ahoj", HU: "Szia", RO: "Salut", MD: "Salut",
  BG: greet(0x417, 0x434, 0x440, 0x430, 0x432, 0x435, 0x439), // Zdravey
  UA: greet(0x41f, 0x440, 0x438, 0x432, 0x456, 0x442),        // Pryvit
  RU: greet(0x41f, 0x440, 0x438, 0x432, 0x435, 0x442),        // Privet
  BY: greet(0x41f, 0x440, 0x44b, 0x432, 0x456, 0x442, 0x430, 0x43d, 0x43d, 0x435), // Pryvitanne
  RS: "Zdravo", HR: "Ćao", BA: "Ćao", ME: "Ćao",
  MK: greet(0x417, 0x434, 0x440, 0x430, 0x432, 0x43e),        // Zdravo
  SI: "Živjo",
  AL: "Përshëndetje", XK: "Përshëndetje",
  IL: "שלום", AM: "Բարև", GE: "გამარჯობა", AZ: "Salam",
  UZ: "Salom",
  KZ: greet(0x421, 0x4d9, 0x43b, 0x435, 0x43c),               // Sälem
  KG: greet(0x421, 0x430, 0x43b, 0x430, 0x43c),               // Salam
  TJ: greet(0x421, 0x430, 0x43b, 0x43e, 0x43c),               // Salom
  TM: "Salam",
  MN: greet(0x421, 0x430, 0x439, 0x43d, 0x20, 0x443, 0x443),  // Sain uu
  IN: "नमस्ते", NP: "नमस्ते", BD: "নমস্কার", LK: "ආයුබෝවන්",
  VN: "Xin chào", TH: "สวัสดี", KH: "សួស្តី", LA: "ສະບາຍດີ",
  MM: "မင်္ဂလာပါ", ID: "Halo", MY: "Apa khabar", PH: "Kumusta",
  CN: greet(0x4f60, 0x597d), HK: greet(0x4f60, 0x597d),       // Ni hao
  TW: greet(0x4f60, 0x597d), KR: "안녕하세요", JP: "こんにちは",
  JM: "Wa gwaan", TT: "Wah gwaan", BB: "Wah gwaan", IE: "Dia dhuit",
  MT: "Ħelow", IS: "Hæ",
};

/** Primary IANA timezone per origin country (multi-zone countries use the dominant one). */
const TIMEZONE_BY_ISO2: Record<string, string> = {
  ET: "Africa/Addis_Ababa", ER: "Africa/Asmara", DJ: "Africa/Djibouti",
  SO: "Africa/Mogadishu", KE: "Africa/Nairobi", TZ: "Africa/Dar_es_Salaam",
  UG: "Africa/Kampala", RW: "Africa/Kigali", SD: "Africa/Khartoum",
  NG: "Africa/Lagos", GH: "Africa/Accra", SN: "Africa/Dakar", CI: "Africa/Abidjan",
  ML: "Africa/Bamako", CM: "Africa/Douala", BJ: "Africa/Porto-Novo",
  TG: "Africa/Lome", BF: "Africa/Ouagadougou", NE: "Africa/Niamey",
  TD: "Africa/Ndjamena", GN: "Africa/Conakry", LR: "Africa/Monrovia",
  SL: "Africa/Freetown", GM: "Africa/Banjul", GW: "Africa/Bissau",
  GA: "Africa/Libreville", GQ: "Africa/Malabo", CG: "Africa/Brazzaville",
  CD: "Africa/Kinshasa", AO: "Africa/Luanda", MZ: "Africa/Maputo",
  ZW: "Africa/Harare", ZA: "Africa/Johannesburg", ZM: "Africa/Lusaka",
  MW: "Africa/Blantyre", NA: "Africa/Windhoek", BW: "Africa/Gaborone",
  MU: "Indian/Mauritius", SC: "Indian/Mahe", KM: "Indian/Comoro",
  EG: "Africa/Cairo", MA: "Africa/Casablanca", DZ: "Africa/Algiers",
  TN: "Africa/Tunis", LY: "Africa/Tripoli", MR: "Africa/Nouakchott",
  TR: "Europe/Istanbul", IL: "Asia/Jerusalem", PS: "Asia/Hebron",
  SY: "Asia/Damascus", JO: "Asia/Amman", LB: "Asia/Beirut", IQ: "Asia/Baghdad",
  SA: "Asia/Riyadh", YE: "Asia/Aden", AE: "Asia/Dubai", QA: "Asia/Qatar",
  KW: "Asia/Kuwait", BH: "Asia/Bahrain", OM: "Asia/Muscat",
  AM: "Asia/Yerevan", GE: "Asia/Tbilisi", AZ: "Asia/Baku",
  IR: "Asia/Tehran", AF: "Asia/Kabul", PK: "Asia/Karachi",
  IN: "Asia/Kolkata", NP: "Asia/Kathmandu", BD: "Asia/Dhaka",
  LK: "Asia/Colombo", MM: "Asia/Yangon",
  TH: "Asia/Bangkok", KH: "Asia/Phnom_Penh", LA: "Asia/Vientiane",
  VN: "Asia/Ho_Chi_Minh", MY: "Asia/Kuala_Lumpur", ID: "Asia/Jakarta",
  PH: "Asia/Manila", CN: "Asia/Shanghai", HK: "Asia/Hong_Kong",
  TW: "Asia/Taipei", KR: "Asia/Seoul", JP: "Asia/Tokyo", MN: "Asia/Ulaanbaatar",
  KZ: "Asia/Almaty", UZ: "Asia/Tashkent", KG: "Asia/Bishkek",
  TJ: "Asia/Dushanbe", TM: "Asia/Ashgabat",
  RU: "Europe/Moscow", UA: "Europe/Kyiv", BY: "Europe/Minsk",
  MD: "Europe/Chisinau", RO: "Europe/Bucharest", BG: "Europe/Sofia",
  AL: "Europe/Tirane", XK: "Europe/Belgrade", MK: "Europe/Skopje",
  RS: "Europe/Belgrade", HR: "Europe/Zagreb", BA: "Europe/Sarajevo",
  ME: "Europe/Podgorica", SI: "Europe/Ljubljana",
  GR: "Europe/Athens", CY: "Asia/Nicosia", MT: "Europe/Malta",
  IT: "Europe/Rome", ES: "Europe/Madrid", PT: "Europe/Lisbon",
  FR: "Europe/Paris", BE: "Europe/Brussels", NL: "Europe/Amsterdam",
  DE: "Europe/Berlin", AT: "Europe/Vienna", CH: "Europe/Zurich",
  PL: "Europe/Warsaw", CZ: "Europe/Prague", SK: "Europe/Bratislava",
  HU: "Europe/Budapest", SE: "Europe/Stockholm", NO: "Europe/Oslo",
  DK: "Europe/Copenhagen", FI: "Europe/Helsinki", EE: "Europe/Tallinn",
  LV: "Europe/Riga", LT: "Europe/Vilnius", IE: "Europe/Dublin",
  GB: "Europe/London", IS: "Atlantic/Reykjavik",
  US: "America/New_York", CA: "America/Toronto",
  MX: "America/Mexico_City", GT: "America/Guatemala", HN: "America/Tegucigalpa",
  SV: "America/El_Salvador", NI: "America/Managua", CR: "America/Costa_Rica",
  PA: "America/Panama", JM: "America/Jamaica", TT: "America/Port_of_Spain",
  BB: "America/Barbados", HT: "America/Port-au-Prince", DO: "America/Santo_Domingo",
  CU: "America/Havana", CO: "America/Bogota", VE: "America/Caracas",
  EC: "America/Guayaquil", PE: "America/Lima", BO: "America/La_Paz",
  CL: "America/Santiago", AR: "America/Argentina/Buenos_Aires",
  UY: "America/Montevideo", PY: "America/Asuncion", BR: "America/Sao_Paulo",
  GY: "America/Guyana", SR: "America/Paramaribo",
  AU: "Australia/Sydney", NZ: "Pacific/Auckland", FJ: "Pacific/Fiji",
  PG: "Pacific/Port_Moresby", WS: "Pacific/Apia",
  CV: "Atlantic/Cape_Verde",
};

/**
 * Baked UTC offsets (minutes) for the zones above — used only when the
 * device's Intl can't handle the `timeZone` option, so the home clock still
 * renders and ticks instead of disappearing. Standard-time offsets:
 * non-DST zones are always exact; DST-observing zones drift ±1h seasonally
 * (the Intl path remains authoritative wherever it works).
 */
const UTC_OFFSET_MINUTES_BY_ISO2: Record<string, number> = {
  ET:180, ER:180, DJ:180, SO:180, KE:180, TZ:180,
  UG:180, RW:120, SD:120, NG:60, GH:0, SN:0,
  CI:0, ML:0, CM:60, BJ:60, TG:0, BF:0,
  NE:60, TD:60, GN:0, LR:0, SL:0, GM:0,
  GW:0, GA:60, GQ:60, CG:60, CD:60, AO:60,
  MZ:120, ZW:120, ZA:120, ZM:120, MW:120, NA:120,
  BW:120, MU:240, SC:240, KM:180, EG:120, MA:60,
  DZ:60, TN:60, LY:120, MR:0, TR:180, IL:120,
  PS:120, SY:180, JO:180, LB:120, IQ:180, SA:180,
  YE:180, AE:240, QA:180, KW:180, BH:180, OM:240,
  AM:240, GE:240, AZ:240, IR:210, AF:270, PK:300,
  IN:330, NP:345, BD:360, LK:330, MM:390, TH:420,
  KH:420, LA:420, VN:420, MY:480, ID:420, PH:480,
  CN:480, HK:480, TW:480, KR:540, JP:540, MN:480,
  KZ:300, UZ:300, KG:360, TJ:300, TM:300, RU:180,
  UA:120, BY:180, MD:120, RO:120, BG:120, AL:60,
  XK:60, MK:60, RS:60, HR:60, BA:60, ME:60,
  SI:60, GR:120, CY:120, MT:60, IT:60, ES:60,
  PT:0, FR:60, BE:60, NL:60, DE:60, AT:60,
  CH:60, PL:60, CZ:60, SK:60, HU:60, SE:60,
  NO:60, DK:60, FI:120, EE:120, LV:120, LT:120,
  IE:0, GB:0, IS:0, US:-300, CA:-300, MX:-360,
  GT:-360, HN:-360, SV:-360, NI:-360, CR:-360, PA:-300,
  JM:-300, TT:-240, BB:-240, HT:-300, DO:-240, CU:-300,
  CO:-300, VE:-240, EC:-300, PE:-300, BO:-240, CL:-180,
  AR:-180, UY:-180, PY:-180, BR:-180, GY:-240, SR:-180,
  AU:660, NZ:780, FJ:720, PG:600, WS:780, CV:-60,
};

/**
 * Fixed-Gregorian-date home-country holidays (national days, independence,
 * major fixed feasts). Lunar/movable feasts are intentionally excluded —
 * better to omit than to show a wrong date.
 */
export interface HomeHoliday {
  name: string;
  month: number; // 1–12
  day: number;   // 1–31
}

const HOLIDAYS_BY_ISO2: Record<string, HomeHoliday[]> = {
  ET: [
    { name: "Genna (Christmas)", month: 1, day: 7 },
    { name: "Timket", month: 1, day: 19 },
    { name: "Adwa Victory Day", month: 3, day: 2 },
    { name: "Enkutatash (New Year)", month: 9, day: 11 },
    { name: "Meskel", month: 9, day: 27 },
  ],
  ER: [{ name: "Independence Day", month: 5, day: 24 }],
  SO: [{ name: "Independence Day", month: 7, day: 1 }],
  DJ: [{ name: "Independence Day", month: 6, day: 27 }],
  NG: [
    { name: "Democracy Day", month: 6, day: 12 },
    { name: "Independence Day", month: 10, day: 1 },
  ],
  GH: [{ name: "Independence Day", month: 3, day: 6 }],
  KE: [
    { name: "Mashujaa Day", month: 10, day: 20 },
    { name: "Jamhuri Day", month: 12, day: 12 },
  ],
  TZ: [
    { name: "Union Day", month: 4, day: 26 },
    { name: "Independence Day", month: 12, day: 9 },
  ],
  UG: [{ name: "Independence Day", month: 10, day: 9 }],
  RW: [{ name: "Independence Day", month: 7, day: 1 }],
  ZA: [
    { name: "Freedom Day", month: 4, day: 27 },
    { name: "Youth Day", month: 6, day: 16 },
    { name: "Heritage Day", month: 9, day: 24 },
  ],
  ZW: [{ name: "Independence Day", month: 4, day: 18 }],
  ZM: [{ name: "Independence Day", month: 10, day: 24 }],
  MW: [{ name: "Independence Day", month: 7, day: 6 }],
  NA: [{ name: "Independence Day", month: 3, day: 21 }],
  BW: [{ name: "Independence Day", month: 9, day: 30 }],
  AO: [{ name: "Independence Day", month: 11, day: 11 }],
  MZ: [{ name: "Independence Day", month: 6, day: 25 }],
  SN: [{ name: "Independence Day", month: 4, day: 4 }],
  CI: [{ name: "Independence Day", month: 8, day: 7 }],
  ML: [{ name: "Independence Day", month: 9, day: 22 }],
  CM: [{ name: "National Day", month: 5, day: 20 }],
  CD: [{ name: "Independence Day", month: 6, day: 30 }],
  GN: [{ name: "Independence Day", month: 10, day: 2 }],
  LR: [{ name: "Independence Day", month: 7, day: 26 }],
  SL: [{ name: "Independence Day", month: 4, day: 27 }],
  GM: [{ name: "Independence Day", month: 2, day: 18 }],
  CV: [{ name: "Independence Day", month: 7, day: 5 }],
  BJ: [{ name: "Independence Day", month: 8, day: 1 }],
  TG: [{ name: "Independence Day", month: 4, day: 27 }],
  BF: [{ name: "National Day", month: 12, day: 11 }],
  NE: [{ name: "Independence Day", month: 8, day: 3 }],
  TD: [{ name: "Independence Day", month: 8, day: 11 }],
  GA: [{ name: "Independence Day", month: 8, day: 17 }],
  MU: [{ name: "Independence Day", month: 3, day: 12 }],
  EG: [
    { name: "Revolution Day", month: 7, day: 23 },
    { name: "Armed Forces Day", month: 10, day: 6 },
  ],
  MA: [
    { name: "Throne Day", month: 7, day: 30 },
    { name: "Independence Day", month: 11, day: 18 },
  ],
  DZ: [
    { name: "Independence Day", month: 7, day: 5 },
    { name: "Revolution Day", month: 11, day: 1 },
  ],
  TN: [{ name: "Independence Day", month: 3, day: 20 }],
  LY: [{ name: "Liberation Day", month: 10, day: 23 }],
  SD: [{ name: "Independence Day", month: 1, day: 1 }],
  TR: [
    { name: "Children's Day", month: 4, day: 23 },
    { name: "Republic Day", month: 10, day: 29 },
  ],
  SY: [{ name: "Independence Day", month: 4, day: 17 }],
  JO: [{ name: "Independence Day", month: 5, day: 25 }],
  LB: [{ name: "Independence Day", month: 11, day: 22 }],
  IQ: [{ name: "Independence Day", month: 10, day: 3 }],
  PS: [{ name: "Independence Day", month: 11, day: 15 }],
  SA: [{ name: "Founding Day", month: 2, day: 22 }, { name: "National Day", month: 9, day: 23 }],
  AE: [{ name: "National Day", month: 12, day: 2 }],
  QA: [{ name: "National Day", month: 12, day: 18 }],
  KW: [{ name: "National Day", month: 2, day: 25 }],
  BH: [{ name: "National Day", month: 12, day: 16 }],
  OM: [{ name: "National Day", month: 11, day: 18 }],
  YE: [{ name: "Unity Day", month: 5, day: 22 }],
  AM: [{ name: "Independence Day", month: 9, day: 21 }],
  GE: [{ name: "Independence Day", month: 5, day: 26 }],
  AZ: [{ name: "Republic Day", month: 5, day: 28 }],
  UZ: [{ name: "Independence Day", month: 9, day: 1 }],
  KZ: [{ name: "Independence Day", month: 12, day: 16 }],
  IR: [
    { name: "Nowruz", month: 3, day: 21 },
    { name: "Revolution Day", month: 2, day: 11 },
  ],
  AF: [
    { name: "Nowruz", month: 3, day: 21 },
    { name: "Independence Day", month: 8, day: 19 },
  ],
  PK: [
    { name: "Pakistan Day", month: 3, day: 23 },
    { name: "Independence Day", month: 8, day: 14 },
  ],
  IN: [
    { name: "Republic Day", month: 1, day: 26 },
    { name: "Independence Day", month: 8, day: 15 },
  ],
  BD: [
    { name: "Language Martyrs' Day", month: 2, day: 21 },
    { name: "Independence Day", month: 3, day: 26 },
    { name: "Victory Day", month: 12, day: 16 },
  ],
  LK: [{ name: "Independence Day", month: 2, day: 4 }],
  NP: [{ name: "Constitution Day", month: 9, day: 20 }],
  MN: [{ name: "Naadam", month: 7, day: 11 }],
  CN: [{ name: "National Day", month: 10, day: 1 }],
  KR: [
    { name: "Independence Movement Day", month: 3, day: 1 },
    { name: "Liberation Day", month: 8, day: 15 },
  ],
  JP: [{ name: "National Foundation Day", month: 2, day: 11 }],
  TH: [{ name: "King's Birthday", month: 12, day: 5 }],
  VN: [{ name: "National Day", month: 9, day: 2 }],
  ID: [{ name: "Independence Day", month: 8, day: 17 }],
  MY: [{ name: "Merdeka Day", month: 8, day: 31 }],
  PH: [{ name: "Independence Day", month: 6, day: 12 }],
  UA: [{ name: "Independence Day", month: 8, day: 24 }],
  BY: [{ name: "Independence Day", month: 7, day: 3 }],
  RU: [{ name: "Russia Day", month: 6, day: 12 }],
  PL: [{ name: "Independence Day", month: 11, day: 11 }],
  CZ: [{ name: "Independence Day", month: 10, day: 28 }],
  SK: [{ name: "Constitution Day", month: 9, day: 1 }],
  HU: [{ name: "St. Stephen's Day", month: 8, day: 20 }],
  RO: [{ name: "National Day", month: 12, day: 1 }],
  MD: [{ name: "Independence Day", month: 8, day: 27 }],
  BG: [
    { name: "Liberation Day", month: 3, day: 3 },
    { name: "Independence Day", month: 9, day: 22 },
  ],
  RS: [{ name: "Statehood Day", month: 2, day: 15 }],
  HR: [{ name: "Statehood Day", month: 5, day: 30 }],
  BA: [{ name: "Independence Day", month: 3, day: 1 }],
  ME: [{ name: "Independence Day", month: 5, day: 21 }],
  MK: [{ name: "Independence Day", month: 9, day: 8 }],
  AL: [{ name: "Independence Day", month: 11, day: 28 }],
  GR: [
    { name: "Independence Day", month: 3, day: 25 },
    { name: "Ohi Day", month: 10, day: 28 },
  ],
  CY: [{ name: "Independence Day", month: 10, day: 1 }],
  IT: [{ name: "Republic Day", month: 6, day: 2 }],
  MT: [{ name: "Independence Day", month: 9, day: 21 }],
  ES: [{ name: "National Day", month: 10, day: 12 }],
  PT: [{ name: "Portugal Day", month: 6, day: 10 }],
  FR: [{ name: "Bastille Day", month: 7, day: 14 }],
  BE: [{ name: "National Day", month: 7, day: 21 }],
  NL: [{ name: "King's Day", month: 4, day: 27 }],
  DE: [{ name: "Unity Day", month: 10, day: 3 }],
  AT: [{ name: "National Day", month: 10, day: 26 }],
  CH: [{ name: "National Day", month: 8, day: 1 }],
  IE: [{ name: "St. Patrick's Day", month: 3, day: 17 }],
  IS: [{ name: "Independence Day", month: 6, day: 17 }],
  SE: [{ name: "National Day", month: 6, day: 6 }],
  NO: [{ name: "Constitution Day", month: 5, day: 17 }],
  DK: [{ name: "Constitution Day", month: 6, day: 5 }],
  FI: [{ name: "Independence Day", month: 12, day: 6 }],
  EE: [{ name: "Independence Day", month: 2, day: 24 }],
  LV: [{ name: "Proclamation Day", month: 11, day: 18 }],
  LT: [{ name: "Independence Day", month: 2, day: 16 }],
  GB: [{ name: "Remembrance Day", month: 11, day: 11 }],
  US: [{ name: "Independence Day", month: 7, day: 4 }],
  CA: [{ name: "Canada Day", month: 7, day: 1 }],
  AU: [{ name: "Australia Day", month: 1, day: 26 }],
  NZ: [{ name: "Waitangi Day", month: 2, day: 6 }],
  MX: [{ name: "Independence Day", month: 9, day: 16 }],
  GT: [{ name: "Independence Day", month: 9, day: 15 }],
  HN: [{ name: "Independence Day", month: 9, day: 15 }],
  SV: [{ name: "Independence Day", month: 9, day: 15 }],
  NI: [{ name: "Independence Day", month: 9, day: 15 }],
  CR: [{ name: "Independence Day", month: 9, day: 15 }],
  PA: [{ name: "Independence Day", month: 11, day: 3 }],
  JM: [{ name: "Independence Day", month: 8, day: 6 }],
  TT: [{ name: "Independence Day", month: 8, day: 31 }],
  BB: [{ name: "Independence Day", month: 11, day: 30 }],
  HT: [{ name: "Independence Day", month: 1, day: 1 }],
  DO: [{ name: "Independence Day", month: 2, day: 27 }],
  CO: [{ name: "Independence Day", month: 7, day: 20 }],
  VE: [{ name: "Independence Day", month: 7, day: 5 }],
  EC: [{ name: "Independence Day", month: 8, day: 10 }],
  PE: [{ name: "Fiestas Patrias", month: 7, day: 28 }],
  BO: [{ name: "Independence Day", month: 8, day: 6 }],
  CL: [{ name: "Fiestas Patrias", month: 9, day: 18 }],
  AR: [{ name: "Independence Day", month: 7, day: 9 }],
  UY: [{ name: "Independence Day", month: 8, day: 25 }],
  PY: [{ name: "Independence Day", month: 5, day: 15 }],
  BR: [{ name: "Independence Day", month: 9, day: 7 }],
  GY: [{ name: "Republic Day", month: 2, day: 23 }],
  SR: [{ name: "Independence Day", month: 11, day: 25 }],
  FJ: [{ name: "Fiji Day", month: 10, day: 10 }],
  PG: [{ name: "Independence Day", month: 9, day: 16 }],
};

/** Window in which a holiday is surfaced on the strip ("X in N days"). */
const HOLIDAY_WINDOW_DAYS = 45;

/** Greeting for an origin country's ISO2, else null (caller falls back). */
export function greetingForCountry(iso2: string | null | undefined): string | null {
  if (!iso2) return null;
  return GREETING_BY_ISO2[iso2.toUpperCase()] ?? null;
}

/** Wall-clock time via a baked UTC offset — pure Date math, no Intl. */
function offsetLocalTime(offsetMin: number, now: Date, withSeconds: boolean): string {
  const t = new Date(now.getTime() + offsetMin * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const hm = `${t.getUTCHours()}:${pad(t.getUTCMinutes())}`;
  return withSeconds ? `${hm}:${pad(t.getUTCSeconds())}` : hm;
}

/** Current wall-clock time in the origin country's primary timezone.
 *  Falls back to the baked UTC offset when Intl.timeZone isn't usable —
 *  the clock must always render and tick, even on limited-Intl devices. */
export function homeLocalTime(
  iso2: string | null | undefined,
  now: Date,
  { withSeconds = false }: { withSeconds?: boolean } = {},
): string | null {
  const iso = iso2?.toUpperCase();
  const tz = iso ? TIMEZONE_BY_ISO2[iso] : undefined;
  if (!tz) return null;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      minute: "2-digit",
      ...(withSeconds ? { second: "2-digit" } : {}),
      timeZone: tz,
    }).format(now);
  } catch {
    const off = iso ? UTC_OFFSET_MINUTES_BY_ISO2[iso] : undefined;
    // Hermes/older JSC without full Intl.timeZone — degrade to the offset path
    return off === undefined ? null : offsetLocalTime(off, now, withSeconds);
  }
}

/** Next upcoming fixed-date holiday, or null. */
export function nextHoliday(
  iso2: string | null | undefined,
  now: Date,
): { name: string; daysAway: number } | null {
  const list = iso2 ? HOLIDAYS_BY_ISO2[iso2.toUpperCase()] : undefined;
  if (!list?.length) return null;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let best: { name: string; daysAway: number } | null = null;
  for (const h of list) {
    for (const year of [now.getFullYear(), now.getFullYear() + 1]) {
      const date = new Date(year, h.month - 1, h.day);
      const daysAway = Math.round(
        (date.getTime() - startOfToday.getTime()) / 86_400_000,
      );
      if (daysAway >= 0 && (best == null || daysAway < best.daysAway)) {
        best = { name: h.name, daysAway };
      }
    }
  }
  return best;
}

/** Holiday copy for the strip — shown only within {@link HOLIDAY_WINDOW_DAYS}. */
export function upcomingHolidayLabel(
  iso2: string | null | undefined,
  now: Date,
): string | null {
  const h = nextHoliday(iso2, now);
  if (h == null || h.daysAway > HOLIDAY_WINDOW_DAYS) return null;
  if (h.daysAway === 0) return `${h.name} today`;
  if (h.daysAway === 1) return `${h.name} tomorrow`;
  return `${h.name} in ${h.daysAway} days`;
}
