-- Shelf Control: individuelle Kühlschrankbereiche je Lagerort
-- Wird als Datenbankmigration angewendet; diese Datei dokumentiert die Änderung.
alter table public.storage_locations
    add column if not exists sections jsonb;

comment on column public.storage_locations.sections is
    'User-configured refrigerator compartments for this storage location';
