# 데이터 층: F02-v8-admin-refunds

## API 클라이언트

- 생성 기준: `upstream/openapi.yaml` (F02-v8)

`src/api/admin/refunds.ts`가 아래 요청을 `requestData`로 보낸다. 계약상 `UNAUTHORIZED`를 받은 요청은 환불을 바꾸지 않고 결제사 취소도 보내지 않으므로 둘 다 `resend: true`다.

| 함수 | 보내는 것 | 성공 상태 | 제한 시간 |
| --- | --- | --- | --- |
| `getAdminRefunds(memberId, page)` | `GET /admin/refunds`. `page`는 주소에 적힌 글자 그대로이고, 없으면 싣지 않는다 | 200 | 10초 |
| `retryAdminRefund(memberId, refundId, { isWanted })` | `POST /admin/refunds/{refundId}/retry`. 본문과 멱등 키가 없다 | 200 | 30초 |

30초는 `requestData`의 새 선택 항목 `timeoutMs`로 준다. 로그인을 이어 가는 데 걸린 시간은 30초에 넣지 않고, 다시 보낸 요청은 30초를 새로 센다.

### 응답 검사

`requestData`가 상태와 `code: 'SUCCESS'`를 보고, 이 파일이 `data`의 모양을 본다. 어긋나면 `MalformedResponseError`다. 받은 객체를 그대로 넘기지 않고 계약의 항목만 옮겨 담는다.

| 값 | 조건 |
| --- | --- |
| `totalCount`, `totalPages` | 0 이상의 정수 |
| `refundId`, `orderId`, `refundedAmount` | 양의 정수 |
| `paymentNumber` | 빈 글자가 아닌 문자열 |
| `openedAt` | `Date`로 읽을 수 있는 문자열 |
| `reviewReason` | `NOT_COMPLETED`나 `PG_REJECTED` |
| `rejectReason` | 문자열이거나 `null` |

운영자 환불의 응답은 `refundId`가 보낸 환불과 같아야 한다. `refundStatus`가 `SUCCEEDED`면 이유를 보지 않고 `{ kind: 'completed' }`로 돌려준다. `PENDING`이면 `reviewReason`과 `rejectReason`이 위 조건에 맞아야 하고 `{ kind: 'pending', reviewReason, rejectReason }`으로 돌려준다.

### 실패 분류

`code`가 없는 오류 응답은 응답을 받지 못한 것으로 본다. 이 설계의 '계약 밖의 응답'은 그 요청의 계약에 없는 `code`와 검사를 통과하지 못한 성공 응답이다.

서버가 `code`를 실어 거절하면 `AdminRefundError`를 던진다. console에 남은 오류를 펼쳐 봐도 받은 값이 보이지 않게 둔다.

목록 조회 실패(`classifyAdminRefundQueryError`):

| `kind` | 언제 |
| --- | --- |
| `failed` | 응답 없음, `INTERNAL_ERROR`, `LoginError` |
| `invalid` | `INVALID_REQUEST` |
| `forbidden` | `FORBIDDEN` |
| `other` | 그 밖의 `code`, 검사를 통과하지 못한 성공 응답 |

운영자 환불 실패(`classifyAdminRefundRetryError`):

| `kind` | 언제 |
| --- | --- |
| `notRetryable` | `REFUND_NOT_FOUND`, `REFUND_NOT_RETRYABLE`, `INVALID_REQUEST` |
| `forbidden` | `FORBIDDEN` |
| `loginEnded` | `LoginError`의 `ended` |
| `unknown` | 응답 없음, `INTERNAL_ERROR`, 그 밖의 `LoginError`, 확인 창에서 확인한 지 1분이 지나 보내지 않은 것(`RequestAbandonedError`), 그 밖의 `code`, 검사를 통과하지 못한 성공 응답. 뒤의 둘은 `outsideContract`가 `true`다 |

## 요청 규칙 지키기

| 계약 규칙 | 웹에서 |
| --- | --- |
| 운영자 환불에는 멱등 키를 싣지 않고, 같은 환불을 몇 번이든 운영자 환불할 수 있다 | 다시 보내지 않는 것은 답을 기다리는 환불뿐이다. 결과가 무엇이든 끝나면 다시 보낼 수 있다 |
| 앞선 운영자 환불을 처리하는 동안 온 요청은 마지막으로 정해진 이유를 받는다 | 결과를 몰라도 저절로 다시 보내지 않는다 |
| 한 페이지는 20건 | 페이지 크기를 보내지 않고 받은 `totalPages`를 쓴다 |

## hook (`src/hooks/admin/useAdminRefunds.ts`)

query key는 `['adminRefunds', <회원 이메일>, <주소의 page>]`다. 운영자 환불의 mutation key는 `['adminRefundRetry', <회원 이메일>]`이고 환불 번호는 변수로 준다.

| hook | 하는 일 |
| --- | --- |
| `useAdminRefunds(page)` | 목록 한 페이지. query, `failure`, `reload`를 돌려준다. `reload`는 받은 값을 비우고 다시 조회한다 |
| `useRetryAdminRefund()` | `retry(refundId)`, `isSending(refundId)`, `reloadList`를 돌려준다. `reloadList`는 보고 있는 목록의 받은 값을 비우고 다시 조회한다. 결과 알림의 "환불 관리" 버튼이 쓴다 |

- 목록 조회는 `failed`이고 `LoginError`가 아닐 때만 3초 간격으로 3번 다시 부른다. 두 요청 모두 오프라인이어도 미루지 않는다(`networkMode: 'always'`).
- 목록은 탭으로 돌아오거나 인터넷이 이어지면 새로 조회한다. 인터넷이 이어진 때의 조회는 `refetchOnReconnect: true`를 줘야 나간다.
- 목록의 `other`와 운영자 환불의 `outsideContract`는 hook이 `logError`로 남긴다.
- `retry`는 저절로 다시 보내지 않는다. 그 회원이 보낸 같은 환불이 mutation 캐시에서 답을 기다리고 있으면 보내지 않고 `notSent`로 끝난다. 보내기 전의 이 확인은 렌더된 값이 아니라 캐시를 바로 읽는다.
- `retry`의 결과는 던지지 않고 promise로 준다. `completed`, `pending`, 위 표의 실패에는 두 값을 더해 준다. 보낸 회원이 지금도 로그인해 있는지(`bySignedInMember`)와 보낸 화면이 아직 떠 있는지(`isOnScreen`)다.
- 끝나면 결과와 상관없이 그 회원의 먼저 나간 목록 조회를 버리고 보고 있는 목록을 새로 조회한다. 그 환불은 새 조회를 시작할 때까지 답을 기다리는 것으로 본다. 새 조회가 끝나기를 기다리지는 않는다.
- 1분은 `retry`를 부른 때부터 세고, 보내기 직전마다 확인한다. 화면을 떠났다고 해서 보내기를 그만두지는 않는다.

## 캐시 · 오프라인

`src/queryClient.ts`의 기본값을 그대로 쓴다. 화면을 열 때마다 새로 조회하고 화면이 닫히면 받은 값을 남기지 않는다.

## 기기 저장

없음
