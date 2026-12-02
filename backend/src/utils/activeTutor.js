import Tutor from '../models/Tutor.js';
import User from '../models/User.js';

export async function findActiveTutor(id, transaction) {
    const tutor = await Tutor.findByPk(id, { transaction, lock: transaction?.LOCK.UPDATE });
    if (!tutor) return null;
    const owner = await User.findByPk(tutor.userId, { attributes: ['accountDeletedAt'], transaction });
    return owner && !owner.accountDeletedAt ? tutor : null;
}

export function isTutorProfileComplete(user) {
    return Boolean(user.identityNumber?.trim() && user.phoneNumber?.trim() && user.city?.trim());
}
