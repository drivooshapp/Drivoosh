import { Sequelize } from 'sequelize';
import dotenv from 'dotenv';

dotenv.config();

const databaseUrl = new URL(process.env.DATABASE_URL);
// The pg connection string can override the explicit ssl settings.
for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'ssl']) databaseUrl.searchParams.delete(key);
const sequelize = new Sequelize(databaseUrl.toString(), {
  dialect: 'postgres',
  logging: false,
  dialectOptions: {
    ssl: {
      require: true,
      rejectUnauthorized: true,
      ...(process.env.DATABASE_CA ? { ca: process.env.DATABASE_CA.replace(/\\n/g, "\n") } : {})
    }
  },
  pool: {
    max: 5,
    min: 0,
    acquire: 30000,
    idle: 10000
  }
});

export default sequelize;