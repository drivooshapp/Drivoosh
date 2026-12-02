import { DataTypes } from 'sequelize';
import sequelize from '../config/db.js';


export const NOTIFICATION_TYPES = {
    BOOKING_REQUESTED: 'BOOKING_REQUESTED',
    STUDENT_CANCELLED: 'STUDENT_CANCELLED',
    STUDENT_JOINED: 'STUDENT_JOINED',
    STUDENT_LEFT: 'STUDENT_LEFT',
    BOOKING_CONFIRMED: 'BOOKING_CONFIRMED',
    TUTOR_CANCELLED: 'TUTOR_CANCELLED',
    TUTOR_DECLINED: 'TUTOR_DECLINED',
    BOOKING_EXPIRED: 'BOOKING_EXPIRED',
    GENERAL: 'GENERAL',
    AVAILABILITY_CANCELLATION: 'AVAILABILITY_CANCELLATION',
    PENDING_LESSON_FORM: 'PENDING_LESSON_FORM',
    STUDENT_QUIT_PENDING_GOALS: 'STUDENT_QUIT_PENDING_GOALS'
};

export const NOTIFICATION_STATUS = {
    PENDING: 'pending',
    RESOLVED: 'resolved'
};

const Notification = sequelize.define('Notification', {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    tutorId: { type: DataTypes.UUID, allowNull: false },
    studentId: { type: DataTypes.UUID, allowNull: false },
    bookingId: { type: DataTypes.UUID, allowNull: true, references: { model: 'Bookings', key: 'id' } },
    recipient: { type: DataTypes.STRING(7), allowNull: false, defaultValue: 'tutor' },
    readAt: { type: DataTypes.DATE, allowNull: true },
    eventKey: { type: DataTypes.UUID, allowNull: true },
    title: { type: DataTypes.STRING, allowNull: true },
    content: { type: DataTypes.TEXT, allowNull: true },
    type: { type: DataTypes.ENUM(Object.values(NOTIFICATION_TYPES)), allowNull: false, defaultValue: NOTIFICATION_TYPES.GENERAL },
    status: { type: DataTypes.ENUM(Object.values(NOTIFICATION_STATUS)), allowNull: false, defaultValue: NOTIFICATION_STATUS.PENDING }
}, {
    timestamps: true
});

export default Notification;