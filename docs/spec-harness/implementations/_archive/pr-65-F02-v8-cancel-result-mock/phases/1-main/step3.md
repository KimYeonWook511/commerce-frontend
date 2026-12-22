# Step 3 — show-result-after-cancel

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 내역 목록과 주문 상세에서 취소가 받아들여지면 취소 결과 화면으로 가고, 그 사이 다른 화면으로 옮겼으면 알림과 버튼을 보인다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/spec.md` — '정상 흐름', P-FR-001, P-FR-004, P-FR-005
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/screens.md` — '주문 취소', '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/data-layer.md` — '취소 응답을 결과 화면에 넘기기'
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/plan.md` — '구조 결정'
- `src/components/order/cancelResult.ts`, `src/pages/orders/CancelResultPage.tsx`, `src/pages/orders/CancelResultPage.test.tsx` — step2가 만든 주소·state와 결과 화면
- `src/components/order/CancelOrderControl.tsx`, `src/pages/orders/OrdersPage.tsx`, `src/pages/orders/OrderDetailPage.tsx`와 각 테스트 — 지금의 성공 toast와 취소 흐름
- `src/hooks/useOrders.ts` — `CancelOrderOutcome`과 `bySignedInMember`
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. "이미 있음"은 이미 있는 테스트가 그대로 통과하는지로 확인한다.

- P-SCN-001 목록과 주문 상세 어느 쪽에서 취소해도 그 주문의 취소 결과 화면으로 가고, 응답의 환불 금액·상태와 두 링크가 보인다 (P-FR-001, F02-FR-001, F02-FR-012)
- P-SCN-002 뒤로 가면 전부 취소가, 앞으로 가면 다시 조회한 취소 결과가 보이고 취소 요청은 처음 한 번뿐이다 (P-FR-001, P-FR-002)
- P-SCN-013 다른 화면으로 옮겼으면 돌아와 있어도 화면이 바뀌지 않고, 알림의 버튼을 누르면 다시 조회한 값이 보이며 앞서 보이던 값이 남지 않는다 (P-FR-004)
- P-SCN-014 다시 보내는 동안 취소 확인이 사라져도 페이지가 떠 있으면 취소 결과 화면으로 간다 (P-FR-004)
- P-SCN-015 로그아웃하거나 다른 회원으로 바뀌면 이동과 알림이 없다 (P-FR-004)
- P-SCN-016 취소 확인에 금액이 보이지 않는다 (P-FR-005)
- F02-SCN-001, F02-SCN-002 결제한 주문을 취소하면 승인 금액 전부의 환불 금액과 응답의 환불 상태가 보인다 (F02-FR-001, F02-FR-002, F02-SC-001)
- F02-SCN-005 일부 취소한 주문을 취소하면 이번 취소의 환불 금액이 보인다 (F02-FR-001, F02-FR-002)
- F02-SCN-034, F02-SCN-035, F02-SCN-036, F02-SCN-037 거부 `code`마다 그 뜻의 안내가 보이고 취소를 누른 화면에 남는다. 이미 있음 (F02-FR-004, F02-FR-005, F02-FR-014)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 자리는 `OrdersPage.test.tsx`, `OrderDetailPage.test.tsx`, `CancelOrderControl.test.tsx`다. 이동은 취소 결과 화면과 주문 화면을 함께 둔 router로, 실제 mock 취소로 확인한다. 떠났다가 돌아온 경우는 목록으로 나갔다 온 것과, 응답을 붙잡아 둔 채 주문 상세 1에서 주문 상세 2로 갔다가 1로 돌아온 것을 모두 본다. 성공 toast를 기대하던 기존 테스트는 새 동작에 맞게 고친다.
2. `src/components/order/useShowCancelResult.ts`를 만들어 `OrdersPage`와 `OrderDetailPage`가 부른다. 취소를 누를 때의 페이지가 응답이 올 때까지 사라지지 않고 주소도 바뀌지 않았으면 새 방문 값과 응답을 state로 실어 취소 결과 화면을 방문 기록에 더한다. 그 밖에는 "주문을 취소했습니다." toast와 "취소 결과" 버튼을 보이고, 버튼은 state 없이 취소 결과 화면으로 간다.
3. 떠 있었는지는 응답이 온 순간의 주소만 비교하지 말고 누른 뒤로 떠난 적이 있는지로 본다. 주문 상세는 주문 번호만 바뀌는 이동에서 사라지지 않으므로, 다른 주문에 갔다가 돌아온 경우도 떠난 것이다. `StrictMode`가 effect를 두 번 실행해도 떠 있는 페이지로 봐야 한다.
4. `CancelOrderControl`은 성공 toast 대신 페이지가 준 함수를 부른다. `bySignedInMember`가 아니면 부르지 않는다. 거부와 결과를 모름의 안내는 그대로 둔다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 떠 있는지를 `CancelOrderControl`에서 보기. 이유: 다시 조회한 주문이 전부 취소로 바뀌면 페이지가 떠 있어도 이 component가 먼저 사라진다.
- 하지 마라: 이동할 때 `replace`를 쓰기. 이유: 뒤로 가기로 취소를 눌렀던 화면에 돌아갈 수 없다.
- 하지 마라: 알림의 버튼에 취소 응답을 실어 보내기. 이유: 누르는 때에는 환불 상태가 바뀌었을 수 있어 옛 상태가 보인다.
- 하지 마라: 취소 확인에 환불 금액이나 주문 금액을 보이기. 이유: 화면에서 짐작한 금액은 받은 환불 금액과 다를 수 있다.
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F02-v8-cancel-result-mock/upstream/`과 `src/mocks/orders.ts`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 취소 mock은 이미 계약과 같다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.

## Acceptance Criteria

```bash
npm test -- src/pages/orders src/components/order src/router/index.test.tsx
npm test
npm run build
npm run lint
test -f src/components/order/useShowCancelResult.ts
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks/orders.ts
```
