-- D-40: a runtime role for the applications, separate from the role that owns the schema and runs migrations.
-- hub_app may read and write rows, use sequences and call functions; it cannot create, alter, drop or truncate
-- anything, and cannot read the migration history. It is created without LOGIN: the deployment gives it a password
-- (`pnpm db:app-role`), so no secret lives in a migration.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'hub_app') THEN
    CREATE ROLE hub_app NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO hub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO hub_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO hub_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO hub_app;
REVOKE ALL ON TABLE "_prisma_migrations" FROM hub_app;

-- Tables, sequences and functions of later migrations (created by the migrating role) get the same rights.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hub_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO hub_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO hub_app;
