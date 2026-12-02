import sequelize from '../config/db.js';

export async function googleLinked(userId) {
    const [[row]] = await sequelize.query(
        'SELECT EXISTS (SELECT 1 FROM google_identities WHERE "userId" = :userId) AS linked',
        { replacements: { userId } },
    );
    return row.linked;
}
