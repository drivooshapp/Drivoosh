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
