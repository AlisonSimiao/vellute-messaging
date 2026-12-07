import "dotenv/config";
import pg from "pg";

for (const name of ["DATABASE_URL", "DIRECT_URL"]) {
  const connectionString = process.env[name];
  if (!connectionString) {
    console.log(name, "missing");
    continue;
  }

  const client = new pg.Client({ connectionString });
  try {
    await client.connect();
    const info = await client.query(`
      select
        current_user,
        session_user,
        current_database(),
        has_schema_privilege(current_user, 'public', 'CREATE') as can_create,
        has_schema_privilege(current_user, 'public', 'USAGE') as can_use,
        (select nspowner::regrole::text from pg_namespace where nspname = 'public') as schema_owner,
        (select tableowner from pg_tables where schemaname = 'public' and tablename = '_prisma_migrations') as migrations_owner
    `);
    console.log(name, JSON.stringify(info.rows[0], null, 2));

    const migrations = await client.query(`
      select migration_name, finished_at, rolled_back_at, started_at,
             left(coalesce(logs, ''), 300) as logs
      from _prisma_migrations
      order by started_at desc
      limit 4
    `);
    console.log(name, "migrations", JSON.stringify(migrations.rows, null, 2));
  } catch (error) {
    console.log(name, "error", error.code ?? error.name, error.message);
  } finally {
    await client.end().catch(() => undefined);
  }
}
