import { lessonInstant } from './lessonTime.js';
import Booking from '../models/Booking.js';
import Notification, { NOTIFICATION_TYPES } from '../models/Notification.js';
import User from '../models/User.js';


export const validateStudentCanDisconnectOrSwitchTutor = async (studentId, tutorId) => {
    const bookings = await Booking.findAll({
        where: { studentId, tutorId }
    });

    const now = new Date();

    const hasPastConfirmed = bookings.some(
        booking => booking.status === 'confirmed' && lessonInstant(booking.lessonDate, booking.startTime) < now
    );

    if (hasPastConfirmed) {
        const existingNotification = await Notification.findOne({
            where: {
                studentId,
                tutorId,
                type: NOTIFICATION_TYPES.STUDENT_QUIT_PENDING_GOALS
            }
        });

        if (!existingNotification) {
            const studentUser = await User.findByPk(studentId);
            const studentFullName = studentUser ? `${studentUser.firstName} ${studentUser.lastName}` : 'התלמיד';

            await Notification.create({
                tutorId,
                studentId,
                content: `לידיעתך, ${studentFullName} ביקש/ה לעזוב את מסגרת הלימודים או להחליף מורה. קיימים שיעורים קודמים המחייבים השלמת טופס מטרות טרם השלמת התהליך.`,
                type: NOTIFICATION_TYPES.STUDENT_QUIT_PENDING_GOALS
            });
        }

        return {
            allowed: false,
            status: 400,
            message: 'לא ניתן לבצע את הפעולה עקב שיעורים קודמים הממתינים להשלמת טופס מטרות.\n\nנשלחה התראה למורה. מומלץ ליצור עמו קשר טלפוני להשלמת התהליך.'
        };
    }

    return { allowed: true };
};