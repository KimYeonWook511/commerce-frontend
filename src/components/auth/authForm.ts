import type { AuthError, FieldReasons } from '../../api/auth'

/** 서버가 앞뒤에서 떼는 공백은 U+0020뿐이라 다른 공백 문자는 빈칸으로 보지 않는다. */
export const isBlank = (value: string) => /^ *$/.test(value)

export const CHECK_INPUT_MESSAGE = '입력한 값을 확인해 주세요.'

/** 서버가 알려 준 사유 가운데 화면에 칸이 있는 것이다. */
export const reasonsOf = <Field extends keyof FieldReasons>(error: AuthError, fields: readonly Field[]) =>
  fields.flatMap((field) => {
    const message = error.fieldReasons[field]
    return message ? [{ field, message }] : []
  })
