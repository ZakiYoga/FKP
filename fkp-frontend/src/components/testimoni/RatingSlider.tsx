import { useState, useRef, useCallback } from 'react'
import { Slider } from '@mantine/core'
import { motion, AnimatePresence } from 'framer-motion'
import { RATING_CONFIGS, getConfig, getTrackFillPercent } from './config'
import type { RatingSliderProps } from '@/types/slider'

export function RatingSlider({
  question = 'Seberapa puas Anda?',
  label = 'Pertanyaan 1',
  questionClassName = 'text-[14px] font-medium text-gray-800',
  onSubmit,
  onChange,
  defaultValue = null,
  readonly = false,
}: RatingSliderProps) {
  const [value, setValue] = useState<number | null>(defaultValue)
  const [submitted, setSubmitted] = useState(false)
  const sliderRef = useRef<number | null>(value)

  const cfg = getConfig(value)

  const handlePick = useCallback(
    (v: number) => {
      if (readonly || submitted) return
      sliderRef.current = v
      setValue(v)
      onChange?.(v)
    },
    [readonly, submitted, onChange],
  )

  const handleSubmit = () => {
    if (!value) return
    setSubmitted(true)
    onSubmit?.(value)
  }

  // ── Tampilan setelah submit ────────────────────────────────────────────────
  if (submitted && cfg) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col items-center gap-2 py-6 px-4 text-center"
      >
        <img
          src={cfg.image}
          alt={cfg.label}
          style={{ width: 48, height: 48, objectFit: 'contain' }}
        />
        <p className="text-[15px] font-medium mt-1">
          Terima kasih atas penilaian Anda!
        </p>
        <p className="text-sm text-gray-400">
          Anda memberikan{' '}
          <span className="font-medium" style={{ color: cfg.color }}>
            {cfg.label}
          </span>{' '}
          ({value}/5)
        </p>
      </motion.div>
    )
  }

  return (
    <div className="flex flex-col">
      {/* Header: label + pertanyaan + badge */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex-1">
          {label && (
            <p className="text-sm font-medium capitalize tracking-wide text-gray-600 dark:text-400 mb-1">
              {label}
            </p>
          )}
          {question && (
            <p className={`${questionClassName} leading-snug`}>{question}</p>
          )}
        </div>

        {/* Score badge */}
        <AnimatePresence mode="wait">
          {value !== null && cfg ? (
            <motion.div
              key="badge"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.2 }}
              className="flex items-baseline gap-0.75 rounded-full px-3 py-1 border"
              style={{
                borderColor: cfg.color + '55',
                color: cfg.color,
                flexShrink: 0,
              }}
            >
              <motion.span
                key={value}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="text-[18px] font-medium leading-none"
              >
                {value}
              </motion.span>
              <span className="text-[11px] text-gray-400">/5</span>
            </motion.div>
          ) : (
            <div className="w-13.5 h-7" />
          )}
        </AnimatePresence>
      </div>

      {/* Track + Nodes area */}
      <div className="relative h-10 sm:h-18 md:h-20 lg:h-22.5">

        {/* Track line — z-index: 1 */}
        <div
          className="absolute left-6.5 right-6.5 top-4 sm:top-5 md:top-7.5 z-10 h-1 overflow-hidden rounded-sm bg-[#DDDCD8] dark:bg-gray-700"
        >
          <motion.div
            animate={{ width: getTrackFillPercent(value) }}
            transition={{
              type: 'spring',
              stiffness: 300,
              damping: 30,
            }}
            className="h-[90%] rounded-none transition-colors duration-300"
            style={{
              backgroundColor: cfg?.color ?? 'var(--rating-track-color)',
            }}
          />
        </div>

        {/* Emoji nodes — z-index: 20, parent pointer-events: none agar drag tembus ke slider */}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between pointer-events-none">
          {RATING_CONFIGS.map((r) => {
            const isActive = value === r.value

            return (
              <div
                key={r.value}
                className="z-20 flex w-17.5 flex-col items-center gap-1 pointer-events-auto"
                onClick={() => handlePick(r.value)}
              >
                <motion.div
                  animate={{
                    backgroundColor: isActive ? r.color : 'var(--rating-node-bg)',
                    boxShadow: isActive
                      ? `0 0 0 4px ${r.glow}`
                      : '0 0 0 0px transparent',
                  }}
                  whileHover={!readonly && !isActive ? { scale: 1.1 } : {}}
                  transition={{ duration: 0.25 }}
                  className="flex h-[38px] w-[38px] sm:w-[48px] sm:h-[48px] md:w-[52px] md:h-[52px] lg:w-[60px] lg:h-[60px] cursor-pointer select-none items-center justify-center overflow-hidden rounded-full p-1.5 md:p-2 outline-none focus:outline-none focus:ring-0"
                  tabIndex={-1}
                >
                  <AnimatePresence mode="wait">
                    {isActive ? (
                      <motion.img
                        key={`img-active-${r.value}`}
                        src={r.image}
                        alt={r.label}
                        initial={{ scale: 0.65, opacity: 0.6 }}
                        animate={{
                          scale: [0.65, 1.18, 0.94, 1.05, 1],
                          opacity: 1,
                        }}
                        transition={{
                          type: 'spring',
                          stiffness: 400,
                          damping: 15,
                        }}
                        className="h-full w-full object-contain"
                        draggable={false}
                      />
                    ) : (
                      <motion.img
                        key={`img-inactive-${r.value}`}
                        src={r.image}
                        alt={r.label}
                        loading="eager"
                        fetchPriority="high"
                        className="h-full w-full object-contain grayscale bg-gray-300 dark:bg-gray-700 rounded-full md:p-1.5"
                        draggable={false}
                      />
                    )}
                  </AnimatePresence>
                </motion.div>

                {/* Label */}
                <div className="h-4.5 hidden sm:flex overflow-hidden">
                  <AnimatePresence>
                    {isActive && (
                      <motion.span
                        key={`label-${r.value}`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.25, ease: 'easeOut' }}
                        className="block whitespace-nowrap text-center text-[10px] font-semibold leading-4.5"
                        style={{ color: r.color }}
                      >
                        {r.label}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            )
          })}
        </div>

      </div>

      {/* Submit button — hanya muncul jika onSubmit diberikan */}
      {!readonly && onSubmit && (
        <AnimatePresence>
          {value !== null && (
            <motion.div
              key="submit"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="flex justify-center mt-3"
            >
              <motion.button
                type="button"
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleSubmit}
                className="px-6 py-2 rounded-lg text-white text-sm font-medium border-0 outline-none cursor-pointer"
                style={{ background: cfg?.color ?? '#888', transition: 'background 0.3s' }}
              >
                Kirim Penilaian
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </div>
  )
}