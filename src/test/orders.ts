import { OrderError, type CreateOrderRequest } from '../api/orders'
import { abandonMockOrder, createMockOrder, getMockInProgressOrder } from '../mocks/orders'
import { useAuthStore } from '../store/authStore'
import { handleWith, sentRequests, type Answer, type Handler, type SentRequest } from './authServer'

export const CREATE_ORDER = '/orders'
export const IN_PROGRESS_ORDER = '/orders/in-progress'
export const ABANDON_ORDER = /^\/orders\/\d+\/abandon$/

const STATUS_OF_CODE: Record<string, number> = {
  INVALID_REQUEST: 400,
  UNAUTHORIZED: 401,
  ORDER_NOT_FOUND: 404,
  INTERNAL_ERROR: 500,
}

/** 거부와 서버 오류다. 표에 없는 `code`는 409다. */
export const orderErrorAnswer = (code: string): Answer => ({
  status: STATUS_OF_CODE[code] ?? 409,
  body: { code, message: '요청 실패', data: null },
})

const success = (status: number, data: unknown): Answer => ({ status, body: { code: 'SUCCESS', message: '성공', data } })

export const createdOrderAnswer = (order: unknown) => success(201, order)
/** 진행 중인 주문이 없으면 `null`을 준다. */
export const inProgressOrderAnswer = (order: unknown) => success(200, { order })
export const abandonedOrderAnswer = (order: unknown) => success(200, order)

const answerOrError = async (send: () => Promise<Answer>): Promise<Answer> => {
  try {
    return await send()
  } catch (error) {
    if (error instanceof OrderError) return orderErrorAnswer(error.code)
    throw error
  }
}

/** 요청에 실린 토큰은 회원마다 다르지 않아, 요청을 받은 때 로그인한 회원의 것으로 본다. */
const memberEmail = () => {
  const { user } = useAuthStore.getState()
  if (!user) throw new Error('로그인하지 않았는데 주문 요청을 보냈습니다')
  return user.email
}

/** 주문 mock으로 주문을 만들고 답한다. */
export const createInMock: Handler = ({ body, headers }) =>
  answerOrError(async () =>
    createdOrderAnswer(
      await createMockOrder(memberEmail(), body as CreateOrderRequest, headers['idempotency-key'] as string),
    ),
  )

/** 주문 mock의 주문을 포기하고 답한다. */
export const abandonInMock: Handler = (request) =>
  answerOrError(async () => abandonedOrderAnswer(await abandonMockOrder(memberEmail(), abandonedIdOf(request))))

/** 주문 요청 셋에 로그인한 회원의 주문 mock으로 답한다. 결제 mock도 같은 주문을 본다. */
export const answerMockOrders = () => {
  handleWith(CREATE_ORDER, createInMock)
  handleWith(IN_PROGRESS_ORDER, () =>
    answerOrError(async () => inProgressOrderAnswer(await getMockInProgressOrder(memberEmail()))),
  )
  handleWith(ABANDON_ORDER, abandonInMock)
}

const requestsTo = (method: string, path: RegExp) =>
  sentRequests().filter((request) => request.method === method && path.test(request.url))

/** 보낸 주문 생성 */
export const createRequests = () => requestsTo('POST', /\/orders$/)
/** 보낸 주문 생성에 실린 주문 멱등 키 */
export const orderKeys = () => createRequests().map(({ headers }) => headers['idempotency-key'])
/** 보낸 진행 중인 주문 조회 */
export const inProgressRequests = () => requestsTo('GET', /\/orders\/in-progress$/)
/** 보낸 기존 주문 포기 */
export const abandonRequests = () => requestsTo('POST', /\/orders\/\d+\/abandon$/)

/** 보낸 기존 주문 포기의 주문 번호 */
export const abandonedIdOf = ({ url }: SentRequest) => Number(/\/orders\/(\d+)\/abandon$/.exec(url)?.[1])
