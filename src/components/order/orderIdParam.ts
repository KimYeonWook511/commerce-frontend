/**
 * 주소의 번호 칸이 1~9로 시작하는 숫자 문자만이면 그 수, 아니면 `NaN`이다.
 * `parseInt`나 `Number`만으로 읽으면 `12abc`가 12번, `1e2`가 100번 주문으로 열린다.
 */
export const orderIdOf = (param: string | undefined): number =>
  param && /^[1-9][0-9]*$/.test(param) ? Number(param) : NaN
