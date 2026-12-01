import Notification, { NOTIFICATION_TYPES, NOTIFICATION_STATUS } from "../models/Notification.js";
import User from "../models/User.js";


export const getTutorNotifications = async (req, res) => {
    try {
        const tutorId = req.user.tutorId;
        if (req.user.role !== "tutor" || !tutorId) return res.sendStatus(403);

        const notifications = await Notification.findAll({
            where: { tutorId, bookingId: null },
            include: [{
                model: User,
                as: 'student',
                attributes: ['id', 'firstName', 'lastName']
            }],
            order: [['createdAt', 'DESC']]
        });

        return res.status(200).json({
            success: true,
            count: notifications.length,
            notifications
        });

    } catch (error) {
        console.error('Error fetching tutor notifications:', error);
        return res.status(500).json({ 
            success: false, 
            message: 'שגיאת שרת בשליפת ההתראות של המורה' 
        });
    }
};
export const getStudentNotifications = async (req, res) => {
    if (req.user.role !== 'student') return res.sendStatus(403);
    try {
        const notifications = await Notification.findAll({
            where: { studentId: req.user.id, type: NOTIFICATION_TYPES.AVAILABILITY_CANCELLATION },
            attributes: ['id', 'bookingId', 'title', 'content', 'status', 'createdAt'],
            order: [['createdAt', 'DESC']],
        });
        return res.json({ notifications, unread: notifications.filter(item => item.status === 'pending').length });
    } catch {
        return res.sendStatus(500);
    }
};

export const readStudentNotification = async (req, res) => {
    if (req.user.role !== 'student') return res.sendStatus(403);
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(req.params.id)) return res.sendStatus(404);
    try {
        const [updated] = await Notification.update({ status: NOTIFICATION_STATUS.RESOLVED }, {
            where: { id: req.params.id, studentId: req.user.id, type: NOTIFICATION_TYPES.AVAILABILITY_CANCELLATION },
        });
        return res.sendStatus(updated ? 204 : 404);
    } catch {
        return res.sendStatus(500);
    }
};
