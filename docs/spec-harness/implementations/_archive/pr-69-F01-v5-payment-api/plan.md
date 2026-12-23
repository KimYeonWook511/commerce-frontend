# Plan: F01-v5-payment-api

- 상태: 확정

## Summary

- 결제 시작·승인 요청·결제 상태 조회를 `requestAsMember`로 서버에 보낸다. 승인 요청을 저절로 한 번만 보내는 지금의 규칙은 그대로 둔다.
- mock 결제창 자리에 토스페이먼츠의 결제창형 결제창을 연다. 결제창의 결과는 페이지 이동으로 받는다.
- 주문과 결제의 mock을 지우고, 주문 내역·취소가 쓰는 부분만 남긴다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: `@tosspayments/tosspayments-sdk` 2.11.0. 실행 중에 `https://js.tosspayments.com/v2/standard` 스크립트를 불러온다
- **성능·제약**: 해당 없음
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: PC에서 인증창을 닫았을 때 결제사가 `failUrl`로 보내는지 SDK 오류를 던지는지는 문서에 없다. 둘 다 처리하고 브라우저에서 확인한다

## 원칙 점검

- **위험영역 점검**: 결제 SDK 호출 순서, 결제창에 넘기는 금액, 돌아온 뒤의 처리, 결제 상태 해석, `VITE_` 환경 변수에 닿는다. `spec.md`에 미확정 마커가 없다.
- **참조 규약 위반 여부**
  - `code-structure.md`: SDK와 `window`는 `src/components/payment/`에서만 쓴다. `localStorage`는 `paymentApprovalStore.ts`에서만 다룬다.
  - `spec-constitution.md`: 결제창 금액은 결제 시작 응답의 값이다. 승인 요청은 저절로 두 번 나가지 않는다. 결과를 모르면 서버에 다시 조회한다.
  - `common-handling.md`: 인증이 실패하면 열기 전 화면이 아니라 결제 화면으로 가는 것이 유형 '외부 창에서 돌아옴'과 다르다. 사용자가 정했고 `spec.md`의 P-FR-011에 있다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: 결제창은 jsdom에서 열 수 없어 SDK를 가짜로 바꿔 테스트하고, 실제 결제창은 로컬 서버와 테스트 키로 브라우저에서 본다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/payments.ts` | `startPayment`·`approvePayment`·`getPayment`. 승인 요청의 결과에 `notProcessed`를 더한다 |
| `src/hooks/usePayments.ts` | 세 hook이 서버를 부른다. `useMockCheckout`을 지운다 |
| `src/store/paymentApprovalStore.ts` | 기록 값 `NOT_PROCESSED`와 그 값으로 바꾸는 함수. `TO_SEND`에 주문 번호를 더하고, 한 주문의 `TO_SEND`를 지우는 함수를 둔다 |
| `src/components/payment/tossPaymentWindow.ts` (새) | SDK를 부르는 유일한 파일. 결제창을 열고 닫는다 |
| `src/components/payment/usePaymentStarter.ts` | mock 결제창 대신 위 파일로 결제창을 연다. 떠날 때 닫는다 |
| `src/components/payment/authFailure.ts` (새) | 결제사의 실패 코드를 화면의 안내로 바꾼다 |
| `src/components/payment/PaymentStarter.tsx`, `RepaySection.tsx`, `PaymentResultNotice.tsx` | mock 결제창을 지운다. 결제 결과 화면에서는 다시 주문하기를 보이지 않는다 |
| `src/pages/payments/PaymentPage.tsx` | 주소의 실패 코드를 읽어 안내하고 주소에서 뺀다. 뒤로 가기로 되살아난 화면이면 내용을 새로 그린다 |
| `src/pages/payments/PaymentResultPage.tsx` | 처리되지 않은 승인 요청의 상태, 결제사가 붙인 값 넷을 주소에서 빼기, 되살아난 화면이면 내용을 새로 그리기 |
| `src/pages/orders/OrderSheetPage.tsx` | mock 결제창을 지운다 |
| `src/components/order/orderSheet.ts` | `PaymentResultState`·`parseReorderState`를 지운다 |
| `src/components/payment/MockCheckout.tsx`, `src/mocks/payments.ts` | 지운다 |
| `src/mocks/orders.ts`, `src/mocks/cart.ts` | 주문 생성·진행 중인 주문·포기·주문 만료 진행과 `subtractOrderedItems`를 지운다. 처음부터 있는 주문, 내역·상세·취소는 남긴다. 내역·취소 테스트가 여러 결제 상태의 주문을 만들 수 있도록 주문을 더하는 함수를 둔다. 남는 데이터가 쓰던 주문 생성·진행 중인 주문·결제의 응답 타입은 `src/mocks/`에서 정의한다. 내역·상세·취소의 응답 타입은 지금처럼 `src/api/`의 것을 쓴다 |
| `src/test/orders.ts` | 주문·결제의 상태를 스스로 갖는 가짜 서버로 바꾼다. 화면 테스트가 `src/mocks/`의 주문 생성·결제 없이 돈다 |
| `vite.config.ts` | 클라이언트 키 검사 |
| `.env.development`, `.env.production` | 빈 `VITE_TOSSPAYMENTS_CLIENT_KEY`와, 테스트 키를 `.env.development.local`에 두라는 주석 |

Root Sync에서 고칠 루트 문서는 아래다. `F07-v7-order-api`의 몫도 함께 고친다.

- `docs/architecture.md`: 폴더 구조, 결제 승인 요청 기록, 결제창에서 돌아오는 흐름
- `docs/conventions/code-structure.md`: '데모 단계' 절. 서버에 연결된 것을 고치고, 없어진 mock의 예외 둘을 지운다
- `CLAUDE.md`: 환경 변수 `VITE_TOSSPAYMENTS_CLIENT_KEY`
- `docs/adr/`: `adr.md`의 결정 셋. `20261223-pr66-order-items-with-member.md`의 Status를 대체한 ADR로 바꾸고, `docs/architecture.md`의 링크도 새 ADR로 바꾼다

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [x] `adr.md`

## Phase 구성

통합 지점이 하나라 나누지 않는다. `F07-v7-order-api`의 phase가 끝난 뒤에 시작한다.

- **`1-main`**: 결제 요청과 hook, 결제창, 결제 화면과 결제 결과 화면, mock 정리, 키 검사. 이 phase 끝에 "주문서에서 결제하기를 누르면 토스페이먼츠 테스트 결제창이 열리고, 인증하고 돌아오면 승인 요청이 한 번 나가 서버가 정한 결과가 보이며, 새로고침과 뒤로 가기에도 다시 승인되지 않는다"가 검증된다.

## 복잡도·예외 기록

- `code-structure.md`의 '데모 단계'는 API를 연결할 때 화면 코드를 고치지 않게 한다. 화면을 고치는 이유는 이렇다.
  - mock 결제창을 바꾸는 것, 실패 코드와 처리되지 않은 승인 요청의 안내를 더하는 것: 그 문서의 예외에 있다.
  - 결제 결과 화면에서 다시 주문하기를 빼는 것: 예외에 없다. 사용자가 정했다(P-FR-009).
  - 주소에서 결제사가 붙인 값을 빼는 것과 되살아난 화면을 새로 그리는 것: 예외에 없다. mock 결제창은 같은 페이지 안에서 결과를 돌려줬지만 실제 결제창은 페이지를 옮긴다.
