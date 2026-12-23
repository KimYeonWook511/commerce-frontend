# Plan: F02-v8-cancel-api

- 상태: 확정

## Summary

- 구매자의 취소를 `requestAsMember`로 서버에 보낸다. 취소 멱등 키의 기록과 다시 쓰는 규칙, 취소 결과 화면은 이미 있는 것을 그대로 쓴다.
- 주문 mock을 지운다. 이 뒤에는 장바구니만 mock으로 남는다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 해당 없음
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 환불 요청, 환불 상태와 오류 코드의 해석, 로그인이 끊긴 요청에 닿는다. `spec.md`에 미확정 마커가 없다.
- **참조 규약 위반 여부**
  - `code-structure.md`: 화면은 hook으로만 취소를 보낸다. 로그인이 필요한 요청은 `requestAsMember`로 보내고, 다시 보내도 되는 근거를 `data-layer.md`에 적는다.
  - `spec-constitution.md`: 환불 금액은 받은 값을 보인다. 버튼 연타·새로고침·뒤로 가기에도 환불은 하나이고, 결과를 모르면 취소됨이나 실패로 단정하지 않는다.
  - `common-handling.md`: 적지 않은 예외는 공통 처리를 따르고 `common-handling-checks.md`에 적는다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: `verification.md`에 적은 방법으로 시나리오를 확인할 수 있다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/orders.ts` | `cancelOrder`를 더한다 |
| `src/hooks/useOrders.ts` | `useCancelOrder`가 서버를 부른다. 누른 지 1분이 지났거나 화면이 사라진 취소는 보내지 않는다. 쓰는 곳이 없어진 반환값 `result`·`rejectedCode`·`isResultUnknown`과 mock 호출용 `signedIn`을 지운다 |
| `src/components/order/CancelOrderControl.tsx` | `INVALID_REQUEST`와 `CANCEL_ITEMS_INVALID`의 문구를 "요청이 잘못됐습니다."로 바꾼다 |
| `src/mocks/orders.ts`, `src/mocks/orders.test.ts` | 지운다 |
| `src/mocks/products.ts` | 장바구니 mock과 테스트가 쓰므로 남긴다. 주문 mock만 쓰던 것이 있으면 지운다 |
| `src/test/orders.ts` | 가짜 서버가 취소에도 답한다. 같은 취소 멱등 키면 처음 취소의 결과를 돌려준다 |

Root Sync에서 고칠 루트 문서는 아래다. `F08-v5-order-history-api`의 몫도 함께 고친다.

- `docs/architecture.md`: 폴더 구조의 `api/orders.ts` 설명, 주문 mock을 가리키는 곳
- `docs/conventions/code-structure.md`: '데모 단계' 절. 장바구니만 mock이라고 고치고, "서버에 연결하기 전의 임시 처리는 연결할 때 지운다"를 화면 코드를 고치지 않는다는 규칙의 예외로 더한다
- `docs/adr/`: `20261204-pr46-vitest-testing-library.md`의 "화면 테스트가 mock 함수의 호출을 본다"는 내용이 지금과 다르다. 새 ADR로 대체할지 사용자에게 묻는다. 취소하기를 누른 지 1분이 지나면 보내지 않는 결정을 새 ADR로 남길지도 묻는다

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [ ] `adr.md` — 취소하기를 누른 지 1분이 지나면 보내지 않는 결정은 Root Sync에서 ADR로 남길지 묻는다. 취소 멱등 키의 기록과 다시 보내기는 이미 있는 ADR을 따른다

## Phase 구성

통합 지점이 하나라 나누지 않는다. `F08-v5-order-history-api`의 phase가 끝난 뒤에 시작한다.

- **`1-main`**: 취소 요청과 hook, 주문 mock 삭제. 이 phase 끝에 "결제 완료인 주문을 취소하면 취소가 한 번 처리돼 받은 환불 금액과 환불 상태가 보이고, 응답을 잃거나 새로고침한 뒤 다시 눌러도 같은 취소 멱등 키로 나간다"가 검증된다.

## 복잡도·예외 기록

- `code-structure.md`의 '데모 단계'는 API를 연결할 때 화면 코드를 고치지 않는다고 정한다. 취소 거부 문구 하나는 기능 spec이 정한 안내와 달라 고친다.
