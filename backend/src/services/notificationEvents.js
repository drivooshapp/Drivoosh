import Notification, { NOTIFICATION_TYPES as TYPES } from '../models/Notification.js';
import Booking from '../models/Booking.js';
import { lessonDay, lessonInstant } from '../utils/lessonTime.js';

const events = {
    BOOKING_REQUESTED: ['tutor', 'בקשת שיעור חדשה', 'התקבלה בקשת שיעור חדשה'],
    STUDENT_CANCELLED: ['tutor', 'התלמיד ביטל שיעור או בקשה', 'התלמיד ביטל את השיעור או משך את הבקשה'],
    BOOKING_CONFIRMED: ['student', 'השיעור שלך אושר', 'המורה אישר את השיעור'],
    TUTOR_CANCELLED: ['student', 'השיעור שלך בוטל', 'המורה ביטל את השיעור'],
    TUTOR_DECLINED: ['student', 'בקשת השיעור שלך בוטלה', 'המורה ביטל את בקשת השיעור'],
    BOOKING_EXPIRED: ['student', 'בקשת השיעור פקעה', 'בקשת השיעור פקעה לפני שאושרה'],
    PENDING_LESSON_FORM: ['tutor', 'נדרש עדכון מטרות', 'השיעור הסתיים וממתין לעדכון מטרות'],
};

export async function notifyBooking(booking, type, transaction) {
    const [recipient, title, message] = events[type];
    const date = lessonDay(booking.lessonDate).split('-').reverse().join('/');
    return Notification.create({
        type, recipient, title, tutorId: booking.tutorId, studentId: booking.studentId,
        bookingId: booking.id, content: `${message} · ${date} בשעה ${booking.startTime.slice(0, 5)}`,
    }, { transaction });
}

export function resolveBookingNotice(bookingId, type, transaction) {
    return Notification.update({ status: 'resolved' }, {
        where: { bookingId, type, recipient: 'tutor', status: 'pending' }, transaction,
    });
}

export function closeBookingActions(bookingId, transaction) {
    return resolveBookingNotice(bookingId, [TYPES.BOOKING_REQUESTED, TYPES.PENDING_LESSON_FORM], transaction);
}


export async function resolveLegacyGoalsNotices(studentId, tutorId, transaction) {
    const pending = await Booking.findAll({ where: { studentId, tutorId, status: 'confirmed' }, transaction });
    const now = new Date();
    if (pending.some(lesson => lessonInstant(lesson.lessonDate, lesson.endTime) <= now)) return;
    await Notification.update({ status: 'resolved' }, {
        where: { studentId, tutorId, bookingId: null, recipient: 'tutor',
            type: [TYPES.STUDENT_QUIT_PENDING_GOALS, TYPES.PENDING_LESSON_FORM], status: 'pending' },
        transaction,
    });
}
