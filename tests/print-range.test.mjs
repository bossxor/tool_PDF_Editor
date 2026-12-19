import assert from 'node:assert/strict'
import test from 'node:test'
import { parsePrintPageRange } from '../src/shared/printRange.ts'

test('valid ranges normalize order, whitespace and duplicate pages', () => {
  assert.deepEqual(parsePrintPageRange('2 - 4, 7, 4', 40), [1, 2, 3, 6])
  assert.deepEqual(parsePrintPageRange('40, 1', 40), [0, 39])
  assert.deepEqual(parsePrintPageRange('1', 1), [0])
})

test('malformed, partial and out-of-bounds ranges never select a fallback page', () => {
  for (const candidate of ['1-2,abc', '0', '41', '4-2', '1,41', '', ' ', '1,', '1,,3', '1-99999', '999999999999999999999']) {
    assert.equal(parsePrintPageRange(candidate, 40), null, candidate)
  }
  assert.equal(parsePrintPageRange('1', 0), null)
})
