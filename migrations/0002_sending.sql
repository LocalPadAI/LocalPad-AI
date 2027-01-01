-- Sending a launch, and files kept in the database.

alter table launches add column signed_transaction text;
alter table launches add column sent_at timestamptz;
alter table launches drop constraint launches_state_check;
-- expired: it can no longer land. failed: it landed and did nothing but pay the fee, or the mint was made differently.
alter table launches add constraint launches_state_check check (state in ('reserved', 'prepared', 'sent', 'expired', 'failed', 'confirmed'));
alter table launches add check (state <> 'sent' or (signed_transaction is not null and tx_signature is not null and last_valid_block_height is not null));
-- A wallet can have one launch on its way at a time, so a lost answer can never lead to a second token.
create unique index launches_one_on_its_way on launches (owner, network) where state = 'sent';
-- The last launch its owner had been told about when this one was prepared. Two launches can't name the same one,
-- so a launch prepared in another tab, before an earlier token was seen, can never be sent.
alter table launches add column previous text;
create unique index launches_follow_each_other on launches (owner, network, coalesce(previous, '')) where state in ('sent', 'confirmed');
-- Images that no launch used are deleted after a day.
alter table launches add column image_digest text;
create index launches_image on launches (image_digest);
create index assets_created on assets (created_at);

-- Used when LOCALPAD_STORAGE is database. The row proves its own name.
create table content (
  digest text primary key,
  bytes bytea not null,
  created_at timestamptz not null default now(),
  check (encode(sha256(bytes), 'hex') = digest),
  check (length(bytes) <= 1048576)
);
