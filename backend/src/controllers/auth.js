import { User, Tutor, Booking, Review, Notification, TutorNote, StudentGoalProgress, StudentFormHeader } from '../models/index.js';
import { sendResetCode } from '../services/resetMail.js';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { setTimeout as delay } from 'node:timers/promises';



export const register = async (req, res) => {
    try {
        const {
            firstName, lastName, email, password, acceptedTerms, role,
            carModel, pricePerLesson, lessonDuration, experienceYears, bio
        } = req.body;

        if (!['student', 'tutor'].includes(role) || typeof email !== 'string') return res.sendStatus(400);
        if (acceptedTerms !== true) {
            return res.status(400).json({ message: "חובה לאשר את תנאי השימוש ומדיניות הפרטיות כדי להירשם" });
        }

        if (typeof password !== 'string' || password.length < 6 || password.length > 12) {
            return res.status(400).json({ message: "הסיסמה חייבת לכלול בין 6 ל-12 תווים" });
        }

        const existingUser = await User.findOne({ where: { email } });
        if (existingUser) {
            return res.status(400).json({ message: "כתובת המייל כבר קיימת במערכת" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = await User.sequelize.transaction(async transaction => {
            const user = await User.create({
                firstName, lastName, email, password: hashedPassword, role,
                acceptedTerms: true, acceptedTermsAt: new Date()
            }, { transaction });

            if (role === 'tutor') {
                await Tutor.create({
                    userId: user.id, carModel, pricePerLesson, lessonDuration, experienceYears, bio
                }, { transaction });
            }
            return user;
        });

        res.status(201).json({
            message: "משתמש נוצר בהצלחה",
            user: {
                id: newUser.id,
                email: newUser.email,
                role: newUser.role,
            }
        });

    } catch (error) {
        console.error("Registration failed");
        res.status(500).json({ message: "שגיאת שרת ביצירת משתמש" });
    }
}


export const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        const user = await User.findOne({ where: { email } });

        if (!user) {
            return res.status(404).json({ message: "משתמש לא נמצא" });
        }

        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) {
            return res.status(401).json({ message: "סיסמה שגויה" });
        }

        let tutorId = null;
        if (user.role === 'tutor') {
            const tutor = await Tutor.findOne({ where: { userId: user.id } });
            if (tutor) {
                tutorId = tutor.id;
            }
        }

        const token = jwt.sign(
            { id: user.id, role: user.role, tutorId, version: user.sessionVersion },
            process.env.JWT_SECRET,
            { expiresIn: '30d' }
        );

        res.status(200).json({
            message: "התחברת בהצלחה",
            token,
            user: {
                id: user.id,
                tutorId: tutorId,
                firstName: user.firstName,
                role: user.role,
                profileImage: user.profileImage,
                isSetupComplete: user.isSetupComplete
            }
        });
    }
    catch (error) {
        console.error("Login failed");
        res.status(500).json({ message: "שגיאה בתהליך ההתחברות" });
    }
};


const resetResponse = 'אם הכתובת רשומה והשליחה זמינה, יישלח קוד. אם לא התקבל קוד, נסו שוב בהמשך.';

async function reserveResetLimits(limits) {
    return User.sequelize.transaction(async transaction => {
        const now = Date.now();
        for (const [key, maximum, windowMs] of limits) {
            const start = new Date(Math.floor(now / windowMs) * windowMs);
            const [rows] = await User.sequelize.query(
                `INSERT INTO password_reset_limits ("key", "windowStart", count)
                 VALUES (:key, :start, 1)
                 ON CONFLICT ("key", "windowStart") DO UPDATE SET count = password_reset_limits.count + 1
                 WHERE password_reset_limits.count < :maximum RETURNING count`,
                { replacements: { key, start, maximum }, transaction }
            );
            if (!rows.length) return false;
        }
        return true;
    });
}

export const forgotPassword = async (req, res) => {
    const started = Date.now();
    const { email } = req.body;
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.sendStatus(400);
    }
    try {
        const emailKey = crypto.createHash('sha256').update(email.toLowerCase()).digest('hex');
        const ipKey = crypto.createHash('sha256').update(String(req.ip)).digest('hex');
        const withinRequestLimits = await reserveResetLimits([
            [`hour:ip:${ipKey}`, 8, 3_600_000],
            [`minute:email:${emailKey}`, 1, 60_000],
            [`day:email:${emailKey}`, 5, 86_400_000]
        ]);
        const account = withinRequestLimits && await User.findOne({ where: { email }, attributes: ['id'] });
        if (account && await reserveResetLimits([['day:global', 200, 86_400_000]])) {
            await User.sequelize.transaction(async transaction => {
                const user = await User.findByPk(account.id, { transaction, lock: transaction.LOCK.UPDATE });
                if (!user || user.resetPasswordExpires > new Date(Date.now() + 540_000)) return;
                const code = String(crypto.randomInt(100000, 1000000));
                const token = await bcrypt.hash(code, 10);
                await sendResetCode(user.email, code);
                await user.update({
                    resetPasswordToken: token, resetPasswordExpires: new Date(Date.now() + 600_000),
                    resetPasswordAttempts: 0
                }, { transaction });
            });
        }
    } catch {
        // Never disclose whether the address exists or log provider bodies or OTPs.
        console.warn('Password reset request could not be processed');
    }
    await delay(Math.max(0, 5600 - (Date.now() - started)));
    return res.status(202).json({ message: resetResponse });
};

export const resetPassword = async (req, res) => {
    const { email, otp, newPassword } = req.body;
    const badCode = { status: 400, message: 'הקוד אינו תקף' };
    if (typeof email !== 'string' || email.length > 254 || typeof otp !== 'string' || !/^\d{6}$/.test(otp) ||
        typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 12) {
        return res.status(400).json({ message: 'פרטי האיפוס אינם תקינים' });
    }
    try {
        const result = await User.sequelize.transaction(async transaction => {
            const user = await User.findOne({ where: { email }, transaction, lock: transaction.LOCK.UPDATE });
            if (!user?.resetPasswordToken || user.resetPasswordExpires <= new Date() ||
                user.resetPasswordAttempts >= 5) return badCode;
            if (!await bcrypt.compare(otp, user.resetPasswordToken)) {
                await user.increment('resetPasswordAttempts', { transaction });
                return badCode;
            }
            await user.update({
                password: await bcrypt.hash(newPassword, 10),
                resetPasswordToken: null, resetPasswordExpires: null, resetPasswordAttempts: 0,
                sessionVersion: user.sessionVersion + 1
            }, { transaction });
            return { status: 200, message: 'הסיסמה שונתה בהצלחה' };
        });
        return res.status(result.status).json({ message: result.message });
    } catch {
        return res.status(500).json({ message: 'שגיאה באיפוס הסיסמה' });
    }
};

export const deleteAccount = async (req, res) => {
    if (req.body?.confirm !== true) return res.status(400).json({ message: 'נדרש אישור מפורש למחיקת החשבון' });
    try {
        const status = await User.sequelize.transaction(async transaction => {
            const user = await User.findByPk(req.user.id, { transaction, lock: transaction.LOCK.UPDATE });
            if (!user) return 404;
            const tutor = user.role === 'tutor'
                ? await Tutor.findOne({ where: { userId: user.id }, transaction, lock: transaction.LOCK.UPDATE }) : null;
            const related = tutor ? { tutorId: tutor.id } : { studentId: user.id };
            for (const model of [Booking, Review, Notification, StudentFormHeader]) {
                if (await model.count({ where: related, transaction })) return 409;
            }
            if (tutor) {
                if (await User.count({ where: { myTutor: tutor.id }, transaction }) ||
                    await TutorNote.count({ where: related, transaction })) return 409;
            } else if (await StudentGoalProgress.count({ where: related, transaction })) return 409;
            await user.destroy({ transaction });
            return 200;
        });
        const message = status === 200 ? 'החשבון נמחק בהצלחה' : status === 409
            ? 'לחשבון יש היסטוריה מקושרת. יש לפנות לתמיכה כדי לשמור על המידע המשותף' : 'החשבון לא נמצא';
        return res.status(status).json({ message });
    } catch {
        return res.status(500).json({ message: 'שגיאה במחיקת החשבון' });
    }
};
