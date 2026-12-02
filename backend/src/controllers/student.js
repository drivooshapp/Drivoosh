import { randomUUID } from 'node:crypto';
import { googleLinked } from '../services/googleLinked.js';
import { closeBookingActions, notifyBooking } from '../services/notificationEvents.js';
import { findActiveTutor } from '../utils/activeTutor.js';
import { lessonInstant, lessonDay } from '../utils/lessonTime.js';
import { Op } from "sequelize";
import { User, Tutor, Booking, Notification } from "../models/index.js";
import { NOTIFICATION_STATUS, NOTIFICATION_TYPES } from "../models/Notification.js";
import { autoCancelExpiredBookings } from "../utils/bookingUtils.js";
import { validateStudentCanDisconnectOrSwitchTutor } from "../utils/studentTutorValidation.js";
import { StudentGoalProgress } from "../models/index.js";


export const getMyProfile = async (req, res) => {
    if (req.user.role !== 'student') return res.sendStatus(403);
    try {
        const student = await User.findByPk(req.user.id, {
            attributes:
                ['id', 'firstName', 'lastName', 'identityNumber', 'email', 'phoneNumber', 'street', 'city', 'profileImage', 'role', 'createdAt', 'studentFields', 'isSetupComplete'],
            include: [
                {
                    model: Tutor,
                    as: 'chosenTutor',
                    attributes: ['id', 'pricePerLesson', 'lessonDuration'],
                    include: [{
                        model: User,
                        as: 'user',
                        attributes: ['id', 'firstName', 'lastName', 'profileImage', 'phoneNumber']
                    }]
                },
                {
                    model: StudentGoalProgress,
                    as: 'goalsProgress',
                    attributes: ['goalId', 'isChecked']
                }
            ]
        });

        if (!student) {
            return res.status(404).json({ message: "משתמש לא נמצא" });
        }

        res.status(200).json({ ...student.toJSON(), googleLinked: await googleLinked(req.user.id) });

    } catch (error) {
        res.status(500).json({ message: "שגיאה בשליפת פרופיל התלמיד" });
    }
};


export const getStudentProfile = async (req, res) => {
    const { studentId } = req.params;
    const currentTutorId = req.user.tutorId;
    if (req.user.role !== "tutor" || !currentTutorId) return res.sendStatus(403);
    try {
        await autoCancelExpiredBookings({ tutorId: currentTutorId, studentId });

        const student = await User.findOne({
            where: { id: studentId, role: "student", myTutor: currentTutorId },
            attributes: ["id", "firstName", "lastName", "email", "phoneNumber", "street", "city", "profileImage", "createdAt", "studentFields"],
            include: [{
                model: Tutor,
                as: "chosenTutor",
                attributes: ["id", "pricePerLesson", "lessonDuration"]
            }]
        });

        if (!student) {
            return res.status(404).json({ message: "תלמיד לא נמצא" });
        }

        const bookings = await Booking.findAll({
            where: { studentId },
            order: [
                ["lessonDate", "ASC"],
                ["startTime", "ASC"]
            ]
        });

        const currentTutorBookings = bookings.filter(b => String(b.tutorId) === String(currentTutorId));
        const completedLessons = currentTutorBookings.filter(b => b.status === "completed");
        const pendingOrConfirmed = currentTutorBookings.filter(b => b.status === "pending" || b.status === "confirmed");
        const cancelledLessons = currentTutorBookings.filter(b => b.status === "cancelled");

        const completedWithOtherTutors = bookings.filter(
            b => String(b.tutorId) !== String(currentTutorId) && b.status === "completed"
        ).length;

        const studentFields = student.studentFields || {};
        const externalLessonsCount = Number(studentFields.externalLessonsCount) || 0;
        const externalLessonsProofUrl = studentFields.externalLessonsProofUrl || null;
        const isExternalLessonsVerified = Boolean(studentFields.isExternalLessonsVerified);

        const previousLessonsCount = completedWithOtherTutors + externalLessonsCount;
        const totalOverallCompletedLessons = completedLessons.length + previousLessonsCount;

        const totalPaid = completedLessons.reduce((sum, b) => sum + parseFloat(b.priceAtBooking || 0), 0);
        const upcomingRevenue = pendingOrConfirmed.reduce((sum, b) => sum + parseFloat(b.priceAtBooking || 0), 0);

        const now = new Date();
        const nextLesson = bookings.find(b =>
            (b.status === "pending" || b.status === "confirmed") && lessonInstant(b.lessonDate, b.endTime) > now
        ) || null;

        const pastLessons = bookings.filter(b => lessonInstant(b.lessonDate, b.endTime) <= now);
        const lastLesson = pastLessons[pastLessons.length - 1] || null;

        const hasUncompletedPastConfirmedLesson = currentTutorBookings.some(
            booking => booking.status === 'confirmed' && lessonInstant(booking.lessonDate, booking.endTime) <= now
        );

        const monthsMap = {};
        const monthNamesHe = ["ינו׳", "פבר׳", "מרץ", "אפר׳", "מאי", "יוני", "יולי", "אוג׳", "ספט׳", "אוק׳", "נוב׳", "דצמ׳"];

        completedLessons.forEach(b => {
            const [year, month] = lessonDay(b.lessonDate).split('-').map(Number);
            const monthIndex = month - 1;
            const key = `${year}-${monthIndex}`;

            if (!monthsMap[key]) {
                monthsMap[key] = {
                    sortKey: year * 12 + monthIndex,
                    label: `${monthNamesHe[monthIndex]} ${String(year).substring(2)}`,
                    count: 0
                };
            }
            monthsMap[key].count += 1;
        });

        const sortedMonths = Object.values(monthsMap)
            .sort((a, b) => a.sortKey - b.sortKey)
            .map(item => ({
                label: item.label,
                count: item.count
            }));

        return res.status(200).json({
            student: {
                id: student.id,
                firstName: student.firstName,
                lastName: student.lastName,
                email: student.email,
                phoneNumber: student.phoneNumber,
                city: student.city,
                street: student.street,
                profileImage: student.profileImage,
                createdAt: student.createdAt,
                lessonPrice: student.chosenTutor?.pricePerLesson || 0,
                lessonDuration: student.chosenTutor?.lessonDuration || 45,
                studentFields
            },
            statistics: {
                completedWithCurrentTutor: completedLessons.length,
                previousLessonsCount,
                externalLessonsCount,
                externalLessonsProofUrl,
                isExternalLessonsVerified,
                totalOverallCompletedLessons,
                totalLessonsCount: bookings.length,
                completedLessons: completedLessons.length,
                pendingLessons: pendingOrConfirmed.length,
                cancelledLessons: cancelledLessons.length,
                cancellationRate: bookings.length > 0 ? Math.round((cancelledLessons.length / bookings.length) * 100) : 0,
                hasUncompletedPastConfirmedLesson
            },
            financials: {
                totalPaid,
                upcomingRevenue
            },
            nextLesson: nextLesson ? {
                id: nextLesson.id,
                date: nextLesson.lessonDate,
                startTime: nextLesson.startTime,
                endTime: nextLesson.endTime,
                pickupLocation: nextLesson.pickupLocation,
                status: nextLesson.status
            } : null,
            lastLesson: lastLesson ? {
                id: lastLesson.id,
                date: lastLesson.lessonDate,
                startTime: lastLesson.startTime,
                endTime: lastLesson.endTime,
                pickupLocation: lastLesson.pickupLocation,
                status: lastLesson.status
            } : null,
            lastGoalsForm: {
                exists: false
            },
            chartData: sortedMonths
        });

    } catch (error) {
        console.error("error", error);
        return res.status(500).json({ message: "שגיאה בשליפת פרופיל התלמיד" });
    }
};


export const updateStudentProfile = async (req, res) => {
    try {
        const {
            firstName,
            lastName,
            identityNumber,
            phoneNumber,
            city,
            street,
            profileImage,
            hasPassedTheory
        } = req.body;

        if (req.user.role !== "student") return res.sendStatus(403);
        const userId = req.user.id;

        if ([firstName, lastName, identityNumber, phoneNumber, city, street, profileImage].some(
            value => value !== undefined && value !== null && typeof value !== 'string'
        ) || (hasPassedTheory !== undefined && typeof hasPassedTheory !== 'boolean')) return res.sendStatus(400);

        const saved = await User.sequelize.transaction(async transaction => {
            const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!user || user.accountDeletedAt) return false;
            user.set(Object.fromEntries(Object.entries({
                firstName, lastName, identityNumber, phoneNumber: phoneNumber || undefined, city, street, profileImage
            }).filter(([, value]) => value !== undefined)));
            if (hasPassedTheory !== undefined) {
                user.studentFields = { ...user.studentFields, hasPassedTheory };
            }
            user.isSetupComplete = [user.firstName, user.lastName, user.identityNumber, user.phoneNumber,
                user.city, user.street].every(value => typeof value === 'string' && Boolean(value.trim())) &&
                user.studentFields?.hasPassedTheory === true;
            await user.save({ transaction });
            return true;
        });
        if (!saved) return res.sendStatus(404);

        const updatedUser = await User.findByPk(userId, {
            attributes: ["id", "firstName", "lastName", "identityNumber", "email", "phoneNumber", "city", "street", "profileImage", "studentFields", "isSetupComplete"],
            include: [{
                model: Tutor,
                as: 'chosenTutor',
                include: [{
                    model: User,
                    as: 'user',
                    attributes: ['firstName', 'lastName', 'phoneNumber', 'profileImage']
                }]
            }]
        });

        res.status(200).json({ message: "הפרופיל עודכן בהצלחה", user: updatedUser });

    } catch (error) {
        console.error("Student profile update failed");
        res.status(500).json({ message: "שגיאה בעדכון הפרטים" });
    }
};


export const updateExternalLessons = async (req, res) => {
    const { role, tutorId } = req.user;
    if (role !== 'tutor' || !tutorId) return res.sendStatus(403);
    const { studentId } = req.params;
    const { externalLessonsCount, externalLessonsProofUrl, isVerified } = req.body;
    if (!Number.isInteger(externalLessonsCount) || externalLessonsCount < 0 || externalLessonsCount > 1000 ||
        (isVerified !== undefined && typeof isVerified !== 'boolean') ||
        (externalLessonsProofUrl != null && (typeof externalLessonsProofUrl !== 'string' ||
            externalLessonsProofUrl.length > 2048 || !/^https:\/\//i.test(externalLessonsProofUrl)))) {
        return res.status(400).json({ message: 'פרטי השיעורים החיצוניים אינם תקינים' });
    }

    try {
        const updated = await User.sequelize.transaction(async transaction => {
            const student = await User.findOne({
                where: { id: studentId, role: 'student', myTutor: tutorId, accountDeletedAt: null },
                transaction, lock: transaction.LOCK.UPDATE
            });
            if (!student || !await findActiveTutor(tutorId, transaction)) return null;
            const proofUrl = externalLessonsProofUrl === undefined
                ? student.studentFields?.externalLessonsProofUrl ?? null : externalLessonsProofUrl;
            const studentFields = {
                ...student.studentFields,
                externalLessonsCount,
                externalLessonsProofUrl: proofUrl,
                externalLessonsProofTutorId: externalLessonsProofUrl === undefined
                    ? student.studentFields?.externalLessonsProofTutorId ?? null : proofUrl ? tutorId : null,
                isExternalLessonsVerified: isVerified ?? true
            };
            await student.update({ studentFields }, { transaction });
            return { studentFields, proofUrl };
        });
        if (!updated) return res.sendStatus(404);
        return res.json({ message: 'עודכן בהצלחה', ...updated });
    } catch {
        return res.status(500).json({ message: 'שגיאה בעדכון הנתונים' });
    }
};

export const getTutorStudentHistory = async (req, res) => {
    const tutorId = req.user.tutorId;
    if (req.user.role !== "tutor" || !tutorId) return res.sendStatus(403);
    const { studentId } = req.params;

    try {
        const now = new Date();

        const history = await Booking.findAll({
            where: {
                studentId,
                tutorId,
                [Op.or]: [
                    { status: "completed" },
                ]
            },
            order: [
                ["lessonDate", "DESC"],
                ["startTime", "DESC"]
            ]
        });

        return res.status(200).json(history);
    } catch (error) {
        console.error("error", error);
        return res.status(500).json({ message: "שגיאה בשליפת ההיסטוריה" });
    }
};


const changeTutor = async (req, res, nextTutorId) => {
    if (req.user.role !== 'student') return res.sendStatus(403);
    try {
        const result = await User.sequelize.transaction(async transaction => {
            const student = await User.findByPk(req.user.id, { transaction, lock: transaction.LOCK.UPDATE });
            if (!student || student.accountDeletedAt) return { status: 404, message: 'התלמיד לא נמצא' };
            if (student.myTutor === nextTutorId) return { status: 200, message: 'השיוך כבר מעודכן' };
            const tutorId = student.myTutor;
            for (const id of [tutorId, nextTutorId].filter(Boolean).sort()) {
                const active = await findActiveTutor(id, transaction);
                if (!active && id === nextTutorId) return { status: 404, message: 'המורה לא נמצא' };
            }
            if (tutorId) {
                const validation = await validateStudentCanDisconnectOrSwitchTutor(student.id, tutorId, transaction);
                if (!validation.allowed) return validation;
                const bookings = await Booking.findAll({
                    where: { studentId: student.id, tutorId, status: ['pending', 'confirmed'] },
                    transaction, lock: transaction.LOCK.UPDATE
                });
                await Booking.update({ status: 'cancelled' }, {
                    where: { id: bookings.map(booking => booking.id), status: ['pending', 'confirmed'] },
                    transaction
                });
                for (const booking of bookings) {
                    await closeBookingActions(booking.id, transaction);
                    await notifyBooking(booking, NOTIFICATION_TYPES.STUDENT_CANCELLED, transaction);
                }
                await Notification.update({ status: NOTIFICATION_STATUS.RESOLVED }, {
                    where: { studentId: student.id, tutorId, type: NOTIFICATION_TYPES.STUDENT_QUIT_PENDING_GOALS },
                    transaction
                });
            }
            await student.update({
                myTutor: nextTutorId,
                studentFields: { ...student.studentFields, tutorSelectedAt: nextTutorId ? new Date() : null }
            }, { transaction });
            for (const [id, joined] of [[tutorId, false], [nextTutorId, true]]) {
                if (!id) continue;
                await Notification.create({
                    tutorId: id, studentId: student.id, eventKey: randomUUID(), recipient: 'tutor',
                    type: joined ? NOTIFICATION_TYPES.STUDENT_JOINED : NOTIFICATION_TYPES.STUDENT_LEFT,
                    title: joined ? 'תלמיד חדש שויך אליך' : 'תלמיד עזב את מסגרת הלימודים',
                    content: `${student.firstName} ${student.lastName} ${joined ? 'הצטרף למסגרת הלימודים שלך' : 'עזב את מסגרת הלימודים שלך'}`,
                }, { transaction });
            }
            return { status: 200, message: nextTutorId ? 'המורה נבחר בהצלחה' : 'המורה הוסר בהצלחה' };
        });
        return res.status(result.status).json({ message: result.message });
    } catch {
        return res.status(500).json({ message: 'שגיאה בעדכון שיוך המורה' });
    }
};

export const selectTutor = (req, res) => changeTutor(req, res, req.params.tutorId);
export const unselectTutor = (req, res) => changeTutor(req, res, null);
