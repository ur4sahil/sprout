-- Sprout sign-in tables (plan section 4). Safe to run more than once.
create table if not exists users (
  email      text primary key,        -- lower case
  pw_hash    text not null,
  pw_salt    text not null,
  created_at text not null,
  updated_at text not null
);

create table if not exists sessions (
  token_hash text primary key,        -- SHA-256 of the cookie value
  email      text not null,
  created_at text not null,
  expires_at text not null
);
create index if not exists sessions_email on sessions (email);

create table if not exists email_codes (
  email      text primary key,        -- one live code per address
  code_hash  text not null,
  sent_at    text not null,
  expires_at text not null,
  tries      integer not null default 0
);

-- Emailed codes over a day (Dec 30, 2026): after 10 wrong guesses in 24 hours no code works for the address until the
-- day is over, and at most 10 codes are sent in a day. Each count runs from its own first one ('' when there is none).
create table if not exists code_limits (
  email       text primary key,
  wrong_since text not null default '',
  wrong       integer not null default 0,
  sent_since  text not null default '',
  sent        integer not null default 0
);

create table if not exists login_attempts (
  email        text primary key,
  window_start text not null,
  count        integer not null
);

-- The family's records: children, scores, answers, stickers, plans and check-in results.
-- One row for each record. `value` is the record as JSON, exactly as the app sent it.
-- Every listed parent shares one family. Only the local test server keeps accounts apart.
create table if not exists records (
  family     text not null,
  store      text not null,           -- which kind of record, such as 'children' or 'attempts'
  key        text not null,           -- its id within that kind
  value      text not null,
  updated_at text not null,
  primary key (family, store, key)
);

-- Invites (Nov 21, 2026): a parent of the first family makes a one-time link; another family's parent
-- uses it to make an account, and gets a family of their own.
create table if not exists invites (
  token_hash text primary key,        -- SHA-256 of the token in the link
  created_by text not null,
  created_at text not null,
  expires_at text not null,
  used_at    text                     -- null until a parent joins with it
);

create table if not exists family_members (
  email     text primary key,         -- lower case; a parent who joined through an invite
  family    text not null,            -- their own family, never the first one
  joined_at text not null
);

-- Reset links (Nov 21, 2026): the first family makes one for a parent they invited, who sets a new password with
-- it. Invited parents get no emailed codes, so this is their "Forgot password".
create table if not exists reset_links (
  token_hash text primary key,        -- SHA-256 of the token in the link
  email      text not null,           -- the invited parent it is for
  created_by text not null,
  created_at text not null,
  expires_at text not null,
  used_at    text
);

-- Photo marking (plan section 21, W6, Nov 29, 2026): a printed sheet's photos waiting for the marking computer at
-- home, and what it read. The photos are in R2 (mark-photos/<id>/<n>.jpg) until read, or a day at most.
create table if not exists mark_jobs (
  id          text primary key,
  family      text not null,
  status      text not null,          -- waiting, reading, done or failed
  created_at  text not null,
  claimed_at  text,                   -- when the marking computer last took it
  job         text not null,          -- the job description as JSON: the questions, never the answers
  result      text,                   -- what was read, as JSON
  photos      integer not null,
  photos_gone integer not null default 0
);
create index if not exists mark_jobs_waiting on mark_jobs (photos_gone, status, created_at);
-- Photos sent page by page (Dec 4, 2026): a family's jobs still holding photos are counted on each upload.
create index if not exists mark_jobs_family on mark_jobs (family, photos_gone);
