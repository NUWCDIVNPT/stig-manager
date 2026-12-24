import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useGlobalError } from '../../../shared/composables/useGlobalError.js'
import { useImportWizard } from '../composables/useImportWizard.js'

const parser = vi.hoisted(() => ({ startParsing: vi.fn() }))

vi.mock('../composables/useFileParsing.js', () => ({
  useFileParsing: () => ({
    ...parser,
    parseResults: parser.parseResults,
    allowNewObjects: { value: true },
    reset: vi.fn(),
  }),
}))
vi.mock('../composables/useFileQueue.js', () => ({
  useFileQueue: () => ({ sourceFiles: parser.sourceFiles, reset: vi.fn() }),
}))
vi.mock('../composables/useImportCollection.js', () => ({
  useImportCollection: () => ({ loadCollection: vi.fn(), reset: vi.fn() }),
}))
vi.mock('../composables/useImportOptions.js', () => ({
  useImportOptions: () => ({ restoreCollectionDefaults: vi.fn(), reset: vi.fn() }),
}))
vi.mock('../composables/useImportExecution.js', () => ({
  useImportExecution: () => ({ reset: vi.fn() }),
}))

const { error, clearError } = useGlobalError()

beforeEach(() => {
  vi.clearAllMocks()
  clearError()
  parser.sourceFiles = ref([new File(['<CHECKLIST/>'], 'a.ckl')])
  parser.parseResults = ref({ errors: [], hasDuplicates: false })
  parser.startParsing.mockResolvedValue()
})

describe('useImportWizard parsing', () => {
  it('reports a failed parse and goes back to the file list with the files kept', async () => {
    parser.startParsing.mockRejectedValue(new Error('HTTP 500'))
    const wizard = useImportWizard({ collectionId: '1' })

    await wizard.advanceFromFileQueue()

    expect(error.value?.message).toBe('HTTP 500')
    expect(wizard.step.value).toBe('fileQueue')
    expect(parser.sourceFiles.value).toHaveLength(1)
  })

  it('parses on the next Continue after a failure', async () => {
    parser.startParsing.mockRejectedValueOnce(new Error('HTTP 500'))
    const wizard = useImportWizard({ collectionId: '1' })

    await wizard.advanceFromFileQueue()
    await wizard.advanceFromFileQueue()

    expect(wizard.step.value).toBe('preview')
  })

  it('goes back to the file list when a large batch fails after confirmation', async () => {
    parser.sourceFiles.value = Array.from({ length: 250 }, (_, i) => new File([''], `${i}.ckl`))
    parser.startParsing.mockRejectedValue(new Error('HTTP 500'))
    const wizard = useImportWizard({ collectionId: '1' })

    await wizard.advanceFromFileQueue()
    expect(wizard.awaitingParseConfirmation.value).toBe(true)
    await wizard.confirmAndStartParsing()

    expect(wizard.step.value).toBe('fileQueue')
    expect(error.value?.message).toBe('HTTP 500')
  })
})
