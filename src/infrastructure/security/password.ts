import { randomBytes, scrypt, ScryptOptions, timingSafeEqual } from 'crypto'

// OWASP recommendation for scrypt
const COST = { N: 2 ** 17, r: 8, p: 1 }
const KEY_LENGTH = 64
const SALT_LENGTH = 16

const derive = (
  password: string,
  salt: Buffer,
  { N, r, p }: Required<Pick<ScryptOptions, 'N' | 'r' | 'p'>>,
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    // Node refuses the cost above unless the memory limit is raised
    const options = { N, r, p, maxmem: 256 * N * r }

    scrypt(password, salt, KEY_LENGTH, options, (error, key) =>
      error ? reject(error) : resolve(key),
    )
  })

/** `scrypt$N$r$p$salt$key`, so the cost can be raised without breaking stored passwords. */
export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(SALT_LENGTH)
  const key = await derive(password, salt, COST)

  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64'), key.toString('base64')].join(
    '$',
  )
}

export const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  const [, N, r, p, salt, key] = stored.split('$')
  const expected = Buffer.from(key, 'base64')
  const actual = await derive(password, Buffer.from(salt, 'base64'), {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  })

  return expected.length === actual.length && timingSafeEqual(expected, actual)
}
