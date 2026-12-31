/** 관리자 화면의 코드를 내려받지 못했다. */
export class AdminLoadError extends Error {
  constructor(cause: unknown) {
    // console에는 stack만 남으므로 원인을 메시지에 넣는다.
    super(`관리자 화면을 내려받지 못했습니다: ${cause instanceof Error ? cause.message : typeof cause}`, { cause })
    this.name = 'AdminLoadError'
  }
}
