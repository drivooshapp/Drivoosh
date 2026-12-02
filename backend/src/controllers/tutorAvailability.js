import { closeBookingActions } from '../services/notificationEvents.js';
import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';
import { Booking, Notification, User } from '../models/index.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import TutorDateException from '../models/TutorDateException.js';
import { findActiveTutor } from '../utils/activeTutor.js';
import { calendarDate, jerusalemClock, lessonDay, lessonInstant } from '../utils/lessonTime.js';
import { validDate, validWorkingDays, weekday } from '../utils/tutorAvailability.js';

const hasTutorRole = user => user.role === 'tutor' && user.tutorId;
const ownTutor = async (user, transaction) => {
    const tutor = await findActiveTutor(user.tutorId, transaction);
    return tutor?.userId === user.id ? tutor : null;
};
const readDates = async (tutorId, today, transaction) => (await TutorDateException.findAll({
    where: { tutorId, date: { [Op.gte]: today } }, order: [['date', 'ASC']], transaction,
})).map(row => row.date);
const settings = (tutor, dates) => ({ workingDays: tutor.workingDays, dates });

function parseChange(body, today) {
    if (body?.kind === 'week' && validWorkingDays(body.days)) {
        return { kind: 'week', days: [...body.days].sort() };
    }
    if (body?.kind === 'block' && validDate(body.date) && body.date >= today) {
        return { kind: 'block', date: body.date };
    }
    return null;
}

async function affectedBookings(tutor, change, dates, now, transaction, lock) {
    const removed = change.kind === 'week' ? tutor.workingDays.filter(day => !change.days.includes(day)) : [];
    if ((change.kind === 'week' && !removed.length) || (change.kind === 'block' && dates.includes(change.date))) return [];
    const today = jerusalemClock(now).date;
    const rows = await Booking.findAll({
        where: {
            tutorId: tutor.id, status: ['pending', 'confirmed'],
            lessonDate: change.kind === 'block'
                ? { [Op.gte]: calendarDate(change.date), [Op.lt]: calendarDate(change.date, 1) }
                : { [Op.gte]: calendarDate(today) },
        },
        order: [['lessonDate', 'ASC'], ['startTime', 'ASC'], ['id', 'ASC']],
        transaction, lock: lock ? transaction.LOCK.UPDATE : undefined,
    });
    const cutoff = Math.max(now.getTime(), Date.now());
    return rows.filter(row => lessonInstant(row.lessonDate, row.startTime).getTime() > cutoff &&
        (change.kind === 'block' || removed.includes(weekday(lessonDay(row.lessonDate)))));
}

const bookingState = row => [row.id, row.status, lessonDay(row.lessonDate), row.startTime, row.endTime];

async function preview(tutor, change, dates, rows, transaction) {
    const students = await User.findAll({
        where: { id: [...new Set(rows.map(row => row.studentId))] },
        attributes: ['id', 'firstName', 'lastName'], transaction,
    });
    const names = new Map(students.map(user => [user.id, [user.firstName, user.lastName].filter(Boolean).join(' ')]));
    return {
        ...settings(tutor, dates),
        alreadyNonWorking: change.kind === 'block' && !tutor.workingDays.includes(weekday(change.date)),
        affected: rows.map(row => ({
            id: row.id, status: row.status, date: lessonDay(row.lessonDate),
            startTime: row.startTime.slice(0, 5), endTime: row.endTime.slice(0, 5),
            studentName: names.get(row.studentId),
        })),
        confirmation: jwt.sign({
            tutorId: tutor.id, change, settings: settings(tutor, dates), revision: tutor.updatedAt.getTime(),
            rows: rows.map(bookingState),
        }, process.env.JWT_SECRET, { expiresIn: '10m', audience: 'drivoosh-availability', algorithm: 'HS256' }),
    };
}

async function notifyCancellation(row, pending, tutorName, transaction) {
    const date = lessonDay(row.lessonDate).split('-').reverse().join('/');
    const time = row.startTime.slice(0, 5);
    await Notification.create({
        tutorId: row.tutorId, studentId: row.studentId, bookingId: row.id,
        type: NOTIFICATION_TYPES.AVAILABILITY_CANCELLATION, recipient: 'student',
        title: pending ? 'בקשת השיעור שלך בוטלה' : 'השיעור שלך בוטל',
        content: pending
            ? `בקשת השיעור לתאריך ${date} בשעה ${time} בוטלה עקב שינוי בזמינות המורה. באפשרותך לבחור מועד אחר.`
            : `המורה ${tutorName} ביטל את השיעור שנקבע לתאריך ${date} בשעה ${time} עקב שינוי בזמינותו. באפשרותך לבחור מועד חדש.`,
    }, { transaction });
}

export const getTutorAvailability = async (req, res) => {
    if (!hasTutorRole(req.user)) return res.sendStatus(403);
    try {
        const tutor = await ownTutor(req.user);
        if (!tutor) return res.sendStatus(403);
        const today = jerusalemClock().date;
        return res.json({ ...settings(tutor, await readDates(tutor.id, today)), today });
    } catch {
        return res.sendStatus(500);
    }
};

export const changeTutorAvailability = async (req, res) => {
    if (!hasTutorRole(req.user)) return res.sendStatus(403);
    const { mode, confirmed, confirmation } = req.body ?? {};
    const change = parseChange(req.body, jerusalemClock().date);
    if (!change || !['preview', 'block', 'cancel'].includes(mode)) return res.sendStatus(400);
    if (mode !== 'preview' && (mode === 'cancel' || change.kind === 'week' && !change.days.length) && confirmed !== true) {
        return res.status(400).json({ message: 'נדרש אישור מפורש לפעולה' });
    }

    let approval;
    if (mode !== 'preview' && typeof confirmation === 'string') {
        try {
            approval = jwt.verify(confirmation, process.env.JWT_SECRET, {
                audience: 'drivoosh-availability', algorithms: ['HS256'],
            });
            if (approval.tutorId !== req.user.tutorId || JSON.stringify(approval.change) !== JSON.stringify(change)) approval = null;
        } catch {
            approval = null;
        }
    }

    try {
        const { status, body } = await Booking.sequelize.transaction(async transaction => {
            // Booking writers lock students before the tutor; notification foreign keys use the same order.
            if (mode === 'cancel' && approval?.rows.length) {
                const approved = await Booking.findAll({
                    where: { id: approval.rows.map(row => row[0]), tutorId: req.user.tutorId },
                    attributes: ['studentId'], transaction,
                });
                await User.findAll({
                    where: { id: [...new Set(approved.map(row => row.studentId))] },
                    attributes: ['id'], order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE,
                });
            }
            const tutor = await ownTutor(req.user, transaction);
            if (!tutor) return { status: 403 };
            const now = new Date();
            const today = jerusalemClock(now).date;
            if (!parseChange(req.body, today)) return { status: 400, body: { message: 'לא ניתן לחסום תאריך שעבר' } };
            const dates = await readDates(tutor.id, today, transaction);
            const current = settings(tutor, dates);
            const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
            if (mode !== 'preview' && (change.kind === 'block' ? dates.includes(change.date) : same(tutor.workingDays, change.days))) {
                return { status: 200, body: { ...current, cancelled: 0, changed: false } };
            }
            const rows = await affectedBookings(tutor, change, dates, now, transaction, mode === 'cancel');
            if (mode === 'preview') return { status: 200, body: await preview(tutor, change, dates, rows, transaction) };
            const approvedRows = new Map(approval?.rows.map(row => [row[0], row]));
            if (!approval || !same(approval.settings, current) || approval.revision !== tutor.updatedAt.getTime() || rows.some(row => !same(approvedRows.get(row.id), bookingState(row)))) {
                return { status: 409, body: await preview(tutor, change, dates, rows, transaction) };
            }
            if (change.kind === 'week') await tutor.update({ workingDays: change.days }, { transaction });
            else {
                if (dates.length >= 180) return { status: 400, body: { message: 'ניתן לשמור עד 180 תאריכים חסומים' } };
                await TutorDateException.create({ tutorId: tutor.id, date: change.date }, { transaction });
            }
            let cancelled = 0;
            if (mode === 'cancel' && rows.length) {
                const owner = await User.findByPk(req.user.id, { attributes: ['firstName', 'lastName'], transaction });
                const tutorName = [owner.firstName, owner.lastName].filter(Boolean).join(' ');
                for (const row of rows) {
                    if (!(lessonInstant(row.lessonDate, row.startTime).getTime() > Date.now())) continue;
                    const pending = row.status === 'pending';
                    await row.update({ status: 'cancelled' }, { transaction });
                    await closeBookingActions(row.id, transaction);
                    await notifyCancellation(row, pending, tutorName, transaction);
                    cancelled++;
                }
            }
            return { status: 200, body: {
                ...settings(tutor, change.kind === 'block' ? [...dates, change.date].sort() : dates),
                cancelled, changed: true,
            } };
        });
        return res.status(status).json(body ?? {});
    } catch (error) {
        if (error.original?.code === '40P01') return res.status(409).json({ message: 'הזמינות השתנתה. יש לבדוק שוב לפני שמירה.' });
        return res.status(500).json({ message: 'שמירת זמינות נכשלה' });
    }
};

export const removeTutorException = async (req, res) => {
    if (!hasTutorRole(req.user)) return res.sendStatus(403);
    const { date } = req.params;
    if (!validDate(date)) return res.sendStatus(400);
    try {
        const result = await Booking.sequelize.transaction(async transaction => {
            const tutor = await ownTutor(req.user, transaction);
            if (!tutor) return null;
            await TutorDateException.destroy({ where: { tutorId: tutor.id, date }, transaction });
            return settings(tutor, await readDates(tutor.id, jerusalemClock().date, transaction));
        });
        return result ? res.json(result) : res.sendStatus(403);
    } catch {
        return res.sendStatus(500);
    }
};
