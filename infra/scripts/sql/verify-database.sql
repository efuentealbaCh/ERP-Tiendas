-- Read-only invariants of the application database, used by smoke.sh and
-- restore.sh. It prints one line per problem found and, last, `checked`: output
-- with only that line means everything holds. Run it as the superuser, connected
-- to the application database, with ON_ERROR_STOP.
WITH app_roles(name) AS (
  VALUES ('erp_app'), ('erp_platform')
),
all_roles(name) AS (
  VALUES ('erp_owner'), ('erp_app'), ('erp_platform')
),
-- Tables of a tenant: every table of ours with a business_id column.
tenant_tables AS (
  SELECT c.oid, format('%I.%I', n.nspname, c.relname) AS name,
         c.relrowsecurity, c.relforcerowsecurity
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid
  WHERE c.relkind IN ('r', 'p')
    AND a.attname = 'business_id' AND NOT a.attisdropped
    AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
),
current_db AS (
  SELECT datdba, datacl FROM pg_database WHERE datname = current_database()
),
problems(problem) AS (
  SELECT format('role %s does not exist', e.name)
  FROM all_roles e
  WHERE NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname = e.name)

  UNION ALL
  SELECT format('role %s has %s', r.rolname, concat_ws(', ',
    CASE WHEN r.rolsuper THEN 'SUPERUSER' END,
    CASE WHEN r.rolbypassrls THEN 'BYPASSRLS' END,
    CASE WHEN r.rolcreaterole THEN 'CREATEROLE' END,
    CASE WHEN r.rolcreatedb THEN 'CREATEDB' END,
    CASE WHEN r.rolreplication THEN 'REPLICATION' END))
  FROM pg_roles r
  JOIN all_roles e ON e.name = r.rolname
  WHERE r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication

  -- Membership would let an application role SET ROLE its way past RLS.
  UNION ALL
  SELECT format('role %s is a member of the privileged role %s', r.rolname, other.rolname)
  FROM pg_roles r
  JOIN app_roles e ON e.name = r.rolname
  JOIN pg_roles other ON other.oid <> r.oid
  WHERE (other.rolsuper OR other.rolbypassrls OR other.rolname = 'erp_owner'
         OR other.rolname ~ '^pg_')
    -- A superuser counts as a member of every role: it is already reported above.
    AND NOT r.rolsuper
    AND pg_has_role(r.oid, other.oid, 'MEMBER')

  UNION ALL
  SELECT format('role %s owns the relation %I.%I', r.rolname, n.nspname, c.relname)
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_roles r ON r.oid = c.relowner
  JOIN app_roles e ON e.name = r.rolname
  WHERE n.nspname !~ '^pg_'

  UNION ALL
  SELECT format('role %s owns the schema %I', r.rolname, n.nspname)
  FROM pg_namespace n
  JOIN pg_roles r ON r.oid = n.nspowner
  JOIN app_roles e ON e.name = r.rolname
  WHERE n.nspname !~ '^pg_'

  UNION ALL
  SELECT format('role %s owns the function %s', r.rolname, p.oid::regprocedure)
  FROM pg_proc p
  JOIN pg_roles r ON r.oid = p.proowner
  JOIN app_roles e ON e.name = r.rolname

  UNION ALL
  SELECT format('role %s owns the database', r.rolname)
  FROM current_db d
  JOIN pg_roles r ON r.oid = d.datdba
  JOIN app_roles e ON e.name = r.rolname

  UNION ALL
  SELECT 'the schema public is not owned by erp_owner'
  WHERE NOT EXISTS (
    SELECT FROM pg_namespace
    WHERE nspname = 'public' AND pg_get_userbyid(nspowner) = 'erp_owner')

  -- A null ACL means the defaults, which let PUBLIC connect.
  UNION ALL
  SELECT 'PUBLIC has privileges on the database'
  FROM current_db d
  WHERE d.datacl IS NULL
     OR EXISTS (SELECT FROM aclexplode(d.datacl) a WHERE a.grantee = 0)

  UNION ALL
  SELECT format('role %s cannot connect to the database', r.rolname)
  FROM pg_roles r
  JOIN all_roles e ON e.name = r.rolname
  WHERE NOT has_database_privilege(r.oid, current_database(), 'CONNECT')

  UNION ALL
  SELECT format('tenant table %s: row-level security is %s', t.name,
    concat_ws(', ',
      CASE WHEN NOT t.relrowsecurity THEN 'not enabled' END,
      CASE WHEN NOT t.relforcerowsecurity THEN 'not forced' END,
      CASE WHEN NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.oid)
        THEN 'without a policy' END))
  FROM tenant_tables t
  WHERE NOT t.relrowsecurity OR NOT t.relforcerowsecurity
     OR NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = t.oid)
)
SELECT line FROM (
  SELECT 1 AS position, problem AS line FROM problems
  UNION ALL
  SELECT 2, 'checked'
) report
ORDER BY position, line;
