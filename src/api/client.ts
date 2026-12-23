import axios from 'axios'

/** 로그인이 필요 없는 요청을 보낸다. */
const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
})

export default apiClient
