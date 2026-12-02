import assert from 'node:assert/strict';
import { OAuth2Client } from 'google-auth-library';

const target = new URL(process.env.DATABASE_URL);
assert.equal(process.env.DRIVOOSH_ISOLATED_TEST, '1');
assert.ok(['127.0.0.1', 'localhost'].includes(target.hostname));
process.env.GOOGLE_STUDENT_WEB_CLIENT_ID = 'student-test';
process.env.GOOGLE_TUTOR_WEB_CLIENT_ID = 'tutor-test';
const identities = new Map([
    ['new-student', ['student-test', 'subject-student', 'student@gmail.com']],
    ['new-tutor', ['tutor-test', 'subject-tutor', 'tutor@gmail.com']],
    ['existing', ['student-test', 'subject-existing', 'existing@example.org']],
    ['other', ['student-test', 'subject-other', 'wrong@gmail.com']],
    ['unverified', ['student-test', 'subject-unverified', 'unverified@gmail.com', false]],
    ['same-subject-other-app', ['tutor-test', 'subject-student', 'student@gmail.com']],
    ['outside-authority', ['student-test', 'outside-authority', 'outside@example.org']],
]);
OAuth2Client.prototype.verifyIdToken = async ({ idToken, audience }) => {
    const match = identities.get(idToken);
    if (!match || match[0] !== audience) throw new Error('Invalid token');
    const [, sub, email, email_verified = true] = match;
    return { getPayload: () => ({ sub, email, email_verified, given_name: 'רות', family_name: 'לוי' }) };
};

const { User, Tutor } = await import('../src/models/index.js');
const { default: db } = await import('../src/config/db.js');
await import('../index.js');
const base = `http://127.0.0.1:${process.env.PORT}/api/user`;
async function send(path, body, token, method = 'POST') {
    const response = await fetch(base + path, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
    });
    const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
    return { status: response.status, data };
}
const payload = (idToken, role = 'student', acceptedTerms = true) => ({ idToken, role, acceptedTerms });
try {
    assert.equal((await send('/google/login', payload('forged'))).status, 401);
    assert.equal((await send('/google/register', payload('unverified'))).status, 401);
    assert.equal((await send('/google/register', payload('new-student', 'tutor'))).status, 401);
    assert.equal((await send('/google/login', payload('new-student'))).status, 404);
    assert.equal((await send('/google/register', payload('new-student', 'student', false))).status, 400);
    assert.equal((await send('/google/register', payload('outside-authority'))).status, 400);

    const [student, retry] = await Promise.all([
        send('/google/register', payload('new-student')),
        send('/google/register', payload('new-student')),
    ]);
    assert.equal(student.status, 200);
    assert.equal(retry.status, 200);
    assert.equal(student.data.user.id, retry.data.user.id);
    assert.equal(student.data.user.isSetupComplete, false);
    const ownStudent = await send('/../student/myProfile', undefined, student.data.token, 'GET');
    assert.equal(ownStudent.data.googleLinked, true);
    assert.equal(Object.hasOwn(ownStudent.data, 'subject'), false);
    assert.equal((await send('/google/login', payload('new-student'))).data.user.id, student.data.user.id);
    assert.equal((await send('/google/login', payload('same-subject-other-app', 'tutor'))).status, 403);

    const tutor = await send('/google/register', payload('new-tutor', 'tutor'));
    assert.equal(tutor.status, 200);
    assert.equal((await send('/../tutor/myProfile', undefined, tutor.data.token, 'GET')).data.googleLinked, true);
    assert.equal((await Tutor.findByPk(tutor.data.user.tutorId)).userId, tutor.data.user.id);

    const normal = { firstName: 'רות', lastName: 'לוי', email: 'Existing@example.org', password: 'Test1234', acceptedTerms: true, role: 'student' };
    assert.equal((await send('/register', normal)).status, 201);
    const login = await send('/login', normal);
    assert.equal(login.status, 200);
    assert.equal((await send('/google/login', payload('existing'))).status, 409);
    assert.equal((await send('/google/register', payload('existing'))).status, 409);
    assert.equal((await send('/google/link', payload('existing'))).status, 401);
    assert.equal((await send('/google/link', payload('other'), login.data.token)).status, 400);
    assert.equal((await send('/../student/myProfile', undefined, login.data.token, 'GET')).data.googleLinked, false);
    assert.equal((await send('/google/link', payload('existing'), login.data.token)).status, 204);
    assert.equal((await send('/google/link', payload('existing'), login.data.token)).status, 204);
    assert.equal((await send('/google/login', payload('existing'))).data.user.id, login.data.user.id);
    assert.equal((await send('/../student/myProfile', undefined, login.data.token, 'GET')).data.googleLinked, true);

    assert.equal((await send('/deleteAccount', { confirm: true }, student.data.token, 'DELETE')).status, 200);
    assert.equal((await send('/google/login', payload('new-student'))).status, 404);
    assert.ok((await User.findByPk(student.data.user.id)).accountDeletedAt);
    console.log('Google auth integration passed (isolated PostgreSQL and mocked Google verifier).');
} finally {
    await db.close();
}
process.exit(0);
