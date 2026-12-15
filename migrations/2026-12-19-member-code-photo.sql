-- Task Resource by person: every project member gets a short code from the English first + last name
-- (Pongsapat Suwankhlai = PS), unique within the project. The task's Resource stores these codes ("PS,AK").
-- A second PS in the same project takes the next letters of the surname (PSU, PSUW, …), then a number.
-- The code is kept once given, so a task's code never moves to another person when members change.
-- Members may also have a photo (small JPEG data URL), shown in the Resource cell instead of the initials.

ALTER TABLE members ADD COLUMN IF NOT EXISTS code text;
ALTER TABLE members ADD COLUMN IF NOT EXISTS photo text;

CREATE OR REPLACE FUNCTION member_code_candidate(p_name text, p_email text, p_try int)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  words text[];
  f text; l text; n int;
BEGIN
  -- English words of the name; else the email's name part (first.last@…); else the name as it is
  SELECT array_agg(w) INTO words FROM (
    SELECT regexp_replace(x, '[^A-Za-z]', '', 'g') AS w
    FROM regexp_split_to_table(coalesce(p_name, ''), '\s+') AS x
  ) s WHERE w <> '';
  IF words IS NULL THEN
    SELECT array_agg(w) INTO words FROM (
      SELECT regexp_replace(x, '[^A-Za-z]', '', 'g') AS w
      FROM regexp_split_to_table(split_part(coalesce(p_email, ''), '@', 1), '[._-]+') AS x
    ) s WHERE w <> '';
  END IF;
  IF words IS NULL THEN
    RETURN upper(left(regexp_replace(coalesce(p_name, ''), '\s', '', 'g'), 2)) || CASE WHEN p_try > 0 THEN (p_try + 1)::text ELSE '' END;
  END IF;
  f := upper(words[1]);
  n := array_length(words, 1);
  IF n = 1 THEN
    -- one word: first two letters, then more letters, then a number
    IF p_try + 2 <= length(f) THEN RETURN left(f, p_try + 2); END IF;
    RETURN left(f, 2) || (p_try + 2 - length(f) + 1)::text;
  END IF;
  l := upper(words[n]);
  -- PS, PSU, PSUW, … then PS2, PS3, …
  IF p_try < length(l) THEN RETURN left(f, 1) || left(l, p_try + 1); END IF;
  RETURN left(f, 1) || left(l, 1) || (p_try - length(l) + 2)::text;
END $$;

CREATE OR REPLACE FUNCTION member_set_code() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  t int := 0; c text;
BEGIN
  IF NEW.code IS NOT NULL AND btrim(NEW.code) <> '' THEN
    NEW.code := upper(btrim(NEW.code));
    RETURN NEW;
  END IF;
  LOOP
    c := member_code_candidate(NEW.name, NEW.email, t);
    EXIT WHEN c <> '' AND NOT EXISTS (
      SELECT 1 FROM members m WHERE m.project_id = NEW.project_id AND m.id IS DISTINCT FROM NEW.id AND upper(m.code) = c
    );
    t := t + 1;
    EXIT WHEN t > 50;
  END LOOP;
  NEW.code := c;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS members_set_code ON members;
CREATE TRIGGER members_set_code BEFORE INSERT OR UPDATE OF code, name ON members
  FOR EACH ROW WHEN (NEW.code IS NULL OR btrim(NEW.code) = '')
  EXECUTE FUNCTION member_set_code();

-- Existing members: give codes in the order they were added to each project
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM members WHERE code IS NULL OR btrim(code) = '' ORDER BY project_id, created_at, id LOOP
    UPDATE members SET code = NULL WHERE id = r.id;   -- fires the trigger
  END LOOP;
END $$;
