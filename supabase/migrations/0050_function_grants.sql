-- 0050: nobody runs a function through PUBLIC.
--
-- Postgres lets PUBLIC (every role) run every new function. The apps' roles (anon, authenticated,
-- service_role) have grants of their own, and ai_service may run only what 0040-0042 grant it, so
-- 0040 took PUBLIC's right away. Its "in schema public" default could not keep it away from new
-- functions, though (a schema's defaults only add to the global ones), so every function made since
-- had it again: ai_service, and anon on functions meant for the service role only, could run them.
revoke execute on all functions in schema public from public;

-- Functions the migrations make from now on (as this role, in any schema) start without it; in
-- public the apps' roles keep getting theirs from the schema's own defaults. A later "create
-- extension" grants its functions explicitly where the apps need them.
alter default privileges revoke execute on functions from public;
