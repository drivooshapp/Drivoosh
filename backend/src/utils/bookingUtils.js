import { calendarDate, jerusalemClock, lessonInstant } from './lessonTime.js';
import { Op } from 'sequelize';
import Booking from '../models/Booking.js';

export const autoCancelExpiredBookings = async () => {
    try {
        const now = new Date();
        const { date } = jerusalemClock(now);
        const today = calendarDate(date);
        const todayBookings = await Booking.findAll({
            attributes: ['id', 'lessonDate', 'startTime'],
            where: { status: 'pending', lessonDate: { [Op.gte]: today, [Op.lt]: calendarDate(date, 1) } }
        });
        const expired = todayBookings.filter(booking => lessonInstant(booking.lessonDate, booking.startTime) <= now);
        await Booking.update({ status: 'cancelled' }, {
            where: {
                status: 'pending',
                [Op.or]: [{ lessonDate: { [Op.lt]: today } }, { id: expired.map(booking => booking.id) }]
            }
        });
    } catch {
        console.error('Could not expire pending bookings');
    }
};
