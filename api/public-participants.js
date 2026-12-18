import { getServerSupabaseClient } from './_supabaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const eventId = urlObj.searchParams.get('eventId') || '';

    const supabase = getServerSupabaseClient();

    // Select ONLY non-PII columns; mask last_name to initial server-side
    let query = supabase
      .from('participants')
      .select('id, event_id, distance_id, distance_name, bib_number, first_name, last_name, gender, age_category, city, club, checked_in_expo, registration_date')
      .order('registration_date', { ascending: false });

    if (eventId) {
      query = query.eq('event_id', eventId);
    }

    const { data, error } = await query;
    if (error) {
      return res.status(500).json({ success: false, error: error.message });
    }

    const safeParticipants = (data || []).map((row) => {
      const last = String(row.last_name || '').trim();
      const lastInitial = last ? `${last.charAt(0).toUpperCase()}.` : '';
      return {
        id: row.id,
        eventId: row.event_id,
        distanceId: row.distance_id,
        distanceName: row.distance_name,
        bibNumber: row.bib_number,
        firstName: row.first_name,
        lastInitial,
        gender: row.gender,
        ageCategory: row.age_category || '',
        city: row.city,
        club: row.club || undefined,
        checkedInExpo: Boolean(row.checked_in_expo)
      };
    });

    return res.status(200).json({ success: true, participants: safeParticipants });
  } catch (err) {
    return res.status(500).json({ success: false, error: err?.message || 'Server error' });
  }
}
