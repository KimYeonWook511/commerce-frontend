/** 주소의 번호 칸이 양의 정수가 아니면 `NaN`이다. `Number`만으로 읽으면 `1e2`가 100번 상품으로 열린다. */
export const productIdOf = (param: string | undefined): number =>
  param && /^[1-9][0-9]*$/.test(param) ? Number(param) : NaN
