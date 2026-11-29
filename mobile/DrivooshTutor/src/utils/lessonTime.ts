// Booking.lessonDate stores a calendar date as UTC midnight.
// Start and end times are local wall times in Jerusalem.
const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23'
});

export const jerusalemClock = (now = new Date()) => {
    const parts = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
    return {
        date: `${parts.year}-${parts.month}-${parts.day}`,
        time: `${parts.hour}:${parts.minute}:${parts.second}`
    };
};

export const lessonDay = (value?: string | Date) =>
    (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);

export const calendarDate = (date: string, days = 0) => {
    const result = new Date(`${date}T00:00:00.000Z`);
    result.setUTCDate(result.getUTCDate() + days);
    return result;
};

export const lessonInstant = (date: string | Date, time: string) => {
    const wallTime = Date.parse(`${lessonDay(date)}T${time?.length === 5 ? time + ':00' : time}Z`);
    if (!Number.isFinite(wallTime)) return new Date(NaN);

    const wholeSecond = Math.floor(wallTime / 1000) * 1000;
    const offsets = [-1, 1].map(day => {
        const sample = new Date(wholeSecond + day * 86400000);
        const local = jerusalemClock(sample);
        return Date.parse(`${local.date}T${local.time}Z`) - sample.getTime();
    });
    const candidates = offsets.map(offset => wallTime - offset);
    const matches = candidates.filter(candidate => {
        const local = jerusalemClock(new Date(candidate));
        return Date.parse(`${local.date}T${local.time}Z`) === wholeSecond;
    });

    // Use the later occurrence if clocks repeat, and move forward across a gap.
    return new Date(Math.max(...(matches.length ? matches : candidates)));
};
