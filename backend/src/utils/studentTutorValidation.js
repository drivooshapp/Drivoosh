import { lessonInstant } from './lessonTime.js';
import Booking from '../models/Booking.js';
import Notification, { NOTIFICATION_STATUS, NOTIFICATION_TYPES } from '../models/Notification.js';
import User from '../models/User.js';


export const validateStudentCanDisconnectOrSwitchTutor = async (studentId, tutorId, transaction) => {
    const bookings = await Booking.findAll({
        where: { studentId, tutorId }, transaction
    });

    const now = new Date();

    const hasPastConfirmed = bookings.some(
        booking => booking.status === 'confirmed' && lessonInstant(booking.lessonDate, booking.startTime) <= now
    );

    if (bookings.some(booking => booking.status === 'confirmed' &&
        lessonInstant(booking.lessonDate, booking.startTime) <= now &&
        lessonInstant(booking.lessonDate, booking.endTime) > now)) {
        return { allowed: false, status: 409, message: 'לא ניתן להחליף מורה במהלך שיעור' };
    }
    if (hasPastConfirmed) {
        const existingNotification = await Notification.findOne({
            transaction,
            where: {
                studentId,
                tutorId,
                status: NOTIFICATION_STATUS.PENDING,
                type: NOTIFICATION_TYPES.STUDENT_QUIT_PENDING_GOALS
            }
        });

        if (!existingNotification) {
            const studentUser = await User.findByPk(studentId, { transaction });
            const studentFullName = studentUser ? `${studentUser.firstName} ${studentUser.lastName}` : 'התלמיד';

            await Notification.create({
                tutorId,
                studentId,
                content: `לידיעתך, ${studentFullName} ביקש/ה לעזוב את מסגרת הלימודים או להחליף מורה. קיימים שיעורים קודמים המחייבים השלמת טופס מטרות טרם השלמת התהליך.`,
                type: NOTIFICATION_TYPES.STUDENT_QUIT_PENDING_GOALS
            }, { transaction });
        }

        return {
            allowed: false,
            status: 400,
            message: 'לא ניתן לבצע את הפעולה עקב שיעורים קודמים הממתינים להשלמת טופס מטרות.\n\nנשלחה התראה למורה. מומלץ ליצור עמו קשר טלפוני להשלמת התהליך.'
        };
    }

    return { allowed: true };
};