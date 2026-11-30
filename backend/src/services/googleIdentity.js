import { OAuth2Client } from 'google-auth-library';

const verifier = new OAuth2Client();

export function googleAudience(role) {
    if (role === 'student') return process.env.GOOGLE_STUDENT_WEB_CLIENT_ID?.trim();
    if (role === 'tutor') return process.env.GOOGLE_TUTOR_WEB_CLIENT_ID?.trim();
    return undefined;
}

export async function verifyGoogleIdentity(idToken, audience, client = verifier) {
    const ticket = await client.verifyIdToken({ idToken, audience });
    const claims = ticket.getPayload();
    if (typeof claims?.sub !== 'string' || !claims.sub || claims.sub.length > 255 || claims.email_verified !== true ||
        typeof claims.email !== 'string' || claims.email.length > 254) {
        throw new Error('Invalid Google identity');
    }
    const email = claims.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith('@deleted.invalid')) {
        throw new Error('Invalid Google email');
    }
    return {
        subject: claims.sub,
        email,
        firstName: claims.given_name,
        lastName: claims.family_name,
        authoritativeEmail: email.endsWith('@gmail.com') || Boolean(claims.hd),
    };
}
