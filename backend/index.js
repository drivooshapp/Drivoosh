import { autoCancelExpiredBookings } from './src/utils/bookingUtils.js';
import sequelize from "./src/config/db.js";
import "./src/models/index.js";
import userRouter from "./src/routes/authRoutes.js"
import tutorRouter from "./src/routes/tutorRoutes.js";
import tutorNoteRouter from "./src/routes/tutorNoteRoutes.js";
import studentRouter from "./src/routes/studentRoutes.js";
import bookingRouter from "./src/routes/bookingRoutes.js";
import reviewRouter from "./src/routes/reviewRoutes.js";
import goalFormRouter from "./src/routes/goalFormRoutes.js";
import notificationRouter from "./src/routes/notificationRoutes.js";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();
// Render terminates HTTPS at its edge, which is the direct HTTP peer in production.
if (process.env.RENDER === 'true') app.set('trust proxy', 1);

await sequelize.authenticate();
// Verify required columns and tables before opening the HTTP listener.
await sequelize.query('SELECT "sessionVersion", "resetPasswordAttempts", "accountDeletedAt" FROM "Users" LIMIT 0');
await sequelize.query('SELECT "bookingId" FROM lesson_practices LIMIT 0');
await sequelize.query('SELECT count FROM password_reset_limits LIMIT 0');
await sequelize.query('SELECT subject FROM google_identities LIMIT 0');
await sequelize.query('SELECT "workingDays" FROM "Tutors" LIMIT 0');
await sequelize.query('SELECT "tutorId", date FROM tutor_date_exceptions LIMIT 0');
await sequelize.query('SELECT "bookingId", title, recipient, "readAt", "eventKey" FROM "Notifications" LIMIT 0');
app.get('/health', (_req, res) => res.sendStatus(200));

// access permissions
app.use(cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-access-token"],
    credentials: false
}));

app.use(express.json());

// routes
app.use("/api/user", userRouter);
app.use("/api/tutor", tutorRouter);
app.use("/api/tutorNote", tutorNoteRouter);
app.use("/api/student", studentRouter);
app.use("/api/booking", bookingRouter);
app.use("/api/review", reviewRouter);
app.use("/api/goalForm", goalFormRouter);
app.use("/api/notification", notificationRouter);


const PORT = process.env.PORT || 5000;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`server is running on port ${PORT}`);
    void autoCancelExpiredBookings();
    setInterval(autoCancelExpiredBookings, 30_000).unref();
    setInterval(() => sequelize.query(
        "DELETE FROM password_reset_limits WHERE \"windowStart\" < NOW() - INTERVAL '2 days'"
    ).catch(() => console.error('Could not prune expired reset counters')), 3_600_000).unref();
});