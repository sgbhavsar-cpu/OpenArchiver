import test from 'node:test';
import assert from 'node:assert/strict';
import { understandQuery, findPeople } from '../src/helpers/queryUnderstanding.ts';

const people = [
	{ address: 'hr@acme.test', name: 'HR Department' },
	{ address: 'info@ahrc.test', name: 'AHRC Ltd' },
	{ address: 'hr@ahrc.test', name: 'AHRC Ltd' },
	{ address: 'chirag@acme.test', name: 'Chirag Shah' },
	{ address: 'amit.mistry@acme.test', name: 'Amit Mistry' },
	{ address: 'devershi@acme.test', name: 'Devershi Desai' },
	{ address: 'sales@vendor.test', name: '' },
];
const today = new Date('2026-12-31T06:00:00Z');
const read = (query: string, ignore?: Parameters<typeof understandQuery>[2]) =>
	understandQuery(query, people, { today, ...ignore });

test('sender in a sentence, filler words dropped', () => {
	const found = read('circular related to leave from hr');
	assert.deepEqual(found.from, ['hr@acme.test']);
	assert.equal(found.to, undefined);
	assert.equal(found.keywords, 'circular leave');
	assert.equal(found.topic, 'circular related to leave');
	assert.deepEqual(found.understood, [{ kind: 'from', value: 'hr' }]);
});

test('file type, sender and month together', () => {
	const found = read('excel sheet of salary sent by amit last month');
	assert.deepEqual(found.from, ['amit.mistry@acme.test']);
	assert.deepEqual(found.extensions, ['xls', 'xlsx', 'xlsm', 'csv']);
	assert.deepEqual([found.dateFrom, found.dateTo], ['2026-11-01', '2026-11-30']);
	assert.equal(found.keywords, 'salary');
});

test('recipient and year', () => {
	const found = read('mails to devershi about server downtime in 2025');
	assert.deepEqual(found.to, ['devershi@acme.test']);
	assert.deepEqual([found.dateFrom, found.dateTo], ['2025-01-01', '2025-12-31']);
	assert.equal(found.keywords, 'server downtime');
});

test('month without a year, and after or before', () => {
	assert.equal(read('invoice pdf after march').dateFrom, '2026-04-01');
	assert.equal(read('invoice before march 2025').dateTo, '2025-02-28');
	assert.deepEqual(
		[read('invoice in april 2024').dateFrom, read('invoice in april 2024').dateTo],
		['2024-04-01', '2024-04-30']
	);
});

test('Hindi phrasing', () => {
	const found = read('hr ne leave ke bare me kya bheja tha');
	assert.deepEqual(found.from, ['hr@acme.test']);
	assert.equal(found.keywords, 'leave');
});

test('words that name nobody stay search words', () => {
	const found = read('notice about transition from current system to new');
	assert.equal(found.from, undefined);
	assert.equal(found.to, undefined);
	assert.equal(found.keywords, 'notice transition current system new');
});

test('an ordinary "to" or a bare year is not a filter', () => {
	assert.equal(read('how to amit').to, undefined);
	assert.equal(read('leave policy 2026').dateFrom, undefined);
	assert.equal(read('we may need leave').dateFrom, undefined);
});

test('only filters leaves nothing to search for', () => {
	const found = read('all mails from hr last week');
	assert.equal(found.keywords, '');
	assert.equal(found.topic, '');
	assert.deepEqual([found.dateFrom, found.dateTo], ['2026-12-21', '2026-12-27']);
});

test('a removed tag turns its words back into search words', () => {
	const found = read('circular from hr', { ignore: ['from'] });
	assert.equal(found.from, undefined);
	assert.equal(found.keywords, 'circular hr');
});

test('quoted text is literal', () => {
	assert.equal(read('"sent by amit"').exact, true);
	const found = read('"leave from hr" circular');
	assert.equal(found.from, undefined);
	assert.equal(found.keywords, '"leave from hr" circular');
});

test('"IT" in capitals is kept, and filler alone is still searched', () => {
	assert.equal(read('IT policy').keywords, 'IT policy');
	assert.equal(read('who was there').keywords, 'who was there');
});

test('"related to somebody" is not a recipient', () => {
	assert.equal(read('mail related to amit').to, undefined);
});

test('names are matched before addresses', () => {
	assert.deepEqual(findPeople('hr', people), ['hr@acme.test']);
	assert.deepEqual(findPeople('vendor', people), ['sales@vendor.test']);
	assert.deepEqual(findPeople('amit mistry', people), ['amit.mistry@acme.test']);
	assert.deepEqual(findPeople('chi', people), []);
});
