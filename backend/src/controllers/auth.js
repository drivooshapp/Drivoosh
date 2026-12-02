import { isTutorProfileComplete } from '../utils/activeTutor.js';
import { googleAudience, verifyGoogleIdentity } from '../services/googleIdentity.js';
import { fn, col, where } from 'sequelize';
import { User, Tutor } from '../models/index.js';
import { eraseAccount } from '../services/accountErasure.js';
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

        if (!['student', 'tutor'].includes(role) || typeof email !== 'string' || /@deleted\.invalid$/i.test(email.trim())) return res.sendStatus(400);
        if (acceptedTerms !== true) {
            return res.status(400).json({ message: "חובה לאשר את תנאי השימוש ומדיניות הפרטיות כדי להירשם" });
        }

        if (typeof password !== 'string' || password.length < 6 || password.length > 12) {
            return res.status(400).json({ message: "הסיסמה חייבת לכלול בין 6 ל-12 תווים" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = await User.sequelize.transaction(async transaction => {
            await lockEmail(email, transaction);
            if (await User.findOne({ where: matchingEmail(email), transaction })) throw googleConflict();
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
        if (error instanceof GoogleAuthError) return res.status(400).json({ message: "כתובת המייל כבר קיימת במערכת" });
        console.error("Registration failed");
        res.status(500).json({ message: "שגיאת שרת ביצירת משתמש" });
    }
}


export const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        const user = await User.findOne({ where: { email } });

        if (!user || user.accountDeletedAt) {
            return res.status(404).json({ message: "משתמש לא נמצא" });
        }

        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) {
            return res.status(401).json({ message: "סיסמה שגויה" });
        }

        res.status(200).json(await sessionFor(user));
    }
    catch (error) {
        console.error("Login failed");
        res.status(500).json({ message: "שגיאה בתהליך ההתחברות" });
    }
};


async function sessionFor(user) {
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

    return {
        message: "התחברת בהצלחה",
        token,
        user: {
            id: user.id,
            tutorId: tutorId,
            firstName: user.firstName,
            role: user.role,
            profileImage: user.profileImage,
            isSetupComplete: user.role === 'tutor'
                ? isTutorProfileComplete(user) : user.isSetupComplete
        }
    };
}

function lockEmail(email, transaction) {
    return User.sequelize.query('SELECT pg_advisory_xact_lock(hashtextextended(:email, 13671))', {
        replacements: { email: email.toLowerCase() }, transaction,
    });
}

const matchingEmail = email => where(fn('lower', col('email')), email.toLowerCase());

class GoogleAuthError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

const googleConflict = () => new GoogleAuthError(409,
    'לא ניתן לקשר את חשבון Google. אם כבר יש לך חשבון, התחברו אליו וקשרו את Google דרך הפרופיל.');

async function findGoogleUser(subject, transaction) {
    const [[identity]] = await User.sequelize.query(
        'SELECT "userId" FROM google_identities WHERE subject = :subject',
        { replacements: { subject }, transaction },
    );
    if (!identity) return null;
    const user = await User.findByPk(identity.userId, { transaction, lock: transaction.LOCK.UPDATE });
    return user?.accountDeletedAt ? null : user;
}

function storeGoogleIdentity(user, subject, transaction) {
    return User.sequelize.query('INSERT INTO google_identities ("userId", subject) VALUES (:userId, :subject)', {
        replacements: { userId: user.id, subject }, transaction,
    });
}

async function handleGoogleRequest(req, res, operation) {
    const { idToken } = req.body ?? {};
    const role = operation === 'link' ? req.user.role : req.body?.role;
    if (!['student', 'tutor'].includes(role)) return res.sendStatus(400);
    const audience = googleAudience(role);
    if (!audience) return res.status(503).json({ message: 'הכניסה עם Google עדיין אינה זמינה' });
    if (typeof idToken !== 'string' || !idToken || idToken.length > 8192) return res.sendStatus(400);

    let google;
    try {
        google = await verifyGoogleIdentity(idToken, audience);
    } catch {
        return res.status(401).json({ message: 'לא ניתן לאמת את ההתחברות עם Google' });
    }

    try {
        const user = await User.sequelize.transaction(async transaction => {
            await lockEmail(google.email, transaction);

            if (operation === 'link') {
                const user = await User.findByPk(req.user.id, { transaction, lock: transaction.LOCK.UPDATE });
                if (!user || user.accountDeletedAt || user.role !== role) throw new GoogleAuthError(403, 'אין הרשאה לקשר חשבון');
                if (user.email.toLowerCase() !== google.email) {
                    throw new GoogleAuthError(400, 'כתובת Google צריכה להתאים לכתובת החשבון ב־Drivoosh');
                }
                const [[identity]] = await User.sequelize.query(
                    'SELECT subject FROM google_identities WHERE "userId" = :userId',
                    { replacements: { userId: user.id }, transaction },
                );
                if (identity?.subject !== google.subject) {
                    if (identity) throw googleConflict();
                    await storeGoogleIdentity(user, google.subject, transaction);
                }
                return user;
            }

            const existing = await findGoogleUser(google.subject, transaction);
            if (existing) {
                if (existing.role !== role) throw new GoogleAuthError(403, 'החשבון משויך לאפליקציית Drivoosh השנייה');
                return existing;
            }

            if (await User.findOne({ where: matchingEmail(google.email), transaction })) throw googleConflict();
            if (operation === 'login') {
                throw new GoogleAuthError(404, 'חשבון Google עדיין לא מקושר. אפשר להירשם או לקשר אותו דרך הפרופיל.');
            }
            if (req.body.acceptedTerms !== true) throw new GoogleAuthError(400, 'יש לאשר את תנאי השימוש ומדיניות הפרטיות');
            if (!google.authoritativeEmail) {
                throw new GoogleAuthError(400, 'אפשר להירשם עם סיסמה ולקשר את Google דרך הפרופיל לאחר הכניסה');
            }

            const firstName = typeof req.body.firstName === 'string' && req.body.firstName.trim()
                ? req.body.firstName.trim() : google.firstName?.trim();
            const lastName = typeof req.body.lastName === 'string' && req.body.lastName.trim()
                ? req.body.lastName.trim() : google.lastName?.trim();
            if (![firstName, lastName].every(name => name && name.length >= 2 && name.length <= 20)) {
                throw new GoogleAuthError(400, 'יש למלא שם פרטי ושם משפחה באורך 2 עד 20 תווים ולנסות שוב');
            }

            const password = await bcrypt.hash(crypto.randomBytes(32).toString('base64url'), 10);
            const user = await User.create({
                firstName, lastName, email: google.email, role, password,
                acceptedTerms: true, acceptedTermsAt: new Date(),
            }, { transaction });
            if (role === 'tutor') await Tutor.create({ userId: user.id }, { transaction });
            await storeGoogleIdentity(user, google.subject, transaction);
            return user;
        });

        if (operation === 'link') return res.sendStatus(204);
        return res.json(await sessionFor(user));
    } catch (error) {
        if (error.original?.code === '23505') error = googleConflict();
        if (error instanceof GoogleAuthError) return res.status(error.status).json({ message: error.message });
        console.error('Google authentication failed');
        return res.status(500).json({ message: 'לא ניתן להשלים את הפעולה כרגע' });
    }
}

export const googleLogin = (req, res) => handleGoogleRequest(req, res, 'login');
export const googleRegister = (req, res) => handleGoogleRequest(req, res, 'register');
export const googleLink = (req, res) => handleGoogleRequest(req, res, 'link');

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
        const account = withinRequestLimits && await User.findOne({ where: { email, accountDeletedAt: null }, attributes: ['id'] });
        if (account && await reserveResetLimits([['day:global', 200, 86_400_000]])) {
            await User.sequelize.transaction(async transaction => {
                const user = await User.findByPk(account.id, { transaction, lock: transaction.LOCK.UPDATE });
                if (!user || user.accountDeletedAt || user.resetPasswordExpires > new Date(Date.now() + 540_000)) return;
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
            if (user?.accountDeletedAt || !user?.resetPasswordToken || user.resetPasswordExpires <= new Date() ||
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
        if (!await eraseAccount(req.user.id)) return res.sendStatus(404);
        return res.json({ message: 'החשבון נמחק בהצלחה' });
    } catch {
        return res.status(500).json({ message: 'שגיאה במחיקת החשבון' });
    }
};
