# Step 4 — order-hooks

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 생성·기존 주문 포기·진행 중인 주문 조회·여러 상품 조회 hook을 `data-layer.md`의 요청 규칙대로 만든다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-mock/data-layer.md` — 'hook', '요청 규칙 지키기', '캐시 · 오프라인', '## mock'의 '회원'
- `docs/spec-harness/implementations/F07-v7-order-mock/spec.md` — P-FR-003, P-FR-014, 공통 처리 표
- `src/hooks/useOrders.ts`, `src/hooks/useProducts.ts`, `src/hooks/usePayments.ts`(`useStartPayment`의 재시도와 `mountedRef`), `src/hooks/useOrders.test.ts`, `src/test/`
- `docs/spec-harness/implementations/F07-v7-order-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F07-v7-order-mock/upstream/contract.md` — 판정 순서, 입력 제약, 식별, 요청 규칙, 오류 코드
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F07-v7-order-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F07-SCN-032 주문 생성의 응답을 못 받으면 같은 주문 멱등 키로 다시 보낸다 (F07-FR-007, F07-SC-004)
- P-SCN-010 주문 생성·포기를 3초 간격 최대 3번 다시 보내고, 오프라인이어도 바로 보내며, 화면이 사라지면 남은 재시도를 보내지 않는다 (P-FR-011)
- P-SCN-016 진행 중인 주문 조회의 재시도: `none`은 다시 부르지 않고, `requery`는 3초 간격 3번 다시 부르고, 기본은 지금 앱의 기본 재시도다 (P-FR-014)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다. (`src/hooks/useOrders.test.ts`, `src/hooks/useProducts.test.ts`). 시간은 가짜 시계로 흘리고 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. `useCreateOrder`(요청 본문, 주문 멱등 키), `useAbandonOrder`(주문 번호), `useProductsByIds`를 만들고 `useInProgressOrder`에 재시도 선택(`none`·`requery`·기본)을 더한다. 돌려주는 것은 `data-layer.md` 'hook' 표대로다. 모두 로그인한 이메일을 mock에 넘긴다. `useMockOrderOptions`는 이 step에서 만들지 않는다.
3. 주문서가 보내는 주문 생성·포기·진행 중인 주문 조회는 `networkMode: 'always'`로 두고, 화면이 사라지면 남은 재시도를 보내지 않는다.
4. 주문 생성과 포기 뒤 상품과 회원의 주문 query를 새로 부르게 한다.
5. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `useMockOrderOptions`를 이 step에서 만들기. 이유: `code-structure.md` '데모 단계'의 예외를 더하는 `2-screens` step1과 같은 커밋이어야 한다(`plan.md` '복잡도·예외 기록').
- 하지 마라: 주문 생성 재시도에서 키나 본문을 바꾸기. 이유: 계약상 같은 의도는 같은 키·같은 내용이다.
- 하지 마라: `useInProgressOrder`의 재시도 기본값을 바꾸기. 이유: 결제 화면·다시 결제하는 부분은 지금 앱의 기본 재시도를 쓴다(`data-layer.md` '캐시 · 오프라인').
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·브라우저 저장소를 쓰기. 이유: 플랫폼 독립 레이어다(`code-structure.md`).
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F07-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.

## Acceptance Criteria

```bash
npm test -- src/hooks/useOrders.test.ts src/hooks/useProducts.test.ts
npm test
npm run build
npm run lint
```
