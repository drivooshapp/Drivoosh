ALTER TABLE "Notifications"
    ADD COLUMN IF NOT EXISTS recipient varchar(7) NOT NULL DEFAULT 'tutor',
    ADD COLUMN IF NOT EXISTS "readAt" timestamptz,
    ADD COLUMN IF NOT EXISTS "eventKey" uuid;

-- Cast to text so this backfill does not use an uncommitted ENUM label.
UPDATE "Notifications" SET recipient = 'student'
WHERE type::text = 'AVAILABILITY_CANCELLATION' AND recipient = 'tutor';
UPDATE "Notifications" SET "readAt" = "updatedAt"
WHERE "readAt" IS NULL AND status = 'resolved'
    AND type::text NOT IN ('BOOKING_REQUESTED', 'PENDING_LESSON_FORM', 'STUDENT_QUIT_PENDING_GOALS');

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_recipient_valid' AND conrelid = '"Notifications"'::regclass) THEN
        ALTER TABLE "Notifications" ADD CONSTRAINT notifications_recipient_valid
            CHECK (recipient IN ('student', 'tutor'));
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_unique_event_key ON "Notifications" ("eventKey");
CREATE INDEX IF NOT EXISTS notifications_student_inbox ON "Notifications" ("studentId", recipient, "createdAt");
CREATE INDEX IF NOT EXISTS notifications_tutor_inbox ON "Notifications" ("tutorId", recipient, "createdAt");
ALTER TYPE "enum_Notifications_type" ADD VALUE IF NOT EXISTS 'BOOKING_REQUESTED';
ALTER TYPE "enum_Notifications_type" ADD VALUE IF NOT EXISTS 'STUDENT_CANCELLED';
ALTER TYPE "enum_Notifications_type" ADD VALUE IF NOT EXISTS 'STUDENT_JOINED';
ALTER TYPE "enum_Notifications_type" ADD VALUE IF NOT EXISTS 'STUDENT_LEFT';
ALTER TYPE "enum_Notifications_type" ADD VALUE IF NOT EXISTS 'BOOKING_CONFIRMED';
ALTER TYPE "enum_Notifications_type" ADD VALUE IF NOT EXISTS 'TUTOR_CANCELLED';
ALTER TYPE "enum_Notifications_type" ADD VALUE IF NOT EXISTS 'TUTOR_DECLINED';
ALTER TYPE "enum_Notifications_type" ADD VALUE IF NOT EXISTS 'BOOKING_EXPIRED';

-- During rollout, the previous server can still insert availability cancellations.
CREATE OR REPLACE FUNCTION assign_notification_recipient() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.recipient := CASE WHEN NEW.type::text IN (
        'AVAILABILITY_CANCELLATION', 'BOOKING_CONFIRMED', 'TUTOR_CANCELLED', 'TUTOR_DECLINED', 'BOOKING_EXPIRED'
    ) THEN 'student' ELSE 'tutor' END;
    RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER notifications_assign_recipient
    BEFORE INSERT OR UPDATE OF type ON "Notifications"
    FOR EACH ROW EXECUTE FUNCTION assign_notification_recipient();
