-- LocalPad registry. There is deliberately no conversations table: chats never reach the server.

create table agents (
  id bigint generated always as identity,
  network text not null check (network in ('devnet', 'mainnet-beta')),
  mint text not null,
  creator text not null,
  name text not null,
  symbol text not null,
  current_revision bigint not null check (current_revision >= 1),
  status text not null default 'active' check (status in ('active', 'delisted', 'blocked')),
  status_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (network, mint),
  unique (id)
);
create index agents_symbol on agents (lower(symbol));

create table revisions (
  network text not null,
  mint text not null,
  revision bigint not null check (revision >= 1),
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  uri text not null,
  manifest text not null,
  signature text not null,
  signed_bytes bytea not null,
  creation_signature text not null,
  created_at timestamptz not null default now(),
  primary key (network, mint, revision),
  foreign key (network, mint) references agents (network, mint),
  -- The stored text is the canonical manifest, so the row proves its own digest.
  check (encode(sha256(convert_to(manifest, 'UTF8')), 'hex') = digest)
);

alter table agents add foreign key (network, mint, current_revision)
  references revisions (network, mint, revision) deferrable initially deferred;

create function reject_revision_change() returns trigger language plpgsql as $$
begin
  raise exception 'revisions are immutable';
end $$;
create trigger revisions_immutable before update or delete on revisions
  for each row execute function reject_revision_change();
create trigger revisions_no_truncate before truncate on revisions
  for each statement execute function reject_revision_change();

create table launches (
  owner text not null,
  idempotency_key text not null,
  network text not null check (network in ('devnet', 'mainnet-beta')),
  mint text not null,
  request_hash text not null,
  name text not null,
  symbol text not null,
  metadata_uri text not null,
  state text not null default 'reserved' check (state in ('reserved', 'prepared', 'confirmed')),
  prepared jsonb,
  last_valid_block_height bigint,
  tx_signature text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, idempotency_key),
  unique (network, mint)
);

create table publication_requests (
  owner text not null,
  idempotency_key text not null,
  request_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key (owner, idempotency_key)
);

create table challenges (
  nonce text primary key,
  address text not null,
  network text not null,
  input jsonb not null,
  expires_at timestamptz not null,
  consumed_at timestamptz
);
create index challenges_expiry on challenges (expires_at);

create table assets (
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  owner text not null,
  width integer not null,
  height integer not null,
  bytes integer not null,
  created_at timestamptz not null default now(),
  primary key (digest, owner)
);

create table reports (
  id bigint generated always as identity primary key,
  network text not null,
  mint text not null,
  revision bigint not null,
  reason text not null check (reason in ('impersonation', 'scam', 'harmful', 'other')),
  detail text not null default '' check (length(detail) <= 1000),
  created_at timestamptz not null default now(),
  foreign key (network, mint) references agents (network, mint)
);
create index reports_agent on reports (network, mint, created_at);

-- Bytes that must not be served again, whatever refers to them.
create table blocked_content (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  reason text not null,
  created_at timestamptz not null default now()
);

create table rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);
create index rate_limits_window on rate_limits (window_start);
