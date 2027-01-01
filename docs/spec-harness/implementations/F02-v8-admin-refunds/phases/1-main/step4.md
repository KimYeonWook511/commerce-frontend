# Step 4 — admin-refund-request

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

운영자가 환불 하나를 골라 확인 창에서 확인하면 운영자 환불을 보내고, 완료인지 아닌지와 그 이유를 알림으로 본다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F02-v8-admin-refunds`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — '정상 흐름' 3~5, P-FR-001 ~ P-FR-006, P-FR-008 ~ P-FR-011, '공통 처리로 정한 상황'
- `<S>/plan.md` — '구조 결정', '복잡도·예외 기록'
- `<S>/screens.md` — '환불 하나', '확인 창', '결과 알림', '계약 오류 → 화면 반응'
- `<S>/data-layer.md` — 'hook'
- `src/pages/admin/AdminRefundsPage.tsx`와 그 테스트, `src/components/admin/RefundList.tsx`, `src/components/admin/refundText.ts`, `src/test/adminRefunds.ts` — 앞 step의 결과
- `src/components/ui/ConfirmDialog.tsx`, `src/components/ui/Button.tsx`
- `src/components/admin/useStockSection.ts`, `src/pages/admin/AdminProductStock.test.tsx` — 화면을 떠난 뒤의 알림과 그 테스트

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F02-SCN-038 완료를 받으면 완료했다고 알리고 그 환불이 목록에서 사라진다 (F02-FR-016, F02-SC-008)
- F02-SCN-039, F02-SCN-047 진행 중을 받았거나 응답 없음으로 끝난 환불이 목록에 남고, 다시 운영자 환불해 완료를 받으면 사라진다 (F02-FR-016, F02-SC-008)
- F02-SCN-040, F02-SCN-045 완료, 결제사의 거절 없이 진행 중, 결제사가 거절해 진행 중의 세 결과마다 정한 알림이 보이고, 성공이 아닌 알림은 10초 동안 보인다. 진행 중은 완료라고 보이지 않고, 이번에 정해진 이유가 새로 조회한 목록에도 보인다 (F02-FR-016, F02-SC-008, P-FR-005)
- F02-SCN-041 답을 기다리는 동안 같은 환불을 다시 눌러도 요청이 하나다. 서버에서 이미 완료가 된 환불을 눌러 완료를 받으면 완료했다고 보인다 (F02-FR-011, F02-FR-016, F02-SC-008)
- F02-SCN-044 로그인하지 않았거나 운영자가 아니면 운영자 환불 요청이 나가지 않는다. 운영자 환불이 `FORBIDDEN`을 받으면 권한이 없다는 화면이 보인다 (F02-FR-017, F02-SC-009)
- F02-SCN-046 세 거부마다 운영자 환불할 수 없는 환불이라고 알리고 목록을 새로 조회한다 (F02-FR-016)
- P-SCN-001 확인 창이 주문 번호, 환불 금액, 결제 번호, 열린 때, 이유를 보이고, 확인해야 그 환불로 한 번 보낸다. 취소하면 보내지 않는다 (P-FR-001)
- P-SCN-002 답을 기다리는 환불의 버튼만 막히고, 다른 화면에 다녀와도 막혀 있다. 답을 기다리는 환불이라 보내지 않은 호출은 알리지 않는다 (P-FR-002)
- P-SCN-003 응답 없음, `INTERNAL_ERROR`, 계약 밖의 응답이면 완료됐는지 확인하지 못했다고 알리고 목록을 새로 조회하며 버튼을 다시 누를 수 있다. 1분이 지나도 저절로 다시 나가지 않는다 (P-FR-003, P-FR-014)
- P-SCN-006 운영자 환불이 로그인 필요 응답을 받으면 로그인을 이어 간 뒤 한 번만 다시 보낸다. 로그인이 끝났으면 다시 보내지 않고, 로그인해 돌아와도 저절로 보내지 않는다 (P-FR-008, P-FR-014)
- P-SCN-008 다른 화면으로 옮겨도 결과를 주문 번호와 함께 알리고, 결과를 모르면 환불 목록을 여는 "환불 관리" 버튼이 있다. 떠난 뒤 `FORBIDDEN`을 받으면 권한이 없어 요청하지 못했다고 알린다. 떠나도 보내기를 그만두지 않는다. 로그아웃했거나 다른 회원이 로그인했으면 알리지 않는다 (P-FR-010)
- P-SCN-009 다른 환불의 응답이거나, 환불 상태를 읽을 수 없거나, 진행 중인데 이유가 없으면 완료라고 보이지 않고 결과를 모른다고 알린다. 결제사의 거절이 아닌데 실려 온 환불 거절 사유는 알림에 보이지 않는다 (P-FR-011)
- P-SCN-011 한 번 받은 뒤의 조회가 실패하면 "운영자 환불" 버튼이 보이지 않는다 (P-FR-014)
- P-SCN-012 마지막 환불이 완료돼 지금 페이지가 비면 안내와 첫 페이지 링크가 보인다 (F02-FR-015)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/admin/AdminRefundsPage.test.tsx`에 테스트로 먼저 더한다. 가짜 환불 서버가 환불마다 완료와 진행 중(이유와 환불 거절 사유)을 정한 대로 답하고 목록에 반영하게 한다.
2. `RefundList.tsx`의 환불마다 "운영자 환불" 버튼을 더한다. 이름은 "주문 123 운영자 환불"로 읽히고, 답을 기다리는 환불만 막는다.
3. 확인 창은 `ConfirmDialog`로 만든다. 창을 연 때의 환불을 보이고 그 환불로 보낸다.
4. `src/components/admin/useRefundRequest.ts`가 운영자 환불을 보내고 결과를 `screens.md`의 '결과 알림'대로 toast로 알린다. 문구는 `refundText.ts`에 둔다.
5. 화면에 있을 때 받은 `forbidden`은 toast 대신 `ForbiddenPage`를 보인다. 탭으로 돌아와 다시 조회해도 그 화면을 둔다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-015).

## 주의사항

- 하지 마라: 완료가 아닌 결과를 완료나 실패로 알리기. 이유: 완료라고 보이면 구매자의 돈이 돌아가지 않은 채 잊히고, 실패라고 보이면 이미 환불된 것을 되풀이한다.
- 하지 마라: 완료를 받았다고 웹이 목록에서 환불을 빼기. 이유: 목록은 서버가 정한다. 새로 조회한 것만 보인다.
- 하지 마라: 결과를 모르는 운영자 환불을 저절로 다시 보내기. 이유: 사용자가 정했다.
- 하지 마라: 답을 기다리는 동안 다른 환불의 버튼까지 막기. 이유: 느린 환불 하나가 나머지를 막는다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품과 재고 화면, 구매자의 취소 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 실제 결제사에 취소가 나갈 수 있다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/admin
grep -q '완료됐는지 확인하지 못했습니다' src/pages/admin/AdminRefundsPage.test.tsx
test -f src/components/admin/useRefundRequest.ts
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
