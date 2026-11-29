import { findActiveTutor } from '../utils/activeTutor.js';
import LessonPractice from '../models/LessonPractice.js';
import { lessonInstant } from '../utils/lessonTime.js';
import StudentFormHeader from '../models/goalForm/StudentFormHeader.js';
import StudentGoalProgress from '../models/goalForm/StudentGoalProgress.js';
import LessonGoal from '../models/goalForm/LessonGoal.js';
import Booking from '../models/Booking.js';
import User from '../models/User.js';
import Notification, { NOTIFICATION_STATUS, NOTIFICATION_TYPES } from '../models/Notification.js';
import { officialMinistryGoals } from '../models/goalForm/officialGoals.js';
import { buildGoalPdf } from '../services/goalPdf.js';
import { Op } from "sequelize";



const findAccessibleStudent = async (user, studentId, { tutorOnly = false, transaction } = {}) => {
    if (typeof studentId !== 'string') return null;
    const where = { id: studentId, role: 'student', accountDeletedAt: null };
    if (user.role === 'tutor' && user.tutorId) {
        where.myTutor = user.tutorId;
    } else if (tutorOnly || user.role !== 'student' || user.id !== studentId) {
        return null;
    }
    const student = await User.findOne({ where, transaction, lock: transaction?.LOCK.UPDATE });
    if (student && user.role === 'tutor' && !await findActiveTutor(user.tutorId, transaction)) return null;
    return student;
};

export const getStudentGoalsForm = async (req, res) => {
    try {
        const { studentId } = req.params;
        const data = await Booking.sequelize.transaction(async transaction => {
            const student = await findAccessibleStudent(req.user, studentId, { transaction });
            if (!student) return null;

            let allGoals = await LessonGoal.findAll({ transaction });
            if (!allGoals.length) {
                await Booking.sequelize.query('SELECT pg_advisory_xact_lock(74133802)', { transaction });
                allGoals = await LessonGoal.findAll({ transaction });
                if (!allGoals.length) allGoals = await LessonGoal.bulkCreate(officialMinistryGoals, { transaction });
            }

            await StudentGoalProgress.bulkCreate(allGoals.map(goal => ({
                studentId, goalId: goal.id, rating: 0, notes: '', isChecked: false
            })), { ignoreDuplicates: true, transaction });
            const progress = await StudentGoalProgress.findAll({
                where: { studentId }, include: [{ model: LessonGoal, as: 'goalDetails' }], transaction
            });
            const [header] = await StudentFormHeader.findOrCreate({
                where: { studentId }, defaults: { tutorId: student.myTutor }, transaction
            });
            const practiceLessons = [];
            if (req.user.role === 'tutor') {
                const lessons = await Booking.findAll({
                    where: { studentId, tutorId: req.user.tutorId, status: ['confirmed', 'completed'] },
                    order: [['lessonDate', 'DESC'], ['startTime', 'DESC']], transaction
                });
                const now = new Date();
                const ended = lessons.filter(lesson => lessonInstant(lesson.lessonDate, lesson.endTime) <= now);
                const practices = await LessonPractice.findAll({
                    where: { bookingId: ended.map(lesson => lesson.id) }, transaction
                });
                const byBooking = new Map(practices.map(practice => [practice.bookingId, practice.notes]));
                for (const lesson of ended) {
                    practiceLessons.push({
                        id: lesson.id, lessonDate: lesson.lessonDate, startTime: lesson.startTime,
                        status: lesson.status, notes: byBooking.get(lesson.id) ?? null
                    });
                }
            }
            const visibleHeader = header.get({ plain: true });
            for (const key of Object.keys(visibleHeader)) if (key.startsWith('signedStage')) delete visibleHeader[key];
            return { allGoals, progress, header: visibleHeader, practiceLessons };
        });
        if (!data) return res.status(403).json({ message: 'אין הרשאה לצפות בטופס' });
        const { allGoals, progress, header, practiceLessons } = data;

        const formattedProgress = progress.map(item => {
            const plainItem = item.get({ plain: true });
            if (plainItem.goalDetails && plainItem.goalDetails.stage) {
                plainItem.goalDetails.stage = plainItem.goalDetails.stage.toUpperCase();
            }
            return plainItem;
        });

        const totalGoalsCount = allGoals.length;
        const completedGoalsCount = formattedProgress.filter(item => item.isChecked).length;
        const progressPercentage = totalGoalsCount > 0 ? Math.round((completedGoalsCount / totalGoalsCount) * 100) : 0;

        return res.status(200).json({
            header,
            practiceLessons,
            progress: formattedProgress,
            stats: {
                completedGoalsCount,
                totalGoalsCount,
                progressPercentage
            }
        });

    } catch (error) {
        console.error("error:", error);
        return res.status(500).json({ message: 'שגיאה בשרת בשליפת נתוני הטופס' });
    }
};



export const updateGoalProgress = async (req, res) => {
    const { studentId, goalId, isChecked, rating, notes, bookingId } = req.body;

    if (typeof studentId !== 'string' || typeof goalId !== 'string') {
        return res.status(400).json({ message: 'חסר מזהה תלמיד או מטרה' });
    }
    if ((rating !== undefined && (!Number.isInteger(rating) || rating < 1 || rating > 3)) ||
        (notes !== undefined && (typeof notes !== 'string' || notes.length > 2000))) return res.sendStatus(400);
    if (isChecked !== undefined && typeof isChecked !== 'boolean') {
        return res.status(400).json({ message: 'ערך סימון המטרה אינו תקין' });
    }
    const { role, tutorId } = req.user;
    if (role !== 'tutor' || !tutorId) {
        return res.status(403).json({ message: 'אין הרשאה לעדכן מטרות' });
    }

    try {
        const result = await Booking.sequelize.transaction(async transaction => {
            const student = await findAccessibleStudent(req.user, studentId, { tutorOnly: true, transaction });
            if (!student) return { status: 403, message: 'אין הרשאה לעדכן מטרות לתלמיד זה' };

            const records = await StudentGoalProgress.findAll({ where: { studentId }, transaction });
            const progress = records.find(record => record.goalId === goalId);
            if (!progress) return { status: 404, message: 'סעיף זה לא נמצא' };

            if (isChecked === true && bookingId !== undefined &&
                progress.lessonId && progress.lessonId !== bookingId) {
                return { status: 409, message: 'המטרה משויכת לשיעור קודם. יש לסמן מטרה אחרת עבור שיעור זה' };
            }
            if (isChecked === false && progress.isChecked && progress.lessonId) {
                return { status: 409, message: 'לא ניתן להסיר סימון ממטרה ששויכה לשיעור' };
            }

            const markingGoal = isChecked === true && !progress.isChecked;
            let target;
            if (markingGoal) {
                const lessons = await Booking.findAll({
                    where: { studentId, tutorId, status: { [Op.in]: ['confirmed', 'completed'] } },
                    order: [['lessonDate', 'ASC'], ['startTime', 'ASC']],
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });
                const now = new Date();
                const eligible = lessons.filter(lesson => lessonInstant(lesson.lessonDate, lesson.endTime) <= now);

                const targetId = bookingId === undefined ? progress.lessonId : bookingId;
                if (targetId != null || bookingId !== undefined) {
                    target = eligible.find(lesson => lesson.id === targetId);
                } else {
                    const assigned = new Set(records.map(record => record.lessonId).filter(Boolean));
                    target = eligible.find(lesson => lesson.status === 'confirmed') ??
                        eligible.find(lesson => !assigned.has(lesson.id)) ?? eligible[eligible.length - 1];
                }
                if (!target) {
                    return { status: 409, message: 'אפשר לסמן מטרה רק עבור שיעור מאושר שהסתיים' };
                }
                progress.lessonId = target.id;
            }

            if (isChecked !== undefined) progress.isChecked = isChecked;
            if (rating !== undefined) progress.rating = rating;
            if (notes !== undefined) progress.notes = notes;
            await progress.save({ transaction });

            if (target?.status === 'confirmed') {
                await target.update({ status: 'completed' }, { transaction });
            }

            if (target) await resolveGoalsNotification(studentId, tutorId, transaction);

            return { status: 200, message: 'עודכן בהצלחה', progress };
        });
        const { status, ...body } = result;
        return res.status(status).json(body);
    } catch (error) {
        console.error("Error in updateGoalProgress:", error);
        return res.status(500).json({ message: 'שגיאה בעדכון ההתקדמות' });
    }
};


async function resolveGoalsNotification(studentId, tutorId, transaction) {
    const pending = await Booking.findAll({
        where: { studentId, tutorId, status: 'confirmed' }, transaction
    });
    const now = new Date();
    if (!pending.some(lesson => lessonInstant(lesson.lessonDate, lesson.endTime) <= now)) {
        await Notification.update({ status: NOTIFICATION_STATUS.RESOLVED }, {
            where: { studentId, tutorId, type: NOTIFICATION_TYPES.STUDENT_QUIT_PENDING_GOALS,
                status: NOTIFICATION_STATUS.PENDING }, transaction
        });
    }
}

export const saveLessonPractice = async (req, res) => {
    const { studentId, bookingId, isChecked, notes } = req.body;
    if (isChecked !== true || typeof bookingId !== 'string' ||
        (notes !== undefined && (typeof notes !== 'string' || notes.length > 2000))) {
        return res.status(400).json({ message: 'יש לסמן שבוצע תרגול ולבחור שיעור' });
    }
    try {
        const result = await Booking.sequelize.transaction(async transaction => {
            const student = await findAccessibleStudent(req.user, studentId, { tutorOnly: true, transaction });
            if (!student) return { status: 403 };
            const tutorId = req.user.tutorId;
            const booking = await Booking.findOne({
                where: { id: bookingId, studentId, tutorId }, transaction, lock: transaction.LOCK.UPDATE
            });
            if (!booking) return { status: 404 };
            if (!['confirmed', 'completed'].includes(booking.status) ||
                !(lessonInstant(booking.lessonDate, booking.endTime) <= new Date())) return { status: 409 };
            const [practice] = await LessonPractice.findOrCreate({
                where: { bookingId }, defaults: { notes: notes?.trim() ?? '' }, transaction
            });
            if (notes !== undefined && practice.notes !== notes.trim()) await practice.update({ notes: notes.trim() }, { transaction });
            if (booking.status === 'confirmed') await booking.update({ status: 'completed' }, { transaction });
            await resolveGoalsNotification(studentId, tutorId, transaction);
            return { status: 200, practice };
        });
        if (!result.practice) return res.status(result.status).json({ message: 'אין אפשרות לשמור תרגול בשיעור זה' });
        return res.json({ practice: result.practice });
    } catch {
        return res.status(500).json({ message: 'שגיאה בשמירת התרגול' });
    }
};

export const updateFormHeader = async (req, res) => {
    const { studentId, fields } = req.body;
    const { totalLessonsCount, totalLessonsOtherTutor, isTutorApproved } = fields ?? {};
    if (![totalLessonsCount, totalLessonsOtherTutor].every(value => Number.isInteger(value) && value >= 0 && value <= 1000) ||
        isTutorApproved !== true) return res.sendStatus(400);
    try {
        const status = await Booking.sequelize.transaction(async transaction => {
            const student = await findAccessibleStudent(req.user, studentId, { tutorOnly: true, transaction });
            if (!student) return 403;
            const header = await StudentFormHeader.findOne({ where: { studentId }, transaction });
            if (!header) return 404;
            await header.update({
                totalLessonsCount, totalLessonsOtherTutor, isTutorApproved: true, tutorApprovedAt: new Date(),
                tutorId: req.user.tutorId
            }, { transaction });
            return 200;
        });
        if (status !== 200) return res.sendStatus(status);
        return res.json({ message: 'אישור המורה נשמר' });
    } catch {
        return res.status(500).json({ message: 'שגיאה בעדכון כותרת הטופס' });
    }
};

export const exportFormToPDF = async (req, res) => {
    const { studentId } = req.params;
    try {
        const student = await findAccessibleStudent(req.user, studentId);
        if (!student) return res.status(403).json({ message: 'אין הרשאה לייצא את הטופס' });

        const header = await StudentFormHeader.findOne({ where: { studentId } });
        const progress = await StudentGoalProgress.findAll({
            where: { studentId },
            include: [{ model: LessonGoal, as: 'goalDetails' }]
        });

        if (!header) return res.status(404).json({ message: 'הטופס לא נמצא' });

        const pdfBytes = await buildGoalPdf(student, header, progress);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=goals_form_${studentId}.pdf`);

        return res.status(200).send(Buffer.from(pdfBytes));

    } catch (error) {
        console.error('Error creating PDF:', error);
        return res.status(500).json({ message: 'שגיאה בייצוא קובץ ה-PDF' });
    }
};