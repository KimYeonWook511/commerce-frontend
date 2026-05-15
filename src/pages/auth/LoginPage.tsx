import { motion } from 'framer-motion'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import Button from '../../components/ui/Button'
import Card from '../../components/ui/Card'
import Input from '../../components/ui/Input'
import { useLogin } from '../../hooks/useAuth'

interface LoginForm {
  email: string
  password: string
}

export default function LoginPage() {
  const login = useLogin()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>()

  const onSubmit = async (data: LoginForm) => {
    login(data.email)
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="w-full max-w-sm"
      >
        <div className="text-center mb-8">
          <Link to="/" className="text-2xl font-bold tracking-widest">
            NOEY
          </Link>
        </div>
        <Card className="p-8">
          <h1 className="text-xl font-semibold mb-6">로그인</h1>
          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
              label="이메일"
              type="email"
              placeholder="이메일을 입력하세요"
              error={errors.email?.message}
              {...register('email', { required: '이메일을 입력해주세요' })}
            />
            <Input
              label="비밀번호"
              type="password"
              placeholder="비밀번호를 입력하세요"
              error={errors.password?.message}
              {...register('password', { required: '비밀번호를 입력해주세요' })}
            />
            <Button type="submit" loading={isSubmitting} className="w-full mt-2">
              로그인
            </Button>
          </form>
        </Card>
        <p className="text-center text-sm text-(--color-muted) mt-6">
          아직 계정이 없으신가요?{' '}
          <Link to="/signup" className="text-(--color-primary) font-medium hover:underline">
            회원가입
          </Link>
        </p>
      </motion.div>
    </div>
  )
}
