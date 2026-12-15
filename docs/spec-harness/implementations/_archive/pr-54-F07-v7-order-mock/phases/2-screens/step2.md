# Step 2 — in-progress-notice

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문서의 진행 중인 주문 안내(이어서 하기, 새로 하기, 결제 결과 보기)와 기존 주문 포기를 만든다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-mock/screens.md` — '화면별 상태'의 진행 중인 주문 안내·확인 중인 주문 안내와 그 아래 문단, '계약 오류 → 화면 반응'의 진행 중인 주문 조회·기존 주문 포기
- `docs/spec-harness/implementations/F07-v7-order-mock/spec.md` — '정상 흐름' 2, P-FR-014, 공통 처리 표
- `src/pages/orders/OrderSheetPage.tsx`와 그 테스트 — 앞 step의 주문서
- `src/hooks/useOrders.ts` — `useAbandonOrder`, `useInProgressOrder`
- `docs/spec-harness/implementations/F07-v7-order-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F07-v7-order-mock/upstream/contract.md` — 판정 순서, 입력 제약, 식별, 요청 규칙, 오류 코드
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F07-v7-order-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F07-SCN-028 `ORDER_IN_PROGRESS`를 받으면 진행 중인 주문 안내가 보인다 (F07-FR-013, F07-FR-017)
- F07-SCN-033 진행 중인 주문이 있으면 주문서를 열 때와 결제하기를 눌렀을 때 그 주문과 이어서 하기·새로 하기가 보인다 (F07-FR-017, F07-SC-008)
- F07-SCN-039 이어서 하기로 간 결제 화면에 그 주문의 품목과 처음 주문 금액이 보이고 결제된다 (F07-FR-017)
- F07-SCN-040 새로 하기로 앞 주문이 취소되고 재고가 돌아오며 그 뒤 결제하기로 새 주문 (F07-FR-018, F07-SC-009)
- F07-SCN-044 확인 중인 주문은 새로 하기 없이 결제 결과 보기 (F07-FR-017, F07-SC-010)
- F07-SCN-053 기존 주문 포기의 `INVALID_REQUEST` 안내 (F07-FR-008)
- F07-SCN-056 포기의 `ORDER_NOT_FOUND` 안내 (F07-FR-015)
- F07-SCN-057 다시 조회해 진행 중인 주문이 없으면 결제하기 (F07-FR-013, F07-FR-018)
- F07-SCN-058 포기의 `ORDER_ALREADY_PAID` 뒤 주문서 (F07-FR-018)
- F07-SCN-061 열 때 조회가 실패해도 주문서가 열리고 결제하기에서 안내가 보인다 (F07-FR-013, F07-FR-017)
- P-SCN-008 진행 중인 주문 조회·포기의 계약에 없는 값이면 오류 화면 (P-FR-008)
- P-SCN-009 회원이 바뀌면 앞 회원의 진행 중인 주문 안내가 보이지 않는다 (P-FR-001)
- P-SCN-010 포기 결과를 끝내 모르면 안내와 다시 조회한 결과. 주문 생성 결과를 끝내 모른 뒤 다시 불린 진행 중인 주문 조회가 방금 보낸 주문을 돌려줘도 진행 중인 주문 안내가 열리지 않는다(`screens.md` '보이는 때') (P-FR-011)
- P-SCN-014 결제창을 닫은 뒤 주문 생성 뒤 다시 불린 진행 중인 주문 조회가 방금 만든 주문을 돌려줘도 진행 중인 주문 안내 없이 주문서가 보인다(`screens.md` '보이는 때') (P-FR-011)
- P-SCN-013 이어서 하기·새로 하기를 연달아 눌러도 한 번만 나간다 (P-FR-011)
- P-SCN-016 다시 조회가 실패하면 3번 다시 부르는 동안 확인 중이고 결제하기가 없으며, 그 뒤 주문서와 주문 상태를 불러오지 못했다는 안내 (P-FR-014)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다. (`src/pages/orders/OrderSheetPage.test.tsx`)
2. `src/components/order/`에 진행 중인 주문 안내를 두고 주문서가 `screens.md`대로 보인다. 안내는 `screens.md` '보이는 때'의 세 조회(열 때, `ORDER_IN_PROGRESS` 뒤, 포기 뒤) 결과로만 열고, 주문 생성 뒤 새로 부르게 한 조회처럼 그 밖의 이유로 다시 불린 결과로는 주문서 상태를 바꾸지 않는다. 세 조회 가운데 하나가 재시도까지 끝나지 않은 동안은 확인 중으로 두고 결제하기를 보이지 않는다. 이 화면을 연 뒤 받은 진행 중인 주문만 쓰고, 포기가 받아들여진 주문 번호는 기억해 늦게 온 조회가 안내를 다시 열지 않게 한다.
3. 이어서 하기는 그 주문의 결제 화면으로, 결제 결과 보기는 그 결제의 결제 결과 화면으로 가는 링크다.
4. 새로 하기는 `useAbandonOrder`로 보내고 응답별 반응은 `screens.md` '계약 오류 → 화면 반응'의 기존 주문 포기를 따른다. 받아들여지면 다음 결제하기는 새 주문 멱등 키를 쓴다.
5. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: cache에 남은 앞 진행 중인 주문 결과로 안내를 정하기. 이유: 회원이 바뀌거나 포기한 뒤 틀린 안내가 보인다(`data-layer.md` '캐시 · 오프라인').
- 하지 마라: 확인 중인 결제가 있는 주문에 새로 하기를 보이기. 이유: 계약상 포기할 수 없다(F07-FR-018).
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F07-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/orders/OrderSheetPage.test.tsx src/pages/payments/PaymentPage.test.tsx
npm test
npm run build
npm run lint
# expect: 1
grep -rq --exclude='*.test.ts' --exclude='*.test.tsx' "mocks/" src/pages src/components
```
