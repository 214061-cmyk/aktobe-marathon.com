import { getServerSupabaseClient } from './_supabaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ valid: false, message: 'Method not allowed' });
  }

  try {
    const body = req.body || {};
    const code = String(body.code || '').trim().toUpperCase();
    const { eventId, distanceId, wantsEngraving, wantsPasta } = body;

    if (!code) {
      return res.status(400).json({ valid: false, message: 'Введите промокод.' });
    }
    if (!eventId || !distanceId) {
      return res.status(400).json({ valid: false, message: 'Не выбрано событие или дистанция.' });
    }

    const supabase = getServerSupabaseClient();

    const { data: evRow, error: evErr } = await supabase
      .from('events')
      .select('distances, options_config')
      .eq('id', eventId)
      .single();

    if (evErr || !evRow) {
      return res.status(404).json({ valid: false, message: 'Мероприятие не найдено.' });
    }

    const distances = Array.isArray(evRow.distances) ? evRow.distances : [];
    const distance = distances.find((d) => d.id === distanceId);
    if (!distance) {
      return res.status(404).json({ valid: false, message: 'Дистанция не найдена.' });
    }

    const optCfg = evRow.options_config || {};
    const basePrice = Number(distance.price || 0);
    const engravingPrice = optCfg.enableMedalEngraving && wantsEngraving ? Number(optCfg.medalEngravingPrice || 2000) : 0;
    const pastaPrice = optCfg.enablePastaParty && wantsPasta ? Number(optCfg.pastaPartyPrice || 3500) : 0;
    const rawSubtotal = basePrice + engravingPrice + pastaPrice;

    const { data: promo, error: promoErr } = await supabase
      .from('promocodes')
      .select('*')
      .eq('code', code)
      .eq('active', true)
      .single();

    if (promoErr || !promo) {
      return res.status(200).json({ valid: false, message: 'Промокод не найден или неактивен.' });
    }

    if (promo.max_uses != null && Number(promo.used_count || 0) >= Number(promo.max_uses)) {
      return res.status(200).json({ valid: false, message: 'Лимит использований промокода исчерпан.' });
    }

    if (promo.event_id && promo.event_id !== eventId) {
      return res.status(200).json({ valid: false, message: 'Промокод не действует для этого мероприятия.' });
    }

    let discountAmount = 0;
    let label = '';
    if (promo.discount_type === 'free') {
      discountAmount = rawSubtotal;
      label = '100% скидка (бесплатный слот)';
    } else if (promo.discount_type === 'percentage') {
      const pct = Math.min(100, Math.max(1, Number(promo.discount_value || 0)));
      discountAmount = Math.round((rawSubtotal * pct) / 100);
      label = `Скидка ${pct}% (-${discountAmount.toLocaleString('ru-RU')} ₸)`;
    } else if (promo.discount_type === 'fixed') {
      discountAmount = Math.min(rawSubtotal, Number(promo.discount_value || 0));
      label = `Скидка -${discountAmount.toLocaleString('ru-RU')} ₸`;
    }

    const finalSlotAmount = Math.max(0, rawSubtotal - discountAmount);

    return res.status(200).json({
      valid: true,
      message: `Промокод ${promo.code} применен! ${label}`,
      discountAmount,
      finalSlotAmount,
      promoCode: {
        id: promo.id,
        code: promo.code,
        discountType: promo.discount_type,
        discountValue: Number(promo.discount_value || 0),
        active: true,
        usedCount: Number(promo.used_count || 0)
      }
    });
  } catch (err) {
    return res.status(500).json({ valid: false, message: err?.message || 'Ошибка проверки промокода' });
  }
}
