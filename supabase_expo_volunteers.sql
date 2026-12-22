-- =========================================================================
-- EXPO CHECK-IN: ТАБЛИЦЫ ВОЛОНТЁРОВ И ЖУРНАЛА ВЫДАЧИ СТАРТОВЫХ ПАКЕТОВ
-- Скопируйте и выполните в Supabase -> SQL Editor -> Run
-- =========================================================================

-- 1. Добавить колонку checked_in_by в participants (кто именно выдал пакет)
ALTER TABLE participants
  ADD COLUMN IF NOT EXISTS checked_in_by TEXT;

-- 2. Таблица волонтёров для отдельного входа на /#expo
CREATE TABLE IF NOT EXISTS expo_volunteers (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT,
    password_hash TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Журнал выдачи стартовых пакетов (аудит-лог по каждому волонтёру)
CREATE TABLE IF NOT EXISTS expo_checkin_logs (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    participant_id TEXT NOT NULL,
    bib_number TEXT NOT NULL,
    participant_name TEXT NOT NULL,
    distance_name TEXT,
    volunteer_username TEXT NOT NULL,
    action TEXT NOT NULL, -- 'checked_in' | 'unchecked'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expo_logs_volunteer ON expo_checkin_logs (volunteer_username, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expo_logs_event ON expo_checkin_logs (event_id, created_at DESC);

-- 4. Включить RLS без публичных политик (доступ только с сервера через SUPABASE_SERVICE_ROLE_KEY)
ALTER TABLE expo_volunteers ENABLE ROW LEVEL SECURITY;
ALTER TABLE expo_checkin_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all on expo_volunteers" ON expo_volunteers;
DROP POLICY IF EXISTS "Allow all on expo_checkin_logs" ON expo_checkin_logs;
