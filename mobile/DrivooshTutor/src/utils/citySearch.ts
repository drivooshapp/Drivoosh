import cityData from '../data/cities.json';

export function addressKey(value: string) {
    return value.toLowerCase().replace(/[\s'״׳"`’‘“”־–—-]/g, '');
}

type Entry = { label: string; keys: string[]; code?: string };
const cities: Entry[] = cityData.map(([code, label, alternate]) => ({
    code, label, keys: [label, alternate].filter(Boolean).map(addressKey),
}));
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
