# Step 2 — order-detail-page

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 상세 화면(`/orders/:orderId`)을 만들고, 주소의 주문 번호 해석, 찾을 수 없음·요청이 잘못됨·불러오지 못함 상태를 만들고, 뒤로 가기·새로고침에서 로딩에 멈추지 않게 한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v4-order-history-mock/screens.md` — '화면별 상태'의 주문 상세 줄·'뒤로 가기·새로고침'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/spec.md` — '정상 흐름', P-FR-004, '공통 처리로 정한 상황'의 화면을 다시 엶·입력이 잘못됨
- `docs/spec-harness/implementations/F08-v4-order-history-mock/data-layer.md` — 'hook'의 `useOrderDetail` 인자 규칙
- `src/router/index.tsx`, `src/router/index.test.tsx` — 경로와 `PrivateRoute`
- `src/pages/payments/PaymentResultPage.test.tsx` — 뒤로 가기·새로고침을 시험하는 방식
- `docs/spec-harness/implementations/F08-v4-order-history-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/contract.md` — 상태값, 금액, 입력 제약, 나눠 조회하기, 오류
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F08-SCN-013 주문 상세에서 품목마다 상품 이름·단가·주문 수량·취소된 수량, 주문 금액, 두 환불의 금액과 상태가 보인다 (F08-FR-003, F08-FR-004, F08-SC-006)
- F08-SCN-015 확인 중·전부 취소·결제 불성립 주문의 주문 상세에 주문 취소가 없고 결제·다시 주문·결제 결과로 가는 링크가 없다 (F08-FR-005, F08-SC-003)
- F08-SCN-016 주문 상세에서 확인 중·결제 불성립 안내가 보인다 (F08-FR-005)
- F08-SCN-030 주소의 번호 칸이 `0`, `12abc`, `007`, `1e2`, `1.5`면 요청이 잘못됐다는 안내와 주문 내역 링크가 보인다 (F08-FR-009)
- F08-SCN-031 다른 회원의 주문, 보이지 않는 자기 주문, 없는 주문의 주소를 열면 찾을 수 없다는 안내와 주문 내역 링크가 보인다 (F08-FR-007, F08-SC-004)
- P-SCN-001 목록 → 주문 상세 → 뒤로·앞으로 가기, 각 화면 새로고침, 결제 결과 → 주문 내역 → 뒤로 가기에서 로딩에 멈추지 않고 할 수 있는 동작·링크가 보인다 (P-FR-004, P-FR-006)
- P-SCN-002 주문 상세를 불러오지 못하면 안내, 다시 불러오기, 주문 내역 링크가 보이고 주문 취소가 없다 (P-FR-006)
- P-SCN-006 주문 상세가 계약에 없는 응답을 받으면 오류 화면과 돌아갈 링크가 보인다 (P-FR-003)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. (`src/pages/orders/OrderDetailPage.test.tsx`, 경로는 `src/router/index.test.tsx`)
2. `src/pages/orders/OrderDetailPage.tsx`를 `screens.md` 주문 상세 줄대로 만들고, step1의 배지·안내·환불 component를 쓴다. 주문 취소 자리는 두고 동작은 step3가 붙인다.
3. 주소의 번호 칸은 1~9로 시작하는 숫자 문자만이면 그 수, 아니면 `NaN`으로 `useOrderDetail`에 넘긴다.
4. `src/router/index.tsx`의 `PrivateRoute` 아래에 `/orders/:orderId`를 더한다. 이미 있는 `/orders/:orderId/payment`·`/orders/:orderId/payments/:paymentNumber`와 겹치지 않는지 확인한다.
5. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `parseInt`나 `Number`만으로 주소 번호를 읽기. 이유: `12abc`가 12번 주문으로, `1e2`가 100번 주문으로 열린다(F08-SCN-030).
- 하지 마라: 결제 화면·결제 결과 화면·주문서로 가는 링크를 두기. 이유: 주문 내역에는 결제하는 수단을 두지 않는다(F08-FR-005).
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F08-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: 계약에 없는 값을 가까운 값으로 짐작해 바꾸기. 이유: 서버가 계약에 있는 값만 보내리라 믿지 않는다(P-FR-003).

## Acceptance Criteria

```bash
npm test -- src/pages/orders/OrderDetailPage.test.tsx src/router/index.test.tsx
npm test
npm run build
npm run lint
test -f src/pages/orders/OrderDetailPage.tsx
```
