import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { calendarDate, jerusalemClock, lessonDay, lessonInstant } from '../src/utils/lessonTime.js';

const url = new URL(process.env.DATABASE_URL);
assert.equal(process.env.DRIVOOSH_ISOLATED_TEST, '1');
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
const { User, Booking, Tutor, Notification } = await import('../src/models/index.js');
const { default: DateException } = await import('../src/models/TutorDateException.js');
const { default: db } = await import('../src/config/db.js');
await import('../index.js');

const base = `http://127.0.0.1:${process.env.PORT}/api`;
const today = jerusalemClock().date;
const date = days => lessonDay(calendarDate(today, days));
const dayOf = value => calendarDate(value).getUTCDay();
const suffix = randomUUID().slice(0, 6);
async function call(method, path, token, payload) {
    const response = await fetch(base + path, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    return { status: response.status, data: response.headers.get('content-type')?.includes('json') ? await response.json() : null };
}
async function account(role, label) {
    const fields = { email: `${label}-${suffix}@example.invalid`, password: 'Test1234', role,
        acceptedTerms: true, firstName: 'רות', lastName: label };
    assert.equal((await call('POST', '/user/register', null, fields)).status, 201);
    const login = await call('POST', '/user/login', null, fields);
    assert.equal(login.status, 200);
    return { ...login.data.user, token: login.data.token };
}
const tutor = await account('tutor', 'Teacher');
const otherTutor = await account('tutor', 'OtherTutor');
const student = await account('student', 'Student');
const unaffected = await account('student', 'Unaffected');
for (const learner of [student, unaffected]) await User.update({ myTutor: tutor.tutorId }, { where: { id: learner.id } });
const availability = (change, mode = 'preview', confirmation, token = tutor.token, confirmed = true) =>
    call('POST', '/tutor/availability', token, { ...change, mode, confirmation, confirmed });
const settings = () => call('GET', '/tutor/availability', tutor.token);
const block = value => ({ kind: 'block', date: value });
const confirm = id => call('PUT', '/booking/confirm/' + id, tutor.token);
const create = (value, time = '10:00', learner = student) => call('POST', `/booking/${learner.id}/newBooking`, learner.token, {
    tutorId: tutor.tutorId, lessonDate: value, startTime: time, pickupLocation: 'בדיקה',
});
const openDates = () => call('GET', `/booking/tutor/${tutor.tutorId}/availableDates`, student.token);
const slots = value => call('GET', `/booking/tutor/${tutor.tutorId}/availableSlots?date=${value}`, student.token);
const remove = value => call('DELETE', '/tutor/availability/exceptions/' + value, tutor.token);
const booking = (value, status, startTime, endTime, who = student) => Booking.create({
    tutorId: tutor.tutorId, studentId: who.id, lessonDate: calendarDate(value), status, startTime, endTime,
    pickupLocation: 'בדיקה', priceAtBooking: 100,
});
async function save(change, mode = 'block') {
    const p = await availability(change);
    assert.equal(p.status, 200);
    const r = await availability(change, mode, p.data.confirmation);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data;
}
try {
    let current = (await settings()).data;
    assert.deepEqual(current.workingDays, [0, 1, 2, 3, 4, 5, 6]);
    assert.equal((await availability(block(date(1)), 'preview', undefined, student.token)).status, 403);
    assert.equal((await availability(block('2026-02-30'))).status, 400);
    assert.equal((await availability(block(date(-1)))).status, 400);
    assert.equal((await availability({ kind: 'week', days: [1, 1] })).status, 400);

    const first = await create(date(1));
    assert.equal(first.status, 201);
    const confirmed = await create(date(1), '12:00', unaffected);
    assert.equal((await confirm(confirmed.data.booking.id)).status, 200);
    const snapshot = await availability(block(date(1)));
    assert.deepEqual(snapshot.data.affected.map(row => row.status), ['pending', 'confirmed']);
    assert.equal((await remove(date(1))).status, 200);
    assert.equal((await settings()).data.dates.includes(date(1)), false);
    await save(block(date(1)));
    assert.equal((await create(date(1), '14:00')).status, 409);
    assert.equal((await create(date(1))).data.booking.id, first.data.booking.id);
    assert.equal((await confirm(first.data.booking.id)).status, 200);
    assert.equal((await slots(date(1))).data.length, 0);
    assert.equal((await openDates()).data.days.find(day => day.date === date(1)).available, false);
    assert.equal((await save(block(date(1)))).changed, false);
    assert.equal(await DateException.count({ where: { tutorId: tutor.tutorId } }), 1);
    assert.equal((await remove(date(1))).status, 200);
    assert.ok((await slots(date(1))).data.length);
    assert.equal(await Notification.count({ where: { tutorId: tutor.tutorId, bookingId: first.data.booking.id, type: 'AVAILABILITY_CANCELLATION' } }), 0);

    const keep = current.workingDays.filter(day => day !== dayOf(date(2)));
    await save({ kind: 'week', days: keep });
    assert.equal((await create(date(2))).status, 409);
    assert.equal((await availability(block(date(2)))).data.alreadyNonWorking, true);
    await save(block(date(2)));
    await save({ kind: 'week', days: current.workingDays });
    assert.equal((await create(date(2))).status, 409);
    await remove(date(2));
    assert.equal((await create(date(2))).status, 201);

    const pending = await booking(date(3), 'pending', '10:00', '10:45');
    const normal = await booking(date(3), 'confirmed', '12:00', '12:45');
    const old = await booking(date(-1), 'confirmed', '10:00', '10:45');
    const cancelledEarlier = await booking(date(3), 'cancelled', '14:00', '14:45');
    const change = { kind: 'week', days: current.workingDays.filter(day => day !== dayOf(date(3))) };
    const prior = await availability(change);
    const newLesson = await booking(date(3), 'pending', '15:00', '15:45');
    const stale = await availability(change, 'cancel', prior.data.confirmation);
    assert.equal(stale.status, 409);
    assert.ok(stale.data.affected.some(row => row.id === newLesson.id));
    assert.equal((await normal.reload()).status, 'confirmed');
    assert.equal((await availability(change, 'cancel', stale.data.confirmation, otherTutor.token)).status, 409);
    assert.equal((await availability(change, 'cancel', stale.data.confirmation, tutor.token, false)).status, 400);

    // Failure in the notification write must restore both bookings and settings.
    Notification.addHook('beforeCreate', 'availability-fixture-fail', () => { throw new Error('fixture'); });
    try {
        assert.equal((await availability(change, 'cancel', stale.data.confirmation)).status, 500);
    } finally {
        Notification.removeHook('beforeCreate', 'availability-fixture-fail');
    }
    assert.equal((await normal.reload()).status, 'confirmed');
    assert.deepEqual((await settings()).data.workingDays, current.workingDays);
    assert.equal((await availability(change, 'cancel', stale.data.confirmation)).data.cancelled, 3);
    assert.equal((await availability(change, 'cancel', stale.data.confirmation)).data.cancelled, 0);
    assert.equal((await confirm(pending.id)).status, 409);
    assert.equal((await old.reload()).status, 'confirmed');
    assert.equal((await cancelledEarlier.reload()).status, 'cancelled');
    const inbox = (await call('GET', '/notification/student', student.token)).data;
    const cancellations = inbox.notifications.filter(item => item.type === 'AVAILABILITY_CANCELLATION');
    assert.equal(cancellations.length, 3);
    assert.equal(new Set(cancellations.map(item => item.bookingId)).size, 3);
    assert.equal(new Set(cancellations.map(item => item.title)).size, 2);
    assert.equal((await call('GET', '/notification/student', unaffected.token)).data.notifications
        .some(item => item.type === 'AVAILABILITY_CANCELLATION'), false);
    const readPath = '/notification/student/' + cancellations[0].id + '/read';
    assert.equal((await call('PUT', readPath, unaffected.token)).status, 404);
    assert.equal((await call('PUT', readPath, student.token)).status, 204);
    assert.equal((await call('GET', '/notification/student', student.token)).data.unread, inbox.unread - 1);
    assert.equal((await call('POST', '/notification/student', student.token, { bookingId: old.id })).status, 404);
    assert.equal((await call('GET', '/notification/notifications', tutor.token)).data.notifications.some(row => row.type === 'AVAILABILITY_CANCELLATION'), false);
    await save({ kind: 'week', days: current.workingDays });
    assert.equal((await pending.reload()).status, 'cancelled');

    // Two previews from the same settings cannot silently overwrite one another.
    const zero = { kind: 'week', days: [] };
    const otherChange = { kind: 'week', days: [dayOf(date(6))] };
    const [a, b] = await Promise.all([availability(zero), availability(otherChange)]);
    assert.equal((await availability(zero, 'block', a.data.confirmation, tutor.token, false)).status, 400);
    const saves = await Promise.all([
        availability(zero, 'block', a.data.confirmation),
        availability(otherChange, 'block', b.data.confirmation),
    ]);
    assert.deepEqual(saves.map(item => item.status).sort(), [200, 409]);
    await save(zero);
    assert.ok((await openDates()).data.days.every(day => !day.available));
    await save({ kind: 'week', days: current.workingDays });

    const raceChange = block(date(4));
    const racePreview = await availability(raceChange);
    const [raceBooking, raceSave] = await Promise.all([
        create(date(4), '10:00', unaffected),
        availability(raceChange, 'block', racePreview.data.confirmation),
    ]);
    assert.ok(raceBooking.status === 409 && raceSave.status === 200 ||
        raceBooking.status === 201 && raceSave.status === 409);
    if (raceSave.status === 409) assert.equal((await availability(raceChange, 'cancel', raceSave.data.confirmation)).status, 200);
    await remove(date(4));
    assert.equal((await settings()).data.dates.includes(date(4)), false);

    const running = await booking(date(5), 'confirmed', '09:00', '09:45');
    const future = await booking(date(5), 'pending', '10:00', '10:45', unaffected);
    const runChange = block(date(5));
    const runPreview = await availability(runChange);
    const clock = Date.now;
    Booking.addHook('beforeFind', 'availability-advance-clock', options => {
        if (options.lock) Date.now = () => lessonInstant(date(5), '09:15').getTime();
    });
    try {
        const result = await availability(runChange, 'cancel', runPreview.data.confirmation);
        assert.equal(result.status, 200);
        assert.equal(result.data.cancelled, 1);
    } finally {
        Date.now = clock;
        Booking.removeHook('beforeFind', 'availability-advance-clock');
    }
    assert.equal((await running.reload()).status, 'confirmed');
    assert.equal((await future.reload()).status, 'cancelled');

    const contested = await booking(date(6), 'pending', '09:00', '09:45', unaffected);
    const contestedChange = block(date(6));
    const contestedPreview = await availability(contestedChange);
    const [accepted, bulk] = await Promise.all([
        confirm(contested.id),
        availability(contestedChange, 'cancel', contestedPreview.data.confirmation),
    ]);
    assert.ok((bulk.status === 200 && accepted.status === 409) || (bulk.status === 409 && accepted.status === 200));
    if (bulk.status === 409) assert.equal((await availability(contestedChange, 'cancel', bulk.data.confirmation)).status, 200);
    assert.equal((await contested.reload()).status, 'cancelled');

    assert.equal((await call('DELETE', '/user/deleteAccount', tutor.token, { confirm: true })).status, 200);
    assert.equal(await DateException.count({ where: { tutorId: tutor.tutorId } }), 0);
    assert.deepEqual((await Tutor.findByPk(tutor.tutorId)).workingDays, []);
    assert.equal((await settings()).status, 401);
    console.log('Tutor availability, lesson races, notification rollback, permissions and erasure passed.');
} finally {
    await db.close();
}
process.exit(0);
