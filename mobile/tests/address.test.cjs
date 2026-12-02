const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');

const compiled = path.resolve(process.argv[2] ?? '');
const student = require(path.join(compiled, 'DrivooshStudent/src/utils/address.js'));
const tutor = require(path.join(compiled, 'DrivooshTutor/src/utils/address.js'));
const streets = require(path.join(compiled, 'DrivooshStudent/src/data/streets.json'));
const city = student.searchCities('פתח תקווה')[0];
const jerusalem = student.searchCities('ירושלים')[0];

test('offline city search prioritizes prefixes and normalizes separators', () => {
    assert.equal(student.searchCities('פתח-תקווה')[0].label, city.label);
    assert.equal(student.searchCities('פתח״תקווה')[0].label, city.label);
    assert.ok(student.searchCities('תקווה').some(result => result.code === city.code));
    const results = student.searchCities('ת');
    assert.equal(results.length, 6);
    assert.ok(results.every(result => result.keys.some(key => key.startsWith('ת'))));
});

test('street results are scoped to the selected city and support official aliases', () => {
    const localOnly = streets[city.code].find(([name]) =>
        !streets[jerusalem.code].some(names => names.includes(name)));
    assert.ok(student.searchStreets(city.code, localOnly[0]).some(result => result.label === localOnly[0]));
    assert.ok(!student.searchStreets(jerusalem.code, localOnly[0]).some(result => result.label === localOnly[0]));
    assert.deepEqual(student.searchStreets(undefined, 'הרצל'), []);
    const aliasMatch = streets[city.code].some(([name, ...aliases]) =>
        aliases.some(alias => student.searchStreets(city.code, alias).some(result => result.label === name)));
    assert.ok(aliasMatch);
});

test('city edits retain the same city address and clear parts for a different city', () => {
    const previous = student.loadAddress(city.label, 'הרצל 12א');
    assert.equal(previous.street, 'הרצל');
    assert.equal(previous.houseNumber, '12א');
    assert.equal(student.changeCity(previous, 'פתח־תקווה').houseNumber, '12א');
    assert.deepEqual(student.changeCity(previous, jerusalem.label), {
        city: jerusalem.label, street: '', houseNumber: '', cityCode: jerusalem.code,
    });
});

test('existing street names with numbers and unmatched legacy addresses are preserved', () => {
    const original = { city: ' פתח תקווה ', street: ' הרצל   12/2 ' };
    const draft = student.loadAddress(original.city, original.street);
    assert.equal(draft.houseNumber, '12/2');
    assert.deepEqual(student.profileAddress(draft, original), original);
    const edited = student.profileAddress({ ...draft, houseNumber: '12א' }, original);
    assert.deepEqual(edited, { city: original.city, street: 'הרצל 12א' });
    assert.equal(student.loadAddress(edited.city, edited.street).houseNumber, '12א');
    const unknown = 'סמטת בדיקה שלא מופיעה במאגר 42';
    assert.equal(student.loadAddress(city.label, unknown).street, unknown);
    const [numberedName] = streets[jerusalem.code].find(([name]) => /\s\d+$/.test(name));
    assert.equal(student.loadAddress(jerusalem.label, numberedName).street, numberedName);
    assert.equal(student.loadAddress(jerusalem.label, numberedName + ' 12').houseNumber, '12');
});

test('booking pickup modes return independent strings, including manual streets and optional numbers', () => {
    const home = student.fullAddress(city.label, 'הרצל 12א');
    const alternate = { city: city.label, street: 'סמטת בדיקה שלא מופיעה במאגר', houseNumber: '' };
    assert.equal(student.pickupText('home', home, alternate, 'ליד התחנה'), 'הרצל 12א, פתח תקווה');
    assert.equal(student.pickupText('other', home, alternate, ''), 'סמטת בדיקה שלא מופיעה במאגר, פתח תקווה');
    assert.equal(student.pickupText('free', home, alternate, ' ליד התחנה '), 'ליד התחנה');
    assert.equal(student.pickupText('other', home, student.emptyAddress, ''), '');
    const savedPickup = student.pickupText('home', home, alternate, '');
    assert.notEqual(savedPickup, student.pickupText('home', 'כתובת חדשה', alternate, ''));
});

test('tutor formatting and links stay grounded in the saved pickup text', () => {
    const pickup = 'הרצל 12/2, פתח תקווה';
    assert.equal(tutor.formatAddress(undefined, ' , פתח תקווה, פתח תקווה, undefined'), 'פתח תקווה');
    const waze = new URL(tutor.navigationUrl('waze', pickup));
    const google = new URL(tutor.navigationUrl('google', pickup));
    assert.equal(waze.origin, 'https://waze.com');
    assert.equal(waze.searchParams.get('q'), pickup);
    assert.equal(waze.searchParams.get('navigate'), 'yes');
    assert.equal(google.href.split('?')[0], 'https://www.google.com/maps/dir/');
    assert.equal(google.searchParams.get('destination'), pickup);
    assert.equal(google.searchParams.get('api'), '1');
    for (const value of [undefined, 'מיקום הוסר', 'ליד התחנה המרכזית, ירושלים',
        'ליד התחנה 12, ירושלים', 'הרצל, פתח תקווה', 'https://example.com, פתח תקווה']) {
        assert.equal(tutor.navigationUrl('waze', value), null);
    }
});


test('tutor city autocomplete uses the student locality snapshot and ranking', () => {
    const tutorCities = require(path.join(compiled, 'DrivooshTutor/src/utils/citySearch.js'));
    for (const query of ['פתח תקווה', 'פתח־תקווה', 'תקווה', 'ת', 'יישוב ידני שאינו במאגר']) {
        assert.deepEqual(tutorCities.searchCities(query), student.searchCities(query));
    }
    assert.equal(tutorCities.searchCities('ת').length, 6);
});
