# Step 1 — cancel-key-record

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결과를 모르는 취소의 취소 멱등 키를 `localStorage`에 기록해, 화면을 옮기거나 새로고침하거나 다른 탭에서 눌러도 같은 키로 취소를 보낸다. 취소가 받는 거부 `code` 목록을 계약의 오류 표와 맞춘다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/spec.md` — P-FR-003
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/data-layer.md` — '취소 멱등 키 기록', '`useCancelOrder`', '요청 규칙 지키기', '기기 저장'
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/adr.md` — `localStorage`를 store 세 파일에서만 쓰기로 한 결정. `code-structure.md`의 "두 파일"보다 이 결정을 따른다
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/upstream/contract.md` — '요청 규칙'의 취소 멱등, 오류 표
- `src/hooks/useOrders.ts`, `src/hooks/useOrders.test.ts` — `useCancelOrder`와 그 테스트, 응답만 잃는 mock을 흉내 내는 방식
- `src/store/paymentApprovalStore.ts`, `src/store/paymentApprovalStore.test.ts` — 이 저장소에서 `localStorage`를 다루고 시험하는 방식
- `src/api/orders.ts`, `src/api/orders.test.ts`, `src/components/order/CancelOrderControl.tsx` — 거부 `code` 목록과 안내 문구
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. "이미 있음"은 이미 있는 테스트가 그대로 통과하는지로 확인한다.

- P-SCN-007 결과를 모른 채 다른 화면으로 옮기거나 새로고침한 뒤 다시 누르면 같은 키로 보내고, 처음 취소의 결과를 받아 환불과 재고가 한 번만 바뀐다 (P-FR-003, F02-FR-003)
- P-SCN-008 응답을 기다리는 탭의 기록을 읽은 다른 탭도 같은 키로 보낸다. 두 탭이 다른 키로 처음 보내고 한쪽이 거부돼도 다른 쪽의 키가 남는다 (P-FR-003, F02-FR-003)
- P-SCN-009 성공 응답이나 거부면 그 키의 기록만 지우고, `UNAUTHORIZED`·`INTERNAL_ERROR`·응답 없음·계약에 없는 응답이면 남긴다 (P-FR-003)
- P-SCN-010 `localStorage`를 쓸 수 없거나 기록이 어긋나도 취소를 보내고, 떠 있는 페이지는 자기 키를 다시 쓴다 (P-FR-003)
- P-SCN-011 오래된 기록도 그대로 쓴다 (P-FR-003)
- P-SCN-012 기록에 이메일이 없다 (P-FR-003)
- F02-SCN-006 같은 키의 취소는 처음 환불 금액과 지금 상태를 받는다. mock은 이미 있음, hook은 P-SCN-007로 확인 (F02-FR-003, F02-SC-003)
- F02-SCN-010 거부된 뒤 다시 누르면 새 키로 보낸다 (F02-FR-003)
- F02-SCN-015 전부 취소한 주문의 결제 시작은 `ORDER_NOT_PAYABLE`로 거부된다. mock 테스트를 새로 더한다 (F02-FR-006)
- F02-SCN-028 남의 결제 전·취소된 주문과, 주인이 쓴 키를 실은 취소도 없는 주문처럼 거부된다. mock 테스트를 새로 더하고, 남의 결제 완료 주문은 이미 있음 (F02-FR-014, F02-SC-007)
- F02-SCN-005, F02-SCN-007, F02-SCN-009, F02-SCN-012, F02-SCN-013, F02-SCN-014, F02-SCN-021, F02-SCN-023, F02-SCN-029, F02-SCN-030, F02-SCN-031 — mock·hook 테스트가 이미 있음 (F02-FR-001~006, F02-FR-008, F02-FR-014)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상 가운데 새로 더할 것을 테스트로 먼저 옮긴다. 자리는 `src/store/cancelKeyStore.test.ts`, `src/hooks/useOrders.test.ts`, `src/mocks/orders.test.ts`, `src/mocks/payments.test.ts`다. 새로고침은 hook과 QueryClient를 새로 만들어, 다른 탭은 hook을 따로 두 번 띄워 흉내 낸다. 두 탭의 키가 처음부터 다른 상황은, 첫 hook이 보낸 뒤 그 기록을 잠시 빼고 두 번째 hook을 눌러 만든 다음 기록을 되돌리고, 두 키가 다른지 단언한다. `localStorage`의 기록이 다음 테스트에 남지 않게 비운다.
2. `src/store/cancelKeyStore.ts`에 `getKey(orderId)`, `saveKey(orderId, key)`, `clearKey(orderId, key)`를 `data-layer.md`의 '취소 멱등 키 기록' 표대로 만든다. `paymentApprovalStore.ts`처럼 Zustand store로 만들고 세 함수를 그 안에 둔다. 키마다 `orderCancelKey:<주문 번호>:<취소 멱등 키>` 항목 하나이고 값은 빈 문자열이다. 주문 1의 기록을 찾을 때 주문 12의 기록이 걸리지 않아야 한다. 읽기 실패는 기록을 저장해 둔 채 store가 실제로 쓰는 읽기 방법이 오류를 던지게 해 시험한다. 항목 이름으로 찾으므로 `getItem`만 막으면 실패가 일어나지 않는다.
3. `useCancelOrder`는 페이지의 ref, `getKey`, 새 UUID 순으로 키를 골라 ref와 `saveKey`로 기억한 뒤 보낸다. 성공 응답이나 `UNAUTHORIZED`가 아닌 거부를 받으면 ref에서 지우고 보낸 키로 `clearKey`를 부른다. 화면이 사라진 뒤 온 응답도 같다. 다시 보내기의 횟수·간격, 한 번에 하나만 보내기, 반환 모양은 그대로 둔다.
4. `ORDER_ERROR_CODES.cancel`에 `FORBIDDEN`, `REFUND_NOT_FOUND`, `REFUND_NOT_RETRYABLE`을 더하고, 목록을 고정한 `src/api/orders.test.ts`와 `CancelOrderControl`의 안내 문구("주문을 취소하지 못했습니다.")와 그 테스트를 함께 고친다.
5. mock 테스트 둘을 더한다: 전부 취소한 주문의 결제 시작, 남의 결제 전·취소된 주문과 주인이 쓴 키를 실은 취소. 거부된 뒤 주문·재고·환불이 그대로인지도 본다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 주문마다 키 하나만 기록하거나 여러 키를 한 항목에 모으기. 이유: 두 탭이 거의 동시에 처음 누르면 응답을 잃은 쪽의 키가 사라져 처음 취소의 결과를 받지 못한다.
- 하지 마라: 기록에 시각을 담거나 시간이 지났다고 지우기. 이유: 취소 멱등 키는 만료되지 않는다.
- 하지 마라: 결과를 모르고 끝난 취소의 기록을 지우기. 이유: 다음 취소가 새 키로 나가 처음 취소의 결과를 받지 못한다.
- 하지 마라: 기록에 실패했다고 취소를 막기. 이유: 저장이 막힌 브라우저에서도 취소할 수 있어야 한다.
- 하지 마라: 이메일이나 토큰을 기록하기. 이유: 취소 멱등 키를 다시 쓰는 데 필요 없는 개인정보다.
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F02-v8-cancel-result-mock/upstream/`과 `src/mocks/orders.ts`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 취소 mock은 이미 계약과 같다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.

## Acceptance Criteria

```bash
npm test -- src/store/cancelKeyStore.test.ts src/hooks/useOrders.test.ts src/api/orders.test.ts src/mocks/orders.test.ts src/mocks/payments.test.ts src/components/order/CancelOrderControl.test.tsx
npm test
npm run build
npm run lint
test -f src/store/cancelKeyStore.test.ts
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks/orders.ts
```
