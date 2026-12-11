import nodemailer from 'nodemailer';

function htmlToPlainText(html) {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*[\/]?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n\s*\n\s*\n/g, '\n\n')
    .trim();
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed, use POST' });
  }

  try {
    const body = req.body || {};
    const action = body.action || 'send'; // 'verify' or 'send'
    const config = body.config || body.serverConfig || {};
    const provider = config?.provider || 'demo';

    // ========================================================
    // ACTION: VERIFY CONNECTION ONLY (TEST SETTINGS BUTTON)
    // ========================================================
    if (action === 'verify' || action === 'test_connection') {
      if (provider === 'demo') {
        return res.status(200).json({
          success: true,
          provider: 'demo',
          message: 'Демо-режим активен (симуляция без реальной отправки писем).'
        });
      }

      if (provider === 'resend') {
        const apiKey = config?.resendApiKey || process.env.RESEND_API_KEY;
        if (!apiKey) {
          return res.status(200).json({
            success: false,
            error: 'Не указан Resend API Key. Введите ключ формата re_...'
          });
        }

        try {
          const checkResp = await fetch('https://api.resend.com/api-keys', {
            method: 'GET',
            headers: { Authorization: `Bearer ${apiKey}` }
          });
          const resJson = await checkResp.json().catch(() => ({}));

          // If ok or if key has 'Sending access' permission (restricted to only send emails), it's 100% valid!
          const isSendingKey = resJson?.message && resJson.message.toLowerCase().includes('restricted to only send emails');

          if (checkResp.ok || isSendingKey) {
            return res.status(200).json({
              success: true,
              provider: 'resend',
              message: '✅ Соединение с Resend API успешно установлено! Ключ валиден и готов к отправке писем.'
            });
          } else {
            return res.status(200).json({
              success: false,
              error: `Ошибка проверки Resend API: ${resJson.message || checkResp.statusText}`
            });
          }
        } catch (e) {
          return res.status(200).json({
            success: false,
            error: `Не удалось связаться с сервером Resend: ${e.message}`
          });
        }
      }

      if (provider === 'smtp') {
        const host = (config?.smtpHost || process.env.SMTP_HOST || '').trim();
        const port = Number(config?.smtpPort || process.env.SMTP_PORT || 465);
        const user = (config?.smtpUser || process.env.SMTP_USER || '').trim();
        const pass = (config?.smtpPass || config?.smtpPassword || process.env.SMTP_PASS || '').trim();
        const secure = config?.smtpSecure ?? (port === 465);

        if (!host) {
          return res.status(200).json({ success: false, error: 'Укажите адрес SMTP Host (например, 212.154.181.99 или smtp.yandex.ru)' });
        }
        if (!user) {
          return res.status(200).json({ success: false, error: 'Укажите логин / email для авторизации на SMTP сервере' });
        }
        if (!pass) {
          return res.status(200).json({ success: false, error: 'Укажите пароль учетной записи SMTP' });
        }

        try {
          const transporter = nodemailer.createTransport({
            host,
            port,
            secure,
            auth: { user, pass },
            tls: { 
              rejectUnauthorized: false 
            },
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000
          });

          await transporter.verify();

          return res.status(200).json({
            success: true,
            provider: 'smtp',
            message: `✅ Успешное подключение! SMTP-сервер ${host}:${port} ответил, авторизация пользователя "${user}" подтверждена.`
          });
        } catch (verifyErr) {
          return res.status(200).json({
            success: false,
            provider: 'smtp',
            error: `Ошибка подключения к SMTP (${host}:${port}): ${verifyErr.message || verifyErr}`
          });
        }
      }

      return res.status(200).json({ success: true, message: 'Проверка завершена.' });
    }

    // ========================================================
    // ACTION: ADMIN PASSWORD RECOVERY (STRICT SINGLE EMAIL ONLY)
    // ========================================================
    if (action === 'admin_recovery') {
      const ADMIN_RECOVERY_EMAIL = '214061@gmail.com';
      const requestedEmail = String(body.requestedEmail || '').trim().toLowerCase();
      if (requestedEmail !== ADMIN_RECOVERY_EMAIL) {
        return res.status(200).json({
          success: false,
          error: 'Доступ запрещён: восстановление возможно только для единственной доверенной почты администратора.'
        });
      }

      const resetUrl = String(body.resetUrl || '').trim();
      if (!resetUrl) {
        return res.status(200).json({ success: false, error: 'Не сформирована ссылка сброса пароля.' });
      }

      const adminLogin = String(body.username || 'admin').trim();
      const fromName = config?.fromName || 'Aqtobe International Marathon';
      const fromEmail = config?.fromEmail || config?.smtpUser || 'info@aktobe-marathon.kz';
      const subject = 'Восстановление пароля администратора • Aqtobe International Marathon';
      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
          <div style="background: linear-gradient(90deg, #dc2626, #e11d48); padding: 20px 24px; color: #ffffff;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; opacity: 0.9;">Служебный доступ оргкомитета</div>
            <h2 style="margin: 6px 0 0; font-size: 20px; font-weight: 800;">Восстановление пароля</h2>
          </div>
          <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.6;">
            <p style="margin-top: 0;">Был запрошен сброс пароля для панели управления <strong>Aqtobe International Marathon</strong>.</p>
            <p style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; font-size: 13px;">
              <strong>Ваш логин администратора:</strong> <code style="color: #dc2626; font-weight: 700;">${adminLogin}</code>
            </p>
            <p>Нажмите кнопку ниже, чтобы задать новый пароль (ссылка действует <strong>30 минут</strong>):</p>
            <div style="text-align: center; margin: 24px 0;">
              <a href="${resetUrl}" style="display: inline-block; background: #dc2626; color: #ffffff; text-decoration: none; font-weight: 800; font-size: 14px; padding: 13px 26px; border-radius: 12px;">
                Сбросить пароль администратора
              </a>
            </div>
            <p style="font-size: 12px; color: #64748b; word-break: break-all;">
              Если кнопка не открывается, скопируйте ссылку в браузер:<br/>
              <a href="${resetUrl}" style="color: #dc2626;">${resetUrl}</a>
            </p>
            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
            <p style="font-size: 11px; color: #94a3b8; margin-bottom: 0;">
              Если вы не запрашивали восстановление, просто проигнорируйте это письмо.
            </p>
          </div>
        </div>
      `;
      const text = `Восстановление пароля администратора Aqtobe International Marathon.\nЛогин: ${adminLogin}\nСсылка для сброса (действует 30 мин): ${resetUrl}`;

      const rawClientKey = typeof config?.resendApiKey === 'string' ? config.resendApiKey.trim() : '';
      const clientResendKey = rawClientKey && !rawClientKey.includes('•') ? rawClientKey : '';
      const envResendKey = typeof process.env.RESEND_API_KEY === 'string' ? process.env.RESEND_API_KEY.trim() : '';
      const resendCandidates = Array.from(new Set([clientResendKey, envResendKey].filter(Boolean)));

      const smtpHost = (config?.smtpHost || process.env.SMTP_HOST || '').trim();
      const smtpUser = (config?.smtpUser || process.env.SMTP_USER || '').trim();
      const smtpPass = (config?.smtpPass || config?.smtpPassword || process.env.SMTP_PASS || '').trim();

      const hasSmtp = Boolean(smtpHost && smtpUser && smtpPass);
      const preferResend = (provider === 'resend' || provider === 'demo' || !hasSmtp) && resendCandidates.length > 0;

      let lastResendError = '';
      if (preferResend || resendCandidates.length > 0) {
        for (const key of resendCandidates) {
          try {
            const resp = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${key}`
              },
              body: JSON.stringify({
                from: `"${fromName}" <${fromEmail}>`,
                to: [ADMIN_RECOVERY_EMAIL],
                subject,
                html,
                text
              })
            });
            if (resp.ok) {
              return res.status(200).json({ success: true, provider: 'resend' });
            }
            const errData = await resp.json().catch(() => ({}));
            lastResendError = `Ошибка отправки Resend: ${errData.message || resp.statusText}`;
          } catch (err) {
            lastResendError = `Ошибка сети Resend: ${err.message}`;
          }
        }
        if (!hasSmtp && lastResendError) {
          return res.status(200).json({ success: false, error: lastResendError });
        }
      }

      if (hasSmtp) {
        const port = Number(config?.smtpPort || process.env.SMTP_PORT || 465);
        const secure = config?.smtpSecure ?? (port === 465);
        const userDomain = smtpUser.includes('@') ? smtpUser.split('@')[1].trim().toLowerCase() : '';
        const fromDomain = fromEmail.includes('@') ? fromEmail.split('@')[1].trim().toLowerCase() : '';
        const effectiveFrom = (smtpUser.includes('@') && userDomain && fromDomain !== userDomain) ? smtpUser : fromEmail;
        try {
          const transporter = nodemailer.createTransport({
            host: smtpHost,
            port,
            secure,
            auth: { user: smtpUser, pass: smtpPass },
            tls: { rejectUnauthorized: false },
            connectionTimeout: 12000,
            greetingTimeout: 12000,
            socketTimeout: 18000
          });
          await transporter.sendMail({
            from: `"${fromName}" <${effectiveFrom}>`,
            to: ADMIN_RECOVERY_EMAIL,
            replyTo: `"${fromName}" <${fromEmail}>`,
            envelope: { from: effectiveFrom, to: ADMIN_RECOVERY_EMAIL },
            subject,
            html,
            text
          });
          return res.status(200).json({ success: true, provider: 'smtp' });
        } catch (err) {
          return res.status(200).json({ success: false, error: `Ошибка отправки SMTP: ${err.message}` });
        }
      }

      return res.status(200).json({
        success: false,
        error: 'Почтовый сервер для отправки ссылки не настроен (укажите Resend API Key или SMTP в настройках рассылки или переменных окружения).'
      });
    }

    // ========================================================
    // ACTION: SEND EMAIL(S)
    // ========================================================
    let recipients = body.recipients;
    if (!recipients && body.to) {
      recipients = [{ email: body.to, name: body.recipientName || 'Участник' }];
    }
    let subject = (body.subject || '')
      .replace(/^\[ТЕСТ\]\s*/i, '')
      .replace(/^\[TEST\]\s*/i, '')
      .replace(/^ТЕСТ:\s*/i, '')
      .replace(/^TEST:\s*/i, '')
      .trim();
    const html = body.html;

    if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
      return res.status(200).json({ success: false, error: 'Не указаны получатели письма' });
    }

    if (!subject || !html) {
      return res.status(200).json({ success: false, error: 'Тема письма и HTML-содержимое обязательны для заполнения' });
    }

    const fromName = config?.fromName || 'Aqtobe International Marathon';
    const fromEmail = config?.fromEmail || config?.smtpUser || 'info@aktobe-marathon.kz';
    const fromEmailDomain = fromEmail.includes('@') ? fromEmail.split('@')[1].trim() : 'aktobe-marathon.kz';
    const fromHeader = `"${fromName}" <${fromEmail}>`;

    // 1. RESEND API PROVIDER
    if (provider === 'resend') {
      const apiKey = config?.resendApiKey || process.env.RESEND_API_KEY;
      if (!apiKey) {
        return res.status(200).json({ success: false, error: 'Resend API key не настроен' });
      }

      let sentCount = 0;
      const errors = [];

      for (const rec of recipients) {
        const personalizedHtml = html.replace(/\{NAME\}/g, rec.name || 'Атлет');
        const personalizedSubject = subject.replace(/\{NAME\}/g, rec.name || 'Атлет');
        const plainText = htmlToPlainText(personalizedHtml);

        try {
          const resp = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify({
              from: fromHeader,
              to: [rec.email],
              subject: personalizedSubject,
              html: personalizedHtml,
              text: plainText,
              headers: {
                'List-Unsubscribe': `<mailto:${fromEmail}?subject=unsubscribe>`,
                'Precedence': 'bulk'
              }
            })
          });

          if (!resp.ok) {
            const errData = await resp.json().catch(() => ({}));
            errors.push({ email: rec.email, error: errData.message || resp.statusText });
          } else {
            sentCount++;
          }
        } catch (e) {
          errors.push({ email: rec.email, error: e.message });
        }
      }

      if (sentCount === 0 && errors.length > 0) {
        return res.status(200).json({
          success: false,
          sentCount: 0,
          error: `Ошибка доставки Resend: ${errors[0]?.error || 'Не удалось отправить'}`,
          errors
        });
      }

      return res.status(200).json({
        success: errors.length === 0,
        provider: 'resend',
        sentCount,
        totalCount: recipients.length,
        errors: errors.slice(0, 5)
      });
    }

    // 2. SMTP PROVIDER
    if (provider === 'smtp') {
      const host = (config?.smtpHost || process.env.SMTP_HOST || '').trim();
      const port = Number(config?.smtpPort || process.env.SMTP_PORT || 465);
      const user = (config?.smtpUser || process.env.SMTP_USER || '').trim();
      const pass = (config?.smtpPass || config?.smtpPassword || process.env.SMTP_PASS || '').trim();
      const secure = config?.smtpSecure ?? (port === 465);

      if (!host || !user || !pass) {
        return res.status(200).json({ success: false, error: 'Не заполнены параметры SMTP (Хост, Логин или Пароль)' });
      }

      let transporter;
      try {
        transporter = nodemailer.createTransport({
          host,
          port,
          secure,
          auth: { user, pass },
          tls: { rejectUnauthorized: false },
          connectionTimeout: 12000,
          greetingTimeout: 12000,
          socketTimeout: 18000
        });

        // Verify connection before sending
        await transporter.verify();
      } catch (connErr) {
        return res.status(200).json({
          success: false,
          sentCount: 0,
          error: `Ошибка соединения с SMTP (${host}:${port}): ${connErr.message || connErr}`
        });
      }

      // Enforce strict SPF/DKIM/DMARC alignment: if smtpUser is a full email on another domain
      // (e.g. scan@alex-asu.kz while fromEmail is info@aktobe-marathon.kz), send From/Envelope as smtpUser
      // and keep configured fromEmail as Reply-To so Gmail DMARC strict alignment passes.
      const userDomain = user.includes('@') ? user.split('@')[1].trim().toLowerCase() : '';
      const configuredFromDomain = fromEmail.includes('@') ? fromEmail.split('@')[1].trim().toLowerCase() : '';
      const isCrossDomainMismatch = Boolean(user.includes('@') && userDomain && configuredFromDomain !== userDomain);

      const effectiveFromEmail = isCrossDomainMismatch ? user : fromEmail;
      const effectiveFromDomain = (isCrossDomainMismatch ? userDomain : configuredFromDomain) || fromEmailDomain;
      const effectiveFromHeader = `"${fromName}" <${effectiveFromEmail}>`;
      const effectiveReplyTo = isCrossDomainMismatch ? `"${fromName}" <${fromEmail}>` : effectiveFromHeader;

      let sentCount = 0;
      const errors = [];

      for (const rec of recipients) {
        const personalizedHtml = html.replace(/\{NAME\}/g, rec.name || 'Атлет');
        const personalizedSubject = subject.replace(/\{NAME\}/g, rec.name || 'Атлет');
        const plainText = htmlToPlainText(personalizedHtml);
        const isBulk = recipients.length > 1;
        const msgUnique = `${Date.now()}.${Math.random().toString(36).substring(2, 9)}`;
        const messageId = `<${msgUnique}@${effectiveFromDomain}>`;

        const headers = {
          'MIME-Version': '1.0',
          'X-Mailer': 'AktobeMarathon Mail Service',
          'Message-ID': messageId,
          'List-Unsubscribe': `<mailto:${effectiveFromEmail}?subject=unsubscribe>, <https://aktobe-marathoncom.vercel.app/>`
        };
        if (isBulk) {
          headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
        }

        try {
          await transporter.sendMail({
            from: effectiveFromHeader,
            to: rec.email,
            replyTo: effectiveReplyTo,
            envelope: {
              from: effectiveFromEmail,
              to: rec.email
            },
            messageId,
            date: new Date(),
            subject: personalizedSubject,
            html: personalizedHtml,
            text: plainText,
            headers
          });
          sentCount++;
        } catch (err) {
          errors.push({ email: rec.email, error: err.message });
        }
      }

      if (sentCount === 0 && errors.length > 0) {
        return res.status(200).json({
          success: false,
          sentCount: 0,
          totalCount: recipients.length,
          error: `Ошибка отправки письма: ${errors[0]?.error || 'Сервер отклонил отправку'}`,
          errors
        });
      }

      return res.status(200).json({
        success: errors.length === 0,
        provider: 'smtp',
        sentCount,
        totalCount: recipients.length,
        errors: errors.slice(0, 5)
      });
    }

    // 3. DEMO / SIMULATION MODE
    return res.status(200).json({
      success: true,
      provider: 'demo',
      mode: 'simulation',
      sentCount: recipients.length,
      totalCount: recipients.length,
      message: `Демо-режим: Успешно сформированы письма для ${recipients.length} участников (симуляция).`
    });

  } catch (error) {
    console.error('Email sending handler error:', error);
    return res.status(200).json({ success: false, error: error.message || 'Внутренняя ошибка сервера отправки' });
  }
}
