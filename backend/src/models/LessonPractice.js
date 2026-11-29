import { DataTypes } from 'sequelize';
import sequelize from '../config/db.js';

export default sequelize.define('LessonPractice', {
    bookingId: {
        type: DataTypes.UUID,
        primaryKey: true,
        references: { model: 'Bookings', key: 'id' }
    },
    notes: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' }
}, { tableName: 'lesson_practices' });
