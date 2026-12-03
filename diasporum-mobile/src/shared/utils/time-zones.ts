/**
 * World time zones offered in timezone pickers (IANA identifiers, which the
 * backend validates with java.time.ZoneId). Grouped by region; the picker
 * labels each with its city, region and current UTC offset.
 */
import type { SelectOption } from "@/shared/components/select-field";

const ZONES = [
  "UTC",
  // Africa
  "Africa/Abidjan", "Africa/Accra", "Africa/Addis_Ababa", "Africa/Algiers", "Africa/Asmara",
  "Africa/Bamako", "Africa/Bangui", "Africa/Banjul", "Africa/Bissau", "Africa/Blantyre",
  "Africa/Brazzaville", "Africa/Bujumbura", "Africa/Cairo", "Africa/Casablanca", "Africa/Conakry",
  "Africa/Dakar", "Africa/Dar_es_Salaam", "Africa/Djibouti", "Africa/Douala", "Africa/Freetown",
  "Africa/Gaborone", "Africa/Harare", "Africa/Johannesburg", "Africa/Juba", "Africa/Kampala",
  "Africa/Khartoum", "Africa/Kigali", "Africa/Kinshasa", "Africa/Lagos", "Africa/Libreville",
  "Africa/Lome", "Africa/Luanda", "Africa/Lubumbashi", "Africa/Lusaka", "Africa/Malabo",
  "Africa/Maputo", "Africa/Maseru", "Africa/Mbabane", "Africa/Mogadishu", "Africa/Monrovia",
  "Africa/Nairobi", "Africa/Ndjamena", "Africa/Niamey", "Africa/Nouakchott", "Africa/Ouagadougou",
  "Africa/Porto-Novo", "Africa/Sao_Tome", "Africa/Tripoli", "Africa/Tunis", "Africa/Windhoek",
  // Americas
  "America/Anchorage", "America/Argentina/Buenos_Aires", "America/Asuncion", "America/Bogota",
  "America/Caracas", "America/Chicago", "America/Costa_Rica", "America/Denver", "America/Edmonton",
  "America/El_Salvador", "America/Guatemala", "America/Guayaquil", "America/Halifax",
  "America/Havana", "America/Jamaica", "America/La_Paz", "America/Lima", "America/Los_Angeles",
  "America/Managua", "America/Mexico_City", "America/Montevideo", "America/New_York",
  "America/Panama", "America/Phoenix", "America/Port-au-Prince", "America/Port_of_Spain",
  "America/Puerto_Rico", "America/Regina", "America/Santiago", "America/Santo_Domingo",
  "America/Sao_Paulo", "America/St_Johns", "America/Tegucigalpa", "America/Tijuana",
  "America/Toronto", "America/Vancouver", "America/Winnipeg", "Pacific/Honolulu",
  // Asia
  "Asia/Almaty", "Asia/Amman", "Asia/Baghdad", "Asia/Baku", "Asia/Bangkok", "Asia/Beirut",
  "Asia/Colombo", "Asia/Damascus", "Asia/Dhaka", "Asia/Dubai", "Asia/Ho_Chi_Minh",
  "Asia/Hong_Kong", "Asia/Jakarta", "Asia/Jerusalem", "Asia/Kabul", "Asia/Karachi",
  "Asia/Kathmandu", "Asia/Kolkata", "Asia/Kuala_Lumpur", "Asia/Kuwait", "Asia/Manila",
  "Asia/Muscat", "Asia/Qatar", "Asia/Riyadh", "Asia/Seoul", "Asia/Shanghai", "Asia/Singapore",
  "Asia/Taipei", "Asia/Tashkent", "Asia/Tbilisi", "Asia/Tehran", "Asia/Tokyo", "Asia/Yangon",
  "Asia/Yerevan",
  // Atlantic & Indian Ocean
  "Atlantic/Azores", "Atlantic/Canary", "Atlantic/Cape_Verde", "Atlantic/Reykjavik",
  "Indian/Antananarivo", "Indian/Comoro", "Indian/Maldives", "Indian/Mauritius", "Indian/Reunion",
  // Australia & Pacific
  "Australia/Adelaide", "Australia/Brisbane", "Australia/Darwin", "Australia/Melbourne",
  "Australia/Perth", "Australia/Sydney", "Pacific/Auckland", "Pacific/Fiji", "Pacific/Guam",
  "Pacific/Port_Moresby", "Pacific/Tongatapu",
  // Europe
  "Europe/Amsterdam", "Europe/Athens", "Europe/Belgrade", "Europe/Berlin", "Europe/Brussels",
  "Europe/Bucharest", "Europe/Budapest", "Europe/Copenhagen", "Europe/Dublin", "Europe/Helsinki",
  "Europe/Istanbul", "Europe/Kyiv", "Europe/Lisbon", "Europe/London", "Europe/Luxembourg",
  "Europe/Madrid", "Europe/Malta", "Europe/Minsk", "Europe/Moscow", "Europe/Oslo", "Europe/Paris",
  "Europe/Prague", "Europe/Riga", "Europe/Rome", "Europe/Sofia", "Europe/Stockholm",
  "Europe/Tallinn", "Europe/Vienna", "Europe/Vilnius", "Europe/Warsaw", "Europe/Zurich",
] as const;

const REGION_NAMES: Record<string, string> = {
  America: "Americas",
  Atlantic: "Atlantic",
  Indian: "Indian Ocean",
  Pacific: "Pacific",
};

/** "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export function timeZoneCity(zone: string): string {
  return (zone.split("/").pop() ?? zone).replaceAll("_", " ");
}

/** Current offset such as "GMT+1" or "GMT-3:30", or null without Intl zone data. */
export function timeZoneOffset(zone: string, at = new Date()): string | null {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(at)
      .find((item) => item.type === "timeZoneName")?.value;
    return part && part.startsWith("GMT") ? part : null;
  } catch {
    return null;
  }
}

function option(zone: string, now: Date): SelectOption {
  if (zone === "UTC") return { id: zone, label: "UTC", sublabel: "Coordinated Universal Time" };
  const region = zone.split("/")[0];
  const offset = timeZoneOffset(zone, now);
  return {
    id: zone,
    label: timeZoneCity(zone),
    sublabel: [REGION_NAMES[region] ?? region, offset].filter(Boolean).join(" · "),
  };
}

/** Picker options, sorted by city; `extra` zones (device, saved value) are added if missing. */
export function timeZoneOptions(extra: string[] = [], now = new Date()): SelectOption[] {
  const zones = new Set<string>(ZONES);
  for (const zone of extra) if (zone.trim()) zones.add(zone.trim());
  return [...zones]
    .sort((a, b) => (a === "UTC" ? -1 : b === "UTC" ? 1 : timeZoneCity(a).localeCompare(timeZoneCity(b))))
    .map((zone) => option(zone, now));
}
