# Step 2 — toss-payment-window

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

토스페이먼츠 결제창을 열고 닫는 파일, 실패 코드를 안내로 바꾸는 파일, 클라이언트 키 검사를 만든다. 화면은 아직 mock 결제창을 쓴다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F01-v5-payment-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F01-v5-payment-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F01-v5-payment-api/screens.md` — '결제창', '실패 코드 → 안내'
- `docs/spec-harness/implementations/F01-v5-payment-api/data-layer.md` — '클라이언트 키'
- `docs/spec-harness/implementations/F01-v5-payment-api/adr.md` — 결제창과 클라이언트 키의 결정
- `docs/spec-harness/implementations/F01-v5-payment-api/spec.md` — P-FR-004, P-FR-005, P-FR-010 ~ P-FR-012
- `node_modules/@tosspayments/tosspayments-sdk/types/index.d.ts` — `loadTossPayments`, `widgets`, `renderPaymentWindow`, `requestPayment`, 오류. 기억이 아니라 이 타입을 보고 쓴다
- `vite.config.ts`, `.env.development`, `.env.production`, `.gitignore`, `src/test/setup.ts`, `src/logError.ts`
- `src/components/payment/usePaymentStarter.ts`, `src/components/payment/paths.ts`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- P-SCN-003 결제창에 넘기는 값은 결제 번호, 결제 금액, 상품 이름, 돌아올 주소뿐이고, 상품 이름은 100자를 넘지 않으며 두 번 모두 같다 (P-FR-004, P-FR-005)
- P-SCN-008 결제창을 불러오거나 여는 데 실패하면 알리고, 다시 열면 새로 불러오며, 여는 중에 닫으면 늦게 뜬 결제창이 남지 않는다 (P-FR-010, P-FR-012)
- P-SCN-010 키 검사 표의 경우마다 멈추거나 통과하고, 출력에 키 값이 없다 (P-FR-010)
- P-SCN-016 결제창 안에서 고칠 수 있는 오류 넷이면 결제창이 남고, 그 밖이면 없어진다. 겹친 `paymentRequest`는 무시하고 새 결제창은 영향을 받지 않는다. 10초를 넘겨 늦게 열린 결제창은 없어진다 (P-FR-011, P-FR-014)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/components/payment/tossPaymentWindow.test.ts`와 `src/components/payment/authFailure.test.ts`에 테스트로 먼저 옮긴다. `@tosspayments/tosspayments-sdk`를 `vi.mock`으로 바꿔 부른 차례와 넘긴 값을 본다. 메시지에 알아볼 수 있는 문자열을 넣은 가짜 SDK 오류를 던져, console에 `code`는 있고 그 문자열은 없는지도 본다.
2. `src/components/payment/tossPaymentWindow.ts`가 SDK를 부르는 유일한 파일이다. 클라이언트 키가 있는지 알리는 함수와, 결제 번호·결제 금액·상품 이름·`successUrl`·`failUrl`을 받아 `screens.md`의 '결제창'에서 앞 결제창이 없어지기를 기다리고, SDK로 결제창을 띄우고, 결제를 요청하는 단계(4~6)를 하는 함수를 둔다. 부르는 쪽은 열림, 닫힘(구매자가 닫음, 열지 못함, `code`가 있는 오류)을 받고, 언제든 닫을 수 있다. 앞 결제창을 없애는 것을 기다리는 일, 10초 제한, 늦게 뜬 것을 없애는 일은 이 파일이 맡는다.
3. 키는 모듈을 읽을 때가 아니라 부를 때 `import.meta.env.VITE_TOSSPAYMENTS_CLIENT_KEY`에서 읽는다. 테스트는 `development` 모드가 아니어서 키가 비어 있으므로 `src/test/setup.ts`에서 `vi.stubEnv`로 `test_gck_dummy`를 넣고, 비어 있는 경우의 테스트만 비운다.
4. `orderNameOf`가 `screens.md`대로 100을 넘지 않게 줄인다. 이모지처럼 `length`가 2 이상인 글자를 중간에서 자르지 않는다.
5. `src/components/payment/authFailure.ts`에 실패 코드를 안내 문구나 `null`로 바꾸는 함수를 만든다. 결제사가 준 문구는 받지 않는다.
6. `vite.config.ts`가 `loadEnv`로 `VITE_` 값을 읽어 `data-layer.md`의 표대로 검사한다. 개발 서버·테스트·빌드가 모두 거치게 하고, 오류에는 환경 변수의 이름만 적는다. 셸의 환경 변수와 `.env` 파일 어느 쪽에서 온 값이든 검사한다.
7. `.env.development`와 `.env.production` 각각에 값이 빈 `VITE_TOSSPAYMENTS_CLIENT_KEY`를 더하고, 테스트 키는 `.env.development.local`에 둔다는 한 줄 주석을 단다.
8. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: effect에서 결제창을 열거나 미리 불러오기. 이유: 개발 모드에서 두 번 열리고, 결제 금액은 결제 시작 응답에만 있다.
- 하지 마라: `customerKey`에 회원 번호나 이메일을 넣기. `ANONYMOUS`를 쓴다. 이유: 결제에 필요 없는 개인정보다.
- 하지 마라: 진짜 키를 테스트나 문서에 적기. 모양만 같은 `test_gck_dummy`를 쓴다. 이유: 저장소에 남은 키는 되돌릴 수 없다.
- 하지 마라: 결제창 SDK가 던진 오류 객체를 그대로 console에 남기기. 이 오류는 `code`만 남긴다. 이유: 오류에 결제 정보가 들어 있을 수 있다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 결제 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F07-…`, `F01-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F01-v5-payment-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/components/payment/tossPaymentWindow.test.ts src/components/payment/authFailure.test.ts
npm test
npm run build
npm run lint
# expect: 1
VITE_TOSSPAYMENTS_CLIENT_KEY=test_gck_dummy npx vite build --outDir node_modules/.tmp/key-check
# expect: 1
VITE_TOSSPAYMENTS_CLIENT_KEY=live_ck_dummy npx vite build --outDir node_modules/.tmp/key-check
# expect: 1
VITE_OTHER=live_gsk_dummy npx vite build --outDir node_modules/.tmp/key-check
# expect: 1
VITE_OTHER=test_sk_dummy npx vite build --mode development --outDir node_modules/.tmp/key-check
VITE_TOSSPAYMENTS_CLIENT_KEY=live_gck_dummy npx vite build --outDir node_modules/.tmp/key-check
# expect: 1
printf 'VITE_OTHER=live_gsk_dummy\n' > .env.keycheck.local; npx vite build --mode keycheck --outDir node_modules/.tmp/key-check; code=$?; rm .env.keycheck.local; exit $code
# expect: 1
printf 'VITE_TOSSPAYMENTS_CLIENT_KEY=test_gck_dummy\n' > .env.keycheck.local; npx vite build --mode keycheck --outDir node_modules/.tmp/key-check; code=$?; rm .env.keycheck.local; exit $code
npx vite build --outDir node_modules/.tmp/key-check
# expect: 1
grep -rlE '(test|live)_(gck|gsk|ck|sk)_' node_modules/.tmp/key-check
# expect: 1
VITE_TOSSPAYMENTS_CLIENT_KEY=test_gck_dummy npx vite build --outDir node_modules/.tmp/key-check 2>&1 | grep 'test_gck_dummy'
VITE_TOSSPAYMENTS_CLIENT_KEY=test_gck_dummy npx vite build --outDir node_modules/.tmp/key-check 2>&1 | grep 'VITE_TOSSPAYMENTS_CLIENT_KEY'
# expect: 1
VITE_OTHER=test_gsk_dummy node -e "import('vite').then(v=>v.resolveConfig({},'serve','development')).then(()=>process.exit(0),()=>process.exit(1))"
# expect: 1
VITE_OTHER=live_sk_dummy npx vitest run src/components/payment/authFailure.test.ts
# expect: 1
grep -rl 'tosspayments-sdk' src --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude='tossPaymentWindow.ts'
# expect: 1
git grep --untracked -lE '(test|live)_(gck|gsk|ck|sk)_[A-Za-z0-9]{10,}'
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
