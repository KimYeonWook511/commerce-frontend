/** 오류 객체를 통째로 남기면 axios 오류의 요청 헤더에 든 토큰도 남으므로 stack만 남긴다. */
export function logError(error: unknown) {
  if (error instanceof Error) {
    console.error(error.stack ?? `${error.name}: ${error.message}`)
    return
  }
  console.error(`Error가 아닌 값이 던져졌습니다(${typeof error})`)
}
