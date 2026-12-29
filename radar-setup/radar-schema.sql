-- Execute only in a NEW dedicated RADAR Supabase project, not the existing Masar database.
create table if not exists public.radar_devices (
 device_id uuid primary key,
 secret_hash text not null check(length(secret_hash)=64),
 endpoint_hash text not null unique check(length(endpoint_hash)=64),
 payload text not null check(length(payload) <= 1500000),
 updated_at timestamptz not null default now(),
 expires_at timestamptz not null,
 next_check timestamptz not null
);
create index if not exists radar_next_check on public.radar_devices (next_check);
create index if not exists radar_expiry on public.radar_devices (expires_at);
alter table public.radar_devices enable row level security;
revoke all on table public.radar_devices from anon, authenticated;
grant select,insert,update,delete on table public.radar_devices to service_role;
-- Hard free-pilot cap; concurrency-safe on insert.
create or replace function public.radar_pilot_cap() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 perform pg_advisory_xact_lock(713993021);
 delete from public.radar_devices where expires_at < now();
 if (select count(*) from public.radar_devices)>=25 then
  raise exception 'Radar pilot capacity reached';
 end if;
 return new;
end;
$$;
drop trigger if exists radar_device_limit on public.radar_devices;
create trigger radar_device_limit before insert on public.radar_devices for each row execute function public.radar_pilot_cap();
