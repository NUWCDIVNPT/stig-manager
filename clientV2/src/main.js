import PrimeVue from 'primevue/config'
import Tooltip from 'primevue/tooltip'
import { createApp, h } from 'vue'
import App from './App.vue'
import { setupOidcHandler } from './auth/useOidcWorker.js'
import { setupStateHandler } from './auth/useStateWorker.js'
import { BluePreset, MyPrimeVuePT } from './primevueTheme.js'
import router from './router'
import { api, configureApiSpec, configureAuth } from './shared/api/apiClient.js'

import { useGlobalError } from './shared/composables/useGlobalError.js'
import { useGlobalAppStore } from './shared/stores/globalAppStore.js'
import 'primeicons/primeicons.css'
import './style.css'

// this is a dark mode override — in the future we may want to make this dynamic based on user preference?
if (typeof document !== 'undefined') {
  document.documentElement.classList.add('app-dark')
}

try {
  // Initialize apiClient with the OIDC worker token accessor
  configureAuth({
    getToken: () => STIGMAN.oidcWorker.token,
  })

  const app = createApp(App)

  // Global Error Handler
  const { triggerError } = useGlobalError()
  app.config.errorHandler = (err, instance, info) => {
    console.error('Unhandled Global Error:', err, info)
    triggerError(err)
  }
  // Errors outside Vue's reach (timers, listeners, un-awaited promises); legacy parity.
  window.addEventListener('error', (e) => {
    if (!/ResizeObserver loop/.test(e.message)) {
      triggerError(e)
    }
  })
  window.addEventListener('unhandledrejection', (e) => {
    if (e.reason?.name !== 'AbortError') {
      triggerError(e.reason)
    }
  })
  // Route guard and lazy route load errors; without a listener vue-router only logs them
  router.onError(err => triggerError(err))

  const globalAppState = useGlobalAppStore()
  globalAppState.setUser(STIGMAN.curUser)

  // Fetch API spec and config together; op/configuration by path since apiCall needs the spec first
  const [spec, apiConfig] = await Promise.all([
    api.get('/op/definition'),
    api.get('/op/configuration'),
  ])
  configureApiSpec(spec)

  // Classification lives in op/configuration, not Env.js; set before mount since the banner reads it once
  globalAppState.setClassification(apiConfig?.classification)

  app.use(PrimeVue, {
    theme: {
      preset: BluePreset,
      options: {
      // Use the presence of .app-dark on <html> to enable dark mode
        darkModeSelector: '.app-dark',
      },
    },
    pt: MyPrimeVuePT,
  })

  // Register the PrimeVue tooltip directive globally so components can use
  // `v-tooltip` (and the HelpIcon component) without re-importing it.
  app.directive('tooltip', Tooltip)

  app.use(router)
  app.provide('worker', STIGMAN.oidcWorker)
  setupStateHandler() // set up state worker message handling
  setupOidcHandler() // set up OIDC worker message handling
  app.mount('#app')
}
// catch all for any errors
catch (err) {
  const apiErrApp = createApp({
    render: () => h('div', { style: 'padding:24px;' }, `Bootstrap failed.${err}`),
  })
  apiErrApp.mount('#app')
}
