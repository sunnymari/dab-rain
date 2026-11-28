-- Add these secrets in Vault before running. social_butterfly_url is the HTTPS origin
-- with no trailing slash. social_butterfly_cron_secret matches SOCIAL_BUTTERFLY_CRON_SECRET.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'social-butterfly-publish',
  '* * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'social_butterfly_url') || '/api/cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' ||
        (select decrypted_secret from vault.decrypted_secrets where name = 'social_butterfly_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);
