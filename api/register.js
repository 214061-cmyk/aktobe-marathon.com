import { getServerSupabaseClient } from './_supabaseAdmin.js';

function calculateAge(birthDateStr) {
  const dob = new Date(birthDateStr);
  if (Number.isNaN(dob.getTime())) return -1;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) {
    age--;
  }
  return age;
}

function determineAgeCategory(age, gender, ageCategories = []) {
  const genderMatch = (cat) => !cat.gender || cat.gender === 'all' || cat.gender === gender;
  const matched = (ageCategories || []).find(
    (c) => genderMatch(c) && age >= (c.minAge ?? 0) && age <= (c.maxAge ?? 120)
  );
  if (matched) return matched.name;
  return `${gender === 'male' ? 'М' : 'Ж'} ${age}+`;
}

function getNextBibNumber(participants, eventDistances, distanceId) {
  const used = new Set(
    participants
      .filter((p) => p.distance_id === distanceId)
      .map((p) => String(p.bib_number || '').trim())
  );
  const idx = eventDistances.findIndex((d) => d.id === distanceId);
  const baseStart = idx >= 0 ? (idx + 1) * 1000 + 1 : 1001;
  let num = baseStart;
  while (used.has(String(num))) {
    num++;
  }
  return String(num);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};
    const {
      eventId,
      distanceId,
      firstName,
      lastName,
      gender,
      birthDate,
      email,
      phone,
      city,
      club,
      wantsTShirt,
      tShirtSize,
      emergencyContact,
      medalEngraving,
      pastaParty,
      charityContribution,
      paymentMethod,
      promoCode,
      consentAccepted,
      regulationAccepted
    } = body;

    if (!consentAccepted) {
      return res.status(400).json({
        success: false,
        error: 'Необходимо согласие на обработку персональных данных.'
      });
    }

    if (!regulationAccepted) {
      return res.status(400).json({
        success: false,
        error: 'Необходимо подтвердить ознакомление с Положением о соревновании.'
      });
    }

    if (!eventId || !distanceId || !firstName?.trim() || !lastName?.trim() || !birthDate || !email?.trim() || !phone?.trim()) {
      return res.status(400).json({ success: false, error: 'Заполните все обязательные поля.' });
    }

    const supabase = getServerSupabaseClient();

    // 1. Fetch event from DB
    const { data: evRow, error: evErr } = await supabase
      .from('events')
      .select('*')
      .eq('id', eventId)
      .single();

    if (evErr || !evRow) {
      return res.status(404).json({ success: false, error: 'Мероприятие не найдено.' });
    }

    if (evRow.status !== 'registration_open') {
      return res.status(400).json({ success: false, error: 'Регистрация на это мероприятие закрыта.' });
    }

    const distances = Array.isArray(evRow.distances) ? evRow.distances : [];
    const distance = distances.find((d) => d.id === distanceId);
    if (!distance) {
      return res.status(404).json({ success: false, error: 'Выбранная дистанция не найдена.' });
    }

    // 2. Check age limit
    const age = calculateAge(birthDate);
    if (age < (distance.minAge || 0)) {
      return res.status(400).json({
        success: false,
        error: `Минимальный возраст для дистанции ${distance.name} — ${distance.minAge} лет.`
      });
    }

    // 3. Check blacklist on server (from blacklist table if present, or options_config.blacklist)
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhoneDigits = phone.replace(/\D/g, '');
    const cleanFullName = `${firstName.trim()} ${lastName.trim()}`.toLowerCase();

    let blacklistEntries = [];
    const { data: blRows, error: blErr } = await supabase.from('blacklist').select('*');
    if (!blErr && Array.isArray(blRows)) {
      blacklistEntries = blRows;
    } else if (Array.isArray(evRow.options_config?.blacklist)) {
      blacklistEntries = evRow.options_config.blacklist;
    }

    const blockedEntry = blacklistEntries.find((b) => {
      const bEmail = (b.email || '').trim().toLowerCase();
      const bPhone = (b.phone || '').replace(/\D/g, '');
      const bName = (b.full_name || b.fullName || '').trim().toLowerCase();
      if (bEmail && bEmail === cleanEmail) return true;
      if (bPhone && cleanPhoneDigits && bPhone === cleanPhoneDigits) return true;
      if (bName && bName === cleanFullName && (!b.birth_date && !b.birthDate || (b.birth_date || b.birthDate) === birthDate)) return true;
      return false;
    });

    if (blockedEntry) {
      return res.status(403).json({
        success: false,
        error: blockedEntry.public_message || blockedEntry.publicMessage || 'Регистрация ограничена оргкомитетом.'
      });
    }

    // 4. Check live slot limit from participants table
    const { data: eventParticipants, error: partErr } = await supabase
      .from('participants')
      .select('id, distance_id, bib_number')
      .eq('event_id', eventId);

    if (partErr) {
      return res.status(500).json({ success: false, error: 'Не удалось проверить доступные слоты.' });
    }

    const distCount = (eventParticipants || []).filter((p) => p.distance_id === distanceId).length;
    if (distCount >= Number(distance.slots || 0)) {
      return res.status(409).json({
        success: false,
        error: `Слоты на дистанцию ${distance.name} (${distance.slots}) полностью исчерпаны.`
      });
    }

    // 5. Server-side price & promo code calculation
    const optCfg = evRow.options_config || {};
    const basePrice = Number(distance.price || 0);
    const engravingPrice = optCfg.enableMedalEngraving && medalEngraving ? Number(optCfg.medalEngravingPrice || 2000) : 0;
    const pastaPrice = optCfg.enablePastaParty && pastaParty ? Number(optCfg.pastaPartyPrice || 3500) : 0;
    const charityAmount = optCfg.enableCharity ? Math.max(0, Number(charityContribution || 0)) : 0;
    const rawSubtotal = basePrice + engravingPrice + pastaPrice;

    let discountAmount = 0;
    let appliedPromoCode;

    if (promoCode && String(promoCode).trim()) {
      const code = String(promoCode).trim().toUpperCase();
      const { data: promo, error: promoErr } = await supabase
        .from('promocodes')
        .select('*')
        .eq('code', code)
        .eq('active', true)
        .single();

      if (promoErr || !promo) {
        return res.status(400).json({ success: false, error: 'Промокод не найден или неактивен.' });
      }
      if (promo.max_uses != null && promo.used_count >= promo.max_uses) {
        return res.status(400).json({ success: false, error: 'Лимит использований промокода исчерпан.' });
      }
      if (promo.event_id && promo.event_id !== eventId) {
        return res.status(400).json({ success: false, error: 'Промокод не действует для этого забега.' });
      }

      if (promo.discount_type === 'free') {
        discountAmount = rawSubtotal;
      } else if (promo.discount_type === 'percentage') {
        const pct = Math.min(100, Math.max(1, Number(promo.discount_value || 0)));
        discountAmount = Math.round((rawSubtotal * pct) / 100);
      } else if (promo.discount_type === 'fixed') {
        discountAmount = Math.min(rawSubtotal, Number(promo.discount_value || 0));
      }

      appliedPromoCode = code;
      await supabase
        .from('promocodes')
        .update({ used_count: Number(promo.used_count || 0) + 1 })
        .eq('id', promo.id);
    }

    const finalSlotAmount = Math.max(0, rawSubtotal - discountAmount);
    const totalAmount = finalSlotAmount + charityAmount;
    const finalPaymentMethod = totalAmount === 0 ? 'promocode' : (paymentMethod || 'kaspi');

    const bibNumber = getNextBibNumber(eventParticipants || [], distances, distanceId);
    const ageCategory = determineAgeCategory(age, gender, distance.ageCategories);
    const newId = `runner-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const regDate = new Date().toISOString();

    const dbRecord = {
      id: newId,
      event_id: eventId,
      distance_id: distanceId,
      distance_name: distance.name,
      bib_number: bibNumber,
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      gender: gender === 'female' ? 'female' : 'male',
      birth_date: birthDate,
      age,
      age_category: ageCategory,
      email: cleanEmail,
      phone: phone.trim(),
      city: (city || 'Актобе').trim(),
      country: 'Казахстан',
      club: club?.trim() || null,
      wants_tshirt: optCfg.enableTShirt ? Boolean(wantsTShirt) : false,
      tshirt_size: optCfg.enableTShirt && wantsTShirt ? (tShirtSize || 'L') : 'NONE',
      emergency_contact: emergencyContact?.trim() || 'Не указан',
      medal_engraving: Boolean(optCfg.enableMedalEngraving && medalEngraving),
      pasta_party: Boolean(optCfg.enablePastaParty && pastaParty),
      charity_contribution: charityAmount,
      total_amount: totalAmount,
      payment_status: 'paid',
      payment_method: finalPaymentMethod,
      registration_date: regDate,
      checked_in_expo: false
    };

    const { error: insertErr } = await supabase.from('participants').insert(dbRecord);
    if (insertErr) {
      return res.status(500).json({ success: false, error: `Ошибка сохранения регистрации: ${insertErr.message}` });
    }

    // Update distance registeredCount in events table
    const updatedDistances = distances.map((d) =>
      d.id === distanceId ? { ...d, registeredCount: distCount + 1 } : d
    );
    await supabase.from('events').update({ distances: updatedDistances }).eq('id', eventId);

    // Also add to subscribers table if present (best-effort)
    await supabase
      .from('subscribers')
      .upsert(
        {
          id: `sub-${Date.now()}`,
          email: cleanEmail,
          full_name: `${firstName.trim()} ${lastName.trim()}`.trim(),
          first_name: firstName.trim(),
          phone: phone.trim(),
          city: (city || 'Актобе').trim(),
          source: `Регистрация: ${evRow.title}`,
          status: 'active'
        },
        { onConflict: 'email' }
      )
      .then(() => {})
      .catch(() => {});

    return res.status(200).json({
      success: true,
      participant: {
        id: newId,
        eventId,
        distanceId,
        distanceName: distance.name,
        bibNumber,
        firstName: dbRecord.first_name,
        lastName: dbRecord.last_name,
        gender: dbRecord.gender,
        birthDate: dbRecord.birth_date,
        age,
        ageCategory,
        email: dbRecord.email,
        phone: dbRecord.phone,
        city: dbRecord.city,
        country: dbRecord.country,
        club: dbRecord.club || undefined,
        wantsTShirt: dbRecord.wants_tshirt,
        tShirtSize: dbRecord.tshirt_size,
        emergencyContact: dbRecord.emergency_contact,
        medalEngraving: dbRecord.medal_engraving,
        pastaParty: dbRecord.pasta_party,
        charityContribution: dbRecord.charity_contribution,
        totalAmount,
        paymentStatus: 'paid',
        paymentMethod: finalPaymentMethod,
        promocodeUsed: appliedPromoCode,
        discountAmount: discountAmount > 0 ? discountAmount : undefined,
        registrationDate: regDate,
        checkedInExpo: false
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err?.message || 'Server error' });
  }
}
