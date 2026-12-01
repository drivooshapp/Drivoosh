import { createHash, randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { User, Tutor, Booking, Review, Notification, TutorNote, StudentGoalProgress, StudentFormHeader } from '../models/index.js';
import TutorDateException from '../models/TutorDateException.js';
import LessonPractice from '../models/LessonPractice.js';

export async function eraseAccount(userId) {
    // A tutor erasure can contend with student-first operations that lock that tutor.
    for (let attempt = 0; ; attempt++) {
        try {
            return await User.sequelize.transaction(async transaction => {
                const lock = transaction.LOCK.UPDATE;
                const user = await User.findByPk(userId, { transaction, lock });
                if (!user) return false;
                if (user.accountDeletedAt) return true;

                const tutor = user.role === 'tutor'
                    ? await Tutor.findOne({ where: { userId }, transaction, lock }) : null;
                // Older builds could create student-side rows for a tutor login.
                const related = tutor ? { [Op.or]: [{ studentId: userId }, { tutorId: tutor.id }] }
                    : { studentId: userId };
                const bookings = await Booking.findAll({
                    where: related, attributes: ['id', 'status', 'studentId'], transaction, lock
                });
                const bookingIds = bookings.map(booking => booking.id);
                await Booking.update({ notes: null, pickupLocation: 'מיקום הוסר' }, { where: related, transaction });
                await Booking.update({ status: 'cancelled' }, {
                    where: { [Op.and]: [related, { status: ['pending', 'confirmed'] }] }, transaction
                });
                await LessonPractice.update({ notes: '' }, { where: { bookingId: bookingIds }, transaction });
                await StudentGoalProgress.update({ notes: null }, {
                    where: { [Op.or]: [{ studentId: userId }, { lessonId: bookingIds }] }, transaction
                });
                await Review.destroy({ where: related, transaction });
                await Notification.destroy({ where: related, transaction });
                await StudentFormHeader.destroy({ where: { studentId: userId }, transaction });

                // Keep only checked evidence of a completed lesson for its other participant.
                const completedIds = bookings.filter(booking => booking.studentId === userId &&
                    booking.status === 'completed').map(booking => booking.id);
                await StudentGoalProgress.destroy({
                    where: { studentId: userId, [Op.or]: [
                        { lessonId: null }, { isChecked: { [Op.not]: true } },
                        ...(completedIds.length ? [{ lessonId: { [Op.notIn]: completedIds } }] : [{ lessonId: { [Op.ne]: null } }])
                    ] },
                    transaction
                });

                if (tutor) {
                    await TutorDateException.destroy({ where: { tutorId: tutor.id }, transaction });
                    await User.update({
                        myTutor: null,
                        studentFields: User.sequelize.literal(`CASE WHEN jsonb_typeof("studentFields"::jsonb) = 'object' THEN ("studentFields"::jsonb - ARRAY['tutorSelectedAt','externalLessonsProofUrl','externalLessonsProofTutorId','isExternalLessonsVerified'])::json ELSE NULL END`)
                    }, { where: { myTutor: tutor.id }, transaction });
                    // Historical proofs written by this tutor can be found even after a student switches.
                    await User.sequelize.query(`
                        UPDATE "Users"
                        SET "studentFields" = ("studentFields"::jsonb - ARRAY[
                            'externalLessonsProofUrl','externalLessonsProofTutorId','isExternalLessonsVerified'
                        ])::json
                        WHERE "studentFields"::jsonb ->> 'externalLessonsProofTutorId' = :tutorId
                    `, { replacements: { tutorId: tutor.id }, transaction });
                    await StudentFormHeader.update({
                        tutorId: null, schoolNameAndNum: null, teacherVehicleNum: null,
                        isTutorApproved: false, tutorApprovedAt: null
                    }, { where: { tutorId: tutor.id }, transaction });
                    await TutorNote.destroy({ where: { tutorId: tutor.id }, transaction });
                    await tutor.update({
                        workingDays: [], carModel: null, pricePerLesson: null, lessonDuration: null, workStartHour: null,
                        workEndHour: null, BufferTime: null, experienceYears: null, bio: null, NotesForStudents: null
                    }, { transaction });
                }

                const emailKey = createHash('sha256').update(user.email.toLowerCase()).digest('hex');
                await User.sequelize.query('DELETE FROM password_reset_limits WHERE "key" IN (:keys)', {
                    replacements: { keys: [`minute:email:${emailKey}`, `day:email:${emailKey}`] }, transaction
                });
                await User.sequelize.query('DELETE FROM google_identities WHERE "userId" = :userId', {
                    replacements: { userId }, transaction
                });
                await user.update({
                    accountDeletedAt: new Date(), firstName: 'חשבון', lastName: 'שנמחק',
                    email: `${randomUUID()}@deleted.invalid`, password: '!',
                    identityNumber: null, phoneNumber: null, city: null, street: null, profileImage: null,
                    myTutor: null, studentFields: null, isSetupComplete: false,
                    acceptedTerms: false, acceptedTermsAt: null, resetPasswordToken: null,
                    resetPasswordExpires: null, resetPasswordAttempts: 0, sessionVersion: user.sessionVersion + 1
                }, { transaction });
                return true;
            });
        } catch (error) {
            if (attempt >= 2 || error.original?.code !== '40P01') throw error;
        }
    }
}
