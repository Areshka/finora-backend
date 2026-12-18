import { Readable } from 'stream'
import { parentPort, workerData } from 'worker_threads'

import { readSheet } from 'read-excel-file/node'
import { type Entry, Parse } from 'unzipper-esm'

export interface ReaderInput {
  file: Uint8Array
  sheet: string
  /** The most bytes the files inside the `.xlsx` may unpack to, together. */
  maxUnpackedBytes: number
}

export type ReaderOutput = { rows: unknown[][] } | { tooLarge: true }

/**
 * Unpacks the file and only counts, so that a small file cannot turn into a huge one. It uses
 * the unzipper of `read-excel-file`, so both see the same entries.
 */
const fitsUnpacked = (file: Buffer, limit: number): Promise<boolean> =>
  new Promise((resolve, reject) => {
    const entries: Promise<void>[] = []
    let size = 0

    Readable.from([file])
      .pipe(Parse())
      .on('error', reject)
      .on('entry', (entry: Entry) => {
        entries.push(
          new Promise((done) => {
            entry
              .on('data', (chunk: Buffer) => {
                size += chunk.length
                if (size > limit) resolve(false)
              })
              .on('error', reject)
              .on('finish', done)
          }),
        )
      })
      .on('finish', () => void Promise.all(entries).then(() => resolve(size <= limit)))
  })

const read = async ({ file, sheet, maxUnpackedBytes }: ReaderInput): Promise<ReaderOutput> => {
  const buffer = Buffer.from(file.buffer, file.byteOffset, file.byteLength)

  if (!(await fitsUnpacked(buffer, maxUnpackedBytes))) {
    return { tooLarge: true }
  }

  return { rows: await readSheet(buffer, sheet) }
}

// A failure is left unhandled on purpose: it reaches the parent as the `error` of the worker
void read(workerData as ReaderInput).then((output) => parentPort?.postMessage(output))
