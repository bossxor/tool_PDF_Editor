/** Electron print() callback: user dismiss counts as success, not failure. */
export function isPrintCancelled(errorType?: string): boolean {
  const text = (errorType ?? '').toLowerCase()
  // Match cancelled/canceled as a word — avoid false hits like "uncancellable".
  return /\bcancell?ed\b/.test(text) || text === 'cancel'
}

export function printFailureMessage(errorType?: string): string {
  if (!errorType) return '인쇄에 실패했습니다. 프린터 연결과 설정을 확인하세요.'
  return `인쇄에 실패했습니다. (${errorType})`
}
