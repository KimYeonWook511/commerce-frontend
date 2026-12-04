# Step 2 — payment-result-page

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제 결과 화면을 만든다. 승인 요청과 결제 상태로 `screens.md`의 상태를 고르고, 다시 보내기와 다시 결제하는 부분을 둔다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/f01-v3-payment-mock/screens.md` — 전체. 특히 결제 결과 화면의 상태 표, '결과를 모르는 결제' 정의, `READY` 순서, 다시 보내기 문단, 결제창 문단
- `docs/spec-harness/implementations/f01-v3-payment-mock/spec.md` — '정상 흐름', P-FR-004, P-FR-007~010, P-FR-019, P-FR-020, 공통 처리 표
- `docs/spec-harness/implementations/f01-v3-payment-mock/data-layer.md` — 'hook' 표, '요청 규칙 지키기'의 결과를 받은 뒤·탭으로 돌아옴, '기기 저장'
- `docs/spec-harness/implementations/f01-v3-payment-mock/verification.md` — 위쪽 확인 방법과 아래 검증 대상의 시나리오 전문
- `src/hooks/usePayments.ts`, `src/test/` — `usePaymentApproval`과 테스트 도우미
- `src/components/payment/`, `src/pages/payments/` — `2-screens`의 `payment-page`가 만든 결제 부품과 결제 화면
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/spec-harness/implementations/f01-v3-payment-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.
> 시나리오로 표현되지 않는 step(순수 리팩터·마이그레이션)은 요구를 직접 적거나 "기존 동작 유지"를 쓴다.

- F01-SCN-029 확인 중인 결제 결과 화면이 아무것도 하지 않아도 완료·실패·받아들이지 않음으로 바뀐다 (F01-FR-009)
- F01-SCN-055 받아들이지 않음은 실패와 구분되는 안내와 돌려줄 금액을 보인다 (F01-FR-009, F01-FR-016, F01-SC-010)
- F01-SCN-061 받아들이지 않음인 결제 결과 화면과 그 주문의 결제 화면에서 다시 결제해 완료를 본다 (F01-FR-013, F01-SC-006)
- F01-SCN-072 결제사 장애 안내와 다시 보내기·다시 결제하는 부분, 다시 보내거나 다시 결제해 완료를 본다 (F01-FR-022)
- F01-SCN-073 결제사 장애를 받은 화면을 새로고침하거나 다른 탭에서 열어도 승인 요청이 나가지 않는다 (F01-FR-021, F01-FR-022, F01-SC-012)
- F01-SCN-075 결제사 장애를 받지 못한 화면을 다시 열면 아직 확인하지 못함과 다시 보내기·다시 결제하는 부분이 보인다 (F01-FR-021, F01-FR-022, F01-SC-012)
- F01-SCN-076 결과를 모르면 조회해 보이고 `READY`면 아직 확인하지 못함을 보이다가 바뀐 상태로 바뀐다 (F01-FR-022, F01-SC-012)
- F01-SCN-078 결과를 모르는 채 다시 보낸 승인 요청이 결제사 장애를 받으면 아직 확인하지 못함을 보인다 (F01-FR-022)
- P-SCN-001 다시 결제하기, 다시 보내기를 연달아 눌러도 더 나가지 않는다 (P-FR-004, P-FR-010)
- P-SCN-002 두 번 그려진 화면과 떠났다 돌아온 화면이 첫 요청의 답으로 결과를 보이고, 결제 번호가 바뀌면 다시 판단한다 (P-FR-004, F01-FR-004)
- P-SCN-003 `READY`가 아닌 상태를 받으면 주소에서 결제 키와 금액이 빠지고, 떠난 뒤 온 응답은 지금 화면의 주소를 바꾸지 않는다 (P-FR-004)
- P-SCN-004 기록과 주소에 따라 저절로 보내거나 보내지 않고, 다시 보내기의 표시와 안내 (P-FR-004, P-FR-020, F01-FR-022, F01-SCN-073)
- P-SCN-009 인증이 성공해도 답을 받기 전에는 완료를 보이지 않고 승인 확인 중에는 주문 내역 링크가 없다 (F01-FR-003)
- P-SCN-010 결과를 모를 때의 안내와 다시 보내기, 이어 조회하는 동안 앞 상태가 그대로인 것 (P-FR-007, F01-FR-022)
- P-SCN-011 확인 중인 동안 주문 내역 링크가 보이고 조회가 실패해도 확인 중을 보인다 (P-FR-008, P-FR-019, F01-SCN-029)
- P-SCN-012 완료·실패·중단·받아들이지 않음·끝난 결제의 안내와 링크 (P-FR-019, F01-FR-003, F01-FR-012, F01-FR-013)
- P-SCN-013 다시 결제하면 주소가 바뀌지 않은 채 결제창이 열리고, 다시 결제하는 동안 앞 결제가 `EXPIRED`로 조회돼도 결제창과 보낼 차례 기록이 그대로다 (P-FR-009, P-FR-002, F01-SCN-061)
- P-SCN-014 결제 결과 화면의 결제 시작 거부가 결제 화면과 같은 안내를 보인다 (F01-FR-005, F01-FR-010, P-FR-009)
- P-SCN-015 승인 요청의 `INVALID_REQUEST`는 요청을 처리할 수 없음을 보이고 주소에서 결제 키가 빠진다 (F01-FR-006, F01-FR-015)
- P-SCN-016 결과를 모르는 결제가 아니고 기록이 결제사 장애도 아닌 `READY`는 결제 대기를 보이고, 뒤로 가기·앞으로 가기·새로고침 뒤 로딩이 끝난다 (P-FR-010)
- P-SCN-017 없는 결제 번호와 승인 요청의 `PAYMENT_NOT_FOUND` (P-FR-010, F01-FR-018)
- P-SCN-018 승인 요청의 `ORDER_NOT_PAYABLE`과 다시 결제할 주문이 없는 결제 결과 화면 (P-FR-010, F01-FR-011)
- P-SCN-019 결제 결과 화면과 다시 결제하는 부분의 조회가 실패한 화면 (P-FR-010)
- P-SCN-026 결제 결과 화면에서 연 결제창에서 인증을 마치면 새 결제의 결제 결과 화면으로 간다 (P-FR-019, P-FR-009)
- P-SCN-027 결제사 장애 안내와 직전 기록에 따른 아직 확인하지 못함 (P-FR-020, P-FR-007, F01-FR-022)
- P-SCN-028 조회의 `READY` 뒤 다시 보내기의 `SUCCEEDED`가 오면 완료를 보인다 (P-FR-004, P-FR-020, F01-FR-022)
- P-SCN-030 두 화면을 각자의 QueryClient로 그려 다른 탭에서 다시 보낸 뒤 앞 화면이 탭으로 돌아올 때 아직 확인하지 못함으로 바뀐다 (P-FR-020, F01-FR-022)
- P-SCN-031 오프라인에서 다시 보내기를 누르면 결과를 모를 때의 화면이 된다 (P-FR-004, F01-FR-022)
- P-SCN-032 어긋난 성공 응답을 받으면 결과를 모를 때의 화면이고 주소의 결제 키가 그대로다 (P-FR-007, F01-FR-022)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/payments/PaymentResultPage.test.tsx`로 먼저 옮긴다. 테스트는 대상 파일 옆 `*.test.ts(x)`에 두고 `src/test/`의 도우미로 그린다(`StrictMode`, 앱의 QueryClient, 메모리 라우터). 새로고침과 다른 탭은 같은 `localStorage`와 mock 상태로 새 QueryClient를 만들어 다시 그리고, 같은 탭에서 떠났다 돌아오는 것만 같은 QueryClient로 그린다. 시간은 fake timer로 흘리고 요청은 mock 함수가 불린 횟수와 인자로 확인한다.
2. `src/pages/payments/`의 결제 결과 화면을 채운다. 상태는 `screens.md`의 표와 `READY` 순서로 고르고, 결제 상태는 `usePaymentApproval`이 돌려준 것만 쓴다. 결과 안내와 다시 결제하는 부분은 `src/components/payment/`에 두고, 다시 결제하는 부분은 `payment-page`의 결제 부품을 쓴다.
3. 다시 결제하는 부분과 결제창은 앞 결제의 상태가 바뀌어도 다시 마운트되지 않는 자리에 둔다(`screens.md` 결제창 문단).
4. 주소에서 결제 키와 금액을 빼는 것은 `data-layer.md` '결과를 받은 뒤'대로 화면이 떠 있을 때만 방문 기록을 바꿔치기해서 한다.
5. 화면 테스트가 통과하면 `npm run dev`로 브라우저 너비 1280px(PC)과 375px(모바일)에서 mock 결제창의 경우를 하나씩 눌러 결과 화면을 보고, 뒤로 가기·앞으로 가기를 브라우저로 확인해 결과를 step 요약에 적는다.
6. 설계에 없는 예외를 만나면 `common-handling.md` '코드를 쓰다 만난 예외' 표 순서대로 처리한다. 계약과 부딪히거나 '그 밖'이거나 돈·데이터·권한에 피해가 있으면 `blocked`로 멈추고, 공통 처리를 따른 것만 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 결제창의 인증 성공만으로 완료를 보이기. 이유: 결과는 승인 요청이나 결제 상태 조회의 답으로만 정한다(F01-FR-003).
- 하지 마라: 서버 내부의 중간 단계를 구매자에게 알리기. 이유: 구매자에게 보이는 상태는 `screens.md`의 표뿐이다.
- 하지 마라: 결제 결과 화면에서 `usePayment`를 따로 부르기. 이유: 한 결제의 조회가 두 곳에서 돌면 승인 요청과 겹친다(`data-layer.md` '조회와 승인 요청이 겹칠 때').
- 하지 마라: 화면을 다시 그리거나 새로 열 때 승인 요청을 저절로 보내는 길을 hook 밖에 만들기. 이유: 보낼지는 `usePaymentApproval`만 정한다(P-FR-004).
- 하지 마라: 화면 component(테스트 파일 제외)에서 `src/mocks/`를 가져오기. 이유: 서버를 연결할 때 hook 안만 바꾸기로 했다(`code-structure.md` '데모 단계').
- 하지 마라: 결제 키를 console에 남기거나 승인 요청 기록 밖의 저장소에 두기. 이유: `data-layer.md` '기기 저장'이 금지한다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`P-FR-…`, `P-SCN-…`, `F01-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.

## Acceptance Criteria

```bash
npm test -- src/pages/payments/PaymentResultPage.test.tsx
npm test
npm run build
npm run lint
# expect: 1
grep -rq --exclude='*.test.ts' --exclude='*.test.tsx' "mocks/" src/pages src/components
```
