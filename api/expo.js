import {
  getServerSupabaseClient,
  verifyVolunteerPassword,
  signVolunteerToken,
  verifyVolunteerToken
} from './_supabaseAdmin.js';

async function fetchAllExpoParticipants(supabase, eventId) {
  const pageSize = 1000;
  let from = 0;
  const all = [];
  while (true) {
    let query = supabase
      .from('participants')
      .select('id, event_id, distance_id, distance_name, bib_number, first_name, last_name, gender, age_category, city, club, wants_tshirt, tshirt_size, medal_engraving, pasta_party, payment_status, checked_in_expo, checked_in_time, checked_in_by')
      .order('bib_number', { ascending: true })
      .range(from, from + pageSize - 1);

    if (eventId) {
      query = query.eq('event_id', eventId);
    }

    const { data, error } = await query;
    if (error) return { data: all, error };
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return { data: all, error: null };
}

export default async function handler(req, res) {
  try {
    const supabase = getServerSupabaseClient();

    if (req.method === 'POST' && req.body?.action === 'login') {
      const username = String(req.body?.username || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!username || !password) {
        return res.status(400).json({ success: false, error: 'Введите логин и пароль волонтёра.' });
      }

      const { data: vol, error } = await supabase
        .from('expo_volunteers')
        .select('*')
        .eq('username', username)
        .single();

      if (error || !vol) {
        return res.status(401).json({ success: false, error: 'Неверный логин или пароль волонтёра.' });
      }

      if (!vol.active) {
        return res.status(403).json({ success: false, error: 'Учётная запись волонтёра отключена оргкомитетом.' });
      }

      if (!verifyVolunteerPassword(password, vol.password_hash)) {
        return res.status(401).json({ success: false, error: 'Неверный логин или пароль волонтёра.' });
      }

      const token = signVolunteerToken(vol);
      return res.status(200).json({
        success: true,
        token,
        volunteer: {
          id: vol.id,
          username: vol.username,
          displayName: vol.display_name || vol.username
        }
      });
    }

    // All other /api/expo actions require valid volunteer token
    const auth = verifyVolunteerToken(req);
    if (auth.status !== 200) {
      return res.status(auth.status).json({ success: false, error: auth.error });
    }

    const { volunteer } = auth;

    if (req.method === 'GET') {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const eventId = urlObj.searchParams.get('eventId') || '';

      const [eventsRes, partsRes, logsRes] = await Promise.all([
        supabase.from('events').select('id, title, display_date, status, total_slots, distances').order('date', { ascending: true }),
        fetchAllExpoParticipants(supabase, eventId),
        supabase
          .from('expo_checkin_logs')
          .select('*')
          .eq('volunteer_username', volunteer.username)
          .order('created_at', { ascending: false })
          .limit(100)
      ]);

      const participants = (partsRes.data || []).map((r) => ({
        id: r.id,
        eventId: r.event_id,
        distanceId: r.distance_id,
        distanceName: r.distance_name,
        bibNumber: r.bib_number,
        firstName: r.first_name,
        lastName: r.last_name,
        gender: r.gender,
        ageCategory: r.age_category || '',
        city: r.city || '',
        club: r.club || '',
        wantsTShirt: Boolean(r.wants_tshirt),
        tShirtSize: r.tshirt_size || 'NONE',
        medalEngraving: Boolean(r.medal_engraving),
        pastaParty: Boolean(r.pasta_party),
        paymentStatus: r.payment_status || 'paid',
        checkedInExpo: Boolean(r.checked_in_expo),
        checkedInTime: r.checked_in_time || null,
        checkedInBy: r.checked_in_by || null
      }));

      const myLogs = (logsRes.data || []).map((l) => ({
        id: l.id,
        eventId: l.event_id,
        participantId: l.participant_id,
        bibNumber: l.bib_number,
        participantName: l.participant_name,
        distanceName: l.distance_name || '',
        volunteerUsername: l.volunteer_username,
        action: l.action,
        createdAt: l.created_at
      }));

      return res.status(200).json({
        success: true,
        volunteer,
        events: eventsRes.data || [],
        participants,
        myLogs
      });
    }

    if (req.method === 'POST' && req.body?.action === 'toggle_checkin') {
      const { participantId, checkedInExpo } = req.body || {};
      if (!participantId) {
        return res.status(400).json({ success: false, error: 'Не указан участник.' });
      }

      const { data: runner, error: findErr } = await supabase
        .from('participants')
        .select('id, event_id, bib_number, first_name, last_name, distance_name')
        .eq('id', participantId)
        .single();

      if (findErr || !runner) {
        return res.status(404).json({ success: false, error: 'Участник не найден.' });
      }

      const nowIso = new Date().toISOString();
      const nextChecked = Boolean(checkedInExpo);

      const { error: updErr } = await supabase
        .from('participants')
        .update({
          checked_in_expo: nextChecked,
          checked_in_time: nextChecked ? nowIso : null,
          checked_in_by: nextChecked ? volunteer.username : null
        })
        .eq('id', participantId);

      if (updErr) {
        return res.status(500).json({ success: false, error: updErr.message });
      }

      const logEntry = {
        id: `expolog-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        event_id: runner.event_id,
        participant_id: runner.id,
        bib_number: runner.bib_number,
        participant_name: `${runner.last_name || ''} ${runner.first_name || ''}`.trim(),
        distance_name: runner.distance_name || '',
        volunteer_username: volunteer.username,
        action: nextChecked ? 'checked_in' : 'unchecked',
        created_at: nowIso
      };

      await supabase.from('expo_checkin_logs').insert(logEntry);

      return res.status(200).json({
        success: true,
        checkedInExpo: nextChecked,
        checkedInTime: nextChecked ? nowIso : null,
        checkedInBy: nextChecked ? volunteer.username : null,
        log: {
          id: logEntry.id,
          eventId: logEntry.event_id,
          participantId: logEntry.participant_id,
          bibNumber: logEntry.bib_number,
          participantName: logEntry.participant_name,
          distanceName: logEntry.distance_name,
          volunteerUsername: logEntry.volunteer_username,
          action: logEntry.action,
          createdAt: logEntry.created_at
        }
      });
    }

    return res.status(400).json({ success: false, error: 'Неизвестное действие' });
  } catch (err) {
    return res.status(500).json({ success: false, error: err?.message || 'Server error' });
  }
}
