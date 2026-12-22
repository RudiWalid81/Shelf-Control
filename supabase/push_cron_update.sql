-- Aktualisiert den täglichen Push-Cronjob nach Einrichtung der Vault-Secrets.
select cron.schedule(
  'shelf-control-expiry-push',
  '0 7 * * *',
  $job$
    select net.http_post(
      url := 'https://zadkymjlwukwpxowduyz.supabase.co/functions/v1/send-expiry-notifications',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InphZGt5bWpsd3Vrd3B4b3dkdXl6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMjIyNzQsImV4cCI6MjExMjg5ODI3NH0.pZ6TTVxCvjpKS0N07M02JHehVRDLUfo0TZtk9Zsz2rQ',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'shelf_control_push_cron_secret')
      ),
      body := '{}'::jsonb
    );
  $job$
);
