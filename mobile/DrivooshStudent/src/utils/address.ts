import cityData from '../data/cities.json';
import streetData from '../data/streets.json';

export type Address = { city: string; street: string; houseNumber: string; cityCode?: string };
export const emptyAddress: Address = { city: '', street: '', houseNumber: '' };
const housePattern = /^\d+[a-zא-ת]?(?:\/\d+[a-zא-ת]?)?$/i;

export function addressKey(value: string) {
    return value.toLowerCase().replace(/[\s'״׳"`’‘“”־–—-]/g, '');
}

type Entry = { label: string; keys: string[]; code?: string };
const cities: Entry[] = cityData.map(([code, label, alternate]) => ({
    code, label, keys: [label, alternate].filter(Boolean).map(addressKey),
}));
const streetGroups: Record<string, string[][]> = streetData;
let lastStreets: { code?: string; entries: Entry[] } = { entries: [] };

function streetsFor(code?: string) {
    if (lastStreets.code !== code) {
        lastStreets = {
            code,
            entries: (code ? streetGroups[code] ?? [] : []).map(names => ({
                label: names[0], keys: names.map(addressKey),
            })),
        };
    }
    return lastStreets.entries;
}

function search(entries: Entry[], text: string) {
    const query = addressKey(text);
    if (!query) return [];
    const prefixes: Entry[] = [];
    const partials: Entry[] = [];
    for (const entry of entries) {
        if (entry.keys.some(key => key.startsWith(query))) {
            prefixes.push(entry);
            if (prefixes.length === 6) break;
        } else if (partials.length < 6 && entry.keys.some(key => key.includes(query))) {
            partials.push(entry);
        }
    }
    return [...prefixes, ...partials].slice(0, 6);
}

export const searchCities = (text: string) => search(cities, text);
export const searchStreets = (code: string | undefined, text: string) => search(streetsFor(code), text);

function cityCodeFor(city: string) {
    const key = addressKey(city);
    const matches = cities.filter(entry => entry.keys.includes(key));
    return matches.length === 1 ? matches[0].code : undefined;
}

export function changeCity(previous: Address, city: string, cityCode = cityCodeFor(city)): Address {
    const sameCity = previous.cityCode && cityCode
        ? previous.cityCode === cityCode
        : addressKey(previous.city) === addressKey(city);
    return { ...(sameCity ? previous : emptyAddress), city, cityCode };
}

export function loadAddress(city = '', street = ''): Address {
    const cityCode = cityCodeFor(city);
    const draft = { city, cityCode, street, houseNumber: '' };
    const entries = streetsFor(cityCode);
    if (entries.some(entry => entry.keys.includes(addressKey(street)))) return draft;

    const parts = street.trim().match(/^(.*?)\s+(\S+)$/);
    if (parts && housePattern.test(parts[2])) {
        const matches = entries.filter(entry => entry.keys.includes(addressKey(parts[1])));
        if (matches.length === 1) return { ...draft, street: parts[1], houseNumber: parts[2] };
    }
    return draft;
}

export function streetWithNumber(address: Address) {
    return [address.street.trim(), address.houseNumber.trim()].filter(Boolean).join(' ');
}

export function profileAddress(address: Address, original: { city: string; street: string }) {
    const initial = loadAddress(original.city, original.street);
    return {
        city: address.city === initial.city ? original.city : address.city.trim(),
        street: address.street === initial.street && address.houseNumber === initial.houseNumber
            ? original.street : streetWithNumber(address),
    };
}

export function fullAddress(city?: string | null, street?: string | null) {
    return [street?.trim(), city?.trim()].filter(Boolean).join(', ');
}

export type PickupMode = 'home' | 'other' | 'free';

export function pickupText(mode: PickupMode, home: string, other: Address, free: string) {
    if (mode === 'home') return home;
    if (mode === 'free') return free.trim();
    const street = streetWithNumber(other);
    return other.city.trim() && other.street.trim() ? fullAddress(other.city, street) : '';
}
