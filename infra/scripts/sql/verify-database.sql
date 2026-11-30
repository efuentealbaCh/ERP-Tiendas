-- Read-only invariants of the application database, used by smoke.sh and
-- restore.sh. It prints one line per problem found and, last, `checked`: output
-- with only that line means everything holds. Run it as the superuser, connected
-- to the application database, with ON_ERROR_STOP.
--
-- The rules come from CLAUDE.md and docs/design/phase-1.md (sections 2 and 3).
-- apps/api/test/verify-database.int-spec.ts breaks each one on purpose.
WITH app_roles(name) AS (
  VALUES ('erp_app'), ('erp_platform')
),
all_roles(name) AS (
  VALUES ('erp_owner'), ('erp_app'), ('erp_platform')
),
-- The application roles that exist: privilege functions fail on a missing role
-- (a missing role is reported on its own).
app_role_ids AS (
  SELECT r.oid, r.rolname AS name
  FROM pg_roles r
  JOIN app_roles e ON e.name = r.rolname
),
-- Relations of ours (outside pg_* and information_schema).
our_relations AS (
  SELECT c.oid, n.nspname AS schema_name, c.relname,
         format('%I.%I', n.nspname, c.relname) AS name,
         c.relrowsecurity, c.relforcerowsecurity
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
),
-- Tables of a tenant: every table with a business_id column, plus businesses,
-- which is isolated by its own id.
tenant_tables AS (
  SELECT t.*
  FROM our_relations t
  JOIN pg_class c ON c.oid = t.oid
  WHERE c.relkind IN ('r', 'p')
    AND (EXISTS (SELECT FROM pg_attribute a
                 WHERE a.attrelid = t.oid AND a.attname = 'business_id'
                   AND NOT a.attisdropped)
         OR (t.schema_name = 'public' AND t.relname = 'businesses'))
),
-- Functions of ours that are not part of an extension.
our_functions AS (
  SELECT p.oid, p.proowner, p.proacl, p.prosecdef,
         format('%I.%I(%s)', n.nspname, p.proname,
                pg_get_function_identity_arguments(p.oid)) AS name
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    AND NOT EXISTS (SELECT FROM pg_depend d
                    WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid
                      AND d.deptype = 'e')
),
-- SECURITY DEFINER functions allowed (D1-B: none). An entry added here must also
-- check its owner and a fixed search_path = pg_catalog, pg_temp.
security_definer_allowed(name) AS (
  SELECT NULL::text WHERE false
),
-- What erp_platform may hold, table by table (design, section 3). Column grants
-- count as the privilege. Anything else, in any table, is a problem.
platform_allowed(relname, privileges) AS (
  VALUES ('users', ARRAY['SELECT', 'INSERT', 'UPDATE']),
         ('one_time_tokens', ARRAY['SELECT', 'INSERT', 'UPDATE']),
         ('businesses', ARRAY['SELECT', 'INSERT', 'UPDATE']),
         ('memberships', ARRAY['SELECT']),
         ('invitations', ARRAY['SELECT', 'INSERT', 'UPDATE']),
         ('audit_log', ARRAY['INSERT'])
),
-- Columns that only the platform changes: erp_app must not hold these.
platform_only_columns(relname, attname, privilege) AS (
  VALUES ('users', 'is_platform_admin', 'INSERT'),
         ('users', 'is_platform_admin', 'UPDATE'),
         ('users', 'active', 'UPDATE'),
         ('businesses', 'status', 'UPDATE')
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

  -- TRUNCATE ignores row-level security; REFERENCES reveals rows of other
  -- tenants through foreign-key errors; TRIGGER and MAINTAIN are owner business.
  UNION ALL
  SELECT format('role %s has %s on %s', r.name, concat_ws(', ',
    CASE WHEN has_table_privilege(r.oid, t.oid, 'TRUNCATE') THEN 'TRUNCATE' END,
    CASE WHEN has_any_column_privilege(r.oid, t.oid, 'REFERENCES') THEN 'REFERENCES' END,
    CASE WHEN has_table_privilege(r.oid, t.oid, 'TRIGGER') THEN 'TRIGGER' END,
    CASE WHEN has_table_privilege(r.oid, t.oid, 'MAINTAIN') THEN 'MAINTAIN' END), t.name)
  FROM our_relations t
  CROSS JOIN app_role_ids r
  WHERE has_table_privilege(r.oid, t.oid, 'TRUNCATE, TRIGGER, MAINTAIN')
     OR has_any_column_privilege(r.oid, t.oid, 'REFERENCES')

  -- The applications never create objects, and never see the migration records.
  UNION ALL
  SELECT format('role %s has %s on the schema %I', r.name, concat_ws(', ',
    CASE WHEN n.nspname = 'erp_migrations' AND has_schema_privilege(r.oid, n.oid, 'USAGE')
      THEN 'USAGE' END,
    CASE WHEN has_schema_privilege(r.oid, n.oid, 'CREATE') THEN 'CREATE' END), n.nspname)
  FROM pg_namespace n
  CROSS JOIN app_role_ids r
  WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    AND (has_schema_privilege(r.oid, n.oid, 'CREATE')
         OR (n.nspname = 'erp_migrations' AND has_schema_privilege(r.oid, n.oid, 'USAGE')))

  -- audit_log is insert-only: no UPDATE or DELETE for erp_app (erp_platform is
  -- covered by its allow-list), and enabled BEFORE triggers that reject
  -- UPDATE, DELETE and TRUNCATE even from the table owner.
  UNION ALL
  SELECT format('role %s can %s %s', r.name, v.privilege, t.name)
  FROM our_relations t
  CROSS JOIN app_role_ids r
  CROSS JOIN (VALUES ('UPDATE'), ('DELETE')) v(privilege)
  WHERE t.schema_name = 'public' AND t.relname = 'audit_log' AND r.name = 'erp_app'
    AND CASE v.privilege
          WHEN 'UPDATE' THEN has_any_column_privilege(r.oid, t.oid, 'UPDATE')
          ELSE has_table_privilege(r.oid, t.oid, 'DELETE')
        END

  UNION ALL
  SELECT format('%s has no enabled BEFORE %s trigger', t.name, v.event)
  FROM our_relations t
  CROSS JOIN (VALUES ('UPDATE', 16), ('DELETE', 8), ('TRUNCATE', 32)) v(event, bit)
  WHERE t.schema_name = 'public' AND t.relname = 'audit_log'
    AND NOT EXISTS (
      SELECT FROM pg_trigger g
      WHERE g.tgrelid = t.oid AND NOT g.tgisinternal
        AND g.tgenabled IN ('O', 'A')
        AND (g.tgtype::int & 2) <> 0           -- BEFORE
        AND (g.tgtype::int & v.bit) <> 0)

  -- Policies apply to the application roles only (never PUBLIC, never the
  -- owner) and read the context through nullif: a pooled connection returns
  -- the setting as '' after a transaction, and ''::uuid fails.
  UNION ALL
  SELECT format('policy %I on %s applies to %s', p.polname, t.name,
    (SELECT string_agg(CASE WHEN g = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(g) END, ', '
                       ORDER BY 1)
     FROM unnest(p.polroles) g
     WHERE g = 0 OR pg_get_userbyid(g) NOT IN ('erp_app', 'erp_platform')))
  FROM pg_policy p
  JOIN our_relations t ON t.oid = p.polrelid
  WHERE EXISTS (SELECT FROM unnest(p.polroles) g
                WHERE g = 0 OR pg_get_userbyid(g) NOT IN ('erp_app', 'erp_platform'))

  UNION ALL
  SELECT format('policy %I on %s reads current_setting without nullif', p.polname, t.name)
  FROM pg_policy p
  JOIN our_relations t ON t.oid = p.polrelid
  CROSS JOIN LATERAL (
    SELECT concat_ws(' ', pg_get_expr(p.polqual, p.polrelid),
                          pg_get_expr(p.polwithcheck, p.polrelid)) AS expression
  ) e
  WHERE regexp_count(e.expression, 'current_setting\(')
     <> regexp_count(e.expression, 'NULLIF\(current_setting\(')

  UNION ALL
  SELECT format('function %s is SECURITY DEFINER and not in the allow-list', f.name)
  FROM our_functions f
  WHERE f.prosecdef
    AND f.name NOT IN (SELECT name FROM security_definer_allowed)

  -- EXECUTE is granted function by function; phase 1 needs none. A null ACL
  -- means the defaults, which include PUBLIC.
  UNION ALL
  SELECT format('function %s is executable by %s', f.name,
    string_agg(DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC'
                             ELSE pg_get_userbyid(a.grantee) END, ', '))
  FROM our_functions f
  CROSS JOIN LATERAL aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
  WHERE a.privilege_type = 'EXECUTE'
    AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) IN ('erp_app', 'erp_platform'))
  GROUP BY f.name

  -- New objects are born closed (design, D2).
  UNION ALL
  SELECT format('default privileges of %s give %s %s on new %s',
    pg_get_userbyid(d.defaclrole),
    CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
    a.privilege_type,
    CASE d.defaclobjtype WHEN 'r' THEN 'tables' WHEN 'S' THEN 'sequences'
      WHEN 'f' THEN 'functions' WHEN 'T' THEN 'types' WHEN 'n' THEN 'schemas'
      ELSE 'large objects' END)
  FROM pg_default_acl d
  CROSS JOIN LATERAL aclexplode(d.defaclacl) a
  WHERE pg_get_userbyid(a.grantee) IN ('erp_app', 'erp_platform')
     OR (a.grantee = 0 AND d.defaclobjtype <> 'T')

  -- Without the global revoke of 01-roles.sh, PostgreSQL gives PUBLIC EXECUTE
  -- on every new function.
  UNION ALL
  SELECT 'new functions of erp_owner are executable by PUBLIC'
  FROM pg_roles o
  WHERE o.rolname = 'erp_owner'
    AND NOT EXISTS (
      SELECT FROM pg_default_acl d
      WHERE d.defaclrole = o.oid AND d.defaclnamespace = 0 AND d.defaclobjtype = 'f'
        AND NOT EXISTS (SELECT FROM aclexplode(d.defaclacl) a WHERE a.grantee = 0))

  UNION ALL
  SELECT format('role %s can %s %s.%I', r.name, c.privilege, t.name, c.attname)
  FROM platform_only_columns c
  JOIN our_relations t ON t.schema_name = 'public' AND t.relname = c.relname
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = c.attname AND NOT a.attisdropped
  CROSS JOIN app_role_ids r
  WHERE r.name = 'erp_app'
    AND has_column_privilege(r.oid, t.oid, a.attnum, c.privilege)

  UNION ALL
  SELECT format('role %s has %s on %s, outside its allow-list', r.name, v.privilege, t.name)
  FROM our_relations t
  CROSS JOIN app_role_ids r
  CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) v(privilege)
  LEFT JOIN platform_allowed pa ON t.schema_name = 'public' AND pa.relname = t.relname
  WHERE r.name = 'erp_platform'
    AND CASE v.privilege
          WHEN 'DELETE' THEN has_table_privilege(r.oid, t.oid, 'DELETE')
          ELSE has_any_column_privilege(r.oid, t.oid, v.privilege)
        END
    AND NOT coalesce(v.privilege = ANY (pa.privileges), false)
)
SELECT line FROM (
  SELECT 1 AS position, problem AS line FROM problems
  UNION ALL
  SELECT 2, 'checked'
) report
ORDER BY position, line;
