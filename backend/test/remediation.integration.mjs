import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import { calendarDate, jerusalemClock, lessonDay, lessonInstant } from '../src/utils/lessonTime.js';

const url = new URL(process.env.DATABASE_URL);
assert.equal(process.env.DRIVOOSH_ISOLATED_TEST, '1');
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname), 'Use an isolated PostgreSQL on loopback');
const realFetch = globalThis.fetch;
let nextMailerStatus = 201;
const codes = [];
globalThis.fetch = async (input, options) => {
    if (String(input) === 'https://api.brevo.com/v3/smtp/email') {
        assert.equal(options.method, 'POST');
        assert.equal(options.headers['api-key'], process.env.BREVO_API_KEY);
        const { htmlContent } = JSON.parse(options.body);
        assert.ok(htmlContent.includes('dir="rtl"'));
        codes.push(htmlContent.match(/<strong>(\d{6})<\/strong>/)[1]);
        return new Response(null, { status: nextMailerStatus });
    }
    assert.ok(String(input).startsWith('http://127.0.0.1:'));
    return realFetch(input, options);
};

const { User, Tutor, Booking, StudentGoalProgress, StudentFormHeader, Review, TutorNote, Notification } = await import('../src/models/index.js');
const { default: Practice } = await import('../src/models/LessonPractice.js');
const { default: db } = await import('../src/config/db.js');
const { autoCancelExpiredBookings } = await import('../src/utils/bookingUtils.js');
await import('../index.js');
const base = `http://127.0.0.1:${process.env.PORT}`;
await realFetch(base + '/health');
const unique = randomUUID().slice(0, 8);
const password = 'Test1234';
const headers = token => ({ 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) });
async function request(method, path, token, body) {
    const response = await fetch(base + '/api/' + path, {
        method, headers: headers(token), ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const type = response.headers.get('content-type') ?? '';
    const data = type.includes('json') ? await response.json()
        : type.includes('application/pdf') ? Buffer.from(await response.arrayBuffer()) : await response.text();
    return { status: response.status, data };
}
async function account(label, role) {
    const email = `${label}-${unique}@example.invalid`;
    const registration = await request('POST', 'user/register', null, {
        firstName: 'רות', lastName: 'לוי', email, password, role, acceptedTerms: true
    });
    assert.equal(registration.status, 201);
    const login = await request('POST', 'user/login', null, { email, password });
    assert.equal(login.status, 200);
    return { ...login.data.user, email, token: login.data.token };
}
const teacher = await account('teacher', 'tutor');
const otherTeacher = await account('teacher-two', 'tutor');
const learner = await account('learner', 'student');
const second = await account('learner-two', 'student');
const disposable = await account('disposable', 'student');
const failureAccount = await account('mail-failure', 'student');
async function expect(method, path, token, body, status) {
    const reply = await request(method, path, token, body);
    assert.equal(reply.status, status, `${method} ${path}: ${JSON.stringify(reply.data).slice(0, 250)}`);
    return reply.data;
}
const access = learner.token;
const tutorAccess = teacher.token;
const practicePath = 'goalForm/lessonPractice';
const formPath = `goalForm/goalsForm/${learner.id}`;
const today = jerusalemClock().date;
const futureDate = lessonDay(calendarDate(today, 1));
const start = '09:00';
const makeBooking = (days, status) => Booking.create({
    tutorId: teacher.tutorId, studentId: learner.id, lessonDate: calendarDate(today, days),
    startTime: start, endTime: '09:45', status, pickupLocation: 'תחנת בדיקה', priceAtBooking: 100
});

await expect('PUT', `student/getStudent/${learner.id}`, null, undefined, 404);
await expect('PUT', `student/updateExternalLessons/${learner.id}`, null, { externalLessonsCount: 1 }, 401);
await expect('GET', `student/getStudent/${learner.id}`, otherTeacher.token, undefined, 404);
await expect('GET', formPath, second.token, undefined, 403);
await expect('PUT', 'student/updateProfile', access, {
    identityNumber: String(Math.floor(100_000_000 + Math.random() * 800_000_000)),
    phoneNumber: '0500000000', city: 'חיפה', street: 'תחנה', hasPassedTheory: true
}, 200);
const ownProfile = await expect('GET', 'student/myProfile', access, undefined, 200);
assert.equal(ownProfile.isSetupComplete, true);
assert.ok(!Object.hasOwn(ownProfile, 'password') && !Object.hasOwn(ownProfile, 'sessionVersion'));
await expect('PUT', `student/selectTutor/${teacher.tutorId}`, access, undefined, 200);
await expect('PUT', `student/selectTutor/${teacher.tutorId}`, second.token, undefined, 200);
await expect('PUT', `student/updateExternalLessons/${learner.id}`, otherTeacher.token, { externalLessonsCount: 1 }, 404);
await expect('PUT', `student/updateExternalLessons/${learner.id}`, tutorAccess, { externalLessonsCount: -1 }, 400);
await expect('PUT', `student/updateExternalLessons/${learner.id}`, tutorAccess, { externalLessonsCount: 1, isVerified: true }, 200);

await Tutor.update({ BufferTime: 0, workStartHour: '09:00', workEndHour: '13:00' }, { where: { id: teacher.tutorId } });
const bookingPath = `booking/${learner.id}/newBooking`;
const payload = { tutorId: teacher.tutorId, lessonDate: futureDate, startTime: start, pickupLocation: 'תחנה' };
await expect('POST', bookingPath, access, { ...payload, tutorId: otherTeacher.tutorId }, 403);
await expect('POST', bookingPath, access, { ...payload, startTime: '08:00' }, 409);
const [sameA, sameB] = await Promise.all([
    expect('POST', bookingPath, access, payload, 201),
    expect('POST', bookingPath, access, payload, 201)
]);
assert.equal(sameA.booking.id, sameB.booking.id);
await expect('POST', `booking/${second.id}/newBooking`, second.token, { ...payload, startTime: '09:15' }, 409);
await expect('POST', `booking/${second.id}/newBooking`, second.token, { ...payload, startTime: '09:45' }, 201);
const [overlapA, overlapB] = await Promise.all([
    request('POST', bookingPath, access, { ...payload, startTime: '11:00' }),
    request('POST', `booking/${second.id}/newBooking`, second.token, { ...payload, startTime: '11:15' })
]);
assert.deepEqual([overlapA.status, overlapB.status].sort(), [201, 409]);
console.log('Booking authorization, concurrent requests, retries and zero buffer passed');

const ended = await makeBooking(-1, 'confirmed');
const official = await makeBooking(-2, 'confirmed');
const repeat = await makeBooking(-3, 'confirmed');
const cancelled = await makeBooking(-4, 'cancelled');
const stale = await makeBooking(-5, 'pending');
await autoCancelExpiredBookings();
assert.equal((await stale.reload()).status, 'cancelled');
const [form] = await Promise.all([
    expect('GET', formPath, tutorAccess, undefined, 200),
    expect('GET', formPath, access, undefined, 200)
]);
assert.equal((await ended.reload()).status, 'confirmed');
assert.equal(form.stats.completedGoalsCount, 0);
assert.equal((await expect('PUT', 'booking/status', tutorAccess, {
    bookingId: sameA.booking.id, status: 'confirmed'
}, 400)).subErrorCode, 'GOALS_NOT_FILLED');
await expect('PUT', `booking/complete/${ended.id}`, tutorAccess, undefined, 409);
const officialFields = { studentId: learner.id, bookingId: official.id, goalId: form.progress[0].goalId };
await expect('POST', 'goalForm/updateGoalProgress', tutorAccess, { ...officialFields, notes: 'הערה' }, 200);
await expect('POST', 'goalForm/updateGoalProgress', tutorAccess, { ...officialFields, rating: 3 }, 200);
assert.equal((await official.reload()).status, 'confirmed');
await expect('POST', 'goalForm/updateGoalProgress', tutorAccess, { ...officialFields, isChecked: true }, 200);
assert.equal((await official.reload()).status, 'completed');
await expect('POST', 'goalForm/updateGoalProgress', tutorAccess, { ...officialFields, bookingId: ended.id, isChecked: true }, 409);
const practiceFields = { studentId: learner.id, bookingId: ended.id, isChecked: true };
await expect('POST', practicePath, otherTeacher.token, practiceFields, 403);
await expect('POST', practicePath, tutorAccess, { ...practiceFields, bookingId: cancelled.id }, 409);
await expect('POST', practicePath, tutorAccess, { ...practiceFields, bookingId: sameA.booking.id }, 409);
Booking.addHook('beforeUpdate', 'simulateRollback', booking => {
    if (booking.id === ended.id) throw new Error('Rollback fixture');
});
try {
    await expect('POST', practicePath, tutorAccess, practiceFields, 500);
    assert.equal(await Practice.count({ where: { bookingId: ended.id } }), 0);
    assert.equal((await ended.reload()).status, 'confirmed');
} finally {
    Booking.removeHook('beforeUpdate', 'simulateRollback');
}
await Promise.all([
    expect('POST', practicePath, tutorAccess, { ...practiceFields, notes: 'תרגול חניה' }, 200),
    expect('POST', practicePath, tutorAccess, practiceFields, 200)
]);
assert.equal(await Practice.count({ where: { bookingId: ended.id } }), 1);
const history = await expect('GET', `booking/getGoals/${ended.id}`, access, undefined, 200);
assert.equal(history.goals[0].notes, 'תרגול חניה');
assert.equal((await ended.reload()).status, 'completed');
assert.equal((await expect('GET', formPath, access, undefined, 200)).stats.completedGoalsCount, 1);
await StudentGoalProgress.update({ isChecked: true, lessonId: official.id }, { where: { studentId: learner.id } });
await expect('POST', practicePath, tutorAccess, { ...practiceFields, bookingId: repeat.id }, 200);
assert.equal((await expect('GET', formPath, access, undefined, 200)).stats.progressPercentage, 100);
await expect('PUT', `booking/confirm/${sameA.booking.id}`, tutorAccess, undefined, 200);
await expect('POST', practicePath, tutorAccess, { ...practiceFields, bookingId: sameA.booking.id }, 409);
await expect('PUT', `booking/cancel/${ended.id}`, tutorAccess, undefined, 409);
await expect('PUT', `booking/confirm/${cancelled.id}`, tutorAccess, undefined, 409);
await StudentFormHeader.update({ schoolNameAndNum: 'בית ספר לדוגמה' }, { where: { studentId: learner.id } });
const pdf = await expect('GET', `goalForm/exportPDF/${learner.id}`, access, undefined, 200);
assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
if (process.env.DRIVOOSH_TEST_PDF) await writeFile(process.env.DRIVOOSH_TEST_PDF, pdf);
console.log('Official goals, repeatable practice, rollback, concurrent saves, history and Hebrew PDF passed');

const reviews = await Promise.all([
    request('POST', 'review/addReview', access, { tutorId: teacher.tutorId, content: 'מעולה', rating: 5 }),
    request('POST', 'review/addReview', access, { tutorId: teacher.tutorId, content: 'מעולה', rating: 5 })
]);
assert.deepEqual(reviews.map(review => review.status).sort(), [201, 409]);
assert.equal(await Review.count({ where: { studentId: learner.id, tutorId: teacher.tutorId } }), 1);
await expect('GET', `review/reviews/${teacher.tutorId}`, access, undefined, 200);
await expect('PUT', `student/selectTutor/${otherTeacher.tutorId}`, access, undefined, 200);
assert.equal((await Booking.findByPk(sameA.booking.id)).status, 'cancelled');
assert.equal((await ended.reload()).status, 'completed');
const [concurrentBooking, concurrentSwitch] = await Promise.all([
    request('POST', `booking/${second.id}/newBooking`, second.token, { ...payload, startTime: '12:00' }),
    request('PUT', `student/selectTutor/${otherTeacher.tutorId}`, second.token)
]);
assert.equal(concurrentSwitch.status, 200);
assert.ok([201, 403].includes(concurrentBooking.status));
assert.equal(await Booking.count({
    where: { studentId: second.id, tutorId: teacher.tutorId, status: ['pending', 'confirmed'] }
}), 0);
await expect('DELETE', 'user/deleteAccount', disposable.token, {}, 400);
await expect('DELETE', 'user/deleteAccount', disposable.token, { confirm: true }, 200);
await expect('GET', 'student/myProfile', disposable.token, undefined, 401);

const expired = jwt.sign({ id: learner.id, role: 'student' }, process.env.JWT_SECRET, { expiresIn: -1 });
await expect('GET', 'student/myProfile', expired, undefined, 401);
const forgot = email => expect('POST', 'user/forgotPassword', null, { email }, 202);
const reset = (otp, status) => expect('POST', 'user/resetPassword', null, { email: learner.email, otp, newPassword: 'Changed1' }, status);
const [known, unknown] = await Promise.all([forgot(learner.email), forgot('unknown@example.invalid')]);
assert.deepEqual(known, unknown);
await forgot(learner.email);
assert.equal(codes.length, 1);
nextMailerStatus = 429;
const [failed, unknownAfterFailure] = await Promise.all([forgot(failureAccount.email), forgot('other-unknown@example.invalid')]);
assert.deepEqual(failed, unknownAfterFailure);
assert.equal((await User.findByPk(failureAccount.id)).resetPasswordToken, null);
const { default: bcrypt } = await import('bcrypt');
await User.update({
    resetPasswordToken: await bcrypt.hash('999999', 10),
    resetPasswordExpires: new Date(Date.now() - 1_000)
}, { where: { id: failureAccount.id } });
await expect('POST', 'user/resetPassword', null, {
    email: failureAccount.email, otp: '999999', newPassword: 'Changed1'
}, 400);
await User.update({
    resetPasswordExpires: new Date(Date.now() + 300_000),
    resetPasswordAttempts: 4
}, { where: { id: failureAccount.id } });
await expect('POST', 'user/resetPassword', null, {
    email: failureAccount.email, otp: '888888', newPassword: 'Changed1'
}, 400);
await expect('POST', 'user/resetPassword', null, {
    email: failureAccount.email, otp: '999999', newPassword: 'Changed1'
}, 400);
assert.equal((await User.findByPk(failureAccount.id)).resetPasswordAttempts, 5);
const correct = codes[0];
const wrong = correct === '100000' ? '100001' : '100000';
await reset(wrong, 400);
assert.equal((await User.findByPk(learner.id)).resetPasswordAttempts, 1);
await reset(correct, 200);
await reset(correct, 400);
await expect('GET', 'student/myProfile', access, undefined, 401);
assert.equal((await request('POST', 'user/login', null, { email: learner.email, password: 'Changed1' })).status, 200);
assert.equal(jerusalemClock(new Date('2026-07-07T21:00:00Z')).date, '2026-07-08');
assert.equal(jerusalemClock(new Date('2026-01-07T22:00:00Z')).date, '2026-01-08');
assert.equal(lessonInstant('2026-03-27', '02:30').toISOString(), '2026-03-27T00:30:00.000Z');
assert.equal(lessonInstant('2026-10-25', '01:30').toISOString(), '2026-10-24T23:30:00.000Z');
console.log('Review uniqueness, tutor change, account deletion, mocked Brevo, token invalidation and DST passed');
const learnerLogin = await request('POST', 'user/login', null, { email: learner.email, password: 'Changed1' });
await expect('DELETE', 'user/deleteAccount', learnerLogin.data.token, { confirm: true }, 200);
await expect('GET', 'student/myProfile', learnerLogin.data.token, undefined, 401);
await expect('POST', 'user/login', null, { email: learner.email, password: 'Changed1' }, 404);
const studentTombstone = await User.findByPk(learner.id);
assert.ok(studentTombstone.accountDeletedAt && !studentTombstone.studentFields && !studentTombstone.identityNumber);
assert.equal(await StudentFormHeader.count({ where: { studentId: learner.id } }), 0);
assert.equal(await Review.count({ where: { studentId: learner.id } }), 0);
assert.equal((await ended.reload()).status, 'completed');
assert.equal(ended.notes, null);
assert.equal(ended.pickupLocation, 'מיקום הוסר');
assert.equal((await Practice.findByPk(ended.id)).notes, '');
const retained = await expect('GET', `booking/getGoals/${official.id}`, tutorAccess, undefined, 200);
assert.ok(retained.goals.some(goal => goal.isChecked));
assert.ok(retained.goals.every(goal => goal.notes == null));
await expect('POST', 'user/register', null, {
    firstName: 'שם חדש', lastName: 'משתמש', email: learner.email, password, role: 'student', acceptedTerms: true
}, 201);

const learner2 = await account('tutor-erasure-fixture', 'student');
await expect('PUT', `student/selectTutor/${teacher.tutorId}`, learner2.token, undefined, 200);
await expect('PUT', `student/updateExternalLessons/${learner2.id}`, tutorAccess, {
    externalLessonsCount: 4, externalLessonsProofUrl: 'https://example.invalid/private'
}, 200);
const futureErasure = await expect('POST', `booking/${learner2.id}/newBooking`, learner2.token, {
    ...payload, startTime: '12:00', notes: 'private text'
}, 201);
await TutorNote.create({ tutorId: teacher.tutorId, content: 'פרטי קשר של מורה' });
await Tutor.update({ bio: 'פרטי קשר' }, { where: { id: teacher.tutorId } });
const switched = await account('historical-proof-fixture', 'student');
await expect('PUT', `student/selectTutor/${teacher.tutorId}`, switched.token, undefined, 200);
await expect('PUT', `student/updateExternalLessons/${switched.id}`, tutorAccess, {
    externalLessonsCount: 2, externalLessonsProofUrl: 'https://example.invalid/historical'
}, 200);
await expect('PUT', `student/selectTutor/${otherTeacher.tutorId}`, switched.token, undefined, 200);
User.addHook('beforeUpdate', 'simulateErasureRollback', user => {
    if (user.id === teacher.id && user.accountDeletedAt) throw new Error('Rollback fixture');
});
try {
    await expect('DELETE', 'user/deleteAccount', tutorAccess, { confirm: true }, 500);
    assert.equal((await Booking.findByPk(futureErasure.booking.id)).notes, 'private text');
    assert.equal((await User.findByPk(learner2.id)).myTutor, teacher.tutorId);
} finally {
    User.removeHook('beforeUpdate', 'simulateErasureRollback');
}
await expect('DELETE', 'user/deleteAccount', tutorAccess, { confirm: true }, 200);
const preservedStudent = await User.findByPk(switched.id);
assert.equal(preservedStudent.myTutor, otherTeacher.tutorId);
assert.equal(preservedStudent.studentFields.externalLessonsProofUrl, undefined);
assert.equal(preservedStudent.studentFields.externalLessonsCount, 2);
const learner2Profile = await expect('GET', 'student/myProfile', learner2.token, undefined, 200);
assert.equal(learner2Profile.chosenTutor, null);
assert.equal(learner2Profile.studentFields.externalLessonsProofUrl, undefined);
const preservedBooking = await Booking.findByPk(futureErasure.booking.id);
assert.equal(preservedBooking.status, 'cancelled');
assert.equal(preservedBooking.notes, null);
assert.equal(await TutorNote.count({ where: { tutorId: teacher.tutorId } }), 0);
assert.equal(await Notification.count({ where: { tutorId: teacher.tutorId } }), 0);
assert.equal((await Tutor.findByPk(teacher.tutorId)).bio, null);
await expect('GET', `tutor/getTutor/${teacher.tutorId}`, learner2.token, undefined, 404);
const listed = await expect('GET', 'tutor/allTutors', learner2.token, undefined, 200);
assert.ok(listed.every(tutor => tutor.id !== teacher.tutorId));
await expect('PUT', `student/selectTutor/${teacher.tutorId}`, learner2.token, undefined, 404);
await expect('POST', 'user/login', null, { email: teacher.email, password }, 404);
console.log('Student and tutor erasure, shared history, token revocation and email reuse passed');
await db.close();
process.exit(0);
