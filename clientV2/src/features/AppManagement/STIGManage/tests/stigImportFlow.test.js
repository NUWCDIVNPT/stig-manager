import { fireEvent, render, screen, within } from '@testing-library/vue'
import { flushPromises } from '@vue/test-utils'
import JSZip from 'jszip'
import PrimeVue from 'primevue/config'
import Tooltip from 'primevue/tooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import GlobalNotifications from '../../../../components/global/GlobalNotifications.vue'
import { useNotifications } from '../../../../shared/composables/useNotifications.js'
import { fetchStigsAdmin, importStigFile } from '../api/stigsAdminApi.js'
import STIGManage from '../components/STIGManage.vue'

vi.mock('../api/stigsAdminApi.js', () => ({
  fetchStigsAdmin: vi.fn(),
  importStigFile: vi.fn(),
}))

vi.mock('../components/StigList.vue', () => ({
  default: { template: '<button @click="$emit(\'import\')">Import STIGs</button>' },
}))

// The page, its dialog and the notification card, driven the way a user would
describe('stig import flow', () => {
  let router
  let uploads

  beforeEach(async () => {
    localStorage.clear()
    vi.mocked(fetchStigsAdmin).mockReset().mockResolvedValue([])
    // Each upload waits until the test answers it; aborting rejects it, like fetch
    uploads = []
    vi.mocked(importStigFile).mockReset().mockImplementation((_blob, filename, clobber, signal) =>
      new Promise((resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        uploads.push({ filename, clobber, signal, resolve, reject })
      }))

    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/stigs', name: 'admin-stigs', component: STIGManage },
        { path: '/other', name: 'other', component: { template: '<p>Other page</p>' } },
      ],
    })
    await router.push('/stigs')
    render({ render: () => [h(RouterView), h(GlobalNotifications)] }, {
      global: { plugins: [PrimeVue, router], directives: { tooltip: Tooltip }, stubs: { transition: false } },
    })
    await flushPromises()

    return async () => {
      // The import outlives the page, so finish it before the next test
      for (const upload of uploads) {
        upload.reject(new Error('test over'))
      }
      vi.mocked(importStigFile).mockResolvedValue({ action: 'inserted' })
      await flushPromises()
      const { notifications, remove } = useNotifications()
      for (const { id } of [...notifications]) {
        remove(id)
      }
    }
  })

  const file = (name, content = 'x') => new File([content], name)
  const dialog = () => screen.queryByRole('dialog')
  const dialogClosed = () => vi.waitFor(() => expect(dialog()).toBeNull())
  const card = () => document.querySelector('.notification-card')
  const click = async (name, scope = screen) => {
    await fireEvent.click(scope.getByRole('button', { name }))
    await flushPromises()
  }
  const inDialog = () => within(dialog())

  async function openAndPick(...files) {
    await click('Import STIGs')
    await pick(...files)
  }
  async function pick(...files) {
    await fireEvent.change(document.querySelector('input[type="file"]'), { target: { files } })
    await flushPromises()
  }
  async function importFiles(...names) {
    await openAndPick(...names.map(name => file(name)))
    await click(/^Import/, inDialog())
  }
  async function answer(index, result = { action: 'inserted', revisionStr: 'V1R1' }) {
    uploads[index].resolve(result)
    await flushPromises()
  }

  it('uploads each file in turn, shows the totals and reloads the STIG list', async () => {
    await importFiles('a.xml', 'b.xml', 'c.xml')
    expect(uploads.map(u => u.filename)).toEqual(['a.xml'])
    await answer(0)
    expect(uploads.map(u => u.filename)).toEqual(['a.xml', 'b.xml'])
    await answer(1, { action: 'preserved', revisionStr: 'V1R1' })
    uploads[2].reject(new Error('bad file'))
    expect(fetchStigsAdmin).toHaveBeenCalledTimes(1)
    await flushPromises()

    expect(dialog()).toHaveTextContent('3 / 3 processed')
    expect(dialog()).toHaveTextContent('1 inserted')
    expect(dialog()).toHaveTextContent('0 replaced')
    expect(dialog()).toHaveTextContent('1 preserved')
    expect(dialog()).toHaveTextContent('1 failed')
    expect(dialog()).toHaveTextContent('Done')
    expect(fetchStigsAdmin).toHaveBeenCalledTimes(2)
  })

  it('ignores duplicate and unsupported files, and says so', async () => {
    await openAndPick(file('a.xml'), file('a.xml'), file('notes.txt'))
    expect(inDialog().getByRole('button', { name: 'Import' })).toBeEnabled()
    expect(dialog()).toHaveTextContent('1 unsupported file ignored')
    await pick(file('b.zip'))
    expect(inDialog().getByRole('button', { name: 'Import 2 files' })).toBeEnabled()
    expect(dialog()).not.toHaveTextContent('unsupported')
  })

  it('clears the picked files and the note', async () => {
    await openAndPick(file('a.xml'), file('notes.txt'))
    await click('Clear all', inDialog())
    expect(inDialog().getByRole('button', { name: 'Import' })).toBeDisabled()
    expect(dialog()).not.toHaveTextContent('unsupported')
  })

  it('accepts files dropped anywhere on the dialog, but only while picking', async () => {
    await click('Import STIGs')
    const drop = async (name) => {
      await fireEvent.drop(document.querySelector('.modal-body'), { dataTransfer: { files: [file(name)] } })
      await flushPromises()
    }
    await drop('a.xml')
    await click('Import', inDialog())
    await drop('b.xml')
    expect(dialog()).toHaveTextContent('0 / 1 processed')
  })

  it('starts over after Cancel', async () => {
    await openAndPick(file('a.xml'), file('notes.txt'))
    await click('Cancel', inDialog())
    await dialogClosed()
    await click('Import STIGs')
    expect(inDialog().getByRole('button', { name: 'Import' })).toBeDisabled()
    expect(dialog()).not.toHaveTextContent('unsupported')
  })

  it('starts over when opened after a finished import', async () => {
    await importFiles('a.xml')
    await answer(0)
    await click('Close', within(dialog().querySelector('.modal-footer')))
    await dialogClosed()
    await click('Import STIGs')
    expect(inDialog().getByRole('button', { name: 'Import' })).toBeDisabled()
  })

  it('sends and remembers Replace existing Revisions', async () => {
    await openAndPick(file('a.xml'))
    await fireEvent.click(inDialog().getByRole('checkbox'))
    await click('Import', inDialog())
    expect(uploads[0].clobber).toBe(true)
    await answer(0)
    await click('Close', within(dialog().querySelector('.modal-footer')))
    await dialogClosed()
    await click('Import STIGs')
    expect(inDialog().getByRole('checkbox')).toBeChecked()
    expect(localStorage.getItem('stigImportClobber')).toBe('true')
  })

  it('pauses after the current file and resumes', async () => {
    await importFiles('a.xml', 'b.xml')
    await click('Pause', inDialog())
    expect(dialog()).toHaveTextContent('Pausing')
    await answer(0)
    expect(dialog()).toHaveTextContent('Paused')
    expect(uploads).toHaveLength(1)
    await click('Resume', inDialog())
    expect(uploads).toHaveLength(2)
  })

  it.each([
    ['Stop', () => click('Stop', inDialog())],
    ['the close button', () => click('Close', inDialog())],
  ])('stops the import from %s, without a card', async (_name, stop) => {
    await importFiles('a.xml', 'b.xml')
    await stop()
    expect(uploads[0].signal.aborted).toBe(true)
    expect(uploads).toHaveLength(1)
    await dialogClosed()
    expect(card()).toBeNull()
    expect(fetchStigsAdmin).toHaveBeenCalledTimes(2)
  })

  it('stops a paused import', async () => {
    await importFiles('a.xml', 'b.xml')
    await click('Pause', inDialog())
    await answer(0)
    await click('Stop', inDialog())
    expect(uploads).toHaveLength(1)
    expect(fetchStigsAdmin).toHaveBeenCalledTimes(2)
  })

  it('ends a stopped import that was paused while its zip was still unpacking', async () => {
    let finishUnpacking
    const unpack = vi.spyOn(JSZip, 'loadAsync').mockReturnValue(new Promise((resolve) => {
      finishUnpacking = () => resolve(new JSZip().file('a.xml', 'x'))
    }))
    await importFiles('library.zip')
    await click('Stop', inDialog())
    await dialogClosed()
    await click('Import STIGs')
    await click('Pause', inDialog())
    finishUnpacking()
    await flushPromises()
    unpack.mockRestore()

    expect(dialog()).toHaveTextContent('Stopped')
    expect(uploads).toHaveLength(0)
    expect(fetchStigsAdmin).toHaveBeenCalledTimes(2)
  })

  it('closes on Escape while picking, but not while importing', async () => {
    await click('Import STIGs')
    await fireEvent.keyDown(document, { code: 'Escape' })
    await flushPromises()
    await dialogClosed()

    await importFiles('a.xml')
    await fireEvent.keyDown(document, { code: 'Escape' })
    await flushPromises()
    expect(dialog()).not.toBeNull()
    expect(uploads[0].signal.aborted).toBe(false)
  })

  it.each(['Run in Background', 'Minimize'])('keeps importing on a card after %s', async (button) => {
    await importFiles('a.xml', 'b.xml')
    await click(button, inDialog())
    await dialogClosed()
    expect(card()).toHaveTextContent('Importing STIGs')
    expect(card()).toHaveTextContent('0 / 2 files')
    expect(card()).toHaveTextContent('a.xml')
    await click('Pause', within(card()))
    expect(card()).toHaveTextContent('STIG Import Paused')
    await click('Resume', within(card()))
    await answer(0)
    await answer(1)
    expect(card()).toHaveTextContent('STIG Import Complete')
    expect(card()).toHaveTextContent('2 files processed')
    expect(fetchStigsAdmin).toHaveBeenCalledTimes(2)
  })

  it('opens the running import from the page, and drops the card', async () => {
    await importFiles('a.xml', 'b.xml')
    await click('Run in Background', inDialog())
    await dialogClosed()
    await click('Import STIGs')
    expect(card()).toBeNull()
    expect(dialog()).toHaveTextContent('0 / 2 processed')
  })

  it('shows the results from the card, then starts over next time', async () => {
    await importFiles('a.xml')
    await click('Run in Background', inDialog())
    await dialogClosed()
    await answer(0)
    await click('View Results', within(card()))
    expect(card()).toBeNull()
    expect(dialog()).toHaveTextContent('1 / 1 processed')
    await click('Close', within(dialog().querySelector('.modal-footer')))
    await dialogClosed()
    await click('Import STIGs')
    expect(inDialog().getByRole('button', { name: 'Import' })).toBeDisabled()
  })

  it('shows the results from the card on another page', async () => {
    await importFiles('a.xml')
    await click('Run in Background', inDialog())
    await router.push('/other')
    await answer(0)
    await click('View Results', within(card()))
    await vi.waitFor(() => expect(dialog()).toHaveTextContent('1 / 1 processed'))
    expect(router.currentRoute.value.name).toBe('admin-stigs')
  })

  it('moves a running import to a card when the user leaves the page', async () => {
    await importFiles('a.xml', 'b.xml')
    await router.push('/other')
    await flushPromises()
    expect(card()).toHaveTextContent('Importing STIGs')
    expect(uploads[0].signal.aborted).toBe(false)
    await router.push('/stigs')
    await flushPromises()
    await dialogClosed()
  })

  it('follows the file being processed again after the user scrolled away in the last import', async () => {
    const files = Array.from({ length: 40 }, (_, i) => `f${i}.xml`)
    const scroller = () => dialog().querySelector('.p-virtualscroller')
    await importFiles(...files)
    Object.defineProperty(scroller(), 'clientHeight', { value: 100 })
    scroller().scrollTop = 900
    await fireEvent.scroll(scroller())
    await click('Stop', inDialog())
    await dialogClosed()

    uploads = []
    await importFiles(...files)
    Object.defineProperty(scroller(), 'clientHeight', { value: 100 })
    for (let i = 0; i < 9; i++) {
      await answer(i)
    }
    expect(scroller().scrollTop).toBeGreaterThan(0)
  })

  it('does not reopen the picker when the user leaves and comes back', async () => {
    await openAndPick(file('a.xml'))
    await router.push('/other')
    await router.push('/stigs')
    await flushPromises()
    await dialogClosed()
  })
})
