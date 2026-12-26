// Runs the exact code stored in the exported workflow, outside n8n.
// Usage: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const workflow = require('../workflow/sample-pickup.json');

const code = workflow.nodes.find((n) => n.name === 'Validate and schedule').parameters.jsCode;
const run = new Function('$', '$input', '$now', '$execution', code);

const TODAY = '2027-03-01'; // a Monday

function schedule(changes = {}, { booked = [], hour = 8 } = {}) {
  const body = {
    clinic_id: 'BF-101',
    sample_type: 'blood',
    sample_count: 3,
    preferred_date: '2027-03-03',
    preferred_window: 'morning',
    ...changes,
  };
  const $ = () => ({ first: () => ({ json: { body } }) });
  // An empty table still reaches the code node as one empty item.
  const $input = { all: () => (booked.length ? booked : [{}]).map((json) => ({ json })) };
  const $now = { hour, toFormat: () => TODAY };
  return run($, $input, $now, { id: 'test' })[0].json;
}

const booking = (changes = {}) => ({
  clinic_id: 'BF-103',
  sample_type: 'urine',
  pickup_date: '2027-03-03',
  pickup_window: '08:00-12:00',
  route: 'North',
  status: 'scheduled',
  ...changes,
});
const full = (window) => [booking({ pickup_window: window }), booking({ pickup_window: window, sample_type: 'feces' })];

test('normal path: a valid request is booked in the preferred window', () => {
  const result = schedule();
  assert.equal(result.status, 'scheduled');
  assert.equal(result.pickup_date, '2027-03-03');
  assert.equal(result.pickup_window, '08:00-12:00');
  assert.equal(result.route, 'North');
  assert.equal(result.reason, '');
});

test('normal path: a full window moves the pickup to the other one and says so', () => {
  const result = schedule({}, { booked: full('08:00-12:00') });
  assert.equal(result.status, 'scheduled');
  assert.equal(result.pickup_window, '13:00-17:00');
  assert.match(result.reason, /moved to afternoon/);
});

test('normal path: same-day afternoon before the cutoff is booked', () => {
  const result = schedule({ preferred_date: TODAY, preferred_window: 'afternoon' }, { hour: 9 });
  assert.equal(result.status, 'scheduled');
});

const exceptions = [
  ['unknown clinic', { clinic_id: 'BF-999' }, {}, /Unknown clinic/],
  ['object property as clinic ID', { clinic_id: 'constructor' }, {}, /Unknown clinic/],
  ['clinic on hold', { clinic_id: 'BF-104' }, {}, /on hold/],
  ['unsupported sample type', { sample_type: 'saliva' }, {}, /Sample type/],
  ['zero samples', { sample_count: 0 }, {}, /Sample count/],
  ['missing window', { preferred_window: undefined }, {}, /Window must be/],
  ['urgent request', { urgent: true }, {}, /urgent/],
  ['impossible date', { preferred_date: '2027-02-30' }, {}, /invalid/],
  ['past date', { preferred_date: '2027-02-26' }, {}, /in the past/],
  ['too far ahead', { preferred_date: '2027-04-01' }, {}, /days ahead/],
  ['weekend', { preferred_date: '2027-03-06' }, {}, /weekends/],
  ['same day, after the cutoff', { preferred_date: TODAY, preferred_window: 'afternoon' }, { hour: 10 }, /cutoff/],
  ['same day, morning', { preferred_date: TODAY }, {}, /cutoff/],
  ['possible duplicate', {}, { booked: [booking({ clinic_id: 'BF-101', sample_type: 'blood' })] }, /duplicate/],
  ['no capacity left', {}, { booked: [...full('08:00-12:00'), ...full('13:00-17:00')] }, /No capacity/],
];

for (const [name, changes, context, reason] of exceptions) {
  test(`exception path: ${name} goes to a person`, () => {
    const result = schedule(changes, context);
    assert.equal(result.status, 'needs_review');
    assert.equal(result.pickup_date, '');
    assert.equal(result.pickup_window, '');
    assert.match(result.reason, reason);
  });
}

test('wiring: scheduled requests are recorded, the rest are queued', () => {
  const [yes, no] = workflow.connections['Can it be booked?'].main;
  assert.equal(yes[0].node, 'Record booking');
  assert.equal(no[0].node, 'Add to staff review queue');
});

test('export is inactive and carries no credentials', () => {
  assert.equal(workflow.active, false);
  assert.ok(workflow.nodes.every((n) => !n.credentials));
});
