# Step 3 — reorder

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제할 수 없는 주문이라는 응답을 받은 결제 화면·다시 결제하는 부분·결제 결과 화면에 다시 주문하기를 두고, 결제 결과 화면까지 주문의 상품을 방문 기록의 state로 넘긴다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-mock/screens.md` — '화면 흐름' 아래 문단, '화면별 상태'의 결제 화면·결제 결과 화면 줄, '다시 주문하기'
- `docs/spec-harness/implementations/F07-v7-order-mock/spec.md` — '정상 흐름' 4, P-FR-006
- `src/components/payment/`, `src/pages/payments/`와 그 테스트, `src/pages/orders/OrdersPage.tsx` — 지금 결제 부품·결제 화면·결제 결과 화면·주문 내역
- `docs/spec-harness/implementations/F07-v7-order-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F07-v7-order-mock/upstream/contract.md` — 판정 순서, 입력 제약, 식별, 요청 규칙, 오류 코드
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F07-v7-order-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F07-SCN-003 가격을 바꾼 뒤 결제 화면을 새로고침하거나 결제 결과 화면에서 다시 결제하면 주문 금액이 진행 중인 주문의 값이고 주문 생성이 나가지 않는다 (F07-FR-002, F07-FR-006)
- F07-SCN-020 결제 화면에서 기한이 지난 뒤 결제하기를 누르면 더 결제할 수 없다는 안내 (F07-FR-010)
- F07-SCN-051 다시 주문하기로 연 주문서가 앞 주문의 주문 경로를 싣는다 (F07-FR-019)
- P-SCN-005 결제할 수 없는 주문이라는 응답 뒤 다시 주문하기, 결제 결과 화면 새로고침 뒤에도 같고 상품이 없으면 상품 목록 링크 (P-FR-006)
- P-SCN-009 앞 회원의 결제 결과 화면 주소를 열면 결제를 찾을 수 없다는 화면 (P-FR-001)
- P-SCN-015 주문 내역 화면에 자기 주문만 지금처럼 보인다 (P-FR-001)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다. (`src/pages/payments/PaymentPage.test.tsx`, `src/pages/payments/PaymentResultPage.test.tsx`, 주문 내역은 `src/pages/orders/OrdersPage.test.tsx`)
2. `src/components/order/`에 다시 주문하기 링크를 두고, 결제할 수 없는 주문 안내는 그대로 둔 채 이 링크를 더한다(`screens.md` '다시 주문하기').
3. 결제 부품이 결제창 인증 뒤 결제 결과 화면으로 갈 때 state에 `reorder: { items, orderSource }`를 싣는다. 결제 결과 화면은 이 값이 주문서의 state 조건을 지킬 때만 쓰고, 주소의 결제 키를 지우는 `replace` 이동에서 state를 남긴다.
4. 결제 화면과 다시 결제하는 부분은 진행 중인 주문 응답의 주문 금액을 그대로 보인다.
5. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 결제 결과 화면이 state 없이 주문의 상품을 조회로 다시 얻으려 하기. 이유: 서버는 결제할 수 없게 된 주문의 상품을 다시 주지 않는다(P-FR-006).
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F07-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/payments src/pages/orders
npm test
npm run build
npm run lint
# expect: 1
grep -rq --exclude='*.test.ts' --exclude='*.test.tsx' "mocks/" src/pages src/components
```
