import assert from 'node:assert/strict'
import test from 'node:test'
import { parsePrintPageRange } from '../src/shared/printRange.ts'

test('valid ranges normalize order, whitespace and duplicate pages', () => {
  assert.deepEqual(parsePrintPageRange('2 - 4, 7, 4', 40), [1, 2, 3, 6])
  assert.deepEqual(parsePrintPageRange('40, 1', 40), [0, 39])
  assert.deepEqual(parsePrintPageRange('1', 1), [0])
  assert.deepEqual(parsePrintPageRange('1-1', 5), [0])
  assert.deepEqual(parsePrintPageRange('  3  ', 5), [2])
  assert.deepEqual(parsePrintPageRange('1-40', 40), [...Array(40).keys()])
})

test('malformed, partial and out-of-bounds ranges never select a fallback page', () => {
  for (const candidate of [
    '1-2,abc', '0', '41', '4-2', '1,41', '', ' ', '1,', ',1', '1,,3',
    '1-99999', '999999999999999999999', '-', '1-', '-3', '1.5', '01a',
    '1 3', '1–3', '1—3', 'null', 'undefined'
  ]) {
    assert.equal(parsePrintPageRange(candidate, 40), null, candidate)
  }
})

test('invalid pageCount values reject every range', () => {
  for (const count of [0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(parsePrintPageRange('1', count), null, String(count))
  }
})

test('boundary pages stay inside the document', () => {
  assert.deepEqual(parsePrintPageRange('1', 10), [0])
  assert.deepEqual(parsePrintPageRange('10', 10), [9])
  assert.equal(parsePrintPageRange('11', 10), null)
  assert.equal(parsePrintPageRange('0-1', 10), null)
  assert.deepEqual(parsePrintPageRange('5-5', 5), [4])
})
