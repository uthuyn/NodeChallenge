/**
 * Lets the runtime role log in (D-40): `ALTER ROLE hub_app LOGIN PASSWORD …`, run by the deployment after
 * `prisma migrate deploy`, with the owner's DATABASE_URL and the runtime password in APP_DB_PASSWORD.
 * The password comes from the environment, never from a migration or the repository.
 */
import pg from 'pg';

const url = process.env.DATABASE_URL;
const password = process.env.APP_DB_PASSWORD;
if (!url || !password) {
  console.error('db:app-role needs DATABASE_URL (the owner) and APP_DB_PASSWORD');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  // ALTER ROLE takes no bind parameters: the password is quoted as a literal by the driver.
  await client.query(`ALTER ROLE hub_app WITH LOGIN PASSWORD ${client.escapeLiteral(password)}`);
  console.log('hub_app can log in');
} finally {
  await client.end();
}
