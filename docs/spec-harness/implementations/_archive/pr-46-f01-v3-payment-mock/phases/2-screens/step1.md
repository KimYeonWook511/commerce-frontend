# Step 1 — payment-page

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

mock 결제창, 결제 부품, 결제 화면을 만들고 주소와 상품 상세의 주문 흐름을 잇는다. 결제창에서 인증을 마치면 결제 결과 화면 주소로 간다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/f01-v3-payment-mock/screens.md` — '화면 흐름', 결제 화면의 상태, '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/f01-v3-payment-mock/spec.md` — '용어', '정상 흐름', P-FR-001~006, P-FR-010의 공통 처리 표, P-FR-021
- `docs/spec-harness/implementations/f01-v3-payment-mock/data-layer.md` — 'hook' 표, '승인 요청 기록'(보낼 차례를 쓰고 지우는 때), '요청 규칙 지키기'의 결제 시작 멱등·결제창 열기, '캐시 · 오프라인', '기기 저장'
- `docs/spec-harness/implementations/f01-v3-payment-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `src/hooks/usePayments.ts`, `src/hooks/useOrders.ts`, `src/store/paymentApprovalStore.ts`, `src/test/` — `1-data`의 결과
- `src/router/index.tsx`, `src/router/guards/PrivateRoute.tsx`, `src/pages/products/ProductDetailPage.tsx`, `src/components/ui/` — 지금의 라우팅·상품 상세·공통 UI
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/f01-v3-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F01-SCN-001 결제하기를 누르면 mock 결제창이 열린다 (F01-FR-001)
- P-SCN-001 결제하기를 연달아 누르거나 결제 시작을 저절로 다시 보내는 동안 눌러도 결제 시작이 더 나가지 않는다 (P-FR-004, P-FR-010)
- P-SCN-005 결제 멱등 키를 유지하거나 새로 만드는 경우 (F01-FR-006)
- P-SCN-006 결제창과 승인 요청의 금액은 결제 시작 응답의 결제 금액이다 (F01-FR-007)
- P-SCN-007 결제 시작 응답이 `READY`가 아니면 결제창을 열지 않고 결제 결과 화면으로 간다 (F01-FR-001, F01-FR-006)
- P-SCN-008 결제 시작을 기다리는 동안 떠나면 늦은 응답으로 결제창이 열리지 않는다 (P-FR-004)
- P-SCN-013 두 주소와 로그인하지 않은 접근 (P-FR-009, P-FR-002)
- P-SCN-014 결제 시작 거부의 안내, `ORDER_ALREADY_PAID`와 `PAYMENT_RESULT_PENDING`의 처리 (F01-FR-005, F01-FR-010, P-FR-009)
- P-SCN-015 결제 시작의 `PAYMENT_IDEMPOTENCY_KEY_CONFLICT`, `PAYMENT_PG_NOT_SUPPORTED`, `INVALID_REQUEST` 처리와 결제 방식 `TOSSPAYMENTS` (F01-FR-006, F01-FR-015)
- P-SCN-016 확인 중인 결제가 있는 주문의 결제 화면은 그 결제 결과 화면을 보이고, 결제 화면에서 뒤로 가기·앞으로 가기·새로고침 뒤 로딩이 끝난다 (P-FR-010)
- P-SCN-017 결제 시작의 `ORDER_NOT_FOUND`와 진행 중인 주문에 그 주문이 없는 결제 화면 (P-FR-010, F01-FR-018)
- P-SCN-018 결제 시작의 `ORDER_NOT_PAYABLE` (P-FR-010, F01-FR-011)
- P-SCN-019 결제 화면의 진행 중인 주문 조회가 끝내 실패한 화면 (P-FR-010)
- P-SCN-020 결제 시작의 결과를 모를 때의 안내와 키 (P-FR-010, F01-FR-006)
- P-SCN-021 결제창을 닫거나 인증에 실패하면 열기 전 화면이 보이고 승인 요청이 나가지 않으며 보낼 차례 기록이 지워진다 (P-FR-010, F01-FR-013)
- P-SCN-023 상품 상세에서 주문하면 알림 없이 결제 화면이 열린다 (P-FR-003, P-FR-006)
- P-SCN-024 mock 결제창에서 P-FR-001의 경우를 모두 고를 수 있다 (P-FR-001, P-FR-002)
- P-SCN-026 결제 화면에서 연 결제창에서 인증을 마치면 그 결제의 결제 결과 화면으로 간다 (P-FR-019, P-FR-009)
- P-SCN-029 mock 결제창이 떠 있을 때 뒤로 가기를 누르면 그 화면을 떠나고 승인 요청이 나가지 않는다 (P-FR-021)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/payments/PaymentPage.test.tsx`로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/`의 도우미로 그린다(`StrictMode`, 앱의 QueryClient, 메모리 라우터). 새로고침과 다른 탭은 같은 `localStorage`와 mock 상태로 새 QueryClient를 만들어 다시 그리고, 같은 탭에서 떠났다 돌아오는 것만 같은 QueryClient로 그린다. 시간은 fake timer로 흘리고 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. `src/components/payment/`에 mock 결제창과 결제 부품을 둔다. 결제 부품은 결제하기 버튼, 결제 멱등 키, 결제 시작 거부 처리, 결제창 열기와 보낼 차례 기록을 맡고, `2-screens`의 `payment-result-page`가 만드는 다시 결제하는 부분도 이것을 쓴다. mock 결제창은 경우 목록과 결제 키를 `useMockCheckout`으로만 받는다.
3. `src/pages/payments/`에 결제 화면을 둔다. 결제 결과 화면은 이 step에서 결제 번호를 보이는 자리만 두고 `payment-result-page`가 채운다.
4. `src/router/index.tsx`에 두 주소를 `PrivateRoute` 안에 더하고, `ProductDetailPage.tsx`는 주문한 뒤 알림 없이 결제 화면으로 간다.
5. 화면 테스트가 통과하면 `npm run dev`로 브라우저 너비 1280px(PC)과 375px(모바일)에서 결제 화면과 mock 결제창의 경우를 보고 결과를 step 요약에 적는다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. 계약과 부딪히거나 '그 밖'이거나 돈·데이터·권한에 피해가 있으면 `blocked`로 멈추고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 토스페이먼츠 SDK를 설치하거나 키를 넣기. 이유: 실제 결제창은 결제 서버 연결 구현 spec이 붙인다.
- 하지 마라: 결제창을 열 때 방문 기록 항목을 만들기. 이유: 뒤로 가기가 그 화면을 떠나야 한다(P-FR-021).
- 하지 마라: "가짜"라는 말을 화면이나 코드에 쓰기. 이유: 이 저장소는 "mock"으로 부른다.
- 하지 마라: 관리자 화면, 로그인, 상품 타입과 mock을 고치기. 이유: 이번 범위 밖이다.
- 하지 마라: 결제 키를 console에 남기거나 승인 요청 기록 밖의 저장소에 두기. 이유: `data-layer.md` '기기 저장'이 금지한다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.

## Acceptance Criteria

```bash
npm test -- src/pages/payments/PaymentPage.test.tsx
npm test
npm run build
npm run lint
# expect: 1
grep -rq --exclude='*.test.ts' --exclude='*.test.tsx' "mocks/" src/pages src/components
```
