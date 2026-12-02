import { autoCancelExpiredBookings } from '../utils/bookingUtils.js';
import { notifyBooking, closeBookingActions, resolveBookingNotice, resolveLegacyGoalsNotices } from '../services/notificationEvents.js';
import { NOTIFICATION_TYPES as TYPES } from '../models/Notification.js';
import { bookingDates, dateAllowed, dateExceptions, validDate } from '../utils/tutorAvailability.js';
import { findActiveTutor } from '../utils/activeTutor.js';
import LessonPractice from '../models/LessonPractice.js';
import { calendarDate, jerusalemClock, lessonInstant } from '../utils/lessonTime.js';
import { Booking, Tutor, User, StudentGoalProgress, LessonGoal } from '../models/index.js';
import { Op } from 'sequelize';



const minutes = time => {
    const [hours, mins] = time.split(':').map(Number);
    return hours * 60 + mins;
};
const timeAt = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;

const availableSlots = (tutor, date, bookings, exceptions, now) => {
    if (!dateAllowed(tutor, date, exceptions, jerusalemClock(now).date)) return [];

    const duration = Number(tutor.lessonDuration ?? 45);
    const buffer = Number(tutor.BufferTime ?? 15);
    const start = minutes(tutor.workStartHour || '08:00');
    const configuredEnd = minutes(tutor.workEndHour || '20:00');
    const end = configuredEnd <= start ? 1440 : configuredEnd;
    if (!Number.isInteger(duration) || duration < 1 || !Number.isInteger(buffer) || buffer < 0) return [];
    const slots = [];
    for (let slot = start; slot + duration <= end; slot += 15) {
        const time = timeAt(slot);
        if (!(lessonInstant(date, time).getTime() > now.getTime() + 5 * 60_000)) continue;
        if (!bookings.some(booking => slot < minutes(booking.endTime) + buffer &&
            slot + duration + buffer > minutes(booking.startTime))) slots.push(time);
    }
    return slots;
};

const bookingsOnDay = (tutorId, date, transaction) => Booking.findAll({
    where: {
        tutorId, lessonDate: { [Op.gte]: calendarDate(date), [Op.lt]: calendarDate(date, 1) },
        status: { [Op.ne]: 'cancelled' }
    },
    transaction
});

export const createBooking = async (req, res) => {
    if (req.user.role !== 'student' || req.params.studentId !== req.user.id) return res.sendStatus(403);
    const { lessonDate, startTime, tutorId, pickupLocation, notes } = req.body;
    if (!validDate(lessonDate) ||
        typeof tutorId !== 'string' || typeof startTime !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
        typeof pickupLocation !== 'string' || !pickupLocation.trim() || pickupLocation.length > 255 ||
        (notes !== undefined && (typeof notes !== 'string' || notes.length > 2000))) return res.sendStatus(400);

    try {
        const result = await Booking.sequelize.transaction(async transaction => {
            const student = await User.findByPk(req.user.id, { transaction, lock: transaction.LOCK.UPDATE });
            if (student?.accountDeletedAt || student?.myTutor !== tutorId) return { status: 403, message: 'יש לבחור את המורה לפני הזמנה' };
            // All booking writers for a tutor serialize on the same tutor row.
            const tutor = await findActiveTutor(tutorId, transaction);
            if (!tutor) return { status: 404, message: 'המורה לא נמצא' };
            const bookings = await bookingsOnDay(tutorId, lessonDate, transaction);
            const previous = bookings.find(booking => booking.studentId === student.id &&
                booking.startTime.slice(0, 5) === startTime && ['pending', 'confirmed'].includes(booking.status));
            if (previous) return { status: 201, message: 'בקשת השיעור כבר נשמרה', booking: previous };
            const exceptions = await dateExceptions(tutorId, lessonDate, lessonDate, transaction);
            if (!availableSlots(tutor, lessonDate, bookings, exceptions, new Date()).includes(startTime)) {
                return { status: 409, message: 'השעה שנבחרה אינה זמינה' };
            }
            const booking = await Booking.create({
                studentId: student.id, tutorId, lessonDate: calendarDate(lessonDate), startTime,
                endTime: timeAt(minutes(startTime) + Number(tutor.lessonDuration ?? 45)),
                pickupLocation: pickupLocation.trim(), notes: notes ?? '', priceAtBooking: tutor.pricePerLesson ?? 0,
                status: 'pending'
            }, { transaction });
            await notifyBooking(booking, TYPES.BOOKING_REQUESTED, transaction);
            return { status: 201, message: 'בקשת השיעור נשלחה למורה בהצלחה', booking };
        });
        const { status, ...body } = result;
        return res.status(status).json(body);
    } catch {
        return res.status(500).json({ message: 'שגיאה ביצירת ההזמנה' });
    }
};

export const getAvailableSlots = async (req, res) => {
    if (req.user.role !== 'student') return res.sendStatus(403);
    const { tutorId } = req.params;
    const { date } = req.query;
    if (!validDate(date)) return res.json([]);
    try {
        const student = await User.findByPk(req.user.id, { attributes: ['myTutor', 'accountDeletedAt'] });
        if (student?.accountDeletedAt || student?.myTutor !== tutorId) return res.sendStatus(403);
        const tutor = await findActiveTutor(tutorId);
        if (!tutor) return res.sendStatus(404);
        return res.json(availableSlots(tutor, date, await bookingsOnDay(tutorId, date),
            await dateExceptions(tutorId, date, date), new Date()));
    } catch {
        return res.status(500).json({ message: 'שגיאה בחישוב שעות' });
    }
};

export const getAvailableDates = async (req, res) => {
    if (req.user.role !== 'student') return res.sendStatus(403);
    const { tutorId } = req.params;
    try {
        const student = await User.findByPk(req.user.id, { attributes: ['myTutor', 'accountDeletedAt'] });
        if (student?.accountDeletedAt || student?.myTutor !== tutorId) return res.sendStatus(403);
        const tutor = await findActiveTutor(tutorId);
        if (!tutor) return res.sendStatus(404);
        const days = bookingDates();
        const exceptions = await dateExceptions(tutorId, days[0], days.at(-1));
        return res.json({ days: days.map(date => ({ date, available: dateAllowed(tutor, date, exceptions, days[0]) })) });
    } catch {
        return res.sendStatus(500);
    }
};

export const getMyBookings = async (req, res) => {
    try {
        const { id, role } = req.user;
        let whereCondition = {};

        if (role === 'tutor') {
            const tutor = await Tutor.findOne({ where: { userId: id } });
            if (!tutor) return res.status(404).json({ message: "פרופיל מורה לא נמצא" });

            whereCondition = {
                tutorId: tutor.id,
                status: { [Op.ne]: 'cancelled' }
            };
        } else {
            await autoCancelExpiredBookings({ studentId: id, goals: false });
            whereCondition = { studentId: id };
        }

        const bookings = await Booking.findAll({
            where: whereCondition,
            include: [
                {
                    model: User,
                    as: 'student',
                    attributes: ['firstName', 'lastName', 'phoneNumber']
                },
                {
                    model: Tutor,
                    as: 'tutor',
                    include: [{
                        model: User,
                        as: 'user',
                        attributes: ['firstName', 'lastName', 'profileImage']
                    }]
                }
            ],
            order: [['lessonDate', 'ASC']]
        });

        res.status(200).json(bookings);

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "שגיאה בשליפת הזמנות" });
    }
};


export const getBookingById = async (req, res) => {
    try {
        const { bookingId } = req.params;

        const booking = await Booking.findByPk(bookingId, {
            include: [
                {
                    model: User,
                    as: 'student',
                    attributes: ['id', 'firstName', 'lastName', 'phoneNumber', 'email', 'profileImage']
                },
                {
                    model: Tutor,
                    as: 'tutor',
                    include: [{
                        model: User,
                        as: 'user',
                        attributes: ['firstName', 'lastName', 'profileImage', 'phoneNumber']
                    }]
                }
            ]
        });

        if (!booking) {
            return res.status(404).json({ message: "השיעור לא נמצא" });
        }

        if (booking.studentId !== req.user.id && booking.tutor.userId !== req.user.id) {
            return res.status(403).json({ message: "אין לך הרשאה לצפות בשיעור זה" });
        }

        res.status(200).json(booking);

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "שגיאה בשליפת פרטי השיעור" });
    }
};


export const updateBookingStatus = (req, res) => {
    const { bookingId, status } = req.body;
    if (typeof bookingId !== 'string') return res.sendStatus(400);
    req.params.bookingId = bookingId;
    if (status === 'confirmed') return confirmBooking(req, res);
    if (status === 'cancelled') return cancelBooking(req, res);
    return completeBooking(req, res);
};

export const getGoalsBooking = async (req, res) => {
    const { bookingId } = req.params;

    try {
        const { id, role, tutorId } = req.user;
        if (role !== 'student' && (role !== 'tutor' || !tutorId)) {
            return res.status(403).json({ message: "אין הרשאה לצפות במטרות השיעור" });
        }
        const booking = await Booking.findOne({
            where: { id: bookingId, ...(role === 'student' ? { studentId: id } : { tutorId }) }
        });
        if (!booking) return res.status(404).json({ message: "השיעור לא נמצא" });

        const goals = await StudentGoalProgress.findAll({
            where: { lessonId: bookingId, studentId: booking.studentId },
            include: [{
                model: LessonGoal,
                as: 'goalDetails',
                attributes: ['title']
            }]
        });

        const practice = await LessonPractice.findByPk(bookingId);
        if (practice) goals.push({
            id: practice.bookingId, kind: 'practice', isChecked: true, notes: practice.notes,
            goalDetails: { title: 'תרגול וחיזוק מיומנויות' }
        });
        return res.status(200).json({
            success: true,
            goals
        });

    } catch (error) {
        console.log("Error fetching goals for lesson:", error);
        return res.status(500).json({ message: "שגיאה בשליפת מטרות השיעור" });
    }
};


export const cancelBooking = async (req, res) => {
    const { bookingId } = req.params;
    const { id, role, tutorId } = req.user;
    if (role !== 'student' && (role !== 'tutor' || !tutorId)) return res.sendStatus(403);
    const where = { id: bookingId, ...(role === 'student' ? { studentId: id } : { tutorId }) };
    try {
        const result = await Booking.sequelize.transaction(async transaction => {
            const requested = await Booking.findOne({ where, transaction });
            if (!requested) return { status: 404 };
            const owner = await User.findByPk(requested.studentId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!owner || owner.accountDeletedAt) return { status: 403 };
            const tutor = await findActiveTutor(requested.tutorId, transaction);
            if (!tutor || role === 'tutor' && tutor.userId !== id) return { status: 403 };
            const booking = await Booking.findOne({ where, transaction, lock: transaction.LOCK.UPDATE });
            if (booking.status === 'cancelled') return { status: 200, success: true };
            if (!['pending', 'confirmed'].includes(booking.status)) return { status: 409 };
            if (role === 'student' && !(lessonInstant(booking.lessonDate, booking.startTime) - Date.now() >= 86_400_000)) {
                return { status: 200, success: false, message: 'ביטול פחות מ-24 שעות לפני השיעור דורש תיאום טלפוני מול המורה' };
            }
            const type = role === 'student' ? TYPES.STUDENT_CANCELLED
                : booking.status === 'pending' ? TYPES.TUTOR_DECLINED : TYPES.TUTOR_CANCELLED;
            await booking.update({ status: 'cancelled' }, { transaction });
            await closeBookingActions(booking.id, transaction);
            if (type === TYPES.TUTOR_CANCELLED && lessonInstant(booking.lessonDate, booking.endTime) <= new Date()) {
                await resolveLegacyGoalsNotices(booking.studentId, booking.tutorId, transaction);
            }
            await notifyBooking(booking, type, transaction);
            return { status: 200, success: true, message: 'השיעור בוטל בהצלחה' };
        });
        const { status, ...body } = result;
        return res.status(status).json(body);
    } catch {
        return res.status(500).json({ message: 'שגיאה בביטול השיעור' });
    }
};

export const confirmBooking = async (req, res) => {
    const { bookingId } = req.params;
    const { role, tutorId } = req.user;
    if (role !== 'tutor' || !tutorId) return res.sendStatus(403);
    try {
        const result = await Booking.sequelize.transaction(async transaction => {
            const where = { id: bookingId, tutorId };
            const requested = await Booking.findOne({ where, transaction });
            if (!requested) return { status: 404, message: 'השיעור לא נמצא' };
            const student = await User.findByPk(requested.studentId, { transaction, lock: transaction.LOCK.UPDATE });
            if ((await findActiveTutor(tutorId, transaction))?.userId !== req.user.id) return { status: 403 };
            const booking = await Booking.findOne({ where, transaction, lock: transaction.LOCK.UPDATE });
            if (student?.accountDeletedAt || student?.myTutor !== tutorId) return { status: 403, message: 'התלמיד אינו משויך למורה' };
            if (booking?.status === 'confirmed') return { status: 200, success: true };
            const now = new Date();
            if (booking?.status !== 'pending' || !(lessonInstant(booking.lessonDate, booking.startTime) > now)) {
                return { status: 409, message: 'ניתן לאשר רק בקשה עתידית ממתינה' };
            }
            const confirmed = await Booking.findAll({
                where: { tutorId, studentId: student.id, status: 'confirmed' },
                order: [['lessonDate', 'DESC'], ['endTime', 'DESC']], transaction
            });
            const ended = confirmed.find(lesson => lessonInstant(lesson.lessonDate, lesson.endTime) <= now);
            if (ended) return {
                status: 400, success: false, subErrorCode: 'GOALS_NOT_FILLED',
                studentId: student.id, bookingId: ended.id,
                message: 'יש לעדכן מטרות עבור השיעור האחרון שהסתיים'
            };
            await booking.update({ status: 'confirmed' }, { transaction });
            await resolveBookingNotice(booking.id, TYPES.BOOKING_REQUESTED, transaction);
            await notifyBooking(booking, TYPES.BOOKING_CONFIRMED, transaction);
            return { status: 200, success: true, message: 'השיעור אושר בהצלחה' };
        });
        const { status, ...body } = result;
        return res.status(status).json(body);
    } catch {
        return res.status(500).json({ message: 'שגיאה באישור השיעור' });
    }
};

export const completeBooking = (_req, res) =>
    res.status(409).json({ message: "סיום שיעור מתבצע באמצעות סימון מטרה ושמירתה בטופס המטרות" });
