import { readFile } from 'node:fs/promises';
import sequelize from './src/config/db.js';

try {
    await sequelize.transaction(async transaction => {
        await sequelize.query('SELECT pg_advisory_xact_lock(74133801)', { transaction });
        await sequelize.query("SET LOCAL lock_timeout = '10s'", { transaction });
        for (const migration of ['001-pre-release.sql', '002-account-erasure.sql', '003-google-sign-in.sql', '004-tutor-working-days.sql', '005-notification-recipients.sql']) {
            const sql = await readFile(new URL('./migrations/' + migration, import.meta.url), 'utf8');
            await sequelize.query(sql, { transaction });
        }
    });
    console.log('Pre-release schema migration completed');
} finally {
    await sequelize.close();
}
