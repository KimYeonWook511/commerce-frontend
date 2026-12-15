# Step 4 — navigation-check

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

상품 상세 → 주문서 → 결제창 → 결제 결과 화면 사이의 뒤로 가기·앞으로 가기·새로고침이 무한 로딩에 갇히지 않는지 화면 테스트와 브라우저로 확인한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F07-v7-order-mock/screens.md` — 전체
- `docs/spec-harness/implementations/F07-v7-order-mock/data-layer.md` — '## mock'의 'mock 설정 저장'(새로고침하면 mock이 처음 상태가 된다)
- `src/test/`, `src/pages/orders/`, `src/pages/payments/` — 앞 step의 화면과 테스트
- `docs/spec-harness/implementations/F07-v7-order-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문. P-SCN-001, P-SCN-006을 먼저 본다
- `docs/spec-harness/implementations/F07-v7-order-mock/upstream/contract.md` — 판정 순서, 입력 제약, 식별, 요청 규칙, 오류 코드
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/F07-v7-order-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- P-SCN-001 뒤로 가기·앞으로 가기·새로고침 뒤 로딩이 끝나고 할 수 있는 것이 보인다. 결제창을 띄운 때, 승인 요청 중, 결과를 받은 뒤, 결제창을 닫은 뒤, 기한이 지난 뒤 (P-FR-009, P-FR-011)
- P-SCN-006 브라우저에서 mock 결제 기한 1분을 고르면 1분 뒤 결제할 수 없다는 안내가 보이고 60분은 결제된다 (P-FR-010)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상의 화면 테스트를 `src/router/index.test.tsx`나 흐름을 그리는 테스트 파일로 먼저 옮긴다. 앱 라우터로 그리고 방문 기록을 앞뒤로 옮겨 각 상태에서 진행 표시가 사라지고 할 수 있는 것이 보이는지 확인한다.
2. 막히는 곳이 나오면 그 화면을 고친다.
3. 화면 테스트가 통과하면 `npm run dev`로 브라우저 너비 1280px(PC)과 375px(모바일)에서 상품 상세 → 주문서 → 결제창 → 결제 결과 화면을 지나며 각 상태에서 뒤로 가기·앞으로 가기·새로고침을 해 보고, mock 결제 기한 1분과 60분을 확인한다. mock은 새로고침하면 처음 상태가 되므로, 브라우저의 새로고침은 로딩이 끝나고 그 상태에서 할 수 있는 것이 보이는지만 본다(`data-layer.md` 'mock 설정 저장'). 1분 기한은 새로고침 없이 기다려 확인한다. 각 확인의 결과를 step 요약에 적는다. 이 확인은 AC가 검사하지 못하므로 요약에 없으면 step을 끝내지 않는다.
4. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 새로고침 뒤에도 mock이 남게 하려고 `src/mocks/`에 브라우저 저장소를 쓰기. 이유: 플랫폼 독립 레이어다(`code-structure.md`).
- 하지 마라: 갇히는 곳을 시간 제한으로 덮기(일정 시간 뒤 무조건 화면을 바꾸기). 이유: 로딩이 끝나지 않는 원인을 고쳐야 한다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F07-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F07-v7-order-mock/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.

## Acceptance Criteria

```bash
npm test -- src/router/index.test.tsx
npm test
npm run build
npm run lint
# expect: 1
grep -rq --exclude='*.test.ts' --exclude='*.test.tsx' "mocks/" src/pages src/components
```
