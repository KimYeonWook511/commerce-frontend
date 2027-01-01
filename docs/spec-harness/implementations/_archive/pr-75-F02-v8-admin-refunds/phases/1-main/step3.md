# Step 3 — admin-refund-list-page

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

운영자가 헤더의 "환불 관리"로 들어가 운영자 환불 대상을 보고 페이지를 넘긴다. "운영자 환불" 버튼은 다음 step에서 더한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F02-v8-admin-refunds`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — '정상 흐름' 1·2, P-FR-006, P-FR-012 ~ P-FR-014, 'Edge Cases'
- `<S>/plan.md` — '구조 결정'
- `<S>/screens.md` — '헤더', '환불 목록', '계약 오류 → 화면 반응'
- `src/api/admin/refunds.ts`, `src/hooks/admin/useAdminRefunds.ts` — 앞 step의 결과
- `src/pages/admin/AdminProductsPage.tsx`와 그 테스트, `src/components/product/ProductListView.tsx`, `src/components/product/Pagination.tsx`, `src/components/product/productList.ts` — 목록 화면의 상태, 안내, 페이지 이동
- `src/components/admin/StockHistoryList.tsx`, `src/components/order/orderHistoryFormat.ts` — 여러 줄 행, 시각과 금액의 모양
- `src/components/layout/Header.tsx`와 그 테스트, `src/router/index.tsx`, `src/router/AdminLoading.test.tsx`, `src/pages/admin/index.ts`
- `src/test/adminProducts.ts`, `src/test/app.tsx`, `src/test/member.ts` — 가짜 서버와 화면 테스트 도구

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F02-SCN-018 `NOT_COMPLETED`인 환불에 "결제사의 거절 없이 완료되지 않음"이 보인다. 목록을 여는 것만으로 운영자 환불이 나가지 않는다 (F02-FR-008, F02-FR-015, F02-SC-005)
- F02-SCN-019 `PG_REJECTED`인 환불에 "결제사가 거절함"과 환불 거절 사유가 받은 문장 그대로 보이고, 사유가 없으면 이유만 보인다 (F02-FR-008, F02-FR-015, F02-SC-005)
- F02-SCN-043 받은 순서대로 보이고 환불마다 주문 번호, 결제 번호, 환불 금액, 열린 때, 이유가 보인다. 제목 옆에 전체 수가 보이고, 45건이면 세 페이지로 넘겨 본다. 잘못된 페이지 번호를 그대로 보내고 거부되면 주소가 잘못됐다고 보인다 (F02-FR-015, F02-SC-005)
- F02-SCN-044 로그인하지 않았으면 로그인 화면이, 운영자가 아니면 권한이 없다는 화면이 보이고 목록 요청이 나가지 않는다. "환불 관리"는 운영자에게만 보인다. 목록 조회가 `FORBIDDEN`을 받으면 권한이 없다는 화면이 보인다 (F02-FR-017, F02-SC-009)
- P-SCN-006 목록 조회가 로그인 필요 응답을 받으면 로그인을 이어 간 뒤 한 번만 다시 보낸다. 로그인이 끝났으면 로그인 화면이 보이고, 로그인하면 보던 페이지로 돌아온다 (P-FR-008, P-FR-014)
- P-SCN-009 목록 조회가 계약 밖의 응답을 받으면 다시 부르지 않고 오류 화면을 보인다. 결제사의 거절이 아닌데 실려 온 환불 거절 사유는 보이지 않는다 (P-FR-011, P-FR-014)
- P-SCN-010 페이지를 넘기면 주소의 `page`가 바뀌고, 새로고침, 뒤로 가기, 앞으로 가기, 탭으로 돌아올 때 그 페이지를 새로 조회한다 (P-FR-012, P-FR-014)
- P-SCN-011 조회가 끝내 실패하면 안내와 "다시 불러오기"만 보이고, 앞서 받은 환불은 보이지 않는다. "다시 불러오기"를 누르면 새로 조회한다 (P-FR-014)
- P-SCN-012 대상이 없거나 지금 페이지가 비었을 때의 안내와 첫 페이지 링크가 보인다 (F02-FR-015)
- P-SCN-013 "환불 관리"가 두 메뉴에서 "상품 관리" 바로 뒤에 있고 누르면 목록이 열린다 (정상 흐름 1)
- P-SCN-014 구매자의 브라우저가 내려받는 파일에 환불 화면의 코드가 들지 않는다 (P-FR-013)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/admin/AdminRefundsPage.test.tsx`와 `src/components/layout/Header.test.tsx`에 테스트로 먼저 옮긴다. 가짜 환불 서버 `src/test/adminRefunds.ts`를 만들어 열린 순서로 20건씩 답하게 한다.
2. `src/components/product/ProductListView.tsx`의 `Notice`를 `src/components/ui/Notice.tsx`로 옮겨 두 화면이 함께 쓴다. 상품 목록의 모양과 동작은 그대로 둔다.
3. `src/pages/admin/AdminRefundsPage.tsx`, `src/components/admin/RefundList.tsx`, `src/components/admin/refundText.ts`를 `screens.md`의 '환불 목록'대로 만든다. 페이지 이동은 `Pagination`을 쓴다.
4. `src/pages/admin/index.ts`와 `src/router/index.tsx`에 `/admin/refunds`를 더한다. 다른 관리자 화면과 같은 가드와 내려받기를 거친다.
5. `Header.tsx`의 두 메뉴에 "환불 관리"를 더하고, `Header.test.tsx`에서 운영자 메뉴의 순서를 보는 기대값을 고친다. `src/router/AdminLoading.test.tsx`의 관리자 주소 목록에 `/admin/refunds`를 더한다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-015).

## 주의사항

- 하지 마라: 실패한 뒤에도 앞서 받은 환불을 보이기. 이유: 공통 처리가 조회에 실패하면 받은 데이터가 있어야 할 수 있는 동작은 보이지 않는다고 정했다.
- 하지 마라: 주소의 페이지 번호를 고쳐 보내기. 이유: 잘못된 주소인데 첫 페이지가 보인다.
- 하지 마라: 주문 번호를 링크로 만들기. 이유: 운영자가 남의 주문을 보는 화면이 없다.
- 하지 마라: 환불 거절 사유를 고치거나 줄여 보이기. 이유: 운영자가 결제사의 말을 그대로 보고 판단한다.
- 하지 마라: `Header.tsx`에서 `src/components/admin/`을 import하기. 이유: 구매자가 내려받는 파일에 관리자 코드가 든다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품과 재고 화면, 구매자의 취소 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 실제 결제사에 취소가 나갈 수 있다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin src/components src/router
test -f src/pages/admin/AdminRefundsPage.test.tsx
grep -q '환불 관리' src/components/layout/Header.test.tsx
grep -q "'/admin/refunds'" src/router/AdminLoading.test.tsx
npm test
npm run lint
npm run build
git diff --quiet "$(git merge-base develop HEAD)" -- docs/architecture.md docs/conventions docs/adr
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F02-|P-FR-|P-SCN-' src
# expect: 1
grep -rnE "(from |import\()'[^']*/admin(/|')" src --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude-dir=admin --exclude-dir=test | grep -v '^src/router/index.tsx:'
```
