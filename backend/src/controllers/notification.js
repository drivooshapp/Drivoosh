import Notification, { NOTIFICATION_TYPES as TYPES } from '../models/Notification.js';
import { Booking, Tutor, User } from '../models/index.js';
import { reconcileBookingNotifications } from '../utils/bookingUtils.js';

const fields = ['id', 'bookingId', 'title', 'content', 'status', 'type', 'createdAt', 'readAt'];
const actionTypes = [TYPES.BOOKING_REQUESTED, TYPES.PENDING_LESSON_FORM, TYPES.STUDENT_QUIT_PENDING_GOALS];
const countUnread = rows => rows.filter(row => !row.readAt &&
    (row.status === 'pending' || !actionTypes.includes(row.type))).length;

async function inboxOwner(req, recipient) {
    if (req.user.role !== recipient) return null;
    if (recipient === 'student') return { studentId: req.user.id, recipient };
    const tutor = await Tutor.findOne({ where: { id: req.user.tutorId ?? null, userId: req.user.id } });
    return tutor ? { tutorId: tutor.id, recipient } : null;
}

export const getTutorNotifications = async (req, res) => {
    try {
        const where = await inboxOwner(req, 'tutor');
        if (!where) return res.sendStatus(403);
        await reconcileBookingNotifications({ tutorId: where.tutorId });
        const rows = await Notification.findAll({
            where, attributes: [...fields, 'studentId'],
            include: [{ model: User, as: 'student', attributes: ['id', 'firstName', 'lastName', 'myTutor'] }],
            order: [['createdAt', 'DESC']],
        });
        const bookings = await Booking.findAll({
            where: { id: rows.map(row => row.bookingId).filter(Boolean), tutorId: where.tutorId },
            attributes: ['id', 'status'],
        });
        const statuses = new Map(bookings.map(row => [row.id, row.status]));
        const notifications = rows.map(row => {
            const item = row.toJSON();
            const studentAccessible = item.student?.myTutor === where.tutorId;
            if (item.student) delete item.student.myTutor;
            return { ...item, studentAccessible, bookingStatus: statuses.get(item.bookingId) ?? null };
        });
        return res.json({ success: true, count: rows.length, unread: countUnread(rows), notifications });
    } catch {
        return res.sendStatus(500);
    }
};

export const getStudentNotifications = async (req, res) => {
    try {
        const where = await inboxOwner(req, 'student');
        if (!where) return res.sendStatus(403);
        await reconcileBookingNotifications({ studentId: where.studentId, goals: false });
        const notifications = await Notification.findAll({ where, attributes: fields, order: [['createdAt', 'DESC']] });
        return res.json({ notifications, unread: countUnread(notifications) });
    } catch {
        return res.sendStatus(500);
    }
};

function markRead(recipient) {
    return async (req, res) => {
        if (req.user.role !== recipient) return res.sendStatus(403);
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(req.params.id)) return res.sendStatus(404);
        try {
            const owner = await inboxOwner(req, recipient);
            if (!owner) return res.sendStatus(403);
            const where = { ...owner, id: req.params.id };
            const [updated] = await Notification.update({
                readAt: Notification.sequelize.literal('coalesce("readAt", CURRENT_TIMESTAMP)'),
                // Legacy clients use status to mark information as read.
                status: Notification.sequelize.literal(`CASE WHEN type::text IN ('BOOKING_REQUESTED','PENDING_LESSON_FORM','STUDENT_QUIT_PENDING_GOALS') THEN status ELSE 'resolved' END`),
            }, { where });
            return res.sendStatus(updated ? 204 : 404);
        } catch {
            return res.sendStatus(500);
        }
    };
}

export const readStudentNotification = markRead('student');
export const readTutorNotification = markRead('tutor');
