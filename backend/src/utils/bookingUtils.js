import { calendarDate, jerusalemClock } from './lessonTime.js';
import { Op } from "sequelize";
import Booking from "../models/Booking.js";

export const autoCancelExpiredBookings = async () => {
  try {
    const { date, time } = jerusalemClock();
    const currentDate = calendarDate(date);
    const nextDate = calendarDate(date, 1);

    await Booking.update(
      { status: "cancelled" },
      {
        where: {
          status: "pending",
          [Op.or]: [
            { lessonDate: { [Op.lt]: currentDate } },
            {
              lessonDate: { [Op.gte]: currentDate, [Op.lt]: nextDate },
              startTime: { [Op.lt]: time }
            }
          ]
        }
      }
    );
  } catch (error) {
    console.error("Error auto-cancelling expired bookings:", error);
  }
};