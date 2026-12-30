import assert from 'node:assert/strict'
import test from 'node:test'
import { isPrintCancelled, printFailureMessage } from '../src/shared/printErrors.ts'

test('print cancel strings resolve as non-failures', () => {
  for (const candidate of ['cancelled', 'Cancelled', 'Print job canceled', 'user cancelled']) {
    assert.equal(isPrintCancelled(candidate), true, candidate)
  }
  assert.equal(isPrintCancelled('failed'), false)
  assert.equal(isPrintCancelled(undefined), false)
})

test('print failure messages keep the Electron error type', () => {
  assert.equal(printFailureMessage(), '인쇄에 실패했습니다. 프린터 연결과 설정을 확인하세요.')
  assert.equal(printFailureMessage('access-denied'), '인쇄에 실패했습니다. (access-denied)')
})
