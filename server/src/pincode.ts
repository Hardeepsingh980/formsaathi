// PIN code → post office, district, state, via India Post's public directory API.
// Only the 6-digit PIN is sent. Results are cached in memory (PINs are not personal data on their own).

export interface PinLookup {
  pin: string;
  district: string;
  state: string;
  /** Block / tehsil, used as "sub-district" on UIDAI forms. */
  subDistrict: string;
  /** Delivery post offices for this PIN, in BLOCK LETTERS. One entry means it can be filled automatically. */
  postOffices: string[];
}

interface PostOfficeRow {
  Name: string;
  Block?: string;
  District: string;
  State: string;
  DeliveryStatus?: string;
}

const cache = new Map<string, PinLookup | null>();

function clean(name: string): string {
  // "Model Town (Ludhiana)" → "MODEL TOWN"
  return name.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
}

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

/** Returns null if the PIN is unknown or the directory can't be reached (then the kiosk asks by voice). */
export async function lookupPin(pin: string): Promise<PinLookup | null> {
  if (cache.has(pin)) return cache.get(pin)!;
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { Status?: string; PostOffice?: PostOfficeRow[] | null }[];
    const rows = body[0]?.Status === 'Success' ? (body[0].PostOffice ?? []) : [];
    if (rows.length === 0) {
      cache.set(pin, null);
      return null;
    }
    const delivery = rows.filter((r) => r.DeliveryStatus === 'Delivery');
    const offices = [...new Set((delivery.length > 0 ? delivery : rows).map((r) => clean(r.Name)))];
    const result: PinLookup = {
      pin,
      district: clean(mostCommon(rows.map((r) => r.District))),
      state: clean(mostCommon(rows.map((r) => r.State))),
      subDistrict: clean(mostCommon(rows.map((r) => (r.Block && r.Block !== 'NA' ? r.Block : '')))),
      postOffices: offices,
    };
    cache.set(pin, result);
    return result;
  } catch {
    return null; // network error or timeout: don't cache, try again next time
  }
}
