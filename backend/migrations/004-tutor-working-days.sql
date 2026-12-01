ALTER TABLE "Tutors"
    ADD COLUMN IF NOT EXISTS "workingDays" integer[] NOT NULL DEFAULT ARRAY[0,1,2,3,4,5,6];

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tutors_working_days_valid' AND conrelid = '"Tutors"'::regclass) THEN
        ALTER TABLE "Tutors" ADD CONSTRAINT tutors_working_days_valid CHECK (
            coalesce(array_ndims("workingDays"), 1) = 1
            AND "workingDays" <@ ARRAY[0,1,2,3,4,5,6]
            AND array_position("workingDays", NULL) IS NULL
            AND cardinality("workingDays") =
                (CASE WHEN 0 = ANY("workingDays") THEN 1 ELSE 0 END +
                 CASE WHEN 1 = ANY("workingDays") THEN 1 ELSE 0 END +
                 CASE WHEN 2 = ANY("workingDays") THEN 1 ELSE 0 END +
                 CASE WHEN 3 = ANY("workingDays") THEN 1 ELSE 0 END +
                 CASE WHEN 4 = ANY("workingDays") THEN 1 ELSE 0 END +
                 CASE WHEN 5 = ANY("workingDays") THEN 1 ELSE 0 END +
                 CASE WHEN 6 = ANY("workingDays") THEN 1 ELSE 0 END)
        );
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS tutor_date_exceptions (
    "tutorId" uuid NOT NULL REFERENCES "Tutors"(id) ON DELETE CASCADE,
    date date NOT NULL,
    "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("tutorId", date)
);

ALTER TYPE "enum_Notifications_type" ADD VALUE IF NOT EXISTS 'AVAILABILITY_CANCELLATION';
ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "bookingId" uuid REFERENCES "Bookings"(id);
ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS title varchar(255);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_booking_event_unique ON "Notifications" ("bookingId", type);
