const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');

const root = process.argv[2];
for (const app of ['Student', 'Tutor']) {
    const { displayProfileValue } = require(path.join(root, `Drivoosh${app}/src/utils/profileDisplay.js`));
    test(`${app} displays absent values and preserves real values`, () => {
        for (const missing of [null, undefined, '', '  ', 'NULL', ' undefined ', 'NaN', NaN]) {
            assert.equal(displayProfileValue(missing), 'טרם עודכן');
        }
        for (const [value, expected] of [[0, '0'], [false, 'false'], [15, '15'], [' חיפה ', 'חיפה']]) {
            assert.equal(displayProfileValue(value), expected);
        }
    });
}

test('tutor duration labels and optional numeric input keep zero and absence distinct', () => {
    const { displayMinutes, profileNumber } = require(path.join(root, 'DrivooshTutor/src/utils/profileDisplay.js'));
    for (const absent of [undefined, null, '', ' ', 'null', 'undefined', 'NaN', NaN, false]) {
        assert.equal(profileNumber(absent), undefined);
        assert.equal(displayMinutes(absent), 'טרם עודכן');
    }
    assert.equal(profileNumber('0'), 0);
    assert.equal(displayMinutes(0), '0 דקות');
    assert.equal(displayMinutes(15), '15 דקות');
    assert.equal(displayMinutes('30 דקות'), '30 דקות');
});

test('pending actions remain unread until resolved, even if previously opened', () => {
    const { presentNotifications } = require(path.join(root, 'DrivooshTutor/src/utils/notificationPresentation.js'));
    const goals = { type: 'PENDING_LESSON_FORM', status: 'pending' };
    const other = { type: 'PENDING_LESSON_FORM', status: 'pending' };
    const exit = { type: 'STUDENT_QUIT_PENDING_GOALS', status: 'pending', readAt: 'read' };
    const info = { type: 'STUDENT_LEFT', status: 'resolved', readAt: 'read' };
    const done = { type: 'BOOKING_REQUESTED', status: 'resolved' };
    assert.deepEqual(presentNotifications([goals, other, exit, info, done]), {
        active: [goals, other, exit, info], unread: 3, pendingActions: 3,
    });
    const read = { ...goals, readAt: 'read' };
    assert.equal(presentNotifications([read, other, exit]).unread, 3);
    assert.equal(presentNotifications([read, other, exit]).pendingActions, 3);
    assert.deepEqual(presentNotifications([{ ...read, status: 'resolved' }, other, exit]).active, [other, exit]);
});

test('information disappears from unread count after reading but remains visible', () => {
    const { presentNotifications } = require(path.join(root, 'DrivooshTutor/src/utils/notificationPresentation.js'));
    const info = ['STUDENT_LEFT', 'STUDENT_JOINED', 'STUDENT_CANCELLED'].map(type => ({ type, status: 'pending' }));
    const action = { type: 'BOOKING_REQUESTED', status: 'pending', readAt: 'read' };
    assert.equal(presentNotifications([...info, action]).unread, 4);
    const seen = info.map(item => ({ ...item, status: 'resolved', readAt: 'read' }));
    assert.deepEqual(presentNotifications([...seen, action]), { active: [...seen, action], unread: 1, pendingActions: 1 });
    assert.equal(presentNotifications([...seen, { ...action, status: 'resolved' }]).unread, 0);
});
