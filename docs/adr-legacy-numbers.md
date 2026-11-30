# 레거시 ADR 번호

2026-11 이전의 결정은 단일 파일 `docs/adr.md`에 `ADR-001`~`ADR-005` 번호로 쌓여 있었다. 결정별 파일로 나누면서 번호를 없앴다. 동결된 작업 기록(`docs/tasks/**`)이나 git history에서 `ADR-NNN`을 만나면 아래 표로 파일을 찾는다.

| 구 번호 | 파일 | 결정 (원제목) |
| --- | --- | --- |
| ADR-001 | [20260611-pr14-react-typescript-vite.md](adr/20260611-pr14-react-typescript-vite.md) | React + TypeScript + Vite 선택 |
| ADR-002 | [20260611-pr14-platform-independent-layers.md](adr/20260611-pr14-platform-independent-layers.md) | 플랫폼 독립 레이어 분리 |
| ADR-003 | [20260611-pr14-access-token-in-memory.md](adr/20260611-pr14-access-token-in-memory.md) | accessToken 메모리 저장 |
| ADR-004 | [20260611-pr14-tailwind-css.md](adr/20260611-pr14-tailwind-css.md) | Tailwind CSS 선택 |
| ADR-005 | [20261127-pr16-replace-policy-hook-with-deny.md](adr/20261127-pr16-replace-policy-hook-with-deny.md) | 위험한 명령은 hook이 아니라 permissions.deny와 GitHub 보호로 막는다 |
