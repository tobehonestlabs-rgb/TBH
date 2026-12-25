-- Free users may open at most 3 conversations from anonymous messages they received;
-- TBH Plus removes the limit. Chats started by others (e.g. web visitors) never count.
-- Raises 'free_conversation_limit', which the Android app catches to show the paywall.
-- Only applies to inserts made with a user JWT (auth.uid() set). The service-role
-- backend (/api/conversations) does its own check.
-- PREREQUISITE: Google Play subscribers (1tbh_plus) must have users_table.active_subscription
-- set to true, or this trigger will block paying Play users.
CREATE OR REPLACE FUNCTION enforce_free_conversation_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  premium boolean;
  conv_count integer;
BEGIN
  -- Only limit a user opening a chat from an anonymous message they received.
  IF uid IS NULL OR NEW.original_message_id IS NULL OR NEW.participant_1::text <> uid::text THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(active_subscription, false)
         AND (subscription_end IS NULL OR subscription_end > now())
    INTO premium
    FROM users_table
   WHERE user_id::text = uid::text;

  IF COALESCE(premium, false) THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO conv_count
    FROM conversations
   WHERE participant_1::text = uid::text AND original_message_id IS NOT NULL;

  IF conv_count >= 3 THEN
    RAISE EXCEPTION 'free_conversation_limit' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_free_conversation_limit ON conversations;
CREATE TRIGGER trg_free_conversation_limit
  BEFORE INSERT ON conversations
  FOR EACH ROW EXECUTE FUNCTION enforce_free_conversation_limit();
