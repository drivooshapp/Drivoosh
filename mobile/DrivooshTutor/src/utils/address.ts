export function formatAddress(...parts: (string | null | undefined)[]) {
    const unique = new Set<string>();
    for (const part of parts) {
        for (const segment of part?.split(',') ?? []) {
            const text = segment.trim();
            if (text && !/^(?:undefined|null)$/i.test(text)) unique.add(text);
        }
    }
    return [...unique].join(', ');
}

type NavigationApp = 'waze' | 'google';

function addressKey(value: string) {
    return value.toLowerCase().replace(/[\s'״׳"`’‘“”־–—-]/g, '');
}

export function navigationAddress(pickup: string | null | undefined) {
    // Booking locations are plain text. Require an exact locality/street match
    // and a house number before offering to send the destination to a maps app.
    if (!pickup || /[\r\n]|:\/\//.test(pickup)) return null;
    const parts = pickup.split(',').map(part => part.trim());
    if (parts.length !== 2) return null;
    const [streetAndNumber, city] = parts;
    const match = streetAndNumber.match(/^(.*?)\s+\d+[a-zא-ת]?(?:\/\d+[a-zא-ת]?)?$/i);
    if (!match) return null;

    const directory = require('../data/addressIndex.json') as Record<string, string[]>;
    const streets = directory[addressKey(city)];
    if (!Array.isArray(streets) || streets.includes(addressKey(streetAndNumber)) || !streets.includes(addressKey(match[1]))) return null;
    return formatAddress(streetAndNumber, city);
}

export function navigationUrl(app: NavigationApp, pickup: string | null | undefined) {
    const address = navigationAddress(pickup);
    if (!address) return null;

    const destination = encodeURIComponent(address);
    return app === 'waze'
        ? `https://waze.com/ul?q=${destination}&navigate=yes`
        : `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;
}
