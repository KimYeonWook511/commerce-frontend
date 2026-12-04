# Step 6 — payment-approval-hook

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

`usePaymentApproval`을 만든다. 승인 요청 기록에 따라 저절로 한 번만 보내고, 결과를 모르면 결제 상태를 조회하며, 다시 보내기를 건넨다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/f01-v3-payment-mock/data-layer.md` — 'hook' 표, '승인 요청 기록', '요청 규칙 지키기'의 승인 요청부터 결과 확정까지, '캐시 · 오프라인', '기기 저장'
- `docs/spec-harness/implementations/f01-v3-payment-mock/screens.md` — '결과를 모르는 결제' 정의, 다시 보내기 문단, `READY` 순서
- `docs/spec-harness/implementations/f01-v3-payment-mock/spec.md` — P-FR-004, P-FR-007, P-FR-020
- `docs/spec-harness/implementations/f01-v3-payment-mock/plan.md` — '복잡도·예외 기록'
- `docs/spec-harness/implementations/f01-v3-payment-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `src/store/paymentApprovalStore.ts`, `src/hooks/usePayments.ts`, `src/api/payments.ts`, `src/test/` — `1-data`의 앞 step 결과
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/f01-v3-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- P-SCN-002 개발 모드에서 두 번 그려져도 한 번만 보내고, 떠났다 돌아온 화면이 그 답을 이어 받으며, 결제 번호가 바뀌면 다시 판단한다 (P-FR-004, F01-FR-004)
- P-SCN-003 `READY`가 아닌 상태를 받으면 기록이 지워지고 다시 그려도 보내지 않는다 (P-FR-004)
- P-SCN-004 보낼 차례일 때만 저절로 한 번 보내고, 기록이 없거나 쓰기·지우기에 실패한 경우의 처리와 다시 보내기의 결제 키 찾기 (P-FR-004, P-FR-020, F01-FR-022, F01-SCN-073)
- P-SCN-010 결과를 모르면 다시 보내지 않고 조회하며, 결과를 모르게 된 승인 요청마다 30초를 새로 세고, 다른 요청에만 있는 `code`는 기록을 지우지 않으며, 앱의 QueryClient로 응답을 못 받은 승인 요청이 한 번만 나간다 (P-FR-007, F01-FR-022)
- P-SCN-017 승인 요청이 `PAYMENT_NOT_FOUND`를 받아도 기록은 그대로다 (P-FR-010, F01-FR-018)
- P-SCN-022 승인 요청의 응답은 보낸 때의 회원 key에만 들어가고, 응답 전에 회원이 바뀐 뒤 다시 그리면 새 회원 key로 조회하며 앞 회원의 응답을 쓰지 않는다 (P-FR-016)
- P-SCN-027 결제사 장애를 받으면 다시 보내지 않고, 직전 기록에 따라 결제사 장애나 결과를 모름으로 둔다 (P-FR-020, P-FR-007, F01-FR-022)
- P-SCN-028 승인 요청을 보내면 진행 중인 조회의 응답을 쓰지 않고 응답 전에는 3초가 지나도 조회가 나가지 않으며, 진행 중이면 다시 보내기를 막고, 앞서 보낸 요청의 늦은 응답이 기록을 바꾸지 않는다 (P-FR-004, P-FR-020, F01-FR-022)
- P-SCN-030 버튼을 누를 때와 탭이 다시 보일 때 기록을 다시 읽어 판단한다 (P-FR-020, F01-FR-022)
- P-SCN-031 오프라인이면 곧바로 결과를 모름으로 끝나고 연결이 돌아와도 보내지 않는다 (P-FR-004, F01-FR-022)
- P-SCN-032 어긋난 성공 응답은 결과를 모름으로 보고 기록과 결제 키를 둔 채 조회한다 (P-FR-007, F01-FR-022)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/hooks/usePaymentApproval.test.ts`로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/`의 도우미로 그린다(`StrictMode`, 앱의 QueryClient, 메모리 라우터). 새로고침과 다른 탭은 같은 `localStorage`와 mock 상태로 새 QueryClient를 만들어 다시 그리고, 같은 탭에서 떠났다 돌아오는 것만 같은 QueryClient로 그린다. 시간은 fake timer로 흘리고 요청은 mock 함수가 불린 횟수와 인자로 확인한다. 응답이 끝나는 때는 mock 함수가 돌려주는 promise를 직접 풀어 조절하고, 다른 탭이 바꾼 기록은 `localStorage`를 직접 바꿔 흉내 낸다.
2. `src/hooks/usePayments.ts`에 `usePaymentApproval`을 둔다. 인자와 돌려주는 것은 `data-layer.md` 'hook' 표대로다. 결제 상태는 안에서 부르는 `usePayment` 하나로 조회하고, 결과를 모르게 될 때마다 다시 조회할 회차를 바꾼다.
3. 승인 요청 mutation은 `['paymentApproval', 이메일, 결제 번호]` key, 재시도 0회, `networkMode: 'always'`, `gcTime: Infinity`로 둔다. 진행 중인지, 받은 답, 다시 보내기의 결제 키는 지금 회원 key의 mutation에서만 읽는다.
4. 결제사 장애로 바꿀지는 store가 결과를 모름으로 바꿀 때 돌려준 직전 기록 값, 요청 id, 쓰기 성공 여부로 정한다. 조건은 `data-layer.md` '승인 요청 기록'의 결제사 장애 항목이다.
5. 개발 모드의 effect 두 번 실행은 ref로 막고 결제 번호가 바뀌면 ref를 새로 시작한다.
6. 주소에서 결제 키와 금액을 빼는 것은 화면이 한다. 이 hook은 뺄 때인지를 값으로 건넨다.
7. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. 계약과 부딪히거나 '그 밖'이거나 돈·데이터·권한에 피해가 있으면 `blocked`로 멈추고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 승인 요청을 TanStack Query 재시도나 연결 회복으로 다시 보내기. 이유: 구매자가 누를 때만 다시 보낸다(P-FR-004).
- 하지 마라: store의 메모리 값이나 화면이 그릴 때 읽은 기록으로 보낼지·결제사 장애로 바꿀지 판단하기. 이유: 다른 탭이 바꾼 기록을 놓친다.
- 하지 마라: 결과를 모르는데 결제되지 않았다고 단정하는 값을 건네기. 이유: `spec-constitution.md` '금전 안전 원칙'이다.
- 하지 마라: hook 코드(테스트 파일 제외)에서 `window`·`document`를 쓰기. 이유: 플랫폼 독립 레이어 제약이다(`code-structure.md`).
- 하지 마라: 결제 키를 console에 남기거나 승인 요청 기록 밖의 저장소에 두기. 이유: `data-layer.md` '기기 저장'이 금지한다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.

## Acceptance Criteria

```bash
npm test -- src/hooks/usePaymentApproval.test.ts
npm test
npm run build
npm run lint
```
