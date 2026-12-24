import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { MailWarning, X, Loader2 } from 'lucide-react'
import { useMyProfile } from '@/hooks/useProfile'
import { useSendVerification } from '@/hooks/useAuthRecovery'
import { useCooldown } from '@/hooks/useCooldown'
import { AUTH_EMAIL_RESEND_COOLDOWN_SECONDS } from '@/lib/constants'
import { retryAfterSeconds, verifyEmailCooldownKey } from '@/lib/cooldown'

// Halaman yang sudah punya status verifikasi sendiri atau butuh fokus penuh.
const SHOWN_PATHS = ['/dashboard', '/profile']


export function EmailVerificationBanner() {
  const { pathname } = useLocation()
  const { data: user } = useMyProfile()
  const send = useSendVerification()
  const [dismissed, setDismissed] = useState(false)

  const cooldown = useCooldown(
    user ? verifyEmailCooldownKey(user.email) : null,
  )

  if (!user || user.email_verified_at || dismissed) return null
  if (!SHOWN_PATHS.some((p) => pathname.startsWith(p))) return null

  const handleResend = async () => {
    if (send.isPending || cooldown.isCoolingDown) return

    try {
      await send.mutateAsync()
      cooldown.start(AUTH_EMAIL_RESEND_COOLDOWN_SECONDS)
    } catch (err) {
      // Toast error sudah ditampilkan oleh hook; ikuti waktu tunggu bila 429.
      const retry = retryAfterSeconds(err)
      if (retry) cooldown.start(retry)
    }
  }

  return (
    <div
      role="alert"
      className="
        mb-4 rounded-xl border
        border-amber-400 bg-amber-50
        p-4
        dark:border-amber-500/30 dark:bg-amber-500/10
      "
    >
      <div className="flex items-start gap-3">
        {/* Icon */}
        <div
          className="
            flex h-9 w-9 shrink-0 items-center justify-center
            rounded-lg bg-amber-100
            dark:bg-amber-500/15
          "
        >
          <MailWarning
            size={19}
            className="text-amber-700 dark:text-amber-400"
            aria-hidden="true"
          />
        </div>

        {/* Content */}
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
            Email Anda belum terverifikasi
          </h3>

          <p className="mt-1 text-sm leading-relaxed text-amber-900 dark:text-amber-100/80">
            Verifikasi{' '}
            <span className="font-semibold break-all">
              {user.email}
            </span>{' '}
            agar Anda dapat menerima notifikasi dan memakai fitur lupa
            password.
          </p>

          {/* Resend verification */}
          {!user.pending_email && (
            <div className="mt-3">
              <button
                type="button"
                onClick={handleResend}
                disabled={send.isPending || cooldown.isCoolingDown}
                className="
                  inline-flex items-center justify-center gap-2
                  rounded-lg px-3 py-2
                  text-xs font-semibold
                  bg-amber-600 text-white
                  hover:bg-amber-700
                  dark:bg-amber-500 dark:text-gray-950
                  dark:hover:bg-amber-400
                  transition-colors
                  disabled:cursor-not-allowed disabled:opacity-50
                  focus-visible:outline-2
                  focus-visible:outline-offset-2
                  focus-visible:outline-amber-500
                "
              >
                {send.isPending ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    Mengirim...
                  </>
                ) : cooldown.isCoolingDown ? (
                  `Kirim ulang dalam ${cooldown.remaining} dtk`
                ) : (
                  'Kirim ulang verifikasi'
                )}
              </button>
            </div>
          )}

          {/* Cooldown information */}
          {cooldown.isCoolingDown && (
            <p
              className="mt-2 text-xs text-amber-800 dark:text-amber-200/70"
              role="status"
            >
              Email dapat memerlukan beberapa menit untuk sampai.
              Periksa juga folder spam.
            </p>
          )}
        </div>

        {/* Dismiss button */}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Tutup pemberitahuan"
          className="
            flex h-7 w-7 shrink-0 items-center justify-center
            rounded-lg
            text-amber-700 hover:bg-amber-100
            dark:text-amber-300 dark:hover:bg-amber-500/20
            transition-colors
            focus-visible:outline-2
            focus-visible:outline-offset-2
            focus-visible:outline-amber-500
          "
        >
          <X size={17} />
        </button>
      </div>
    </div>
  )
}