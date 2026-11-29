ALTER TABLE "Users"
    ADD COLUMN IF NOT EXISTS "sessionVersion" integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "resetPasswordAttempts" integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS password_reset_limits (
    "key" text NOT NULL,
    "windowStart" timestamptz NOT NULL,
    count integer NOT NULL CHECK (count > 0),
    PRIMARY KEY ("key", "windowStart")
);

CREATE TABLE IF NOT EXISTS lesson_practices (
    "bookingId" uuid PRIMARY KEY REFERENCES "Bookings"(id) ON DELETE RESTRICT,
    notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
    "createdAt" timestamptz NOT NULL,
    "updatedAt" timestamptz NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS reviews_student_tutor_unique ON "Reviews" ("studentId", "tutorId");

CREATE UNIQUE INDEX IF NOT EXISTS bookings_active_tutor_start_unique
    ON "Bookings" ("tutorId", "lessonDate", "startTime")
    WHERE status IN ('pending', 'confirmed', 'completed');

UPDATE "Users"
SET "isSetupComplete" = true
WHERE role = 'tutor' AND "isSetupComplete" IS DISTINCT FROM true
  AND NULLIF(btrim("identityNumber"), '') IS NOT NULL
  AND NULLIF(btrim("phoneNumber"), '') IS NOT NULL
  AND EXISTS (SELECT 1 FROM "Tutors" WHERE "Tutors"."userId" = "Users".id);
