import { verifyAdminRequest, hashVolunteerPassword } from './_supabaseAdmin.js';

async function fetchAllRows(client, table, orderCol) {
  const pageSize = 1000;
  let from = 0;
  const all = [];
  while (true) {
    let query = client.from(table).select('*').range(from, from + pageSize - 1);
    if (orderCol) {
      query = query.order(orderCol, { ascending: false });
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
  const auth = await verifyAdminRequest(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ success: false, error: auth.error });
  }

  const { adminClient } = auth;

  try {
    if (req.method === 'GET') {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const resource = urlObj.searchParams.get('resource') || 'dashboard';

      if (resource === 'verify') {
        return res.status(200).json({ success: true, email: auth.user.email, role: 'admin' });
      }

      if (resource === 'dashboard') {
        const [partsRes, subsRes, blRes, promoRes, volRes, logsRes] = await Promise.all([
          fetchAllRows(adminClient, 'participants', 'registration_date'),
          fetchAllRows(adminClient, 'subscribers', 'subscribed_at'),
          fetchAllRows(adminClient, 'blacklist', 'blocked_at'),
          adminClient.from('promocodes').select('*'),
          adminClient.from('expo_volunteers').select('id, username, display_name, active, created_at').order('created_at', { ascending: true }),
          adminClient.from('expo_checkin_logs').select('*').order('created_at', { ascending: false }).limit(1000)
        ]);

        return res.status(200).json({
          success: true,
          participants: partsRes.error ? [] : (partsRes.data || []),
          subscribers: subsRes.error ? [] : (subsRes.data || []),
          blacklist: blRes.error ? [] : (blRes.data || []),
          promocodes: promoRes.error ? [] : (promoRes.data || []),
          volunteers: volRes.error ? [] : (volRes.data || []),
          expoLogs: logsRes.error ? [] : (logsRes.data || [])
        });
      }

      return res.status(400).json({ success: false, error: 'Unknown resource' });
    }

    if (req.method === 'POST') {
      const { action, payload } = req.body || {};

      if (action === 'toggle_checkin') {
        const { id, checkedInExpo } = payload || {};
        const nowIso = new Date().toISOString();
        const actor = auth.user?.email || 'admin';
        const nextChecked = Boolean(checkedInExpo);

        const { data: runner } = await adminClient
          .from('participants')
          .select('id, event_id, bib_number, first_name, last_name, distance_name')
          .eq('id', id)
          .single();

        const { error } = await adminClient
          .from('participants')
          .update({
            checked_in_expo: nextChecked,
            checked_in_time: nextChecked ? nowIso : null,
            checked_in_by: nextChecked ? actor : null
          })
          .eq('id', id);
        if (error) return res.status(500).json({ success: false, error: error.message });

        if (runner) {
          await adminClient.from('expo_checkin_logs').insert({
            id: `expolog-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            event_id: runner.event_id,
            participant_id: runner.id,
            bib_number: runner.bib_number,
            participant_name: `${runner.last_name || ''} ${runner.first_name || ''}`.trim(),
            distance_name: runner.distance_name || '',
            volunteer_username: actor,
            action: nextChecked ? 'checked_in' : 'unchecked',
            created_at: nowIso
          });
        }

        return res.status(200).json({ success: true });
      }

      if (action === 'create_volunteer') {
        const username = String(payload?.username || '').trim().toLowerCase();
        const displayName = String(payload?.displayName || '').trim() || username;
        const password = String(payload?.password || '');

        if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
          return res.status(400).json({ success: false, error: 'Логин должен содержать 3–32 символа (латиница, цифры, _ . -).' });
        }
        if (password.length < 4) {
          return res.status(400).json({ success: false, error: 'Пароль волонтёра должен быть не короче 4 символов.' });
        }

        const newVol = {
          id: `vol-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          username,
          display_name: displayName,
          password_hash: hashVolunteerPassword(password),
          active: true,
          created_at: new Date().toISOString()
        };

        const { error } = await adminClient.from('expo_volunteers').insert(newVol);
        if (error) {
          return res.status(400).json({
            success: false,
            error: error.message.includes('duplicate') ? `Логин "${username}" уже существует.` : error.message
          });
        }
        return res.status(200).json({
          success: true,
          volunteer: {
            id: newVol.id,
            username: newVol.username,
            displayName: newVol.display_name,
            active: newVol.active,
            createdAt: newVol.created_at
          }
        });
      }

      if (action === 'update_volunteer') {
        const { id, displayName, active, password } = payload || {};
        if (!id) return res.status(400).json({ success: false, error: 'Missing volunteer id' });
        const updates = {};
        if (displayName !== undefined) updates.display_name = String(displayName).trim();
        if (active !== undefined) updates.active = Boolean(active);
        if (password && String(password).length >= 4) {
          updates.password_hash = hashVolunteerPassword(String(password));
        }
        const { error } = await adminClient.from('expo_volunteers').update(updates).eq('id', id);
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'delete_volunteer') {
        const { id } = payload || {};
        const { error } = await adminClient.from('expo_volunteers').delete().eq('id', id);
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'delete_participant') {
        const { id } = payload || {};
        const { error } = await adminClient.from('participants').delete().eq('id', id);
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'cleanup_simulated') {
        const { eventId } = payload || {};
        let query = adminClient.from('participants').delete().eq('emergency_contact', 'LOAD_TEST_SIMULATION');
        if (eventId) {
          query = query.eq('event_id', eventId);
        }
        const { error } = await query;
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'upsert_participant') {
        const { error } = await adminClient.from('participants').upsert(payload);
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'upsert_promocode') {
        const { error } = await adminClient.from('promocodes').upsert(payload);
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'delete_promocode') {
        const { id } = payload || {};
        const { error } = await adminClient.from('promocodes').delete().eq('id', id);
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'upsert_blacklist') {
        const { error } = await adminClient.from('blacklist').upsert(payload);
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'delete_blacklist') {
        const { id } = payload || {};
        const { error } = await adminClient.from('blacklist').delete().eq('id', id);
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'upsert_subscriber') {
        const { error } = await adminClient.from('subscribers').upsert(payload, { onConflict: 'email' });
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      if (action === 'delete_subscriber') {
        const { id } = payload || {};
        const { error } = await adminClient.from('subscribers').delete().eq('id', id);
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true });
      }

      return res.status(400).json({ success: false, error: 'Unknown action' });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ success: false, error: err?.message || 'Server error' });
  }
}
