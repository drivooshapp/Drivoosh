import TutorDateException from '../models/TutorDateException.js';
import { calendarDate, jerusalemClock, lessonDay } from './lessonTime.js';
import { Op } from 'sequelize';

export const weekday = date => calendarDate(date).getUTCDay();
export const validDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(calendarDate(date).getTime()) && lessonDay(calendarDate(date)) === date;

export const validWorkingDays = days => Array.isArray(days) && days.length <= 7 &&
    days.every(day => Number.isInteger(day) && day >= 0 && day <= 6) && new Set(days).size === days.length;

export function dateAllowed(tutor, date, exceptions, today) {
    return validDate(date) && date >= today && date <= lessonDay(calendarDate(today, 6)) &&
        tutor.workingDays.includes(weekday(date)) && !exceptions.has(date);
}

export async function dateExceptions(tutorId, start, end, transaction) {
    const rows = await TutorDateException.findAll({
        where: { tutorId, date: { [Op.between]: [start, end] } }, transaction,
    });
    return new Set(rows.map(row => row.date));
}

export function bookingDates(now = new Date()) {
    const today = jerusalemClock(now).date;
    return Array.from({ length: 7 }, (_, offset) => lessonDay(calendarDate(today, offset)));
}
