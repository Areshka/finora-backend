-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "color" INTEGER NOT NULL DEFAULT 1;

-- Each account's categories take the colours in the order of its list, as they were shown
UPDATE "categories" AS category
SET "color" = (ranked."place" - 1) % 18 + 1
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "userId" ORDER BY "position", "id") AS "place"
  FROM "categories"
) AS ranked
WHERE category."id" = ranked."id";
