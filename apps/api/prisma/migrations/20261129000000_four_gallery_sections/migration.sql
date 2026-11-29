-- Consolidate the gallery into four sections:
--   onsite     مرسم الحضور   ← onsite, models
--   remote     مرسم عن بُعد  ← remote
--   pulse      نبض الفن      ← moments, projects, founding-day, national-day, any other category
--   creativity معرض الإبداع  ← featured, exhibitions
-- Artworks are moved, never deleted. The old categories are removed afterwards.

INSERT INTO "Category" ("id", "name", "slug", "sortOrder", "createdAt", "updatedAt") VALUES
  ('section_onsite', 'مرسم الحضور', 'onsite', 0, NOW(), NOW()),
  ('section_remote', 'مرسم عن بُعد', 'remote', 1, NOW(), NOW()),
  ('section_pulse', 'نبض الفن', 'pulse', 2, NOW(), NOW()),
  ('section_creativity', 'معرض الإبداع', 'creativity', 3, NOW(), NOW())
ON CONFLICT ("slug") DO UPDATE
  SET "name" = EXCLUDED."name", "sortOrder" = EXCLUDED."sortOrder", "updatedAt" = NOW();

UPDATE "Artwork"
SET "categoryId" = (SELECT "id" FROM "Category" WHERE "slug" = 'onsite')
WHERE "categoryId" IN (SELECT "id" FROM "Category" WHERE "slug" = 'models');

UPDATE "Artwork"
SET "categoryId" = (SELECT "id" FROM "Category" WHERE "slug" = 'creativity')
WHERE "categoryId" IN (SELECT "id" FROM "Category" WHERE "slug" IN ('featured', 'exhibitions'));

UPDATE "Artwork"
SET "categoryId" = (SELECT "id" FROM "Category" WHERE "slug" = 'pulse')
WHERE "categoryId" IN (SELECT "id" FROM "Category" WHERE "slug" NOT IN ('onsite', 'remote', 'pulse', 'creativity'));

DELETE FROM "Category" WHERE "slug" NOT IN ('onsite', 'remote', 'pulse', 'creativity');
