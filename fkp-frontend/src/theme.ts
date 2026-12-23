// src/theme.ts
import { createTheme, Button, Input, Select, rem, Modal, Card } from '@mantine/core'
import type { CSSVariablesResolver, MantineColorsTuple } from '@mantine/core'

// Brand — indeks 0..9 = brand-50..900 (500 = #1C4D8D di indeks 5)
const brand: MantineColorsTuple = [
  '#F1F6FB', // 0 = 50
  '#E1ECF7', // 1 = 100
  '#C3D9EE', // 2 = 200
  '#94BADF', // 3 = 300
  '#4988C4', // 4 = 400
  '#1C4D8D', // 5 = 500
  '#174079', // 6 = 600
  '#133463', // 7 = 700
  '#0F2854', // 8 = 800
  '#0B1E40', // 9 = 900
]

// Secondary — 500 = #BDE8F5 di indeks 5
const secondary: MantineColorsTuple = [
  '#F9FDFE', // 0 = 50
  '#F2FBFD', // 1 = 100
  '#E9F7FC', // 2 = 200
  '#DDF3FA', // 3 = 300
  '#D0EEF8', // 4 = 400
  '#BDE8F5', // 5 = 500
  '#8FD0E6', // 6 = 600
  '#5FB5D3', // 7 = 700
  '#3A93B5', // 8 = 800
  '#276F8B', // 9 = 900
]

const dark: MantineColorsTuple = [
  '#E8EEF7', // 0 teks utama
  '#C5D0E0', // 1
  '#9AAAC2', // 2 teks dimmed
  '#6B7C98', // 3 placeholder
  '#2A3B5C', // 4 border
  '#1B2A47', // 5 hover
  '#0F1B33', // 6 card/input
  '#00081A', // 7 background halaman
  '#000614', // 8
  '#00040D', // 9
]

const FOCUS_COLOR = 'var(--mantine-color-brand-4)'

// Ukuran kontrol, sama dengan btn-sm/md/lg di index.css
const CONTROL = {
  xs: { height: rem(28), px: rem(10), fz: rem(12) },
  sm: { height: rem(32), px: rem(12), fz: rem(12) },
  md: { height: rem(40), px: rem(16), fz: rem(14) },
  lg: { height: rem(48), px: rem(24), fz: rem(16) },
  xl: { height: rem(56), px: rem(28), fz: rem(18) },
} as const

type ControlSize = keyof typeof CONTROL

const getSize = (size: unknown): ControlSize =>
  typeof size === 'string' && size in CONTROL ? (size as ControlSize) : 'md'

export const theme = createTheme({
  // ===== Warna =====
  primaryColor: 'brand',
  colors: { brand, secondary, dark },
  primaryShade: { light: 5, dark: 5 },
  autoContrast: true,
  black: '#0B1E40',
  white: '#ffffff',
  focusRing: 'auto',

  // ===== Radius (md = 8px = rounded-lg Tailwind) =====
  defaultRadius: 'md',
  radius: {
    xs: rem(2),
    sm: rem(4),
    md: rem(8),
    lg: rem(12),
    xl: rem(16),
  },

  // ===== Tipografi =====
  fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
  fontFamilyMonospace: "'JetBrains Mono', monospace",
  headings: {
    fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
    fontWeight: '600',
  },

  components: {
    // ===== Button: ukuran mengikuti btn-sm / btn-md / btn-lg =====
    Button: Button.extend({
      defaultProps: { size: 'md' },
      vars: (t, props) => {
        const s = CONTROL[getSize(props.size)]
        const root: Record<string, string> = {
          '--button-height': s.height,
          '--button-padding-x': s.px,
          '--button-fz': s.fz,
        }

        // Variant kustom: merah solid untuk aksi berbahaya
        if (props.variant === 'destructive') {
          root['--button-bg'] = t.colors.red[6]       // #e03131 (Mantine red-6)
          root['--button-hover'] = t.colors.red[7]
          root['--button-color'] = t.white
          root['--button-bd'] = 'calc(0.0625rem * var(--mantine-scale)) solid transparent'
        }

        return { root }
      },
      styles: {
        root: { fontWeight: 600 },
      },
    }),

    // ===== Input (juga dipakai TextInput, Select, NumberInput, dll.) =====
    Input: Input.extend({
      defaultProps: { size: 'md' },
      vars: (_theme, props) => {
        const s = CONTROL[getSize(props.size)]
        return {
          wrapper: {
            '--input-height': s.height,
            '--input-fz': s.fz,
            '--input-bd': 'var(--mantine-color-default-border)',
            '--input-bd-focus': FOCUS_COLOR,
          },
        }
      },
    }),

    // ===== Select: dropdown =====
    Select: Select.extend({
      defaultProps: {
        comboboxProps: { shadow: 'md', radius: 'md' },
      },
      styles: {
        dropdown: { borderColor: 'var(--mantine-color-default-border)' },
        option: { fontSize: rem(14) },
      },
    }),

    InputWrapper: Input.Wrapper.extend({
      defaultProps: {
        inputWrapperOrder: ['label', 'input', 'description', 'error'],
      },
      styles: {
        label: {
          fontSize: rem(14),
          fontWeight: 600,
          marginBottom: rem(6),
          color: 'light-dark(var(--mantine-color-gray-7), var(--mantine-color-gray-3))',
        },
        required: { color: 'var(--mantine-color-red-6)' },
        description: { fontSize: rem(12), marginBottom: rem(6) },
        error: { fontSize: rem(12), marginTop: rem(4) },
      },
    }),

    // ===== Card =====
    Card: Card.extend({
      defaultProps: {
        padding: 'lg',
        radius: 'md',
        withBorder: true,
        shadow: 'xs',
      },
      styles: {
        root: {
          backgroundColor: 'light-dark(var(--mantine-color-white), var(--mantine-color-dark-6))',
          borderColor: 'var(--mantine-color-default-border)',
          transition: 'box-shadow 150ms ease, transform 150ms ease',
        },
        section: {
          borderColor: 'var(--mantine-color-default-border)',
        },
      },
    }),

    // ===== Modal (opsional, supaya seragam dengan Card) =====
    Modal: Modal.extend({
      defaultProps: {
        centered: false,
        radius: 'md',
        overlayProps: { backgroundOpacity: 0.55, blur: 3 },
      },
      styles: {
        title: { fontWeight: 700, fontSize: rem(18) },
        header: { borderBottom: '1px solid var(--mantine-color-default-border)' },
      },
    }),
  },
})

export const cssVariablesResolver: CSSVariablesResolver = (t) => ({
  variables: {},
  light: {
    '--mantine-color-body': '#f9fafb',
    '--mantine-color-text': '#111827',
    '--mantine-color-dimmed': '#4b5563',
    '--app-surface': t.white,
  },
  dark: {
    '--app-surface': t.colors.dark[6],
  },
})