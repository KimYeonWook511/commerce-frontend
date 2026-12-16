# Step 3 — order-cancel-screens

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

목록 카드와 주문 상세에 주문 취소 확인·보내는 중·결과 안내를 붙인다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v4-order-history-mock/screens.md` — '주문 취소'·'계약 오류 → 화면 반응'의 취소 줄
- `docs/spec-harness/implementations/F08-v4-order-history-mock/spec.md` — '정상 흐름'의 주문 취소, P-FR-005, '공통 처리로 정한 상황'
- `src/hooks/useOrders.ts` — step4(1-data)의 `useCancelOrder`
- `docs/spec-harness/implementations/F08-v4-order-history-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/contract.md` — 상태값, 금액, 입력 제약, 나눠 조회하기, 오류
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F08-SCN-014 목록과 주문 상세에서 결제 완료 주문을 취소하면 다시 조회한 화면에 전부 취소와 취소 환불이 보인다 (F08-FR-005)
- P-SCN-003 취소 결과를 모르면 확인하지 못했다는 안내가 보이고 오류 화면으로 가지 않으며, 다시 조회가 실패해 다시 불러오기를 거친 뒤 다시 누르면 같은 취소 멱등 키로 보낸다 (P-FR-003, P-FR-005, P-FR-006)
- P-SCN-004 취소 거절 코드마다 '공통 처리로 정한 상황'의 안내가 보이고 다시 조회한다 (P-FR-005, P-FR-006)
- 시나리오 없는 확인(`plan.md` '설계 검사 뒤 정한 것'): 성공이 아닌 취소 toast에 주문 내역 버튼이 있고, 다시 보내는 중에 페이지를 떠나도 주문 내역 버튼이 달린 toast가 뜬다. 그 버튼을 누르면 페이지를 새로 불러오지 않고 주문 내역으로 간다 (P-FR-006, `docs/conventions/common-handling.md` '유형'의 결과를 모름·볼 수 없음·지금 할 수 없음)
- P-SCN-005 보내는 동안 그 페이지의 모든 취소가 눌리지 않고, 연달아 눌러도 요청은 한 번이고 결과 안내도 하나이며, 목록에서 주문 A가 다시 보내는 동안 주문 B도 눌리지 않는다 (P-FR-006)
- P-SCN-007 주문 취소를 누르면 확인이 열리고, 돌아가기는 요청 없이 닫으며, 취소하기를 눌러야 요청이 나간다 (P-FR-005)
- P-SCN-012 앞 회원이 보낸 취소의 결과 안내가 다음 회원에게 뜨지 않는다 (P-FR-001)
- P-SCN-001 취소 확인을 연 채 새로고침하면 확인이 닫혀 있다 (P-FR-004, P-FR-006)
- 구현을 마친 뒤 사람이 하는 브라우저 확인(AC에 넣지 않는다): F08-SCN-014 주문서에서 결제한 주문을 목록에서 취소, P-SCN-001 뒤로·앞으로 가기와 새로고침, P-SCN-008 처음부터 있는 주문, P-SCN-009 취소 10초 뒤 새로고침, P-SCN-011 주문서에서 주문하고 mock 결제창에서 받아들이지 않음을 고른 뒤 다시 결제해 완료하면 주문 내역에 결제 완료와 불성립 환불이 보이고 주문 상세에서 같은 값이 보임 (P-FR-001, P-FR-002, P-FR-004)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. (`src/components/order/CancelOrderControl.test.tsx`, `src/pages/orders/OrdersPage.test.tsx`, `src/pages/orders/OrderDetailPage.test.tsx`)
2. `src/components/order/CancelOrderControl.tsx`를 `screens.md` '주문 취소' 표대로 만든다. `useCancelOrder`는 목록 페이지와 주문 상세 페이지가 한 번씩 부르고, component에는 `cancel`과 보내는 중인지만 내려준다.
3. 결과 toast는 `screens.md`의 표대로 내고, 보낸 회원이 로그아웃했거나 다른 회원으로 바뀌었으면 내지 않는다. 성공이 아닌 toast에는 `screens.md` '주문 취소'대로 주문 내역 버튼을 단다. 버튼은 페이지 전체를 새로 불러오지 않는 앱 안 이동이고, 페이지가 사라진 뒤에도 동작해야 한다. 보내지 않고 끝난 `cancel`에는 알리지도 다시 조회하지도 않는다.
4. 취소 거절은 오류 화면으로 넘기지 않는다. `UNAUTHORIZED`만 오류 화면으로 넘긴다.
5. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `useCancelOrder`를 `CancelOrderControl` 안에서 부르기. 이유: 다시 조회가 실패해 component가 내려가면 결과를 모르는 취소의 취소 멱등 키를 잃는다(P-FR-005).
- 하지 마라: 결과 알림을 `mutate`의 callback으로 내기. 이유: 화면을 떠나면 callback이 불리지 않아 결과를 알리지 못한다.
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F08-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: 계약에 없는 값을 가까운 값으로 짐작해 바꾸기. 이유: 서버가 계약에 있는 값만 보내리라 믿지 않는다(P-FR-003).

## Acceptance Criteria

```bash
npm test -- src/components/order/CancelOrderControl.test.tsx src/pages/orders/OrdersPage.test.tsx src/pages/orders/OrderDetailPage.test.tsx
npm test
npm run build
npm run lint
test -f src/components/order/CancelOrderControl.tsx
```
