# Step 4 — pending-navigation-and-full-check

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

확정되지 않는 확인 중일 때 결제 결과 화면이 1시간 넘게 갇히지 않고, 뒤로 가기·앞으로 가기·새로고침·주문 내역 오가기에서 로딩이 끝나는지 화면 테스트와 브라우저로 확인한다. 빌드·lint·전체 테스트를 통과시킨다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F01-v5-payment-mock/verification.md` — P-SCN-001, P-SCN-003, P-SCN-007 전문
- `docs/spec-harness/implementations/F01-v5-payment-mock/spec.md` — '정상 흐름', P-FR-001, Edge Cases
- `docs/spec-harness/implementations/F01-v5-payment-mock/screens.md` — '화면 흐름', 확인 중 줄
- `src/router/index.test.tsx` — 결제 화면 사이를 오가는 기존 흐름 테스트
- `src/pages/payments/PaymentResultPage.test.tsx`, `src/pages/orders/OrderSheetPage.test.tsx`, `src/pages/orders/OrdersPage.test.tsx`
- 앞 step이 바꾼 `src/mocks/payments.ts`('확정되지 않음')
- `docs/spec-harness/implementations/F01-v5-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 화면은 hook으로만 데이터를 받고, 화면에서 `src/mocks/`를 가져오지 않는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- P-SCN-001 '확인 중'+'확정되지 않음'으로 인증을 마치면 확인 중과 주문 내역 링크가 보이고, 1시간 넘게 흘려도 확인 중이 그대로이며 3초 간격 조회가 이어진다. 주문 내역 링크로 주문 내역에 가고, 그 주문의 주문서는 진행 중인 주문 안내에 결제 결과 보기가 있다. 브라우저로도 본다 (P-FR-001, F01-FR-009, F01-SCN-029)
- P-SCN-003 확인 중인 결제 결과 화면에서 뒤로 가기·앞으로 가기·새로고침, 주문 내역에 갔다 돌아오기 뒤 로딩이 끝나고 승인 요청이 다시 나가지 않으며, 뒤로 가기를 거듭 누르면 결제 화면 밖으로 나간다. 브라우저로 완료·실패·확인 중(확정되지 않음)·결제사 장애마다 오가며 갇히지 않는지 본다 (P-FR-001, F01-FR-009)
- F01-SCN-029 확인 중인 결제 결과 화면이 확정이 오래 걸려도 확인 중을 보인다 (F01-FR-009)
- P-SCN-007 `npm run build`, `npm run lint`, `npm test`가 통과한다

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. P-SCN-001·003을 `src/router/index.test.tsx`(앱의 라우터)와 해당 화면 테스트로 옮긴다. 새로고침은 같은 `localStorage`와 mock 상태로 새 QueryClient를 만들어 다시 그린다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/`의 도우미로 그린다(`StrictMode`, 앱의 QueryClient, 메모리 라우터). 시간은 fake timer로 흘리고, 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. 테스트가 갇힘을 드러내면 `common-handling.md` '코드를 쓰다 만난 예외' 표대로 처리한다. `plan.md` '구조 결정'에 없는 파일을 고쳐야 하면 `blocked`로 멈춘다. 갇힘이 없으면 코드는 바꾸지 않는다.
3. `npm run dev`로 브라우저 너비 1280px과 375px에서 주문서 → mock 결제창 → 결제 결과 화면 → 주문 내역을 완료·실패·확인 중(확정되지 않음)·결제사 장애마다 오가고, 뒤로 가기·앞으로 가기·새로고침 결과를 step 요약에 적는다. 경우마다 새로고침해 mock 상태를 비운다.
4. 마지막에 빌드·lint·전체 테스트를 돌려 통과시킨다.

## 주의사항

- 하지 마라: '확정되지 않음' 동안 새 주문 만들기가 거부되는 것을 갇힘으로 보고 고치기. 이유: 가져온 기능 spec의 규칙에 따른 거부다. 이 경우 '갇히지 않음'은 주문 내역과 진행 중인 주문 안내로 나갈 수 있다는 뜻이다(`verification.md` P-SCN-003).
- 하지 마라: 확인 중 화면에 시간 제한이나 오래 걸린다는 안내를 더하기. 이유: 확정 시간을 약속하지 않는다(P-FR-002).
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 설계에 없는 예외를 임의로 처리하기. 이유: `common-handling.md` '코드를 쓰다 만난 예외' 표가 처리와 멈출 조건을 정한다. 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## Acceptance Criteria

```bash
npm run build
npm run lint
npm test
```
