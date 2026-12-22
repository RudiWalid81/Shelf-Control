// Verbindung zu Supabase (siehe README.md, Schritt 3).
// Solange hier die Platzhalter stehen, läuft die App im lokalen Modus ohne Login.
//
// Der "anon"-Key ist für den Einsatz im Browser gedacht und darf öffentlich sein –
// die Daten schützt die Row-Level-Security aus supabase/schema.sql.
// Den "service_role"-Key niemals hier eintragen.
window.APP_CONFIG = {
    SUPABASE_URL: "https://zadkymjlwukwpxowduyz.supabase.co",
    VAPID_PUBLIC_KEY: "BDFW4xpYPCFPD6o1FIByL4XXspkb7Wlz1FWhW6Wn_wjWoYmUBQEFeTTtAvq_adQ8U8w3p9B7-iVkSjT8u62inUQ",
    SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InphZGt5bWpsd3Vrd3B4b3dkdXl6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMjIyNzQsImV4cCI6MjExMjg5ODI3NH0.pZ6TTVxCvjpKS0N07M02JHehVRDLUfo0TZtk9Zsz2rQ"
};
