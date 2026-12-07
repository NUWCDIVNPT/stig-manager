import Material from '@primeuix/themes/material'
import { definePreset } from '@primevue/themes'
import { showGridCopyMenu } from './shared/lib/gridCopyMenu.js'

export const BluePreset = definePreset(Material, {
  semantic: {
    primary: {
      50: '#eff6ff',
      100: '#dbeafe',
      200: '#bfdbfe',
      300: '#93c5fd',
      400: '#60a5fa',
      500: '#3b82f6',
      600: '#2563eb',
      700: '#1d4ed8',
      800: '#1e40af',
      900: '#1e3a8a',
      950: '#172554',
    },
  },
  components: {
    // The selected button of a SelectButton takes the grid's selected-row
    // colours, so "selected" reads the same across the app.
    togglebutton: {
      root: {
        checkedColor: '{highlight.color}',
        checkedBorderColor: '{primary.color}',
      },
      colorScheme: {
        light: { root: { checkedBackground: '{highlight.background}' } },
        dark: { root: { checkedBackground: '{highlight.background}' } },
      },
    },
  },
})

export const MyPrimeVuePT = {
  Select: {
    root: { style: 'background-color: var(--color-background-light); border-color: var(--color-border-default); width: 100%' },
    label: { style: 'padding: 6px 10px; font-size: var(--text-md); color: var(--color-text-primary)' },
    option: { style: 'color: var(--color-text-primary)' },
  },
  DataTable: {
    // Every body row opens the app-level GridCopyMenu on right-click. The
    // BodyRow instance exposes its record and, two parents up, the DataTable
    // (the same path PrimeVue's BodyRow uses internally).
    bodyRow: ({ instance }) => ({
      onContextmenu: event => showGridCopyMenu(event, instance.rowData, instance.$parentInstance?.$parentInstance),
    }),
  },
}
