# 데모 단계의 주문서에 mock 전용 설정을 두고 API를 연결할 때 지운다

- Status: accepted
- Date: 2026-12-15

## Context

주문 만료와 주문 생성의 거부(살 수 없는 상품, 재고 부족, 가격 바뀜)는 시간이 지나거나 다른 사람이 상품을 바꿔야 생겨 서버 없이 데모에서 보기 어렵다. `docs/conventions/code-structure.md` '데모 단계'는 API를 연결할 때 화면 코드를 고치지 않게 하고, 예외는 외부 결제창을 흉내 낸 mock 화면뿐이었다.

- mock 결제 기한을 하나로 고정하면, 짧을 때는 천천히 둘러보는 데모 중에 주문이 만료되고 길 때는 만료를 보려고 오래 기다린다.
- 특정 상품에 거부 상황을 심어 두면 어느 상품이 그런지 알아야 데모할 수 있다.
- 이미 예외인 mock 결제창은 주문 생성 뒤에 열려 결제 기한을 고를 수 없다.

## Decision

- 주문서의 결제하기 옆에 "mock 설정"으로 결제 기한(1분·60분)과 주문 결과(정상·살 수 없는 상품·재고 부족·가격 바뀜)를 고르는 component(`src/components/order/MockOrderSettings.tsx`)를 둔다. 목록과 고른 값은 `useMockOrderOptions`로 받는다.
- 서버를 연결할 때 이 component와 hook을 지우고, 주문서 화면에서 이 component를 쓰는 줄도 지운다.
- `code-structure.md` '데모 단계'의 예외에 이 component와 hook을 적어 둔다.

## Consequences

- 만료를 빨리 확인하는 데모와 천천히 둘러보는 데모를 둘 다 할 수 있다.
- 서버를 연결할 때 지울 곳이 component 하나, hook 하나, 화면의 한 줄로 모인다.
