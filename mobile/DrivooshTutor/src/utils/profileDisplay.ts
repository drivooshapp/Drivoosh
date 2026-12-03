export function profileText(value: unknown): string | undefined {
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : undefined;
    if (typeof value === 'boolean') return String(value);
    if (typeof value !== 'string') return undefined;
    const text = value.trim();
    return text && !/^(null|undefined|nan)$/i.test(text) ? text : undefined;
}

export function displayProfileValue(value: unknown): string {
    return profileText(value) ?? 'טרם עודכן';
}

export function profileNumber(value: unknown): number | undefined {
    if (typeof value !== 'number' && typeof value !== 'string') return undefined;
    const text = profileText(value);
    if (text === undefined) return undefined;
    const number = Number(text);
    return Number.isFinite(number) ? number : undefined;
}

export function displayMinutes(value: unknown): string {
    const number = profileNumber(typeof value === 'string' ? value.trim().replace(/\s+דקות$/, '') : value);
    return number === undefined ? displayProfileValue(undefined) : `${number} דקות`;
}
