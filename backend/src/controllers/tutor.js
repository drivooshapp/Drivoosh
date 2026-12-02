import { isTutorProfileComplete } from '../utils/activeTutor.js';
import { googleLinked } from '../services/googleLinked.js';
import { calendarDate, jerusalemClock, lessonInstant } from '../utils/lessonTime.js';
import { User, Tutor, Booking, Review } from '../models/index.js';
import { Op } from 'sequelize';
import { autoCancelExpiredBookings } from '../utils/bookingUtils.js';



export const getAllTutors = async (req, res) => {
    try {
        const tutors = await Tutor.findAll({
            include: [
                {
                    model: User,
                    as: 'user',
                    where: { accountDeletedAt: null },
                    attributes: ['firstName', 'lastName', 'profileImage', 'city']
                },
                {
                    model: Review,
                    as: 'reviews',
                    attributes: ['id', 'content', 'rating', 'createdAt'],
                    include: [{
                        model: User,
                        as: 'reviewer',
                        attributes: ['firstName', 'lastName', 'profileImage']
                    }]
                }
            ],
            attributes: [
                'id',
                'carModel',
                'pricePerLesson',
                'experienceYears',
                'workStartHour',
                'workEndHour',
                'bio'
            ],
            order: [['experienceYears', 'DESC']]
        });

        res.status(200).json(tutors);

    } catch (error) {
        console.error("שגיאה בשליפת מורים:", error.message);
        res.status(500).json({
            message: "שגיאה בשליפת רשימת המורים",
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};


export const getAllMyStudents = async (req, res) => {
    if (req.user.role !== 'tutor' || !req.user.tutorId) return res.sendStatus(403);
    try {
        const userId = req.user?.id;

        if (!userId) {
            return res.status(401).json({ message: 'משתמש לא נמצא' });
        }

        const tutor = await Tutor.findOne({ where: { userId } });

        if (!tutor) {
            return res.status(404).json({ message: 'פרופיל מורה לא נמצא עבור משתמש זה' });
        }

        const students = await User.findAll({
            where: {
                myTutor: tutor.id,
                role: 'student'
            },
            attributes: ['id', 'firstName', 'lastName', 'profileImage', 'phoneNumber', 'city', 'createdAt'],
            include: [
                {
                    model: Booking,
                    as: 'bookings',
                    where: { tutorId: tutor.id },
                    required: false
                }
            ],
            order: [['firstName', 'ASC']]
        });

        const threeWeeksAgo = new Date();
        threeWeeksAgo.setDate(threeWeeksAgo.getDate() - 21);

        const inactiveStudents = [];
        const unpaidLessonsStudents = [];

        students.forEach(student => {
            const bookings = student.bookings || [];

            const activeStatuses = ['completed', 'confirmed', 'pending'];
            const hasRecentActivity = bookings.some(booking => {
                const lessonDate = new Date(booking.lessonDate);
                return activeStatuses.includes(booking.status) && lessonDate >= threeWeeksAgo;
            });

            if (!hasRecentActivity) {
                inactiveStudents.add ? inactiveStudents.push(student) : inactiveStudents.push(student);
            }

            const hasUnpaidLessons = bookings.some(booking => booking.isPaid === false && booking.status !== 'cancelled');

            if (hasUnpaidLessons) {
                unpaidLessonsStudents.push(student);
            }
        });

        return res.status(200).json({
            success: true,
            count: students.length,
            students,
            inactiveStudents,
            unpaidLessonsStudents
        });

    } catch (error) {
        console.error('Error:', error);
        return res.status(500).json({ message: 'server error' });
    }
};


export const getTutorById = async (req, res) => {
    try {
        const { id } = req.params;

        const tutor = await Tutor.findByPk(id, {
            include: [
                {
                    model: User,
                    as: 'user',
                    where: { accountDeletedAt: null },
                    attributes: ['firstName', 'lastName', 'city', 'phoneNumber', 'profileImage']
                },
                {
                    model: Review,
                    as: 'reviews',
                    include: [{
                        model: User,
                        as: 'reviewer',
                        attributes: ['firstName', 'lastName', 'profileImage']
                    }]
                }
            ],
            attributes: [
                'id', 'carModel', 'pricePerLesson',
                'experienceYears', 'workStartHour', 'workEndHour',
                'BufferTime', 'lessonDuration', 'bio'
            ]
        });

        if (!tutor) {
            return res.status(404).json({ message: "המורה לא נמצא" });
        }

        res.status(200).json(tutor);

    } catch (error) {
        console.error("שגיאה בשליפת נתוני מורה:", error.message);
        res.status(500).json({ message: "שגיאה בשרת" });
    }
};


export const getMyProfile = async (req, res) => {
    if (req.user.role !== 'tutor' || !req.user.tutorId) return res.sendStatus(403);
    try {
        const tutorProfile = await Tutor.findOne({
            where: { userId: req.user.id },
            include: [{
                model: User,
                as: 'user',
                attributes: ['firstName', 'lastName', 'identityNumber', 'email', 'city', 'phoneNumber', 'profileImage', 'role', 'isSetupComplete']
            }]
        });

        if (!tutorProfile) {
            return res.status(404).json({ message: "פרופיל מורה לא נמצא" });
        }

        const profile = tutorProfile.toJSON();
        profile.user.isSetupComplete = isTutorProfileComplete(profile.user);
        res.status(200).json({ ...profile, googleLinked: await googleLinked(req.user.id) });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "שגיאה בשליפת פרופיל המורה" });
    }
};


export const updateTutorProfile = async (req, res) => {
    try {
        if (req.user.role !== "tutor" || !req.user.tutorId) return res.sendStatus(403);
        const userId = req.user.id;

        const {
            firstName, lastName, identityNumber, phoneNumber, city, profileImage, // שדות של User
            carModel, pricePerLesson, lessonDuration, experienceYears, bio, BufferTime, workStartHour, workEndHour // שדות של Tutor
        } = req.body;

        if (city !== undefined && (typeof city !== 'string' || !city.trim() || city.length > 255)) {
            return res.status(400).json({ message: 'עיר היא שדה חובה' });
        }
        const validHour = value => value === undefined || (typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
        if (!validHour(workStartHour) || !validHour(workEndHour) ||
            (BufferTime !== undefined && (!Number.isInteger(BufferTime) || BufferTime < 0 || BufferTime > 120)) ||
            (lessonDuration !== undefined && (!Number.isInteger(lessonDuration) || lessonDuration < 1 || lessonDuration > 240)) ||
            (pricePerLesson !== undefined && (!Number.isInteger(pricePerLesson) || pricePerLesson < 0))) {
            return res.status(400).json({ message: 'הגדרות השיעור אינן תקינות' });
        }
        const saved = await User.sequelize.transaction(async transaction => {
            const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
            const tutor = await Tutor.findOne({ where: { userId }, transaction, lock: transaction.LOCK.UPDATE });
            if (!user || user.accountDeletedAt || !tutor) throw new Error('Missing tutor profile');
            user.set(Object.fromEntries(Object.entries({ firstName, lastName, identityNumber, phoneNumber, city, profileImage }).filter(([, value]) => value !== undefined)));
            if (!user.city?.trim()) return false;
            user.isSetupComplete = isTutorProfileComplete(user);
            await user.save({ transaction });
            await tutor.update({ carModel, pricePerLesson, lessonDuration, experienceYears,
                bio, BufferTime, workStartHour, workEndHour }, { transaction });
            return true;
        });
        if (!saved) return res.status(400).json({ message: 'עיר היא שדה חובה' });

        const updatedProfile = await Tutor.findOne({
            where: { userId },
            include: [{ model: User, as: 'user', attributes: ['id', 'firstName', 'lastName', 'identityNumber', 'email', 'phoneNumber', 'city', 'profileImage', 'isSetupComplete'] }]
        });

        res.status(200).json({
            message: "פרופיל המורה עודכן בהצלחה!",
            tutor: updatedProfile
        });


    } catch (error) {
        console.error("Tutor profile update failed");
        res.status(500).json({ message: "שגיאה בעדכון הפרופיל" });
    }
};


export const getTutorDashboardData = async (req, res) => {
    if (req.user.role !== 'tutor' || !req.user.tutorId) return res.sendStatus(403);
    try {
        const userId = req.user.id;
        const tutor = await Tutor.findOne({ where: { userId } });

        if (!tutor) {
            return res.status(404).json({ message: "פרופיל מורה לא נמצא" });
        }

        await autoCancelExpiredBookings({ tutorId: req.user.tutorId });

        const user = await User.findByPk(userId, {
            attributes: ['firstName', 'lastName', 'email', 'phoneNumber', 'city', 'profileImage']
        });

        const now = new Date();
        const { date } = jerusalemClock(now);
        const startOfToday = calendarDate(date);
        const startOfTomorrow = calendarDate(date, 1);

        const todayBookings = await Booking.findAll({
            where: {
                tutorId: tutor.id,
                lessonDate: { [Op.gte]: startOfToday, [Op.lt]: startOfTomorrow },
                status: { [Op.in]: ['confirmed', 'pending', 'completed'] }
            },
            order: [['startTime', 'ASC']]
        });

        const todayLessonsCount = todayBookings.filter((b) => ['confirmed', 'completed'].includes(b.status)).length;
        const completedTodayCount = todayBookings.filter(b => b.status === 'completed').length;
        const pendingTodayCount = todayBookings.filter(b => b.status === 'pending').length;
        const todayUniqueStudents = new Set(todayBookings.map(b => b.studentId)).size;

        const futureBookings = await Booking.findAll({
            where: {
                tutorId: tutor.id,
                status: 'confirmed',
                lessonDate: { [Op.gte]: startOfToday }
            },
            include: [
                {
                    model: User,
                    as: 'student',
                    attributes: ['firstName', 'lastName']
                }
            ],
            order: [['lessonDate', 'ASC'], ['startTime', 'ASC']]
        });

        const nextBooking = futureBookings.find(
            booking => lessonInstant(booking.lessonDate, booking.endTime) > now
        ) || null;

        let studentFullName = '';
        if (nextBooking && nextBooking.student) {
            studentFullName = `${nextBooking.student.firstName} ${nextBooking.student.lastName || ''}`.trim();
        }

        const totalPendingCount = await Booking.count({
            where: { tutorId: tutor.id, status: 'pending' }
        });

        const confirmedBookings = await Booking.findAll({
            where: {
                tutorId: tutor.id,
                status: 'confirmed',
                lessonDate: { [Op.lt]: startOfTomorrow }
            },
            include: [{ model: User, as: 'student', attributes: ['firstName', 'lastName'] }],
            order: [['lessonDate', 'DESC'], ['endTime', 'DESC']]
        });
        const pendingGoalsBooking = confirmedBookings.find(
            booking => lessonInstant(booking.lessonDate, booking.endTime) <= now
        );

        return res.status(200).json({
            tutor: {
                id: tutor.id,
                userId: tutor.userId,
                carModel: tutor.carModel,
                pricePerLesson: tutor.pricePerLesson,
                lessonDuration: tutor.lessonDuration,
                workStartHour: tutor.workStartHour,
                workEndHour: tutor.workEndHour,
                BufferTime: tutor.BufferTime,
                experienceYears: tutor.experienceYears,
                bio: tutor.bio,
                NotesForStudents: tutor.NotesForStudents,

                firstName: user?.firstName || req.user?.firstName || '',
                lastName: user?.lastName || req.user?.lastName || '',
                profileImage: user?.profileImage || null,

                stats: {
                    todayLessons: todayLessonsCount,
                    completedToday: completedTodayCount,
                    todayPending: pendingTodayCount,
                    todayStudents: todayUniqueStudents,
                    totalPending: totalPendingCount
                },
                nextLesson: nextBooking ? {
                    id: nextBooking.id,
                    studentId: nextBooking.studentId,
                    studentName: studentFullName,
                    pickupLocation: nextBooking.pickupLocation || 'טרם עודכן',
                    startTime: nextBooking.startTime,
                    endTime: nextBooking.endTime,
                    lessonDate: nextBooking.lessonDate,
                    status: nextBooking.status
                } : null,
                urgentAlerts: {
                    hasPendingGoals: !!pendingGoalsBooking,
                    pendingGoalsStudentId: pendingGoalsBooking?.studentId ?? null,
                    pendingGoalsBookingId: pendingGoalsBooking?.id ?? null,
                    pendingGoalsStudentName: pendingGoalsBooking?.student
                        ? `${pendingGoalsBooking.student.firstName} ${pendingGoalsBooking.student.lastName || ''}`.trim()
                        : null,
                    totalPendingRequests: totalPendingCount
                },
                systemStatus: {
                    isOnline: true,
                    statusText: 'מערכת תקינה ופעילה'
                }
            }
        });

    } catch (error) {
        console.error("Dashboard Error:", error);
        return res.status(500).json({
            message: "שגיאה בשרת",
            error: error.message
        });
    }
};


export const getTutorWeeklySchedule = async (req, res) => {
    if (req.user.role !== 'tutor' || !req.user.tutorId) return res.sendStatus(403);
    try {
        const tutorId = req.user.tutorId;

        if (!tutorId) {
            return res.status(400).json({ message: 'Tutor ID is missing' });
        }

        const { date } = jerusalemClock();
        const startOfToday = calendarDate(date);
        const endOfWeek = calendarDate(date, 7);

        const rawBookingsCount = await Booking.count({
            where: {
                tutorId: tutorId,
                lessonDate: { [Op.gte]: startOfToday, [Op.lt]: endOfWeek },
                status: { [Op.in]: ['pending', 'confirmed', 'completed'] }
            }
        });

        const bookings = await Booking.findAll({
            where: {
                tutorId: tutorId,
                lessonDate: {
                    [Op.gte]: startOfToday, [Op.lt]: endOfWeek
                },
                status: {
                    [Op.in]: ['pending', 'confirmed', 'completed']
                }
            },
            include: [
                {
                    model: User,
                    as: 'student',
                    attributes: ['id', 'firstName', 'lastName', 'phoneNumber', 'profileImage', 'city']
                }
            ],
            order: [
                ['lessonDate', 'ASC'],
                ['startTime', 'ASC']
            ]
        });

        const tutorSettings = await Tutor.findByPk(tutorId, {
            attributes: ['workStartHour', 'workEndHour', 'lessonDuration', 'BufferTime']
        });

        return res.status(200).json({
            success: true,
            timeRange: {
                from: startOfToday,
                to: endOfSeventhDay
            },
            tutorSettings,
            bookings
        });

    } catch (error) {
        console.error('error:', error);
        return res.status(500).json({ success: false, message: 'Internal server error' });
    }
};


export const getAllMyHistory = async (req, res) => {
    if (req.user.role !== 'tutor' || !req.user.tutorId) return res.sendStatus(403);
    try {
        const tutorId = req.user.tutorId;

        const historyBookings = await Booking.findAll({
            where: {
                tutorId: tutorId,
                status: {
                    [Op.in]: ['completed', 'cancelled']
                }
            },
            include: [
                {
                    model: User,
                    as: 'student',
                    attributes: ['id', 'firstName', 'lastName', 'profileImage', 'phoneNumber']
                }
            ],
            order: [
                ['lessonDate', 'DESC'],
                ['startTime', 'DESC']
            ]
        });

        return res.status(200).json({
            success: true,
            count: historyBookings.length,
            history: historyBookings
        });

    } catch (error) {
        console.error('Error fetching tutor history:', error);
        return res.status(500).json({
            success: false,
            message: 'שגיאת שרת בהבאת היסטוריית השיעורים'
        });
    }
};