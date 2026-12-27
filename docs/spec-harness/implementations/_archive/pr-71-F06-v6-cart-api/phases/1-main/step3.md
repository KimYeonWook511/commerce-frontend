# Step 3 — cart-addition-ended-login

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

상품 상세의 담기가 로그인이 끝났을 때 로그인 화면으로 보내고, 더블클릭의 두 번째 클릭으로는 담기를 보내지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F06-v6-cart-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F06-v6-cart-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F06-v6-cart-api/screens.md` — '화면별 상태'의 상품 상세, '담기의 결과를 보이는 조건'
- `docs/spec-harness/implementations/F06-v6-cart-api/spec.md` — P-FR-001, P-FR-005, P-FR-008, '공통 처리로 정한 상황', Edge Cases, Clarifications
- `src/components/cart/useCartAddition.ts`, `src/components/cart/AddToCartButton.tsx`, `src/components/cart/firstClickOnly.ts`
- `src/components/auth/returnTo.ts`, `src/api/client.ts`의 `LoginError`
- `src/pages/products/ProductDetailPage.tsx`, `src/pages/products/ProductDetailPage.test.tsx`, `src/pages/auth/LoginPage.test.tsx`, `src/pages/cart/CartPage.test.tsx`의 더블클릭 테스트

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- P-SCN-003 화면: 상품 상세에서 담기를 눌렀는데 재발급이 거부되면 로그인 화면이 열린다. 같은 회원으로 로그인하면 그 상품 상세로 돌아오고 담기가 저절로 나가지 않는다. 다른 회원으로 로그인하면 돌아오지 않는다. 그사이 다른 회원으로 바뀌었으면 로그인 화면으로 가지 않고 앞 회원의 담기 결과도 보이지 않는다 (P-FR-001, P-FR-008, F06-FR-010)
- P-SCN-012 화면: 담기를 더블클릭하면, 두 번째 클릭이 첫 요청과 이어진 조회가 끝난 뒤에 와도 요청이 나가지 않는다 (P-FR-005, P-FR-008)
- P-SCN-015 화면: 담기를 보낸 뒤 로그아웃하면 담기가 성공·거부·결과를 모름 가운데 무엇으로 끝나도 안내와 화면 이동이 없다. 로그아웃해서 담기가 나가지 못했으면 로그인 화면이 열린다 (P-FR-008)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 화면 테스트로 먼저 옮긴다. 재발급 거부, 회원 변경, 로그아웃 상황은 `src/test/`의 가짜 서버와 `src/test/member.ts`로 만든다. 로그인 화면에 갔다가 돌아오는 흐름은 앱의 실제 경로(`src/test/app.tsx`)로 확인한다.
2. `useCartAddition.ts`가 담기의 결과를 `screens.md`의 '담기의 결과를 보이는 조건' 표대로 가른다. 로그인 화면으로 갈 때는 `authScreenStateFrom`에 담기를 보낸 회원의 번호를 싣는다. 회원이나 상품이 바뀌면 이미 보인 결과를 지우는 것과, 화면을 떠난 담기의 결과를 버리는 것은 지금과 같다.
3. 로그인하지 않고 담기를 눌렀을 때 싣는 state에는 지금처럼 회원 번호를 넣지 않는다.
4. 오류를 던지던 `isUnauthorized` 임시 처리를 지운다.
5. `AddToCartButton.tsx`의 `onClick`을 `firstClickOnly`로 감싼다. 이 버튼이 부모에게 넘기는 인자는 그대로다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 로그인한 뒤 담기를 저절로 다시 보내기. 이유: 구매자가 다시 누를 때만 담기로 했다.
- 하지 마라: 누른 뒤 일정 시간 동안 클릭을 버리는 장치를 더하기. 이유: 아이폰에서 두 번 탭을 막지 못할 수 있는 것은 받아들이기로 했다.
- 하지 마라: `firstClickOnly`를 수량의 늘리기·줄이기 버튼에 쓰기. 이유: 앞 변경이 끝난 뒤 다시 누른 것은 새 변경이다.
- 하지 마라: 화면에 보이는 것이 바뀌지 않는 동작을 확인하는 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드는 바꾸고, 단언은 mock 함수 호출을 확인하던 것만 보낸 요청을 확인하게 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일을 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F06-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F06-v6-cart-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/pages/products src/pages/auth src/pages/cart src/components
grep -n "firstClickOnly" src/components/cart/AddToCartButton.tsx
# expect: 1
grep -rnE "UNAUTHORIZED|isUnauthorized" src/components/cart src/pages/cart src/pages/products --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx'
npm test
npm run build
npm run lint
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
