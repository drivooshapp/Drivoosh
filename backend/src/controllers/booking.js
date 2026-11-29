import { calendarDate, jerusalemClock, lessonInstant, lessonDay } from '../utils/lessonTime.js';
import { Booking, Tutor, User, StudentGoalProgress, LessonGoal } from '../models/index.js';
import { Op } from 'sequelize';



const calculateEndTime = (startTime, durationMinutes) => {
    const [hours, minutes] = startTime.split(':').map(Number);
    const totalMinutes = hours * 60 + minutes + durationMinutes;
    const endH = Math.floor(totalMinutes / 60).toString().padStart(2, '0');
    const endM = (totalMinutes % 60).toString().padStart(2, '0');
    return `${endH}:${endM}`;
};


export const createBooking = async (req, res) => {
    try {
        const { lessonDate, startTime, tutorId, pickupLocation, notes } = req.body;
        const studentId = req.user?.id;

        const tutor = await Tutor.findByPk(tutorId);
        if (!tutor) {
            return res.status(404).json({ message: "המורה לא נמצא" });
        }

        const BUFFER_TIME = Number(tutor.BufferTime || 15);
        const lessonDuration = Number(tutor.lessonDuration || 45);
        if (typeof startTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) {
            return res.status(400).json({ message: "פורמט שעה לא תקין" });
        }

        const [hours, minutes] = startTime.split(':').map(Number);
        const startTotalMinutes = hours * 60 + minutes;
        const endTotalMinutes = startTotalMinutes + lessonDuration;

        const startOfDay = calendarDate(lessonDate);
        const nextDay = calendarDate(lessonDate, 1);
        if (!Number.isFinite(startOfDay.getTime()) || lessonDay(startOfDay) !== lessonDate ||
            !(lessonInstant(lessonDate, startTime) > new Date())) {
            return res.status(400).json({ message: "תאריך או שעת שיעור לא תקינים" });
        }

        const overlappingBookings = await Booking.findAll({
            where: {
                tutorId,
                lessonDate: { [Op.gte]: startOfDay, [Op.lt]: nextDay },
                status: { [Op.ne]: 'cancelled' }
            }
        });

        const isTaken = overlappingBookings.some(b => {
            const [bStartH, bStartM] = b.startTime.split(':').map(Number);
            const [bEndH, bEndM] = b.endTime.split(':').map(Number);

            const bStartMinutes = bStartH * 60 + bStartM;
            const bEndMinutes = bEndH * 60 + bEndM;

            const overlapAsPrior = endTotalMinutes + BUFFER_TIME > bStartMinutes && startTotalMinutes < bStartMinutes;
            const overlapAsSuccessor = startTotalMinutes < bEndMinutes + BUFFER_TIME && endTotalMinutes > bEndMinutes;
            const inside = startTotalMinutes >= bStartMinutes && startTotalMinutes < bEndMinutes;

            return overlapAsPrior || overlapAsSuccessor || inside;
        });

        if (isTaken) {
            return res.status(400).json({ message: "השעה שנבחרה אינה פנויה (חופפת לשיעור קיים או לזמן הפסקה)" });
        }

        const finalEndTime = calculateEndTime(startTime, lessonDuration);

        const newBooking = await Booking.create({
            studentId,
            tutorId,
            lessonDate: startOfDay,
            pickupLocation,
            startTime,
            endTime: finalEndTime,
            notes: notes || "",
            priceAtBooking: tutor.pricePerLesson || 0,
            status: 'pending'
        });

        return res.status(201).json({
            message: "בקשת השיעור נשלחה למורה בהצלחה",
            booking: newBooking
        });

    } catch (error) {
        console.error("error:", error);
        return res.status(500).json({
            message: "שגיאה פנימית בשרת בעת יצירת ההזמנה",
            details: error.message
        });
    }
};


// export const getAvailableSlots = async (req, res) => {
//     try {
//         const { tutorId } = req.params;
//         const { date } = req.query;

//         const tutor = await Tutor.findByPk(tutorId);
//         if (!tutor) return res.status(404).json({ message: "המורה לא נמצא" });

//         const BUFFER_TIME = Number(tutor.bufferTime || tutor.BufferTime || 0);
//         const lessonDuration = Number(tutor.lessonDuration);

//         const now = new Date();

//         const todayStr = new Intl.DateTimeFormat('en-CA', {
//             timeZone: 'Asia/Jerusalem',
//             year: 'numeric',
//             month: '2-digit',
//             day: '2-digit'
//         }).format(now);

//         const israelTimeStr = now.toLocaleTimeString('en-GB', {
//             timeZone: 'Asia/Jerusalem',
//             hour12: false,
//             hour: '2-digit',
//             minute: '2-digit'
//         });
//         const [currH, currM] = israelTimeStr.split(':').map(Number);
//         const currentTotalMinutes = currH * 60 + currM;

//         const startOfDay = new Date(`${date}T00:00:00.000Z`);
//         const endOfDay = new Date(`${date}T23:59:59.999Z`);

//         const existingBookings = await Booking.findAll({
//             where: {
//                 tutorId,
//                 lessonDate: { [Op.between]: [startOfDay, endOfDay] },
//                 status: { [Op.ne]: 'cancelled' }
//             },
//             attributes: ['startTime', 'endTime', 'status']
//         });

//         const busyRanges = existingBookings.map(b => {
//             const [startH, startM] = b.startTime.split(':').map(Number);
//             const [endH, endM] = b.endTime.split(':').map(Number);
//             const startMin = startH * 60 + startM;
//             const endMin = endH * 60 + endM;

//             return {
//                 start: startMin,
//                 end: endMin,
//                 originalStr: `${b.startTime}-${b.endTime}`
//             };
//         });

//         const startH = parseInt((tutor.workStartHour || "08:00").split(':')[0]);
//         const endH = parseInt((tutor.workEndHour || "20:00").split(':')[0]);

//         const allPossibleSlots = [];
//         const step = 15;

//         for (let totalMin = startH * 60; totalMin + lessonDuration <= endH * 60; totalMin += step) {
//             const h = Math.floor(totalMin / 60).toString().padStart(2, '0');
//             const m = (totalMin % 60).toString().padStart(2, '0');
//             allPossibleSlots.push(`${h}:${m}`);
//         }

//         const availableSlots = allPossibleSlots.filter(slot => {
//             const [h, m] = slot.split(':').map(Number);
//             const slotStartMinutes = h * 60 + m;
//             const slotEndMinutes = slotStartMinutes + lessonDuration;

//             const isOverlap = busyRanges.some(range => {
//                 const overlapAsPrior = slotEndMinutes + BUFFER_TIME > range.start && slotStartMinutes < range.start;
//                 const overlapAsSuccessor = slotStartMinutes < range.end + BUFFER_TIME && slotEndMinutes > range.end;
//                 const inside = slotStartMinutes >= range.start && slotStartMinutes < range.end;

//                 return overlapAsPrior || overlapAsSuccessor || inside;
//             });

//             if (isOverlap) return false;

//             if (date === todayStr) {
//                 if (slotStartMinutes <= currentTotalMinutes + 5) return false;
//             }

//             return true;
//         });
//         console.log("availableSlots:", availableSlots);
//         res.status(200).json(availableSlots);

//     } catch (error) {
//         console.log("error:", error);
//         res.status(500).json({ message: "שגיאה בחישוב שעות", error: error.message });
//     }
// };

export const getAvailableSlots = async (req, res) => {
    try {
        const { tutorId } = req.params;
        const { date } = req.query;

        const tutor = await Tutor.findByPk(tutorId);
        if (!tutor) {
            return res.status(404).json({ message: "המורה לא נמצא" });
        }

        const BUFFER_TIME = Number(tutor.bufferTime || tutor.BufferTime || 0);
        const lessonDuration = Number(tutor.lessonDuration);

        const now = new Date();
        const { date: todayStr } = jerusalemClock(now);
        const startOfDay = calendarDate(date);
        const nextDay = calendarDate(date, 1);
        if (!Number.isFinite(startOfDay.getTime()) || lessonDay(startOfDay) !== date || date < todayStr) {
            return res.status(200).json([]);
        }

        const existingBookings = await Booking.findAll({
            where: {
                tutorId,
                lessonDate: { [Op.gte]: startOfDay, [Op.lt]: nextDay },
                status: { [Op.ne]: 'cancelled' }
            },
            attributes: ['startTime', 'endTime', 'status']
        });

        const busyRanges = existingBookings.map(b => {
            const [startH, startM] = b.startTime.split(':').map(Number);
            const [endH, endM] = b.endTime.split(':').map(Number);
            const startMin = startH * 60 + startM;
            const endMin = endH * 60 + endM;

            return {
                start: startMin,
                end: endMin,
                originalStr: `${b.startTime}-${b.endTime}`
            };
        });

        const parseWorkHourToMinutes = (timeStr, defaultMinutes) => {
            if (!timeStr) return defaultMinutes;
            const [h, m] = timeStr.split(':').map(Number);
            if (h === 0 && (m === 0 || isNaN(m))) return 1440;
            return h * 60 + (m || 0);
        };

        const startMin = parseWorkHourToMinutes(tutor.workStartHour, 8 * 60); // ברירת מחדל 08:00
        let endMin = parseWorkHourToMinutes(tutor.workEndHour, 20 * 60);    // ברירת מחדל 20:00

        if (endMin <= startMin) {
            endMin = 24 * 60;
        }

        const allPossibleSlots = [];
        const step = 15;

        for (let totalMin = startMin; totalMin + lessonDuration <= endMin; totalMin += step) {
            const h = Math.floor(totalMin / 60).toString().padStart(2, '0');
            const m = (totalMin % 60).toString().padStart(2, '0');
            allPossibleSlots.push(`${h}:${m}`);
        }

        const availableSlots = allPossibleSlots.filter(slot => {
            const [h, m] = slot.split(':').map(Number);
            const slotStartMinutes = h * 60 + m;
            const slotEndMinutes = slotStartMinutes + lessonDuration;

            const isOverlap = busyRanges.some(range => {
                const overlapAsPrior = slotEndMinutes + BUFFER_TIME > range.start && slotStartMinutes < range.start;
                const overlapAsSuccessor = slotStartMinutes < range.end + BUFFER_TIME && slotEndMinutes > range.end;
                const inside = slotStartMinutes >= range.start && slotStartMinutes < range.end;

                return overlapAsPrior || overlapAsSuccessor || inside;
            });

            if (isOverlap) return false;

            return date !== todayStr || lessonInstant(date, slot).getTime() > now.getTime() + 5 * 60 * 1000;
        });

        res.status(200).json(availableSlots);

    } catch (error) {
        res.status(500).json({ message: "שגיאה בחישוב שעות", error: error.message });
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
                status: { [Op.ne]: 'canceled' }
            };
        } else {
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
                    attributes: ['firstName', 'lastName', 'phoneNumber', 'email', 'profileImage']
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


export const updateBookingStatus = async (req, res) => {
    try {
        const { bookingId, status } = req.body;
        if (status === 'completed') return await markBookingCompleted(req, res, bookingId, true);

        const tutorId = req.user.tutorId;
        if (req.user.role !== 'tutor' || !tutorId) {
            return res.status(403).json({ message: "אין הרשאה לעדכן שיעור" });
        }
        const booking = await Booking.findOne({ where: { id: bookingId, tutorId } });
        if (!booking) return res.status(404).json({ message: "הזמנה לא נמצאה" });

        await booking.update({ status });
        return res.status(200).json({ message: `הסטטוס עודכן ל-${status}`, booking });
    } catch (error) {
        return res.status(500).json({ message: "שגיאה בעדכון הסטטוס" });
    }
};


export const getGoalsBooking = async (req, res) => {
    const { bookingId } = req.params;

    try {
        const goals = await StudentGoalProgress.findAll({
            where: { lessonId: bookingId },
            include: [{
                model: LessonGoal,
                as: 'goalDetails',
                attributes: ['title']
            }]
        });

        return res.status(200).json({
            success: true,
            goals: goals
        });

    } catch (error) {
        console.log("Error fetching goals for lesson:", error);
        return res.status(500).json({ message: "שגיאה בשליפת מטרות השיעור" });
    }
};


// export const cancelBooking = async (req, res) => {
//     try {
//         const { bookingId } = req.params;
//         const studentId = req.user.id;

//         const booking = await Booking.findOne({ where: { id: bookingId, studentId } });

//         if (!booking) {
//             return res.status(404).json({ message: "הזמנה לא נמצאה" });
//         }

//         try {
//             const now = new Date();

//             const lessonDateObj = new Date(booking.lessonDate);
//             const datePart = lessonDateObj.toISOString().split('T')[0];

//             const lessonFullDateTime = new Date(`${datePart}T${booking.startTime}`);

//             const hoursLeft = (lessonFullDateTime - now) / (1000 * 60 * 60);

//             if (!Number.isFinite(hoursLeft) || hoursLeft < 24) {
//                 return res.status(200).json({
//                     success: false,
//                     message: "ביטול פחות מ-24 שעות לפני השיעור דורש תיאום טלפוני מול המורה"
//                 });
//             }
//         } catch (dateError) {
//             throw new Error("שגיאה בחישוב הזמן לביטול - ודא פורמט תאריך ושעה תקינים");
//         }

//         booking.status = 'cancelled';
//         await booking.save();

//         res.status(200).json({ message: "השיעור בוטל בהצלחה" });

//     } catch (error) {
//         res.status(500).json({ message: "שגיאה בביטול השיעור", error: error.message });
//     }
// };

export const cancelBooking = async (req, res) => {
    try {
        const { bookingId } = req.params;
        const userId = req.user.id;
        const userRole = req.user.role;
        const query = { id: bookingId };

        if (userRole === 'student') {
            query.studentId = userId;
        } else if (userRole === 'tutor') {
            const tutor = await Tutor.findOne({ where: { userId: userId } });

            if (!tutor) {
                return res.status(400).json({ message: "פרופיל מורה לא נמצא עבור משתמש זה" });
            }

            query.tutorId = tutor.id;
        }

        const booking = await Booking.findOne({ where: query });

        if (!booking) {
            return res.status(400).json({ message: "הזמנה לא נמצאה עבור משתמש זה" });
        }

        if (userRole === 'student') {
            try {
                const now = new Date();
                const lessonFullDateTime = lessonInstant(booking.lessonDate, booking.startTime);

                const hoursLeft = (lessonFullDateTime - now) / (1000 * 60 * 60);

                if (!Number.isFinite(hoursLeft) || hoursLeft < 24) {
                    return res.status(200).json({
                        success: false,
                        message: "ביטול פחות מ-24 שעות לפני השיעור דורש תיאום טלפוני מול המורה"
                    });
                }
            } catch (dateError) {
                throw new Error("שגיאה בחישוב הזמן לביטול - ודא פורמט תאריך ושעה תקינים");
            }
        }

        booking.status = 'cancelled';
        await booking.save();

        res.status(200).json({
            success: true,
            message: "השיעור בוטל בהצלחה"
        });

    } catch (error) {
        res.status(500).json({ message: "שגיאה בביטול השיעור", error: error.message });
    }
};


export const confirmBooking = async (req, res) => {
    try {
        const { bookingId } = req.params;
        const { role, tutorId } = req.user;
        if (role !== 'tutor' || !tutorId) {
            return res.status(403).json({ message: "אין הרשאה לאשר שיעור" });
        }

        const booking = await Booking.findOne({ where: { id: bookingId, tutorId } });
        if (!booking) {
            return res.status(404).json({ message: "השיעור לא נמצא" });
        }

        const now = new Date();
        const confirmedBookings = await Booking.findAll({
            where: {
                tutorId,
                studentId: booking.studentId,
                status: 'confirmed',
                lessonDate: { [Op.lt]: calendarDate(jerusalemClock(now).date, 1) }
            },
            order: [['lessonDate', 'DESC'], ['endTime', 'DESC']]
        });
        const lastPastConfirmedBooking = confirmedBookings.find(
            lesson => lessonInstant(lesson.lessonDate, lesson.endTime) <= now
        );

        if (lastPastConfirmedBooking) {
            const formattedDate = calendarDate(lessonDay(lastPastConfirmedBooking.lessonDate)).toLocaleDateString('he-IL', { timeZone: 'UTC' });

            return res.status(400).json({
                success: false,
                subErrorCode: 'GOALS_NOT_FILLED',
                studentId: booking.studentId,
                bookingId: lastPastConfirmedBooking.id,
                message: `יש למלא מטרות בטופס עבור השיעור האחרון שהסתיים ב-${formattedDate} לפני שתוכל לאשר שיעורים חדשים.`
            });
        }

        booking.status = 'confirmed';
        await booking.save();

        return res.status(200).json({ success: true, message: "השיעור אושר בהצלחה" });

    } catch (error) {
        console.error("Error in confirmBooking:", error.message);

        return res.status(500).json({
            success: false,
            message: "שגיאה באישור השיעור",
            error: error.message
        });
    }
};


const markBookingCompleted = async (req, res, bookingId, includeBooking = false) => {
    const { role, tutorId } = req.user;
    if (role !== 'tutor' || !tutorId) {
        return res.status(403).json({ message: "אין הרשאה לסיים שיעור" });
    }

    const where = { id: bookingId, tutorId };
    const booking = await Booking.findOne({ where });
    if (!booking) return res.status(404).json({ message: "השיעור לא נמצא" });

    if (!(lessonInstant(booking.lessonDate, booking.endTime) <= new Date())) {
        return res.status(409).json({ message: "אפשר לסיים שיעור רק לאחר שעת הסיום" });
    }
    if (booking.status !== 'completed') {
        const [updated] = await Booking.update({ status: 'completed' }, {
            where: { ...where, status: 'confirmed' }
        });
        if (!updated) {
            await booking.reload();
            if (booking.status !== 'completed') {
                return res.status(409).json({ message: "אפשר לסיים רק שיעור מאושר" });
            }
        }
        booking.status = 'completed';
    }

    return res.status(200).json({
        message: "השיעור סומן כבוצע בהצלחה",
        ...(includeBooking ? { booking } : {})
    });
};

export const completeBooking = async (req, res) => {
    try {
        return await markBookingCompleted(req, res, req.params.bookingId);
    } catch (error) {
        return res.status(500).json({ message: "שגיאה בעדכון סיום שיעור" });
    }
};
