# Step 5 — payment-query-hooks

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

진행 중인 주문 조회, 결제 시작, 결제 상태 조회, mock 결제창 hook을 만들고 조회 key에 회원을 넣는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/f01-v3-payment-mock/data-layer.md` — 'hook' 표(인자와 돌려주는 것의 정본), '요청 규칙 지키기'의 결제 시작 멱등·결제 시작 재시도·조회와 승인 요청이 겹칠 때·반영 지연, '캐시 · 오프라인'
- `docs/spec-harness/implementations/f01-v3-payment-mock/spec.md` — P-FR-007, P-FR-008, P-FR-016
- `docs/spec-harness/implementations/f01-v3-payment-mock/verification.md` — 위쪽 확인 방법
- `docs/conventions/code-structure.md` — 상태 관리·API 호출·플랫폼 독립 레이어
- `src/api/payments.ts`, `src/mocks/payments.ts`, `src/mocks/orders.ts`, `src/queryClient.ts`, `src/test/` — `1-data`의 앞 step 결과
- `src/hooks/useOrders.ts`, `src/store/authStore.ts` — 지금의 주문 hook과 회원 이메일
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/f01-v3-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- P-SCN-011 확인 중이면 앞 조회가 끝나고 3초 뒤 다시 조회하고, 실패해도 이어 가며, `PENDING`이 아닌 값을 받거나 화면을 떠나면 멈춘다 (P-FR-008)
- P-SCN-010 `READY`를 다시 조회하는 간격과 30초 경계, 다시 조회할 회차가 바뀌면 새로 세는 것, 30초 직전 조회의 답을 쓰는 것, 실패 재조회가 30초 안에서 끝나는 것, 탭이 가려져도 이어 가는 것 (P-FR-007)
- P-SCN-019 조회가 응답을 못 받거나 서버 오류나 계약에 없는 응답이면 3초 간격으로 최대 3번 다시 부른다 (P-FR-010)
- P-SCN-020 결제 시작이 응답을 못 받거나 `INTERNAL_ERROR`면 3초 간격으로 최대 3번 다시 보내고 응답을 받으면 멈춘다 (P-FR-010, F01-FR-006)
- P-SCN-008 결제 시작을 기다리는 동안 그 hook을 쓰는 화면이 사라지면 남은 재시도가 나가지 않는다 (P-FR-004)
- P-SCN-022 회원이 바뀌면 앞 회원 key의 cache를 읽지 않고 새 회원 key로 다시 조회한다 (P-FR-016)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/hooks/useOrders.test.ts`와 `src/hooks/usePayments.test.ts`로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/`의 도우미로 그린다(`StrictMode`, 앱의 QueryClient). 시간은 fake timer로 흘리고 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. `src/hooks/useOrders.ts`에 `useInProgressOrder`를 더하고, 주문 내역을 포함한 주문 조회 key 앞부분에 회원 이메일을 넣는다.
3. `src/hooks/usePayments.ts`에 `useStartPayment`, `usePayment`, `useMockCheckout`을 둔다. 인자와 돌려주는 것은 `data-layer.md` 'hook' 표대로다. 승인 요청 hook은 `1-data`의 `payment-approval-hook`이 만든다.
4. `usePayment`의 다시 조회는 `refetchInterval`을 쓰지 않고 앞 조회가 끝난 때부터 센다. 조회할지가 거짓이 되면 예약한 다음 조회도 지운다.
5. 결제 시작과 조회의 재시도 조건과 간격은 '요청 규칙 지키기'와 '캐시 · 오프라인'을 따르고, 결제 시작은 `networkMode: 'always'`로 둔다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. 계약과 부딪히거나 '그 밖'이거나 돈·데이터·권한에 피해가 있으면 `blocked`로 멈추고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면 component가 `src/mocks/`를 직접 가져오게 만들기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: hook·mock 코드(테스트 파일 제외)에서 `window`·`document`를 쓰기. 이유: 플랫폼 독립 레이어 제약이다(`code-structure.md`).
- 하지 마라: `src/hooks/useAuth.ts`, `src/store/authStore.ts`를 고치기. 이유: 로그인은 이번 범위 밖이다. 이메일은 읽기만 한다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.

## Acceptance Criteria

```bash
npm test -- src/hooks/useOrders.test.ts
npm test -- src/hooks/usePayments.test.ts
npm test
npm run build
npm run lint
```
