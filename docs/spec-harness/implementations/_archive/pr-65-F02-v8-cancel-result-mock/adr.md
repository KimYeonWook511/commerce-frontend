# ADR (staging): F02-v8-cancel-result-mock

## ADR-L1: api·hooks·store 레이어는 웹 전용 API 없이 두고 localStorage는 store 세 파일에서만 접근한다

- 상태: accepted
- 대체하는 루트 ADR: `20261204-pr46-local-storage-in-two-stores`

### 배경

- 응답을 받지 못한 취소는 구매자가 다시 눌러도 같은 취소 멱등 키로 보내야 한다. 키를 화면의 메모리에만 두면 새로고침하거나 다른 화면으로 옮길 때 잃는다. 지금 규칙은 `localStorage`를 `authStore.ts`와 `paymentApprovalStore.ts`에서만 쓰게 한다.

### 고려한 대안

- 메모리의 store: 화면을 옮겨도 남지만 새로고침하거나 다른 탭에서 누르면 잃는다.
- `sessionStorage`: 새로고침에는 남지만 다른 탭에서 누르면 새 키로 보낸다.
- `paymentApprovalStore.ts`에 함께 두기: 결제 승인 기록과 지우는 조건이 달라 한 파일이 두 규칙을 갖는다.

### 결정 내용

- `src/api/`, `src/hooks/`, `src/store/`와 hook이 import하는 `src/mocks/`는 웹 전용 API 없이 유지하고, React Native 앱을 더할 때 그대로 다시 쓴다.
- `localStorage`는 추상화 계층 없이 `authStore.ts`, `paymentApprovalStore.ts`, `cancelKeyStore.ts`에서만 접근한다. `paymentApprovalStore.ts`는 결제 승인 요청 기록만, `cancelKeyStore.ts`는 결과를 모르는 취소의 취소 멱등 키만 다룬다.
- 취소 멱등 키 기록에는 주문 번호와 키만 두고, 그 취소의 성공 응답이나 거부를 받았을 때만 지운다. 취소 멱등 키는 만료되지 않아 시간으로 지우지 않는다.

### 근거

- 앞 취소의 기록이 저장된 뒤에는 같은 브라우저의 다른 탭과 새로고침한 화면도 그 키를 써서, 앞 취소가 처리됐으면 그 결과를 받는다. 두 탭에서 거의 동시에 처음 눌러 결과를 모르는 키가 여럿이면 거부를 받을 수 있지만 환불은 한 번이다.

### 결과

- 저장이 막힌 브라우저에서는 취소를 누른 페이지가 떠 있는 동안만 키를 기억한다. 웹이 남은 수량 전부만 취소하는 동안은 키를 잃어도 환불이 두 번 열리지 않는다. 품목과 수량을 골라 취소하게 되면 키를 잃었을 때 두 번 취소될 수 있어 다시 정해야 한다.
- 브라우저가 저장소를 스스로 지우면(Safari는 Safari를 사용한 날로 세어 7일 동안 그 사이트를 쓰지 않으면) 저장이 막힌 브라우저처럼 키를 잃는다.
- 끝내 결과를 모른 주문의 기록은 브라우저에 남는다. 취소마다 짧은 문자열 하나다.
- React Native로 옮길 때 `localStorage` 대신 다른 저장 방식으로 바꿀 파일이 셋이다.
