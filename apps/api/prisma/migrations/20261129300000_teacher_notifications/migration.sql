-- Saved teacher alerts (visits and visitor comments) for the history list.
CREATE TABLE "TeacherNotification" (
  "id" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "count" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TeacherNotification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TeacherNotification_createdAt_id_idx" ON "TeacherNotification"("createdAt", "id");
