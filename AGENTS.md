# AGENTS.md

## Review guidelines

Codex의 PR 리뷰와 Claude Code의 `/code-review`가 이 저장소를 리뷰할 때 따르는 지침이다.

전제: React 19, TypeScript, Vite, React Router, TanStack Query, Zustand, Axios, Tailwind CSS. 서버 상태는 TanStack Query, 클라이언트 상태는 Zustand로 관리하고, API 호출은 `src/api/`를 통해서만 한다. `src/api/`·`src/hooks/`·`src/store/`는 React Native에서 다시 쓸 플랫폼 독립 레이어다. 각 항목은 아래 문서를 먼저 읽고 그 기준으로 대조한다. 문서와 이 파일이 어긋나면 문서를 따른다.

- 코멘트는 한국어로 쓰고, 지적마다 근거 문서를 적는다.
- 비밀 값은 코멘트에 옮겨 적지 않는다.
- P 등급은 그 문제를 고치지 않고 머지했을 때 생기는 일로 정한다.
  - P0: 결제가 두 번 요청되거나 잘못된 금액이 결제로 넘어갈 수 있는 변경, 토큰·개인정보·비밀 값이 로그·URL·번들·외부 전송으로 새는 변경
  - P1: `docs/conventions/review.md` 점수 기준 보안·위험영역 축의 위험영역(인증·인가, 결제·환불·금액, 서버 상태값 해석)에서 화면 동작이 서버 상태와 어긋나는 버그, 그 밖의 곳에서 사용자가 겪는 버그. 예: 권한 없는 사용자가 관리자 화면에 들어가는 경로, 실패한 결제를 성공으로 보여 주는 경로, 재발급 실패 뒤 로그인이 풀리지 않는 경로
  - P2: 동작은 맞지만 고쳐야 할 것. 컨벤션 위반, 타입 검사 약화, 문서와 코드가 다른 곳
  - P3: 이름·구조·문구 같은 개선 제안
- 지적하기 전에 그 코드가 왜 그렇게 쓰였는지 기록에서 먼저 찾는다. 찾는 곳은 PR 본문과 커밋 메시지, 연결된 issue, `docs/spec-harness/`의 구현 spec(가져온 기능 spec·계약은 그 안의 `upstream/`)과 내부 spec, `docs/adr/`다. `docs/spec-harness/`는 spec-harness로 작업한 PR에만 있다.
  - 기록된 설계 선택은 더 나은 방법이 있다는 이유만으로 지적하지 않는다. 그 선택이 실제 버그를 만들 때만 지적하고 그 기록을 함께 적는다.
  - 구현이 기록과 어긋나면 지적한다.
  - 컨벤션 문서와 ADR이 서로 다르게 말하면 한쪽을 따르라고 하지 말고 둘이 부딪힌다고 지적한다.
- P0·P1 문제가 없으면 요약 코멘트 첫 줄에 `LGTM`을 쓰고, 확인한 범위를 한 문장으로 적는다.

### 참조 문서

| 볼 것 | 문서 |
| --- | --- |
| 위험영역과 금전 안전 원칙 | `docs/conventions/spec-constitution.md` |
| 예외 상황의 공통 처리 | `docs/conventions/common-handling.md` |
| 상태 관리·API 호출·플랫폼 독립 레이어 | `docs/conventions/code-structure.md` |
| 폴더 구조·인증 흐름·라우팅 | `docs/architecture.md` |
| 커밋·PR 형식 | `docs/conventions/commit.md`, `docs/conventions/pull-request.md` |
| risk score 기준 | `docs/conventions/review.md` |
