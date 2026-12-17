// The rules that run before the AI: pay questions, and colleagues' names.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { toEmployee } from '../server/hr/bamboohr.mjs'
import { isPayQuestion, namedColleague } from '../server/rules.mjs'
import { seedEmployees } from './seed.mjs'

describe('the pay rule', () => {
  const pay = [
    'My paycheck is short',
    'My payslip looks wrong',
    'Why was I underpaid this month?',
    'How much overtime pay do I get?',
    'What is my salary?',
    'Is my wage going up?',
    'Why is there a deduction on my pay?',
    'How is tax worked out?',
    'When will my missing bonus be paid?',
    'Was I PAID right?',
    'Can you check my wages and taxes?',
    // A payday question that names a shortfall is still about an amount.
    'When is payday? My last one was short',
    // Leave or a cost, but with an amount or a mistake: still HR's.
    'Was my paid leave paid wrong?',
    'The company didn\'t pay for my taxi and I am owed $40',
    'I wasn\'t paid for last week',
    // Saying leave or work was not paid is a dispute about money owed.
    'I wasn\'t paid for my holiday',
    'I did not get paid for my vacation days',
    'Why haven\'t I been paid for my sick days?',
    'I haven\'t been paid for my time off',
    'They didn\'t pay for my last week of work',
    'My sick days were never paid',
    'Has my vacation been paid yet?',
    'Will you pay for my extra hours?',
    'I still haven’t been paid for my leave',
    // "paid for" is never a policy use.
    'I got paid for my holiday',
    // Policy uses count only in a general question, never one about the asker's own pay.
    'Was my sick leave paid?',
    'My sick leave paid only half',
    'Was my sick leave paid in full?',
    'My parental leave paid only 50%',
    'My paid leave came through late',
    'Paid leave came out lower than usual',
  ]
  for (const q of pay) test(`"${q}" is a pay question`, () => assert.equal(isPayQuestion(q), true))

  const notPay = [
    'Can I expense a taxi to the airport?',
    'How do I repay a travel advance?',
    'How many leave days do I have left?',
    'What\'s the parental leave policy?',
    'Is there a taxonomy of job levels?',
    // Pay dates are the handbook's: they are not a dispute about an amount.
    'When is payday?',
    'When do we get paid?',
    'What date is the next pay day?',
    // "paid" in a kind of leave, and "pay for" (who covers a cost), are policy.
    'Is parental leave paid?',
    'How many days of paid time off do I have left?',
    'How many paid holidays are there?',
    'Is sick leave fully paid?',
    'Does the company pay for a taxi to the airport?',
    'Who pays for my laptop?',
    'Will the company pay for my train ticket?',
    'Is paid parental leave 26 weeks?',
    'Is maternity leave paid?',
  ]
  for (const q of notPay) test(`"${q}" is not a pay question`, () => assert.equal(isPayQuestion(q), false))
})

describe('the colleague-name rule', () => {
  const staff = seedEmployees().map(toEmployee)
  const asker = staff[0]
  test('a colleague\'s full name is found', () => {
    assert.equal(namedColleague('How much leave has Tomasz Kowalczyk got?', staff, asker.id)?.id, '102')
  })
  test('a colleague\'s first name is found as a whole word, in any case', () => {
    assert.equal(namedColleague('is amara off next week', staff, asker.id)?.id, '103')
  })
  test('part of a word is not a name', () => {
    assert.equal(namedColleague('Is Svenska a language course we pay for?', staff, asker.id), null)
  })
  test('"leave in May" names nobody: no seed name is a common word or a month', () => {
    assert.equal(namedColleague('Can I take leave in May? Will Grace mark it?', staff, asker.id), null)
    const words = new Set('may june april august grace will mark rose joy hope faith summer autumn bill pat sue art guy'.split(' '))
    assert.deepEqual(staff.filter((e) => words.has(e.firstName.toLowerCase())), [])
  })
  test('in a real directory, a first name that is a common word or a month only counts as a full name', () => {
    const real = [asker, { id: '901', name: 'Will Turner', firstName: 'Will' }, { id: '902', name: 'May Chen', firstName: 'May' }]
    for (const q of ['Will my vacation carry over?', 'Can I take leave in May?', 'May I work from home on Fridays?']) {
      assert.equal(namedColleague(q, real, asker.id), null, q)
    }
    assert.equal(namedColleague('How much leave has May Chen got?', real, asker.id)?.id, '902')
    assert.equal(namedColleague('is will turner off?', real, asker.id)?.id, '901')
  })
  test('the asker\'s own name is skipped', () => {
    assert.equal(namedColleague(`Hi, I'm ${asker.name}. How many days do I have?`, staff, asker.id), null)
    assert.equal(namedColleague(`This is ${asker.firstName}`, staff, asker.id), null)
  })
  test('no directory: no match (the server still reads only the asker\'s records)', () => {
    assert.equal(namedColleague('Tomasz Kowalczyk', null, asker.id), null)
  })
  test('the seed has 40 staff, each with a different first name', () => {
    assert.equal(staff.length, 40)
    assert.equal(new Set(staff.map((e) => e.firstName)).size, 40)
  })
})
