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
