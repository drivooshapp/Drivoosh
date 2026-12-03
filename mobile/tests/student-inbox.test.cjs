const assert = require('node:assert/strict');
const { test } = require('node:test');
const { countUnreadNotes, unreadTotal } = require(process.argv[2]);

const notes = ['third', 'second', 'first'].map((id, index) => ({
    id, createdAt: `2026-12-0${3 - index}T10:00:00Z`,
}));
const marker = id => ({ id, readThrough: null });

test('counts zero, one, many, and personal notices separately', () => {
    assert.equal(unreadTotal(null, null), 0);
    assert.equal(countUnreadNotes(notes.slice(0, 1), marker(null)), 1);
    assert.equal(countUnreadNotes(notes, marker('first')), 2);
    assert.equal(unreadTotal(3, null), 3);
    assert.equal(unreadTotal(3, countUnreadNotes(notes, marker('first'))), 5);
    assert.equal(unreadTotal(3, countUnreadNotes(notes, marker('third'))), 3);
});

test('legacy pointers remain valid and deleted notes use the saved timestamp', () => {
    assert.equal(countUnreadNotes(notes, marker('second')), 1);
    assert.equal(countUnreadNotes(notes, { id: 'deleted', readThrough: notes[1].createdAt }), 1);
    assert.equal(countUnreadNotes(notes, marker('unknown legacy id')), 3);
    assert.equal(countUnreadNotes([], marker('first')), 0);
});
