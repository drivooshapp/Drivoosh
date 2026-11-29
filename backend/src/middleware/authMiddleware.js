import jwt from 'jsonwebtoken';
import User from '../models/User.js';

export const authenticate = async (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return res.sendStatus(401);
    let decoded;
    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
        return res.sendStatus(401);
    }
    try {
        const user = await User.findByPk(decoded.id, { attributes: ['id', 'role', 'sessionVersion', 'accountDeletedAt'] });
        if (!user || user.accountDeletedAt || user.role !== decoded.role || user.sessionVersion !== (decoded.version ?? 0)) {
            return res.sendStatus(401);
        }
        req.user = decoded;
        return next();
    } catch {
        return res.sendStatus(503);
    }
};
