-- =========================================================================
-- ПРИОРИТЕТ 1: БЕЗОПАСНОСТЬ SUPABASE (RLS + PUBLIC VIEW + ОЧИСТКА OPTIONS)
-- Скопируйте и выполните в Supabase -> SQL Editor -> Run
-- =========================================================================

-- 1. Убедиться, что таблицы blacklist, subscribers и promocodes существуют
CREATE TABLE IF NOT EXISTS subscribers (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT,
    first_name TEXT,
    phone TEXT,
    city TEXT,
    source TEXT DEFAULT 'website',
    status TEXT DEFAULT 'active',
    subscribed_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS blacklist (
    id TEXT PRIMARY KEY,
    full_name TEXT,
    email TEXT,
    phone TEXT,
    birth_date TEXT,
    reason TEXT,
    public_message TEXT,
    blocked_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS promocodes (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    discount_type TEXT NOT NULL, -- 'free' | 'percentage' | 'fixed'
    discount_value INT NOT NULL DEFAULT 0,
    event_id TEXT,
    max_uses INT,
    used_count INT NOT NULL DEFAULT 0,
    active BOOLEAN NOT NULL DEFAULT true,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Включить Row Level Security (RLS) на ВСЕХ таблицах с данными
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE blacklist ENABLE ROW LEVEL SECURITY;
ALTER TABLE promocodes ENABLE ROW LEVEL SECURITY;

-- Если таблицы race_results / legal_documents созданы — включить RLS и для них
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'race_results') THEN
    EXECUTE 'ALTER TABLE race_results ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "Public read race_results" ON race_results';
    EXECUTE 'CREATE POLICY "Public read race_results" ON race_results FOR SELECT TO anon, authenticated USING (true)';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'legal_documents') THEN
    EXECUTE 'ALTER TABLE legal_documents ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "Public read legal_documents" ON legal_documents';
    EXECUTE 'CREATE POLICY "Public read legal_documents" ON legal_documents FOR SELECT TO anon, authenticated USING (true)';
  END IF;
END $$;

-- 3. Сбросить ВСЕ старые политики на защищённых таблицах (независимо от их имён)
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('participants', 'subscribers', 'blacklist', 'promocodes')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Public read events" ON events;
DROP POLICY IF EXISTS "Allow all on events" ON events;

-- 4. Разрешить публичное чтение ТОЛЬКО каталога мероприятий (запись — только через сервер с service_role)
CREATE POLICY "Public read events"
  ON events
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Для participants, subscribers, blacklist и promocodes НЕ создаём публичных политик:
-- клиентский publishable/anon ключ НЕ сможет читать или изменять эти таблицы напрямую.
-- Вся работа с ними идёт через серверные эндпоинты Vercel (/api/*) с SUPABASE_SERVICE_ROLE_KEY.

-- 5. Создать безопасное публичное VIEW без персональных данных
DROP VIEW IF EXISTS public_participants;
CREATE VIEW public_participants AS
  SELECT
    id,
    event_id,
    distance_id,
    distance_name,
    bib_number,
    first_name,
    CASE
      WHEN length(trim(last_name)) > 0 THEN upper(left(trim(last_name), 1)) || '.'
      ELSE ''
    END AS last_initial,
    gender,
    age_category,
    city,
    club,
    checked_in_expo
  FROM participants;

GRANT SELECT ON public_participants TO anon, authenticated;

-- 6. Удалить старые поля adminAuth и blacklist из options_config таблицы events
UPDATE events
SET options_config = options_config - 'adminAuth' - 'blacklist'
WHERE options_config ? 'adminAuth' OR options_config ? 'blacklist';
