# 위험한 명령은 hook이 아니라 permissions.deny와 GitHub 보호로 막는다

- Status: accepted
- Date: 2026-11-27

## Context

hook은 셸 문법을 스크립트 안에서 다시 해석해야 해서, 판정이 틀리지 않게 스크립트와 테스트를 계속 고쳐야 했다. deny는 Claude Code에 내장된 기능이라 유지할 코드가 없고 bypass 모드에서도 지켜진다.

## Decision

Bash 명령을 검사하던 PreToolUse 정책 hook을 없앤다. 되돌릴 수 없는 로컬 명령(`git reset --hard`, force push, `rm -rf`)과 브랜치 보호 설정 변경은 `.claude/settings.json`의 `permissions.deny`로 막고, `main`·`develop`은 GitHub branch protection(PR 필수, 관리자 포함, force push·삭제 금지)에 맡긴다.

## Consequences

- deny는 명령 모양만 보므로 `bash -c "rm -rf …"`, `/bin/rm -rf`, `git -C . push -f` 같은 형태는 잡지 못한다. 막으려는 것은 실수라 이 한계는 감수한다.
- `git checkout -- <파일>`은 더 이상 막지 않는다. 지정한 파일만 되돌리는 명령이라 사용자가 요청하면 바로 처리되는 편이 낫다.
- 피처 브랜치에서도 force push와 `rm -rf`가 막힌다. 필요하면 사용자가 직접 실행한다.
