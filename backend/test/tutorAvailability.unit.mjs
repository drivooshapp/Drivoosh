import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/unused';
const { bookingDates, dateAllowed, validDate, validWorkingDays, weekday } =
    await import('../src/utils/tutorAvailability.js');

test('weekdays and exceptions use calendar dates in Israel', () => {
    assert.equal(weekday('2026-03-28'), 6);
    assert.equal(weekday('2026-03-29'), 0);
    assert.equal(bookingDates(new Date('2026-03-28T20:59:59Z'))[0], '2026-03-28');
    assert.equal(bookingDates(new Date('2026-03-28T21:00:00Z'))[0], '2026-03-29');
    assert.equal(bookingDates(new Date('2026-10-24T21:59:59Z'))[0], '2026-10-25');
    assert.equal(bookingDates(new Date('2026-10-25T22:00:00Z'))[0], '2026-10-26');
    const tutor = { workingDays: [0, 6] };
    assert.equal(dateAllowed(tutor, '2026-03-29', new Set(), '2026-03-28'), true);
    assert.equal(dateAllowed(tutor, '2026-03-29', new Set(['2026-03-29']), '2026-03-28'), false);
    assert.equal(dateAllowed(tutor, '2026-04-04', new Set(), '2026-03-28'), false);
    assert.equal(dateAllowed({ workingDays: [] }, '2026-03-28', new Set(), '2026-03-28'), false);
});

test('validates real calendar dates and unique weekday numbers', () => {
    assert.equal(validDate('2026-02-29'), false);
    assert.equal(validDate('2028-02-29'), true);
    assert.equal(validDate('2026-1-02'), false);
    for (const invalid of [[7], [-1], [0, 0], ['2'], [1.2], null]) {
        assert.equal(validWorkingDays(invalid), false);
    }
    assert.equal(validWorkingDays([]), true);
    assert.equal(validWorkingDays([0, 1, 2, 3, 4, 5, 6]), true);
});
