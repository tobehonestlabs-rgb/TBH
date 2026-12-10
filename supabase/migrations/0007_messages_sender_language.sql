-- Migration 0007: store the sender's device language with each anonymous message.
-- Additive only: a nullable column, existing rows stay untouched (NULL).
-- Value is the browser's navigator.language (e.g. "fr-FR", "en-US"), falling back to
-- the first entry of the request's Accept-Language header.
alter table public.messages
  add column if not exists sender_language text;

comment on column public.messages.sender_language is
  'Sender device language from the send page (navigator.language, e.g. fr-FR). NULL for older messages and app-sent messages.';
