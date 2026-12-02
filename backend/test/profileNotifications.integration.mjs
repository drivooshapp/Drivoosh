import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { calendarDate, jerusalemClock, lessonDay } from '../src/utils/lessonTime.js';

assert.equal(process.env.DRIVOOSH_ISOLATED_TEST, '1');
assert.ok(['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname));
const { User, Booking, Notification } = await import('../src/models/index.js');
const { default: db } = await import('../src/config/db.js');
const { reconcileBookingNotifications } = await import('../src/utils/bookingUtils.js');
await import('../index.js');
const base = `http://127.0.0.1:${process.env.PORT}/api`;
const suffix = randomUUID().slice(0, 8);
const date = offset => lessonDay(calendarDate(jerusalemClock().date, offset));
async function send(method, path, token, body) {
    const result = await fetch(base + path, { method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: result.status, data: result.headers.get('content-type')?.includes('json') ? await result.json() : null };
}
async function account(role, name) {
    const fields = { role, firstName: name, lastName: 'בדיקות', acceptedTerms: true,
        email: `${role}-${randomUUID()}-${suffix}@example.invalid`, password: 'Test1234' };
    assert.equal((await send('POST', '/user/register', null, fields)).status, 201);
    const login = await send('POST', '/user/login', null, fields);
    assert.equal(login.status, 200);
    return { ...login.data.user, token: login.data.token };
}
const tutor = await account('tutor', 'מורה');
const other = await account('tutor', 'מורה');
const student = await account('student', 'תלמיד');
const outsider = await account('student', 'תלמיד');
const inbox = async (account, role) => {
    const r = await send('GET', role === 'tutor' ? '/notification/notifications' : '/notification/student', account.token);
    assert.equal(r.status, 200);
    return r.data;
};
const find = async (account, role, type, bookingId) =>
    (await inbox(account, role)).notifications.filter(n => n.type === type && (bookingId === undefined || n.bookingId === bookingId));
const choose = id => send('PUT', '/student/selectTutor/' + id, student.token);
const request = startTime => send('POST', `/booking/${student.id}/newBooking`, student.token,
    { tutorId: tutor.tutorId, lessonDate: date(2), startTime, pickupLocation: 'איסוף מקורי' });
const cancel = (bookingId, account) => send('PUT', '/booking/cancel/' + bookingId, account.token);
const confirm = bookingId => send('PUT', '/booking/confirm/' + bookingId, tutor.token);
const fixture = (day, status, startTime, endTime) => Booking.create({
    tutorId: tutor.tutorId, studentId: student.id, lessonDate: calendarDate(date(day)), status, startTime, endTime,
    pickupLocation: 'כתובת היסטורית', priceAtBooking: 120,
});

try {
    assert.equal((await send('PUT', '/tutor/updateProfile', tutor.token, { phoneNumber: '0501234567', identityNumber: '876543219' })).status, 400);
    const updated = await send('PUT', '/tutor/updateProfile', tutor.token, { phoneNumber: '0501234567', identityNumber: '876543219', city: 'יישוב ידני' });
    assert.equal(updated.data.tutor.user.isSetupComplete, true);
    assert.equal(Object.hasOwn(updated.data.tutor.user, 'street'), false);
    await User.update({ street: 'רחוב נסתר' }, { where: { id: tutor.id } });
    const current = await send('GET', '/tutor/myProfile', tutor.token);
    assert.equal(current.data.googleLinked, false);
    assert.equal(Object.hasOwn(current.data.user, 'street'), false);
    assert.equal((await send('PUT', '/tutor/updateProfile', tutor.token, { bio: 'abc', street: 'legacy payload' })).status, 200);
    assert.equal((await User.findByPk(tutor.id)).street, 'רחוב נסתר');
    for (const path of ['/tutor/getTutor/' + tutor.tutorId, '/tutor/allTutors']) {
        const r = await send('GET', path, student.token);
        assert.equal(r.status, 200);
        assert.ok(!JSON.stringify(r.data).includes('רחוב נסתר'));
        assert.ok(!JSON.stringify(r.data).includes('googleLinked'));
    }
    const studentProfile = await send('PUT', '/student/updateProfile', student.token, { street: 'הרצל 12א', city: 'פתח תקווה' });
    assert.equal(studentProfile.data.user.street, 'הרצל 12א');

    assert.deepEqual((await Promise.all([choose(tutor.tutorId), choose(tutor.tutorId)])).map(r => r.status), [200, 200]);
    assert.equal((await find(tutor, 'tutor', 'STUDENT_JOINED')).length, 1);
    assert.equal((await send('POST', '/tutorNote/addNote', tutor.token, { content: 'הודעת בדיקה לתלמיד משויך' })).status, 201);
    assert.equal((await send('GET', '/tutorNote/allNotes', student.token)).data.length, 1);
    assert.equal((await send('GET', '/tutorNote/allNotes', outsider.token)).status, 403);

    Notification.addHook('beforeCreate', 'notification-test-failure', item => {
        if (item.type === 'BOOKING_REQUESTED') throw new Error('fixture failure');
    });
    try {
        assert.equal((await request('09:00')).status, 500);
        assert.equal(await Booking.count({ where: { studentId: student.id } }), 0);
    } finally {
        Notification.removeHook('beforeCreate', 'notification-test-failure');
    }
    const [first, repeated] = await Promise.all([request('09:00'), request('09:00')]);
    const id = first.data.booking.id;
    assert.equal(repeated.data.booking.id, id);
    const alert = (await find(tutor, 'tutor', 'BOOKING_REQUESTED', id))[0];
    assert.ok(alert && !alert.readAt);
    assert.equal((await find(tutor, 'tutor', 'BOOKING_REQUESTED', id)).length, 1);
    assert.equal((await send('PUT', '/notification/notifications/' + alert.id + '/read', other.token)).status, 404);
    assert.equal((await send('PUT', '/notification/notifications/' + alert.id + '/read', tutor.token)).status, 204);
    const opened = (await find(tutor, 'tutor', 'BOOKING_REQUESTED', id))[0];
    assert.equal(opened.status, 'pending');
    assert.ok(opened.readAt);
    assert.equal((await confirm(id)).status, 200);
    assert.equal((await confirm(id)).status, 200);
    assert.equal((await find(tutor, 'tutor', 'BOOKING_REQUESTED', id))[0].status, 'resolved');
    const approved = (await find(student, 'student', 'BOOKING_CONFIRMED', id))[0];
    assert.equal((await find(student, 'student', 'BOOKING_CONFIRMED', id)).length, 1);
    assert.equal((await find(tutor, 'tutor', 'BOOKING_CONFIRMED', id)).length, 0);
    assert.equal((await send('PUT', '/notification/student/' + approved.id + '/read', outsider.token)).status, 404);
    assert.equal((await send('PUT', '/notification/student/' + approved.id + '/read', student.token)).status, 204);
    assert.equal((await cancel(id, tutor)).status, 200);
    assert.equal((await cancel(id, tutor)).status, 200);
    assert.equal((await find(student, 'student', 'TUTOR_CANCELLED', id)).length, 1);
    assert.equal((await Booking.findByPk(id)).pickupLocation, 'איסוף מקורי');

    const declined = (await request('11:00')).data.booking;
    assert.equal((await cancel(declined.id, tutor)).status, 200);
    assert.equal((await find(student, 'student', 'TUTOR_DECLINED', declined.id)).length, 1);
    const withdrawn = (await request('13:00')).data.booking;
    assert.equal((await cancel(withdrawn.id, student)).status, 200);
    assert.equal((await find(tutor, 'tutor', 'STUDENT_CANCELLED', withdrawn.id)).length, 1);

    const expired = await fixture(-1, 'pending', '10:00', '10:45');
    const firstGoals = await fixture(-1, 'confirmed', '12:00', '12:45');
    const secondGoals = await fixture(-2, 'confirmed', '10:00', '10:45');
    const historical = await fixture(-10, 'confirmed', '10:00', '10:45');
    await Promise.all([reconcileBookingNotifications({ tutorId: tutor.tutorId }), reconcileBookingNotifications({ studentId: student.id })]);
    assert.equal((await expired.reload()).status, 'cancelled');
    assert.equal((await find(student, 'student', 'BOOKING_EXPIRED', expired.id)).length, 1);
    assert.equal((await find(tutor, 'tutor', 'PENDING_LESSON_FORM', historical.id)).length, 0);
    const goalNotice = (await find(tutor, 'tutor', 'PENDING_LESSON_FORM', firstGoals.id))[0];
    assert.ok(goalNotice);
    assert.equal((await send('PUT', '/notification/notifications/' + goalNotice.id + '/read', tutor.token)).status, 204);
    assert.equal((await send('GET', '/goalForm/goalsForm/' + student.id, tutor.token)).status, 200);
    assert.equal((await send('POST', '/goalForm/lessonPractice', tutor.token, {
        studentId: student.id, bookingId: firstGoals.id, isChecked: false,
    })).status, 400);
    assert.equal((await find(tutor, 'tutor', 'PENDING_LESSON_FORM', firstGoals.id))[0].status, 'pending');
    assert.equal((await choose(other.tutorId)).status, 400);
    assert.equal((await choose(other.tutorId)).status, 400);
    assert.equal((await find(tutor, 'tutor', 'STUDENT_QUIT_PENDING_GOALS')).length, 1);
    for (const booking of [firstGoals, secondGoals, historical]) {
        assert.equal((await send('POST', '/goalForm/lessonPractice', tutor.token,
            { studentId: student.id, bookingId: booking.id, isChecked: true })).status, 200);
        if (booking.id === firstGoals.id) {
            assert.equal((await find(tutor, 'tutor', 'PENDING_LESSON_FORM', booking.id))[0].status, 'resolved');
            assert.equal((await find(tutor, 'tutor', 'PENDING_LESSON_FORM', secondGoals.id))[0].status, 'pending');
        }
    }
    const leaving = (await request('15:00')).data.booking;
    assert.equal((await choose(other.tutorId)).status, 200);
    assert.equal((await find(tutor, 'tutor', 'STUDENT_CANCELLED', leaving.id)).length, 1);
    assert.equal((await find(tutor, 'tutor', 'STUDENT_LEFT')).length, 1);
    assert.equal((await find(other, 'tutor', 'STUDENT_JOINED')).length, 1);
    assert.equal((await send('GET', '/tutorNote/allNotes', student.token)).data.length, 0);

    const noticesBefore = await Notification.count({ where: { studentId: student.id } });
    assert.ok(noticesBefore > 0);
    assert.equal((await send('DELETE', '/user/deleteAccount', student.token, { confirm: true })).status, 200);
    assert.equal(await Notification.count({ where: { studentId: student.id } }), 0);
    console.log('Profile privacy, notification lifecycle, recipient ownership, concurrency and erasure passed.');
} finally {
    await db.close();
}
process.exit(0);
