# Step 4 — approval-record-store

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제 번호별 승인 요청 기록을 `localStorage`에 두는 store를 만든다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/f01-v3-payment-mock/data-layer.md` — '승인 요청 기록', '기기 저장'
- `docs/spec-harness/implementations/f01-v3-payment-mock/adr.md` — ADR-L1, ADR-L4
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/f01-v3-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- P-SCN-004 기록 값(보낼 차례, 결과를 모름, 결제사 장애)과 요청 id, 쓰기·지우기 실패를 알리는 것, 24시간 지난 기록을 없는 것으로 보고 지우는 것 (P-FR-004, F01-FR-022)
- P-SCN-028 요청 id가 같은 응답만 기록을 결제사 장애로 바꾸거나 지우고, 기록이 지워졌다 다시 쓰여도 앞 요청의 id와 맞지 않는다 (P-FR-020)
- P-SCN-030 판단마다 store 메모리가 아니라 `localStorage`를 다시 읽는다 (P-FR-020)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/store/paymentApprovalStore.test.ts`로 먼저 옮긴다. 다른 탭은 `localStorage`를 직접 바꿔 흉내 내고, 저장 실패는 `localStorage`의 쓰기가 예외를 던지게 해 흉내 낸다.
2. `src/store/paymentApprovalStore.ts`를 Zustand로 만든다. 결제 번호별로 기록 값, 요청 id, 쓴 때를 두고, 결과를 모름·결제사 장애에는 결제 키와 결제창 금액도 둔다.
3. 읽기와 바꾸기는 매번 `localStorage`를 다시 읽고 기다리지 않고 곧바로 쓴다. 쓰기·지우기가 실패하면 예외를 던지지 않고 실패를 돌려준다.
4. 결과를 모름으로 바꾸는 함수는 요청마다 새 요청 id(`uuid`)를 만들어 쓰고, 같은 읽기에서 얻은 바꾸기 직전의 기록 값, 새 요청 id, 쓰기에 성공했는지를 함께 돌려준다.
5. 결제사 장애로 바꾸기와 지우기는 요청 id를 받아 기록의 id와 같을 때만 한다. `READY`가 아닌 상태를 받았을 때의 지우기는 id와 상관없다.
6. 기록을 읽거나 쓸 때 쓴 지 24시간이 지난 기록을 모두 지우고, 지난 기록은 없는 것으로 본다.
7. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. 계약과 부딪히거나 '그 밖'이거나 돈·데이터·권한에 피해가 있으면 `blocked`로 멈추고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: Zustand `persist` 미들웨어로 store 메모리를 판단에 쓰기. 이유: 다른 탭이 바꾼 값을 놓친다.
- 하지 마라: 요청 id로 늘어나는 번호를 쓰기. 이유: 기록이 지워지면 번호가 다시 쓰여 늦게 온 앞 요청의 응답이 새 요청과 맞는다.
- 하지 마라: 이 파일에 승인 요청 기록 말고 다른 것을 저장하기. 이유: 이 파일은 결제 승인 요청 기록 전용이다(ADR-L4).
- 하지 마라: 기록에 이메일 같은 개인정보를 넣기. 이유: `data-layer.md` '기기 저장' 표가 금지한다.
- 하지 마라: `src/store/authStore.ts`를 고치기. 이유: 로그인은 이번 범위 밖이다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.

## Acceptance Criteria

```bash
npm test -- src/store/paymentApprovalStore.test.ts
npm test
npm run build
npm run lint
```
