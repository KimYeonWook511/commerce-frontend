# Step 1 — test-tooling

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

테스트 도구와 테스트 도우미를 들이고 CI가 테스트를 돌리게 한다. 앱의 QueryClient를 만드는 함수를 옮겨 테스트가 같은 설정으로 돌게 한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/f01-v3-payment-mock/plan.md` — '기술 맥락'의 새 의존성, '구조 결정'
- `docs/spec-harness/implementations/f01-v3-payment-mock/adr.md` — ADR-L3
- `docs/spec-harness/implementations/f01-v3-payment-mock/verification.md` — 위쪽 확인 방법
- `src/App.tsx`, `.github/workflows/ci.yml`
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/f01-v3-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- P-SCN-025 CI가 `npm test`를 돌려 통과한다 (P-FR-018)
- 앱의 QueryClient 기본값이 옮기기 전과 같다 (기존 동작 유지)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. `plan.md` '기술 맥락'의 개발용 의존성을 이 worktree에 설치한다.
2. `vite.config.ts`에 jsdom 테스트 설정을 두고, `package.json`의 `test` 스크립트를 `vitest run`으로 둔다.
3. `.github/workflows/ci.yml`의 `build` 작업에 `run: npm test` 단계를 더한다.
4. `src/queryClient.ts`에 앱의 QueryClient를 만드는 함수를 두고 `src/App.tsx`가 그것을 쓴다. 기본값은 지금 `App.tsx`의 값을 그대로 옮기고, 같은지 `src/queryClient.test.ts`로 확인한다.
5. `src/test/`에 화면과 hook을 `StrictMode`, `src/queryClient.ts`가 만든 QueryClient, 메모리 라우터로 그리는 도우미를 둔다. 새로고침과 다른 탭을 흉내 낼 때는 QueryClient를 새로 만들 수 있게 한다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. 계약과 부딪히거나 '그 밖'이거나 돈·데이터·권한에 피해가 있으면 `blocked`로 멈추고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `vitest` 5나 `jsdom` 31을 설치하기. 이유: CI의 Node 20에서 돌지 않는다(ADR-L3).
- 하지 마라: 결제 기능 코드를 이 step에 넣기. 이유: 테스트 도구를 별도 커밋으로 남긴다(P-FR-018).
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.

## Acceptance Criteria

```bash
npm test -- src/queryClient.test.ts
npm run build
npm run lint
grep -q "run: npm test" .github/workflows/ci.yml
```
