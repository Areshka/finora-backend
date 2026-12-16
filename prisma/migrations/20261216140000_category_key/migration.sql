-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "key" TEXT;

-- The starting categories are still recognised after a rename
UPDATE "categories" SET "key" = "name" WHERE "name" IN (
  'Продукти',
  'Комунальні',
  'Автомобіль',
  'Дитина',
  'Оренда / Іпотека',
  'Інтернет та зв''язок',
  'Підписки',
  'Кредити / Борги',
  'Здоров''я та аптека',
  'Одяг та взуття',
  'Розваги та відпочинок',
  'Краса та догляд',
  'Дім та побут',
  'Подарунки',
  'Накопичення',
  'Непередбачені витрати',
  'Тварини'
);
