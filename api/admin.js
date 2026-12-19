import { verifyAdminRequest } from './_supabaseAdmin.js';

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
        const [partsRes, subsRes, blRes, promoRes] = await Promise.all([
          fetchAllRows(adminClient, 'participants', 'registration_date'),
          fetchAllRows(adminClient, 'subscribers', 'subscribed_at'),
          fetchAllRows(adminClient, 'blacklist', 'blocked_at'),
          adminClient.from('promocodes').select('*')
        ]);

        return res.status(200).json({
          success: true,
          participants: partsRes.error ? [] : (partsRes.data || []),
          subscribers: subsRes.error ? [] : (subsRes.data || []),
          blacklist: blRes.error ? [] : (blRes.data || []),
          promocodes: promoRes.error ? [] : (promoRes.data || [])
        });
      }

      return res.status(400).json({ success: false, error: 'Unknown resource' });
    }

    if (req.method === 'POST') {
      const { action, payload } = req.body || {};

      if (action === 'toggle_checkin') {
        const { id, checkedInExpo } = payload || {};
        const { error } = await adminClient
          .from('participants')
          .update({ checked_in_expo: Boolean(checkedInExpo), checked_in_time: checkedInExpo ? new Date().toISOString() : null })
          .eq('id', id);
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
