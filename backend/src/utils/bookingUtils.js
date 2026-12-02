import { calendarDate, jerusalemClock, lessonInstant } from './lessonTime.js';
import { Op } from 'sequelize';
import { Booking, User, Notification } from '../models/index.js';
import { NOTIFICATION_TYPES as TYPES } from '../models/Notification.js';
import { findActiveTutor } from './activeTutor.js';
import { closeBookingActions, notifyBooking } from '../services/notificationEvents.js';

const RECENT_GOALS_MS = 7 * 86_400_000;

async function reconcileBooking(candidate, now) {
    return Booking.sequelize.transaction(async transaction => {
        const student = await User.findByPk(candidate.studentId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!student || student.accountDeletedAt || !await findActiveTutor(candidate.tutorId, transaction)) return;
        const booking = await Booking.findByPk(candidate.id, { transaction, lock: transaction.LOCK.UPDATE });
        if (booking?.status === 'pending' && lessonInstant(booking.lessonDate, booking.startTime) <= now) {
            await booking.update({ status: 'cancelled' }, { transaction });
            await closeBookingActions(booking.id, transaction);
            await notifyBooking(booking, TYPES.BOOKING_EXPIRED, transaction);
        } else if (booking?.status === 'confirmed') {
            const end = lessonInstant(booking.lessonDate, booking.endTime).getTime();
            if (end <= now.getTime() && end >= now.getTime() - RECENT_GOALS_MS &&
                !await Notification.findOne({ where: { bookingId: booking.id, type: TYPES.PENDING_LESSON_FORM }, transaction })) {
                await notifyBooking(booking, TYPES.PENDING_LESSON_FORM, transaction);
            }
        }
    });
}

export async function reconcileBookingNotifications({ tutorId, studentId, goals = true } = {}) {
    const now = new Date();
    const { date } = jerusalemClock(now);
    const todayEnd = calendarDate(date, 1);
    const cutoff = calendarDate(jerusalemClock(new Date(now.getTime() - RECENT_GOALS_MS)).date);
    const candidates = await Booking.findAll({
        attributes: ['id', 'studentId', 'tutorId', 'status', 'lessonDate', 'startTime', 'endTime'],
        where: {
            ...(tutorId ? { tutorId } : {}), ...(studentId ? { studentId } : {}),
            lessonDate: { [Op.lt]: todayEnd },
            [Op.or]: [
                { status: 'pending' },
                ...(goals ? [{ status: 'confirmed', lessonDate: { [Op.gte]: cutoff } }] : []),
            ],
        },
        order: [['lessonDate', 'ASC'], ['startTime', 'ASC']],
    });
    const existing = goals ? await Notification.findAll({
        attributes: ['bookingId'],
        where: { type: TYPES.PENDING_LESSON_FORM, bookingId: candidates.filter(row => row.status === 'confirmed').map(row => row.id) },
    }) : [];
    const known = new Set(existing.map(row => row.bookingId));
    for (const candidate of candidates) {
        const deadline = lessonInstant(candidate.lessonDate,
            candidate.status === 'pending' ? candidate.startTime : candidate.endTime).getTime();
        if (deadline <= now.getTime() && (candidate.status === 'pending' ||
            (deadline >= now.getTime() - RECENT_GOALS_MS && !known.has(candidate.id)))) {
            await reconcileBooking(candidate, now);
        }
    }
}

export async function autoCancelExpiredBookings(scope) {
    try {
        await reconcileBookingNotifications(scope);
    } catch {
        console.error('Could not reconcile booking notifications');
    }
}
