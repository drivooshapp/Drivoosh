import { readFile } from 'node:fs/promises';
import sequelize from './src/config/db.js';

try {
    await sequelize.transaction(async transaction => {
        await sequelize.query('SELECT pg_advisory_xact_lock(74133801)', { transaction });
        await sequelize.query("SET LOCAL lock_timeout = '10s'", { transaction });
        const sql = await readFile(new URL('./migrations/001-pre-release.sql', import.meta.url), 'utf8');
        await sequelize.query(sql, { transaction });
    });
    console.log('Pre-release schema migration completed');
} finally {
    await sequelize.close();
}
