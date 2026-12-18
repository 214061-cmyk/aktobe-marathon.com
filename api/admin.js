import { verifyAdminRequest } from './_supabaseAdmin.js';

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
          adminClient.from('participants').select('*').order('registration_date', { ascending: false }),
          adminClient.from('subscribers').select('*').order('subscribed_at', { ascending: false }),
          adminClient.from('blacklist').select('*').order('blocked_at', { ascending: false }),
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
