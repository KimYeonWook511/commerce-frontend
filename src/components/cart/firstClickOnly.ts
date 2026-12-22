import { type MouseEvent } from 'react'

/**
 * 더블클릭의 두 번째 클릭은 버린다. 첫 클릭으로 화면이 바뀌어 같은 자리에 놓인 다른 버튼이 눌리는 일을 막는다.
 * 키보드로 누르면 `detail`이 0이다.
 */
export const firstClickOnly = (action: () => void) => (event: MouseEvent) => {
  if (event.detail <= 1) action()
}
