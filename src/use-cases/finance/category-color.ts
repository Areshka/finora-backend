/** How many colours the web app's palette holds; a category keeps the number of one. */
export const CATEGORY_COLORS = 18

/** The colour the account uses least; of equal ones, the first. */
export const freeColor = (taken: number[]): number => {
  const uses = Array.from({ length: CATEGORY_COLORS }, () => 0)
  for (const color of taken) uses[color - 1]! += 1

  return uses.indexOf(Math.min(...uses)) + 1
}
