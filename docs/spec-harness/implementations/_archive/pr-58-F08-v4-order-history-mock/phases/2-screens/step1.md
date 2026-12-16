# Step 1 — order-history-list

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 내역 목록 화면을 F08 구분·환불 요약·안내·더 보기로 다시 만들고, 목록 카드에서 주문 상세로 가는 링크를 둔다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v4-order-history-mock/screens.md` — '화면 흐름'·'보이는 값'·'화면별 상태'의 목록 줄·'계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/spec.md` — '정상 흐름', P-FR-004, P-FR-006
- `src/pages/orders/OrdersPage.tsx`, `src/pages/orders/OrdersPage.test.tsx` — 지금 목록 화면
- `src/pages/orders/OrderSheetPage.tsx` — 그 밖을 오류 화면으로 넘기는 방식(`if (x.isOther) throw x.error`)
- `src/components/ui/Badge.tsx` — 배지 색
- `docs/spec-harness/implementations/F08-v4-order-history-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/contract.md` — 상태값, 금액, 입력 제약, 나눠 조회하기, 오류
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F08-v4-order-history-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F08-SCN-001 목록에 결제 완료, 주문한 때, 상품 이름과 나머지 품목 수, 주문 금액이 보인다 (F08-FR-001, F08-FR-002, F08-SC-001)
- F08-SCN-012 전부 취소인 주문은 취소 환불이, 불성립 환불이 있는 주문은 그 금액과 상태가 보인다 (F08-FR-004, F08-SC-002)
- F08-SCN-015 확인 중·전부 취소·결제 불성립 주문의 목록에 주문 취소가 없고, 어느 구분에도 결제·다시 주문·결제 결과로 가는 링크가 없다 (F08-FR-005, F08-SC-003)
- F08-SCN-016 목록에서 확인 중·결제 불성립 주문에 그 안내가 보인다 (F08-FR-005)
- F08-SCN-023 보이는 주문이 없으면 주문 내역이 없다는 안내와 상품 목록 링크가 보인다 (F08-FR-009, F08-SC-005)
- F08-SCN-025 화면은 응답 타입에 결제 번호·시도별 결과가 없어 보일 수 없다(빌드의 타입 검사) (F08-FR-010)
- P-SCN-002 목록을 불러오지 못하면 안내와 다시 불러오기가 보이고 주문 취소가 없으며, 더 보기만 실패하면 보이던 주문이 남는다 (P-FR-006)
- P-SCN-006 목록이 계약에 없는 응답을 받으면 오류 화면과 돌아갈 링크가 보인다 (P-FR-003)
- P-SCN-012 같은 탭에서 회원이 바뀌면 앞 회원의 주문이 목록에 보이지 않는다 (P-FR-001)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. (`src/pages/orders/OrdersPage.test.tsx`, 새 component는 그 옆 `*.test.tsx`)
2. `src/components/order/`에 구분 배지와 안내, 환불 한 줄 component를 `screens.md` '보이는 값'대로 만든다. 주문 상세(step2)도 쓴다.
3. `OrdersPage`를 `screens.md` '화면별 상태'의 목록 줄대로 다시 만든다. 카드의 주문 정보 부분이 `/orders/<주문 번호>` 링크이고, 주문 취소 자리는 링크 밖에 둔다. 취소 동작은 step3가 붙인다.
4. 그 밖은 오류 화면으로 넘긴다.
5. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면에서 `src/mocks/`를 가져오기. 이유: 화면은 hook으로만 데이터를 받는다(`docs/conventions/code-structure.md`).
- 하지 마라: 결제 화면·결제 결과 화면·주문서로 가는 링크를 두기. 이유: 주문 내역에는 결제하는 수단을 두지 않는다(F08-FR-005).
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F08-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F08-v4-order-history-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: 계약에 없는 값을 가까운 값으로 짐작해 바꾸기. 이유: 서버가 계약에 있는 값만 보내리라 믿지 않는다(P-FR-003).

## Acceptance Criteria

```bash
npm test -- src/pages/orders/OrdersPage.test.tsx
npm test
npm run build
npm run lint
```
