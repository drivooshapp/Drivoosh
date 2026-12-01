import { DataTypes } from 'sequelize';
import sequelize from '../config/db.js';

export default sequelize.define('TutorDateException', {
    tutorId: { type: DataTypes.UUID, primaryKey: true, references: { model: 'Tutors', key: 'id' }, onDelete: 'CASCADE' },
    date: { type: DataTypes.DATEONLY, primaryKey: true },
}, { tableName: 'tutor_date_exceptions', updatedAt: false });
