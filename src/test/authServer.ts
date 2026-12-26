import axios, { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'

/** `NO_ANSWER`면 답하지 않아, 요청에 정한 제한 시간이 지나야 실패한다. */
export const NO_ANSWER = 'NO_ANSWER'

export type Answer = { status: number; body?: unknown } | typeof NO_ANSWER

export interface SentRequest {
  method: string
  url: string
  /** 보낸 JSON. 본문이 없으면 `undefined`다 */
  body: unknown
  /** 이름은 소문자다 */
  headers: Record<string, unknown>
  /** 쿠키를 주고받는 요청인지 */
  withCredentials: boolean
}

export type Handler = (request: SentRequest) => Promise<Answer>

/** 답하지 않고 연결이 바로 끊긴다. */
export const disconnect: Handler = async () => {
  throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
}

/** 번호가 든 경로는 패턴으로 준다. 경로가 같은 요청이 여럿이면 메서드도 정하고, 정하지 않으면 모든 메서드에 답한다. */
export type Path = string | RegExp | { method: string; path: string | RegExp }

let sent: SentRequest[] = []
let answers: { path: Path; answer: Answer | Handler }[] = []
let handlers: { path: Path; handler: Handler }[] = []

const matches = (path: Path, method: string, url: string): boolean => {
  if (typeof path === 'string') return path === url
  if (path instanceof RegExp) return path.test(url)
  return path.method === method && matches(path.path, method, url)
}

/** `path`로 온 요청에 준 순서대로 하나씩 답한다. */
export const answerWith = (path: Path, ...next: (Answer | Handler)[]) => {
  answers.push(...next.map((answer) => ({ path, answer })))
}

/** `answerWith`로 정한 답이 없을 때 `path`로 온 요청마다 `handler`가 답한다. 나중에 정한 것이 앞선다. */
export const handleWith = (path: Path, handler: Handler) => {
  handlers.unshift({ path, handler })
}

export const sentRequests = (): readonly SentRequest[] => sent

export const resetAuthServer = () => {
  sent = []
  answers = []
  handlers = []
}

const waitForTimeout = (config: InternalAxiosRequestConfig) =>
  new Promise<never>((_, reject) => {
    const { timeout } = config
    if (!timeout) return
    setTimeout(
      () => reject(new AxiosError(`timeout of ${timeout}ms exceeded`, AxiosError.ECONNABORTED, config)),
      timeout,
    )
  })

const answerTo = (url: string, request: SentRequest) => {
  const isAnswered = ({ path }: { path: Path }) => matches(path, request.method, url)
  const index = answers.findIndex(isAnswered)
  if (index === -1) return handlers.find(isAnswered)?.handler(request)
  const [{ answer }] = answers.splice(index, 1)
  return typeof answer === 'function' ? answer(request) : answer
}

const fakeAdapter: AxiosAdapter = async (config) => {
  const request: SentRequest = {
    method: (config.method ?? 'get').toUpperCase(),
    url: axios.getUri(config),
    body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
    headers: Object.fromEntries(Object.entries(config.headers.toJSON()).map(([name, value]) => [name.toLowerCase(), value])),
    withCredentials: config.withCredentials === true,
  }
  sent.push(request)

  const answer = await answerTo(config.url ?? '', request)
  if (answer === undefined) throw new Error(`답을 정하지 않은 요청입니다: ${config.url}`)
  if (answer === NO_ANSWER) return waitForTimeout(config)

  const response: AxiosResponse = {
    status: answer.status,
    statusText: '',
    data: answer.body === undefined ? '' : JSON.stringify(answer.body),
    headers: {},
    config,
  }
  if (config.validateStatus?.(answer.status) ?? true) return response
  throw new AxiosError(
    `Request failed with status code ${answer.status}`,
    AxiosError.ERR_BAD_RESPONSE,
    config,
    undefined,
    response,
  )
}

/** axios 인스턴스는 만들 때의 기본값을 베끼므로 `src/api/`를 불러오기 전에 부른다. */
export const installAuthServer = () => {
  axios.defaults.adapter = fakeAdapter
}
