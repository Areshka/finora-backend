import { join } from 'path'
import { Worker } from 'worker_threads'

import type { ReaderInput, ReaderOutput } from './statement-reader.worker'

// A statement of 10,000 operations unpacks to about 11 MB and is read within 150 MB of memory
const MAX_UNPACKED_BYTES = 30 * 1024 * 1024
const MAX_HEAP_MB = 256
const TIMEOUT_MS = 30_000

/** The file unpacks to more than is allowed, or reading it takes more memory than that. */
export class StatementTooLargeError extends Error {}

/**
 * The rows of one sheet, read in a separate thread with its own memory limit. A file of a few
 * kilobytes can describe a table of billions of cells; it then ends that thread, not the API.
 */
export const readStatementRows = (file: Buffer, sheet: string): Promise<unknown[][]> =>
  new Promise((resolve, reject) => {
    const workerData: ReaderInput = { file, sheet, maxUnpackedBytes: MAX_UNPACKED_BYTES }
    const worker = new Worker(join(__dirname, 'statement-reader.worker.js'), {
      workerData,
      resourceLimits: { maxOldGenerationSizeMb: MAX_HEAP_MB },
    })
    const timer = setTimeout(() => finish(() => reject(new StatementTooLargeError())), TIMEOUT_MS)

    const finish = (settle: () => void): void => {
      clearTimeout(timer)
      void worker.terminate()
      settle()
    }

    worker
      .once('message', (output: ReaderOutput) =>
        finish(() =>
          'rows' in output ? resolve(output.rows) : reject(new StatementTooLargeError()),
        ),
      )
      .once('error', (error: Error & { code?: string }) =>
        finish(() =>
          reject(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new StatementTooLargeError() : error),
        ),
      )
      // Settles nothing after a message or an error: only a thread that ended without a word
      .once('exit', () => finish(() => reject(new Error('The statement was not read'))))
  })
