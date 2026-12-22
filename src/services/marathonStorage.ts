import type { MarathonEvent, Participant, PublicParticipant, RaceResult, Distance, DocumentKey, LegalDocument, NewsletterContact, EmailTemplate, EmailServerConfig, PromoCode, BlacklistEntry, ExpoVolunteer, ExpoCheckinLog } from '../types/marathon';
import { INITIAL_EVENTS, INITIAL_RESULTS, INITIAL_LEGAL_DOCUMENTS, DEFAULT_EMAIL_TEMPLATES, DEFAULT_EMAIL_SERVER_CONFIG } from '../data/initialData';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import * as XLSX from 'xlsx';

const STORAGE_KEY_EVENTS = 'qazaq_run_events_v2';
const STORAGE_KEY_RESULTS = 'qazaq_run_results_v2';
const STORAGE_KEY_DOCUMENTS = 'qazaq_run_documents_v2';
const STORAGE_KEY_EMAIL_TEMPLATES = 'qazaq_run_email_templates_v2';
const STORAGE_KEY_EMAIL_SERVER = 'qazaq_run_email_server_v2';

// Legacy PII / secret keys that must never persist in client localStorage
const LEGACY_SENSITIVE_STORAGE_KEYS = [
  'qazaq_run_participants_v2',
  'qazaq_run_subscribers_v2',
  'qazaq_run_blacklist_v1',
  'qazaq_run_admin_auth_v1',
  'qazaq_run_promocodes_v2'
];

export const ADMIN_RECOVERY_EMAIL = '214061@gmail.com';

function eventToDb(e: MarathonEvent) {
  const { blacklist: _bl, adminAuth: _aa, ...safeOptionsConfig } = (e.optionsConfig || {}) as any;
  return {
    id: e.id,
    title: e.title,
    slug: e.slug || e.id,
    subtitle: e.subtitle || '',
    date: e.date,
    display_date: e.displayDate,
    city: e.city,
    location: e.location,
    status: e.status,
    description: e.description || '',
    banner_image: e.bannerImage || '',
    prize_pool: e.prizePool || '',
    total_slots: e.totalSlots || 4500,
    center_coords: e.centerCoords,
    distances: e.distances,
    schedule: e.schedule || [],
    sponsors: e.sponsors || [],
    options_config: {
      ...safeOptionsConfig,
      resultsUrl: e.resultsUrl || ''
    }
  };
}

function dbToEvent(row: any): MarathonEvent {
  const optConfig = row.options_config || row.optionsConfig || {};
  const resUrl = optConfig.resultsUrl || row.results_url || row.resultsUrl || undefined;
  return {
    id: row.id,
    title: row.title,
    slug: row.slug || row.id,
    subtitle: row.subtitle,
    date: row.date,
    displayDate: row.display_date || row.displayDate,
    city: row.city,
    location: row.location,
    status: row.status,
    description: row.description,
    bannerImage: row.banner_image || row.bannerImage,
    prizePool: row.prize_pool || row.prizePool,
    totalSlots: row.total_slots || row.totalSlots,
    centerCoords: row.center_coords || row.centerCoords || [50.2877, 57.1856],
    distances: row.distances || [],
    schedule: row.schedule || [],
    sponsors: row.sponsors || [],
    optionsConfig: optConfig,
    resultsUrl: resUrl
  };
}

function participantToDb(p: Participant) {
  return {
    id: p.id,
    event_id: p.eventId,
    distance_id: p.distanceId,
    distance_name: p.distanceName,
    bib_number: p.bibNumber,
    first_name: p.firstName,
    last_name: p.lastName,
    gender: p.gender,
    birth_date: p.birthDate,
    age: p.age,
    age_category: p.ageCategory,
    email: p.email,
    phone: p.phone,
    city: p.city,
    country: p.country || 'Казахстан',
    club: p.club || '',
    wants_tshirt: Boolean(p.wantsTShirt),
    tshirt_size: p.tShirtSize || null,
    emergency_contact: p.emergencyContact || '',
    medal_engraving: Boolean(p.medalEngraving),
    pasta_party: Boolean(p.pastaParty),
    charity_contribution: p.charityContribution || 0,
    total_amount: p.totalAmount,
    payment_status: p.paymentStatus || 'paid',
    payment_method: p.paymentMethod || 'kaspi',
    registration_date: p.registrationDate,
    checked_in_expo: Boolean(p.checkedInExpo)
  };
}

function dbToParticipant(row: any): Participant {
  return {
    id: row.id,
    eventId: row.event_id || row.eventId,
    distanceId: row.distance_id || row.distanceId,
    distanceName: row.distance_name || row.distanceName,
    bibNumber: row.bib_number || row.bibNumber,
    firstName: row.first_name || row.firstName,
    lastName: row.last_name || row.lastName,
    gender: row.gender,
    birthDate: row.birth_date || row.birthDate,
    age: row.age,
    ageCategory: row.age_category || row.ageCategory,
    email: row.email,
    phone: row.phone,
    city: row.city,
    country: row.country,
    club: row.club,
    wantsTShirt: row.wants_tshirt ?? row.wantsTShirt,
    tShirtSize: row.tshirt_size || row.tShirtSize,
    emergencyContact: row.emergency_contact || row.emergencyContact,
    medalEngraving: row.medal_engraving ?? row.medalEngraving,
    pastaParty: row.pasta_party ?? row.pastaParty,
    charityContribution: row.charity_contribution ?? row.charityContribution,
    totalAmount: row.total_amount ?? row.totalAmount,
    paymentStatus: row.payment_status || row.paymentStatus || 'paid',
    paymentMethod: row.payment_method || row.paymentMethod || 'kaspi',
    promocodeUsed: row.promocode_used || row.promocodeUsed,
    discountAmount: row.discount_amount || row.discountAmount || 0,
    registrationDate: row.registration_date || row.registrationDate,
    checkedInExpo: row.checked_in_expo ?? row.checkedInExpo,
    checkedInTime: row.checked_in_time || row.checkedInTime,
    checkedInBy: row.checked_in_by || row.checkedInBy
  };
}

class MarathonStorage {
  private events: MarathonEvent[] = [];
  private publicParticipants: PublicParticipant[] = [];
  private participants: Participant[] = [];
  private results: RaceResult[] = [];
  private documents: LegalDocument[] = INITIAL_LEGAL_DOCUMENTS;
  private subscribers: NewsletterContact[] = [];
  private emailTemplates: EmailTemplate[] = [];
  private emailServerConfig: EmailServerConfig = DEFAULT_EMAIL_SERVER_CONFIG;
  private promoCodes: PromoCode[] = [];
  private blacklist: BlacklistEntry[] = [];
  private volunteers: ExpoVolunteer[] = [];
  private expoLogs: ExpoCheckinLog[] = [];
  private isSyncing = false;
  private realtimeSyncTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.init();
  }

  private init() {
    try {
      // Immediately wipe legacy PII / secret keys from browser localStorage
      if (typeof localStorage !== 'undefined') {
        for (const legacyKey of LEGACY_SENSITIVE_STORAGE_KEYS) {
          localStorage.removeItem(legacyKey);
        }
      }

      const storedEvents = localStorage.getItem(STORAGE_KEY_EVENTS);
      this.events = storedEvents ? JSON.parse(storedEvents) : INITIAL_EVENTS;

      const storedRes = localStorage.getItem(STORAGE_KEY_RESULTS);
      this.results = storedRes ? JSON.parse(storedRes) : INITIAL_RESULTS;

      const storedDocs = localStorage.getItem(STORAGE_KEY_DOCUMENTS);
      if (storedDocs) {
        try {
          const parsed = JSON.parse(storedDocs);
          const rawDocs = Array.isArray(parsed) 
            ? parsed 
            : (typeof parsed === 'object' && parsed !== null ? Object.values(parsed) : INITIAL_LEGAL_DOCUMENTS);
          this.documents = this.sanitizeDocuments(rawDocs);
        } catch {
          this.documents = this.sanitizeDocuments(INITIAL_LEGAL_DOCUMENTS);
        }
      } else {
        this.documents = this.sanitizeDocuments(INITIAL_LEGAL_DOCUMENTS);
      }

      const storedTpls = localStorage.getItem(STORAGE_KEY_EMAIL_TEMPLATES);
      this.emailTemplates = storedTpls ? JSON.parse(storedTpls) : DEFAULT_EMAIL_TEMPLATES;

      const storedServer = localStorage.getItem(STORAGE_KEY_EMAIL_SERVER);
      this.emailServerConfig = storedServer ? JSON.parse(storedServer) : DEFAULT_EMAIL_SERVER_CONFIG;
    } catch {
      this.events = INITIAL_EVENTS;
      this.results = INITIAL_RESULTS;
      this.documents = [...INITIAL_LEGAL_DOCUMENTS];
      this.emailTemplates = DEFAULT_EMAIL_TEMPLATES;
      this.emailServerConfig = DEFAULT_EMAIL_SERVER_CONFIG;
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        try {
          if (e.key === STORAGE_KEY_EVENTS && e.newValue) {
            this.events = JSON.parse(e.newValue);
            window.dispatchEvent(new Event('marathon-storage-update'));
          }
        } catch {
          // Ignore malformed storage event payloads
        }
      });

      // Load safe public participant list (non-PII) from server endpoint
      this.loadPublicParticipants();
    }

    // If Supabase SQL is configured, sync public events in background
    if (isSupabaseConfigured && supabase) {
      this.syncFromSupabase();
      this.setupRealtimeSubscription();
    }
  }

  public async loadPublicParticipants() {
    try {
      const resp = await fetch('/api/public-participants');
      if (!resp.ok) return;
      const data = await resp.json();
      if (data?.success && Array.isArray(data.participants)) {
        this.publicParticipants = data.participants;
        if (this.events.length > 0) {
          this.events = this.events.map(ev => ({
            ...ev,
            distances: ev.distances.map(d => ({
              ...d,
              registeredCount: this.publicParticipants.filter(
                p => p.eventId === ev.id && p.distanceId === d.id
              ).length
            }))
          }));
          this.persistLocalOnly();
        }
        window.dispatchEvent(new Event('marathon-storage-update'));
      }
    } catch {
      // Ignore network errors during initial load
    }
  }

  public async syncFromSupabase() {
    if (!supabase || this.isSyncing) return;
    this.isSyncing = true;

    try {
      // Fetch ONLY public events (never read PII tables directly on client)
      const { data: dbEvents, error: eventsErr } = await supabase
        .from('events')
        .select('*')
        .order('date', { ascending: true });

      if (!eventsErr && dbEvents && dbEvents.length > 0) {
        this.events = dbEvents.map(dbToEvent);
      }

      await this.loadPublicParticipants();

      // Persist non-PII local cache & notify UI
      this.persistLocalOnly();
      window.dispatchEvent(new Event('marathon-storage-update'));
    } catch (e) {
      console.warn('Supabase sync skipped, working in local mode', e);
    } finally {
      this.isSyncing = false;
    }
  }

  private setupRealtimeSubscription() {
    if (!supabase) return;
    const scheduleSync = () => {
      if (this.realtimeSyncTimer) {
        clearTimeout(this.realtimeSyncTimer);
      }
      this.realtimeSyncTimer = setTimeout(() => {
        this.syncFromSupabase();
      }, 400);
    };
    try {
      supabase
        .channel('marathon_cloud_sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, scheduleSync)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'participants' }, scheduleSync)
        .subscribe();
    } catch (e) {
      console.warn('Realtime subscription error', e);
    }
  }

  private persistLocalOnly() {
    try {
      // Only non-PII public/UI state is cached in localStorage
      localStorage.setItem(STORAGE_KEY_EVENTS, JSON.stringify(this.events));
      localStorage.setItem(STORAGE_KEY_RESULTS, JSON.stringify(this.results));
      localStorage.setItem(STORAGE_KEY_DOCUMENTS, JSON.stringify(this.documents));
      localStorage.setItem(STORAGE_KEY_EMAIL_TEMPLATES, JSON.stringify(this.emailTemplates));
      localStorage.setItem(STORAGE_KEY_EMAIL_SERVER, JSON.stringify(this.emailServerConfig));
    } catch (e) {
      console.error('Storage cache error', e);
    }
  }

  private persist() {
    this.persistLocalOnly();
    window.dispatchEvent(new Event('marathon-storage-update'));
  }

  // Sanitizes and ensures unique IDs and heals corrupted storage
  private sanitizeDocuments(docs: any[]): LegalDocument[] {
    if (!Array.isArray(docs) || docs.length === 0) {
      return INITIAL_LEGAL_DOCUMENTS.map(d => ({ ...d }));
    }

    const seenIds = new Set<string>();
    const sanitized: LegalDocument[] = [];

    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      if (!d || typeof d !== 'object') continue;

      let id = String(d.id || d.key || '').trim();
      if (!id || seenIds.has(id)) {
        id = `${d.key || 'doc'}_${i + 1}_${Math.random().toString(36).substring(2, 7)}`;
      }
      seenIds.add(id);

      sanitized.push({
        id,
        key: d.key || id,
        title: d.title || `Документ ${i + 1}`,
        subtitle: d.subtitle,
        date: d.date,
        fileUrl: d.fileUrl,
        fileName: d.fileName,
        fileSize: d.fileSize,
        updatedAt: d.updatedAt || new Date().toISOString().split('T')[0]
      });
    }

    // Safety: If all documents now have identical titles (corrupted storage from previous bug), restore initial docs!
    const titles = sanitized.map(d => (d.title || '').trim().toLowerCase()).filter(Boolean);
    const allSameTitle = titles.length > 1 && titles.every(t => t === titles[0]);
    if (allSameTitle) {
      return INITIAL_LEGAL_DOCUMENTS.map(d => ({ ...d }));
    }

    return sanitized;
  }

  // --- LEGAL DOCUMENTS ---
  public getDocuments(): LegalDocument[] {
    return [...this.documents];
  }

  public getDocument(idOrKey: string): LegalDocument | undefined {
    return this.documents.find(d => d.id === idOrKey || d.key === idOrKey);
  }

  public saveDocument(doc: LegalDocument): LegalDocument {
    if (!doc.id) {
      doc.id = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    }
    const idx = this.documents.findIndex(d => d.id === doc.id);
    if (idx >= 0) {
      this.documents[idx] = { ...this.documents[idx], ...doc };
    } else {
      this.documents.push(doc);
    }
    this.persist();
    return doc;
  }

  public resetDocumentsToDefaults(): LegalDocument[] {
    this.documents = INITIAL_LEGAL_DOCUMENTS.map(d => ({ ...d }));
    this.persist();
    return [...this.documents];
  }

  public deleteDocument(idOrKey: string): void {
    this.documents = this.documents.filter(d => d.id !== idOrKey && d.key !== idOrKey);
    this.persist();
  }

  public reorderDocuments(docs: LegalDocument[]): void {
    this.documents = [...docs];
    this.persist();
  }

  // --- EVENTS ---
  public getEvents(): MarathonEvent[] {
    return [...this.events];
  }

  public getEventById(id: string): MarathonEvent | undefined {
    return this.events.find(e => e.id === id);
  }

  public saveEvent(event: MarathonEvent): MarathonEvent {
    const idx = this.events.findIndex(e => e.id === event.id);
    if (idx >= 0) {
      this.events[idx] = event;
    } else {
      this.events.unshift(event);
    }
    this.persist();

    // Async sync to SQL Database
    if (supabase) {
      supabase.from('events').upsert(eventToDb(event)).then(({ error }) => {
        if (error) console.error('Supabase saveEvent error:', error);
      });
    }

    return event;
  }

  public deleteEvent(id: string): void {
    this.events = this.events.filter(e => e.id !== id);
    this.persist();

    // Async sync to SQL Database
    if (supabase) {
      supabase.from('events').delete().eq('id', id).then(({ error }) => {
        if (error) console.error('Supabase deleteEvent error:', error);
      });
    }
  }

  // --- PARTICIPANTS ---
  public getParticipants(eventId?: string): Participant[] {
    if (eventId) {
      return this.participants.filter(p => p.eventId === eventId);
    }
    return [...this.participants];
  }

  public getNextBibNumber(eventId: string, distanceId: string): string {
    const event = this.getEventById(eventId);
    const distance = event?.distances.find(d => d.id === distanceId);
    
    // Custom prefix or formatted kilometers (e.g. 27, 42)
    const prefix = distance?.bibPrefix?.trim() || 
      (distance ? Math.round(distance.distanceKm).toString().padStart(2, '0') : '99');

    // Starting number configured by admin (default 1)
    const startNum = (distance?.bibStartNumber !== undefined && distance.bibStartNumber > 0)
      ? distance.bibStartNumber
      : 1;

    // Collision-free allocation using a Set of taken bibs for (eventId, distanceId)
    const padLength = distance?.bibDigitsPadding || 3;
    const takenBibs = new Set(
      this.participants
        .filter(p => p.eventId === eventId && p.distanceId === distanceId)
        .map(p => p.bibNumber)
    );

    let currentNum = startNum;
    let candidate = `${prefix}-${currentNum.toString().padStart(padLength, '0')}`;
    while (takenBibs.has(candidate)) {
      currentNum++;
      candidate = `${prefix}-${currentNum.toString().padStart(padLength, '0')}`;
    }

    return candidate;
  }

  public registerParticipant(data: Omit<Participant, 'id' | 'bibNumber' | 'registrationDate' | 'checkedInExpo'> & { bibNumber?: string }): Participant {
    const event = this.getEventById(data.eventId);
    const distance = event?.distances.find(d => d.id === data.distanceId);

    if (event && distance) {
      const currentRegistered = this.participants.filter(
        p => p.eventId === data.eventId && p.distanceId === data.distanceId
      ).length;
      const effectiveRegistered = Math.max(currentRegistered, distance.registeredCount || 0);
      if (effectiveRegistered >= distance.slots) {
        throw new Error(`Слоты на дистанцию ${distance.name} (${distance.slots}) полностью исчерпаны.`);
      }
    }

    const bibTaken = Boolean(
      data.bibNumber &&
      this.participants.some(
        p => p.eventId === data.eventId && p.distanceId === data.distanceId && p.bibNumber === data.bibNumber
      )
    );
    const bibNumber = (!data.bibNumber || bibTaken)
      ? this.getNextBibNumber(data.eventId, data.distanceId)
      : data.bibNumber;

    const idPrefix = data.emergencyContact === 'LOAD_TEST_SIMULATION' ? 'runner-sim-' : 'runner-';

    const newParticipant: Participant = {
      ...data,
      id: idPrefix + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      bibNumber,
      registrationDate: new Date().toISOString(),
      checkedInExpo: false
    };

    this.participants.unshift(newParticipant);

    // Auto-save runner email into Newsletter subscriber CRM
    if (newParticipant.email) {
      this.autoAddSubscriber(
        `${newParticipant.firstName} ${newParticipant.lastName}`.trim(),
        newParticipant.email,
        newParticipant.phone,
        newParticipant.city,
        `Регистрация: ${event?.title || 'Забег 2026'}`
      );
    }

    // Recalculate actual registeredCount on this distance
    if (event && distance) {
      distance.registeredCount = this.participants.filter(
        p => p.eventId === event.id && p.distanceId === distance.id
      ).length;
      this.saveEvent(event);
    } else {
      this.persist();
    }

    // Sync via authenticated admin server endpoint (never direct DB write from client)
    this.callAdminApi('upsert_participant', participantToDb(newParticipant));

    return newParticipant;
  }

  public cleanupSimulatedParticipants(eventId?: string): number {
    const isSimulated = (p: Participant) =>
      p.id.startsWith('runner-sim-') || p.emergencyContact === 'LOAD_TEST_SIMULATION';

    const toRemove = this.participants.filter(
      p => isSimulated(p) && (!eventId || p.eventId === eventId)
    );
    if (toRemove.length === 0) return 0;

    const removeIds = new Set(toRemove.map(p => p.id));
    const affectedEventIds = new Set(toRemove.map(p => p.eventId));

    this.participants = this.participants.filter(p => !removeIds.has(p.id));
    this.subscribers = this.subscribers.filter(s => !s.email.toLowerCase().endsWith('@loadtest.aktobe.kz'));

    for (const evId of affectedEventIds) {
      const ev = this.getEventById(evId);
      if (ev) {
        ev.distances = ev.distances.map(d => ({
          ...d,
          registeredCount: this.participants.filter(p => p.eventId === ev.id && p.distanceId === d.id).length
        }));
        this.saveEvent(ev);
      }
    }

    if (affectedEventIds.size === 0) {
      this.persist();
    }

    this.callAdminApi('cleanup_simulated', { eventId });

    return toRemove.length;
  }

  public updateParticipant(participant: Participant): Participant {
    const idx = this.participants.findIndex(p => p.id === participant.id);
    if (idx >= 0) {
      this.participants[idx] = participant;
      this.persist();

      // Sync via authenticated admin server endpoint
      this.callAdminApi('upsert_participant', participantToDb(participant));
    }
    return participant;
  }

  public deleteParticipant(id: string): void {
    const p = this.participants.find(part => part.id === id);
    this.participants = this.participants.filter(item => item.id !== id);
    if (p) {
      const event = this.getEventById(p.eventId);
      const distance = event?.distances.find(d => d.id === p.distanceId);
      if (event && distance) {
        distance.registeredCount = this.participants.filter(
          item => item.eventId === event.id && item.distanceId === distance.id
        ).length;
        this.saveEvent(event);
      } else {
        this.persist();
      }
    } else {
      this.persist();
    }

    // Sync via authenticated admin server endpoint
    this.callAdminApi('delete_participant', { id });
  }

  public toggleExpoCheckin(id: string): Participant | undefined {
    const idx = this.participants.findIndex(p => p.id === id);
    if (idx >= 0) {
      this.participants[idx].checkedInExpo = !this.participants[idx].checkedInExpo;
      const isChecked = this.participants[idx].checkedInExpo;
      this.persist();

      // Sync via authenticated admin server endpoint
      this.callAdminApi('toggle_checkin', { id, checkedInExpo: isChecked });

      return this.participants[idx];
    }
    return undefined;
  }

  private async callAdminApi(action: string, payload: unknown): Promise<void> {
    if (!supabase) return;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) return;
      await fetch('/api/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action, payload })
      });
    } catch {
      // Ignore transient network errors
    }
  }

  public updateDistance(eventId: string, updatedDistance: Distance): void {
    const event = this.getEventById(eventId);
    if (!event) return;
    const idx = event.distances.findIndex(d => d.id === updatedDistance.id);
    if (idx >= 0) {
      event.distances[idx] = updatedDistance;
      this.saveEvent(event);
    }
  }

  // --- RESULTS ---
  public getResults(eventId?: string, distanceName?: string): RaceResult[] {
    let list = [...this.results];
    if (eventId) {
      list = list.filter(r => !r.eventId || r.eventId === eventId);
    }
    if (distanceName && distanceName !== 'all') {
      list = list.filter(r => r.distanceName === distanceName);
    }
    return list;
  }

  public saveResults(results: RaceResult[]): void {
    this.results = results;
    this.persist();
  }

  public addResult(result: RaceResult): void {
    this.results.push(result);
    this.persist();
  }

  public deleteResult(id: string): void {
    this.results = this.results.filter(r => r.id !== id);
    this.persist();
  }

  // --- RESULTS URL ---
  public getResultsUrl(eventId?: string): string {
    const direct = localStorage.getItem('qazaq_run_results_url_v1');
    if (direct && direct.trim()) return direct.trim();

    if (eventId) {
      const evt = this.events.find(e => e.id === eventId);
      if (evt?.resultsUrl) return evt.resultsUrl;
      if (evt?.optionsConfig?.resultsUrl) return evt.optionsConfig.resultsUrl;
    }
    const current = this.events.find(e => e.status !== 'completed') || this.events[0];
    return current?.resultsUrl || current?.optionsConfig?.resultsUrl || '';
  }

  public setResultsUrl(url: string, eventId?: string): void {
    const clean = url.trim();
    if (clean) {
      localStorage.setItem('qazaq_run_results_url_v1', clean);
    } else {
      localStorage.removeItem('qazaq_run_results_url_v1');
    }

    if (eventId) {
      const evt = this.events.find(e => e.id === eventId);
      if (evt) {
        evt.resultsUrl = clean;
        if (!evt.optionsConfig) {
          evt.optionsConfig = {
            enableTShirt: true,
            tShirtPrice: 0,
            enableMedalEngraving: true,
            medalEngravingPrice: 2000,
            enablePastaParty: true,
            pastaPartyPrice: 3500,
            enableCharity: true
          };
        }
        evt.optionsConfig.resultsUrl = clean;
        this.saveEvent(evt);
      }
    } else {
      for (const ev of this.events) {
        ev.resultsUrl = clean;
        if (!ev.optionsConfig) {
          ev.optionsConfig = {
            enableTShirt: true,
            tShirtPrice: 0,
            enableMedalEngraving: true,
            medalEngravingPrice: 2000,
            enablePastaParty: true,
            pastaPartyPrice: 3500,
            enableCharity: true
          };
        }
        ev.optionsConfig.resultsUrl = clean;
      }
      this.persist();
    }
  }

  // --- EXPORT TO EXCEL & CSV ---
  public exportToExcel(eventId?: string, fileName = 'marathon_participants.xlsx'): void {
    const list = this.getParticipants(eventId);
    const rows = list.map((p, i) => ({
      '№': i + 1,
      'Стартовый номер (Bib)': p.bibNumber,
      'Фамилия': p.lastName,
      'Имя': p.firstName,
      'Пол': p.gender === 'male' ? 'Мужской' : 'Женский',
      'Дата рождения': p.birthDate,
      'Возраст': p.age,
      'Возрастная категория': p.ageCategory,
      'Дистанция': p.distanceName,
      'Город': p.city,
      'Страна': p.country,
      'Беговой Клуб': p.club || '-',
      'Размер футболки': p.wantsTShirt ? p.tShirtSize : 'Не требуется',
      'Телефон': p.phone,
      'Email': p.email,
      'Экстренный контакт': p.emergencyContact,
      'Гравировка медали': p.medalEngraving ? 'Да (+2 000 ₸)' : 'Нет',
      'Pasta Party': p.pastaParty ? 'Да (+3 500 ₸)' : 'Нет',
      'Благотворительность ₸': p.charityContribution || 0,
      'Оплачено ₸': p.totalAmount,
      'Статус оплаты': p.paymentStatus === 'paid' ? 'Оплачено' : 'Ожидание',
      'Метод оплаты': p.paymentMethod,
      'Дата регистрации': new Date(p.registrationDate).toLocaleString('ru-RU'),
      'Выдан стартовый пакет (Expo)': p.checkedInExpo ? 'ВЫДАН' : 'НЕ ВЫДАН'
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Участники');
    
    // Auto column widths
    const max_width = rows.reduce((w, r) => Math.max(w, Object.keys(r).length), 10);
    worksheet['!cols'] = Array(max_width).fill({ wch: 18 });

    XLSX.writeFile(workbook, fileName);
  }

  public exportToCSV(eventId?: string, fileName = 'marathon_participants.csv'): void {
    const list = this.getParticipants(eventId);
    const rows = list.map((p, i) => ({
      id: i + 1,
      bib: p.bibNumber,
      last_name: p.lastName,
      first_name: p.firstName,
      gender: p.gender,
      birth_date: p.birthDate,
      age: p.age,
      age_category: p.ageCategory,
      distance: p.distanceName,
      city: p.city,
      phone: p.phone,
      email: p.email,
      club: p.club || '',
      tshirt: p.wantsTShirt ? p.tShirtSize : 'NONE',
      paid_amount: p.totalAmount,
      status: p.paymentStatus,
      expo_checkin: p.checkedInExpo ? 'YES' : 'NO'
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob(["\uFEFF" + csvOutput], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  public resetToDefaults(): void {
    this.events = INITIAL_EVENTS;
    this.participants = [];
    this.results = INITIAL_RESULTS;
    this.subscribers = [];
    this.emailTemplates = DEFAULT_EMAIL_TEMPLATES;
    this.emailServerConfig = DEFAULT_EMAIL_SERVER_CONFIG;
    this.promoCodes = [];
    this.persist();
  }

  // --- NEWSLETTER CRM & SUBSCRIBERS ---
  public getSubscribers(): NewsletterContact[] {
    return [...this.subscribers];
  }

  public addSubscriber(contact: Omit<NewsletterContact, 'id' | 'createdAt'>): NewsletterContact {
    const cleanEmail = contact.email.trim().toLowerCase();
    const existingIndex = this.subscribers.findIndex(s => s.email.toLowerCase() === cleanEmail);
    
    if (existingIndex >= 0) {
      // Update existing
      this.subscribers[existingIndex] = {
        ...this.subscribers[existingIndex],
        ...contact,
        email: cleanEmail
      };
      this.persist();
      const updated = this.subscribers[existingIndex];
      this.callAdminApi('upsert_subscriber', {
        id: updated.id,
        email: updated.email,
        full_name: updated.fullName || updated.name || '',
        first_name: updated.firstName || updated.name || '',
        phone: updated.phone || '',
        city: updated.city || 'Актобе',
        source: updated.source || 'website',
        status: (updated.active ?? (updated.status === 'active')) ? 'active' : 'unsubscribed'
      });
      return updated;
    }

    const newContact: NewsletterContact = {
      ...contact,
      email: cleanEmail,
      id: 'sub-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      createdAt: new Date().toISOString()
    };
    this.subscribers.unshift(newContact);
    this.persist();
    this.callAdminApi('upsert_subscriber', {
      id: newContact.id,
      email: newContact.email,
      full_name: newContact.fullName || newContact.name || '',
      first_name: newContact.firstName || newContact.name || '',
      phone: newContact.phone || '',
      city: newContact.city || 'Актобе',
      source: newContact.source || 'website',
      status: (newContact.active ?? true) ? 'active' : 'unsubscribed',
      subscribed_at: newContact.createdAt
    });
    return newContact;
  }

  public autoAddSubscriber(name: string, email: string, phone?: string, city?: string, source: string = 'Регистрация на забег'): void {
    if (!email || !email.includes('@')) return;
    this.addSubscriber({
      name: name || 'Участник забега',
      email: email.trim().toLowerCase(),
      phone: phone || '',
      city: city || 'Актобе',
      source,
      active: true
    });
  }

  public importSubscribers(items: Array<{ name: string; email: string; phone?: string; city?: string }>): number {
    let imported = 0;
    const existingMap = new Set(this.subscribers.map(s => s.email.toLowerCase()));

    for (const item of items) {
      const email = (item.email || '').trim().toLowerCase();
      if (!email || !email.includes('@') || existingMap.has(email)) continue;

      existingMap.add(email);
      this.subscribers.push({
        id: 'sub-imp-' + Date.now() + '-' + (++imported),
        name: (item.name || '').trim() || 'Участник забега',
        email,
        phone: (item.phone || '').trim(),
        city: (item.city || '').trim() || 'Актобе',
        source: 'Ручной импорт',
        createdAt: new Date().toISOString(),
        active: true
      });
    }

    if (imported > 0) {
      this.persist();
    }
    return imported;
  }

  public deleteSubscriber(id: string): void {
    this.subscribers = this.subscribers.filter(s => s.id !== id);
    this.persist();
    this.callAdminApi('delete_subscriber', { id });
  }

  public clearSubscribers(): void {
    this.subscribers = [];
    this.persist();
  }

  public resetSubscribersToDefault(): void {
    this.subscribers = [];
    this.persist();
  }

  public exportSubscribersToExcel(fileName = 'subscribers_aktobe_marathon.xlsx'): void {
    const rows = this.subscribers.map((s, idx) => ({
      '№': idx + 1,
      'Имя': s.name || s.fullName || 'Участник',
      'Email': s.email,
      'Телефон': s.phone || '',
      'Город': s.city || '',
      'Источник': s.source,
      'Статус': (s.active ?? (s.status === 'active')) ? 'Активен' : 'Отписан',
      'Дата добавления': new Date(s.createdAt || s.subscribedAt || Date.now()).toLocaleDateString('ru-RU')
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Подписчики');
    worksheet['!cols'] = [{ wch: 6 }, { wch: 25 }, { wch: 30 }, { wch: 18 }, { wch: 15 }, { wch: 20 }, { wch: 12 }, { wch: 15 }];
    XLSX.writeFile(workbook, fileName);
  }

  // --- EMAIL TEMPLATES ---
  public getEmailTemplates(): EmailTemplate[] {
    return [...this.emailTemplates];
  }

  public saveEmailTemplate(tpl: EmailTemplate): void {
    const idx = this.emailTemplates.findIndex(t => t.id === tpl.id);
    const updated = { ...tpl, updatedAt: new Date().toISOString() };
    if (idx >= 0) {
      this.emailTemplates[idx] = updated;
    } else {
      this.emailTemplates.push(updated);
    }
    this.persist();
  }

  public resetEmailTemplates(): void {
    this.emailTemplates = DEFAULT_EMAIL_TEMPLATES;
    this.persist();
  }

  // --- EMAIL SERVER CONFIG ---
  public getEmailServerConfig(): EmailServerConfig {
    return { ...this.emailServerConfig };
  }

  public saveEmailServerConfig(cfg: EmailServerConfig): void {
    this.emailServerConfig = { ...cfg };
    this.persist();
  }

  // --- PROMO CODES ---
  public getPromoCodes(): PromoCode[] {
    return [...this.promoCodes];
  }

  public getPromoCodeByCode(rawCode: string): PromoCode | undefined {
    const code = (rawCode || '').trim().toUpperCase();
    return this.promoCodes.find(p => p.code.toUpperCase() === code);
  }

  private promoToDb(p: PromoCode) {
    return {
      id: p.id,
      code: p.code.trim().toUpperCase(),
      discount_type: p.discountType,
      discount_value: Number(p.discountValue || 0),
      event_id: p.eventId || null,
      max_uses: p.maxUses ?? null,
      used_count: Number(p.usedCount || 0),
      active: Boolean(p.active),
      description: p.description || '',
      created_at: p.createdAt || new Date().toISOString()
    };
  }

  public savePromoCode(promo: PromoCode): void {
    const cleanCode = promo.code.trim().toUpperCase();
    const idx = this.promoCodes.findIndex(p => p.id === promo.id || p.code.toUpperCase() === cleanCode);
    const updated: PromoCode = {
      ...promo,
      code: cleanCode
    };

    if (idx >= 0) {
      this.promoCodes[idx] = updated;
    } else {
      this.promoCodes.unshift(updated);
    }
    this.persist();
    this.callAdminApi('upsert_promocode', this.promoToDb(updated));
  }

  public deletePromoCode(id: string): void {
    this.promoCodes = this.promoCodes.filter(p => p.id !== id);
    this.persist();
    this.callAdminApi('delete_promocode', { id });
  }

  public togglePromoCodeActive(id: string): void {
    const idx = this.promoCodes.findIndex(p => p.id === id);
    if (idx >= 0) {
      this.promoCodes[idx].active = !this.promoCodes[idx].active;
      const updated = this.promoCodes[idx];
      this.persist();
      this.callAdminApi('upsert_promocode', this.promoToDb(updated));
    }
  }

  public resetPromoCodes(): void {
    this.promoCodes = [];
    this.persist();
  }

  public validatePromoCode(
    rawCode: string, 
    eventId?: string, 
    distanceId?: string, 
    originalAmount: number = 0
  ): { 
    valid: boolean; 
    message: string; 
    promoCode?: PromoCode; 
    discountAmount: number; 
    finalPrice: number;
    discountLabel: string;
  } {
    const code = (rawCode || '').trim().toUpperCase();
    if (!code) {
      return { 
        valid: false, 
        message: 'Пожалуйста, введите промокод', 
        discountAmount: 0, 
        finalPrice: originalAmount, 
        discountLabel: '' 
      };
    }

    const promo = this.promoCodes.find(p => p.code.toUpperCase() === code);
    if (!promo) {
      return { 
        valid: false, 
        message: `Промокод «${code}» не найден`, 
        discountAmount: 0, 
        finalPrice: originalAmount, 
        discountLabel: '' 
      };
    }

    if (!promo.active) {
      return { 
        valid: false, 
        message: `Промокод «${code}» деактивирован организатором`, 
        discountAmount: 0, 
        finalPrice: originalAmount, 
        discountLabel: '' 
      };
    }

    if (promo.expiresAt && new Date(promo.expiresAt).getTime() < Date.now()) {
      return { 
        valid: false, 
        message: `Срок действия промокода «${code}» истек`, 
        discountAmount: 0, 
        finalPrice: originalAmount, 
        discountLabel: '' 
      };
    }

    if (promo.maxUses && promo.maxUses > 0 && promo.usedCount >= promo.maxUses) {
      return { 
        valid: false, 
        message: `Лимит использований промокода «${code}» (${promo.maxUses}) исчерпан`, 
        discountAmount: 0, 
        finalPrice: originalAmount, 
        discountLabel: '' 
      };
    }

    if (promo.eventId && eventId && promo.eventId !== eventId) {
      return { 
        valid: false, 
        message: 'Этот промокод не применяется к выбранному забегу', 
        discountAmount: 0, 
        finalPrice: originalAmount, 
        discountLabel: '' 
      };
    }

    if (promo.distanceId && distanceId && promo.distanceId !== distanceId) {
      return { 
        valid: false, 
        message: 'Этот промокод действует только для другой дистанции', 
        discountAmount: 0, 
        finalPrice: originalAmount, 
        discountLabel: '' 
      };
    }

    let discountAmount = 0;
    let discountLabel = '';

    if (promo.discountType === 'free') {
      discountAmount = originalAmount;
      discountLabel = '100% скидка (Бесплатная регистрация)';
    } else if (promo.discountType === 'percentage') {
      const pct = Math.min(100, Math.max(1, promo.discountValue));
      discountAmount = Math.round(originalAmount * (pct / 100));
      discountLabel = `Скидка ${pct}% (-${discountAmount.toLocaleString('ru-RU')} ₸)`;
    } else if (promo.discountType === 'fixed') {
      discountAmount = Math.min(originalAmount, Math.max(0, promo.discountValue));
      discountLabel = `Скидка -${discountAmount.toLocaleString('ru-RU')} ₸`;
    }

    const finalPrice = Math.max(0, originalAmount - discountAmount);

    return {
      valid: true,
      message: `Промокод «${promo.code}» успешно применен! ${discountLabel}`,
      promoCode: promo,
      discountAmount,
      finalPrice,
      discountLabel
    };
  }

  public usePromoCode(rawCode: string): boolean {
    const code = (rawCode || '').trim().toUpperCase();
    const idx = this.promoCodes.findIndex(p => p.code.toUpperCase() === code);
    if (idx >= 0) {
      this.promoCodes[idx].usedCount = (this.promoCodes[idx].usedCount || 0) + 1;
      this.persist();
      return true;
    }
    return false;
  }

  // --- BLACKLIST MANAGEMENT ---
  public cleanPhoneDigits(phone?: string): string {
    if (!phone) return '';
    let digits = phone.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('8')) {
      digits = '7' + digits.substring(1);
    }
    return digits;
  }

  private normalizeNameToken(str?: string): string {
    if (!str) return '';
    const cyrToLat: Record<string, string> = {
      'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e',
      'ж': 'j', 'з': 'z', 'и': 'i', 'к': 'k', 'л': 'l', 'м': 'm',
      'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't',
      'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c', 'ч': 'ch', 'ш': 'sh',
      'щ': 'sh', 'ы': 'i', 'э': 'e', 'ю': 'yu', 'я': 'ya'
    };

    const preNormalized = str
      .trim()
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/й/g, 'и')
      .replace(/ә/g, 'а')
      .replace(/і/g, 'и')
      .replace(/ң/g, 'н')
      .replace(/ғ/g, 'г')
      .replace(/[үұ]/g, 'у')
      .replace(/қ/g, 'к')
      .replace(/ө/g, 'о')
      .replace(/һ/g, 'х')
      .replace(/[ьъ]/g, '');

    let transliterated = '';
    for (const ch of preNormalized) {
      transliterated += cyrToLat[ch] ?? ch;
    }

    return transliterated
      .replace(/shch|sch/g, 'sh')
      .replace(/dzh|dj|zh/g, 'j')
      .replace(/kh/g, 'h')
      .replace(/ts|tc|tz/g, 'c')
      .replace(/ph/g, 'f')
      .replace(/ye|ie/g, 'e')
      .replace(/iu/g, 'yu')
      .replace(/ia/g, 'ya')
      .replace(/yo/g, 'o')
      .replace(/y/g, 'i')
      .replace(/q/g, 'k')
      .replace(/w/g, 'v')
      .replace(/x/g, 'ks')
      .replace(/[^a-z0-9]/g, '')
      .replace(/(.)\1+/g, '$1');
  }

  private levenshteinDistance(a: string, b: string): number {
    const m = a.length;
    const n = b.length;
    const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= n; j++) {
        const temp = dp[j];
        if (a[i - 1] === b[j - 1]) {
          dp[j] = prev;
        } else {
          dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
        }
        prev = temp;
      }
    }
    return dp[n];
  }

  private areNameTokensEqual(a?: string, b?: string): boolean {
    const normA = this.normalizeNameToken(a);
    const normB = this.normalizeNameToken(b);
    if (!normA || !normB) return false;
    if (normA === normB) return true;
    if (normA.length >= 8 && normB.length >= 8) {
      return this.levenshteinDistance(normA, normB) <= 2;
    }
    if (normA.length >= 4 && normB.length >= 4) {
      return this.levenshteinDistance(normA, normB) <= 1;
    }
    return false;
  }

  public getBlacklist(): BlacklistEntry[] {
    return [...this.blacklist];
  }

  private blacklistToDb(b: BlacklistEntry) {
    return {
      id: b.id,
      full_name: b.fullName || `${b.lastName || ''} ${b.firstName || ''}`.trim(),
      email: (b.email || '').trim().toLowerCase() || null,
      phone: b.phone || null,
      birth_date: b.birthDate || null,
      reason: b.reason || '',
      public_message: b.publicMessage || '',
      blocked_at: b.createdAt || new Date().toISOString()
    };
  }

  public addToBlacklist(entry: Omit<BlacklistEntry, 'id' | 'createdAt' | 'normalizedPhone'>): BlacklistEntry {
    const cleanPhone = this.cleanPhoneDigits(entry.phone);
    const newEntry: BlacklistEntry = {
      ...entry,
      id: 'bl-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      normalizedPhone: cleanPhone,
      createdAt: new Date().toISOString()
    };
    this.blacklist.unshift(newEntry);
    this.persist();
    this.callAdminApi('upsert_blacklist', this.blacklistToDb(newEntry));
    return newEntry;
  }

  public updateBlacklistEntry(entry: BlacklistEntry): BlacklistEntry {
    const cleanPhone = this.cleanPhoneDigits(entry.phone);
    const idx = this.blacklist.findIndex(b => b.id === entry.id);
    if (idx >= 0) {
      this.blacklist[idx] = {
        ...entry,
        normalizedPhone: cleanPhone
      };
      this.persist();
      this.callAdminApi('upsert_blacklist', this.blacklistToDb(this.blacklist[idx]));
    }
    return entry;
  }

  public removeFromBlacklist(id: string): void {
    this.blacklist = this.blacklist.filter(b => b.id !== id);
    this.persist();
    this.callAdminApi('delete_blacklist', { id });
  }

  public checkBlacklist(data: {
    email?: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
    birthDate?: string;
  }): { blocked: boolean; entry?: BlacklistEntry; reason?: string } {
    if (!this.blacklist || this.blacklist.length === 0) {
      return { blocked: false };
    }

    const inputPhone = this.cleanPhoneDigits(data.phone);
    const inputEmail = (data.email || '').trim().toLowerCase();
    const inputFirst = (data.firstName || '').trim();
    const inputLast = (data.lastName || '').trim();
    const inputBirth = (data.birthDate || '').trim();

    const now = Date.now();

    for (const item of this.blacklist) {
      if (!item.active) continue;

      // Check if temporary block has expired
      if (!item.isPermanent && item.blockedUntil) {
        const untilStr = !/T/.test(item.blockedUntil) ? `${item.blockedUntil}T23:59:59` : item.blockedUntil;
        const untilTime = new Date(untilStr).getTime();
        if (!isNaN(untilTime) && untilTime < now) {
          continue;
        }
      }

      let matched = false;

      // 1. Phone match
      const itemPhone = item.normalizedPhone || this.cleanPhoneDigits(item.phone);
      if (inputPhone && itemPhone && inputPhone.length >= 10 && itemPhone.length >= 10) {
        if (inputPhone === itemPhone ||
            inputPhone.endsWith(itemPhone.slice(-10)) ||
            itemPhone.endsWith(inputPhone.slice(-10))) {
          matched = true;
        }
      }

      // 2. Email match
      if (!matched && inputEmail && item.email) {
        const itemEmail = item.email.trim().toLowerCase();
        if (inputEmail === itemEmail) {
          matched = true;
        }
      }

      const itemFirst = (item.firstName || '').trim();
      const itemLast = (item.lastName || '').trim();

      // 3. Full Name match (First + Last in any order, fuzzy/phonetic, regardless of birthDate/email/phone)
      if (!matched && inputFirst && inputLast) {
        const directPairMatch =
          (this.areNameTokensEqual(inputFirst, itemFirst) && this.areNameTokensEqual(inputLast, itemLast)) ||
          (this.areNameTokensEqual(inputFirst, itemLast) && this.areNameTokensEqual(inputLast, itemFirst));

        if (directPairMatch) {
          matched = true;
        } else {
          const itemWords = (item.fullName || `${itemLast} ${itemFirst}`).trim().split(/\s+/).filter(Boolean);
          if (itemWords.length >= 2) {
            outer: for (let i = 0; i < itemWords.length; i++) {
              if (!this.areNameTokensEqual(inputFirst, itemWords[i])) continue;
              for (let j = 0; j < itemWords.length; j++) {
                if (i === j) continue;
                if (this.areNameTokensEqual(inputLast, itemWords[j])) {
                  matched = true;
                  break outer;
                }
              }
            }
          }
        }
      }

      // 4. BirthDate + Name match (catches nickname/modified first or last name with same DOB)
      if (!matched && inputBirth && item.birthDate && inputBirth === item.birthDate.trim()) {
        if (
          this.areNameTokensEqual(inputLast, itemLast) ||
          this.areNameTokensEqual(inputLast, itemFirst) ||
          this.areNameTokensEqual(inputFirst, itemLast) ||
          this.areNameTokensEqual(inputFirst, itemFirst)
        ) {
          matched = true;
        }
      }

      if (matched) {
        let defaultMsg = 'Регистрация ограничена решением оргкомитета забега';
        if (item.isPermanent) {
          defaultMsg += ' (Бессрочно)';
        } else if (item.blockedUntil) {
          try {
            const d = new Date(item.blockedUntil);
            const dStr = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
            defaultMsg += ` до ${dStr}`;
          } catch {
            defaultMsg += ` до ${item.blockedUntil}`;
          }
        }

        return {
          blocked: true,
          entry: item,
          reason: item.publicMessage || defaultMsg
        };
      }
    }

    return { blocked: false };
  }

  // --- PUBLIC NON-PII PARTICIPANTS & SERVER-AUTH ADMIN DATA ---
  public getPublicParticipants(eventId?: string): PublicParticipant[] {
    if (eventId) {
      return this.publicParticipants.filter(p => p.eventId === eventId);
    }
    return [...this.publicParticipants];
  }

  public addPublicParticipantFromRegistration(p: Participant): void {
    const last = (p.lastName || '').trim();
    const safeItem: PublicParticipant = {
      id: p.id,
      eventId: p.eventId,
      distanceId: p.distanceId,
      distanceName: p.distanceName,
      bibNumber: p.bibNumber,
      firstName: p.firstName,
      lastInitial: last ? `${last.charAt(0).toUpperCase()}.` : '',
      gender: p.gender,
      ageCategory: p.ageCategory,
      city: p.city,
      club: p.club,
      checkedInExpo: Boolean(p.checkedInExpo)
    };
    this.publicParticipants.unshift(safeItem);
    const ev = this.getEventById(p.eventId);
    const dist = ev?.distances.find(d => d.id === p.distanceId);
    if (ev && dist) {
      dist.registeredCount = this.publicParticipants.filter(
        item => item.eventId === ev.id && item.distanceId === dist.id
      ).length;
    }
    this.persist();
  }

  public async loadAdminDashboardData(accessToken: string): Promise<boolean> {
    if (!accessToken) return false;
    try {
      const resp = await fetch('/api/admin?resource=dashboard', {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (!resp.ok) return false;
      const data = await resp.json();
      if (!data?.success) return false;

      if (Array.isArray(data.participants)) {
        this.participants = data.participants.map(dbToParticipant);
      }
      if (Array.isArray(data.subscribers)) {
        this.subscribers = data.subscribers.map((row: any) => ({
          id: row.id,
          email: row.email,
          fullName: row.full_name || row.fullName || '',
          name: row.full_name || row.first_name || row.name || '',
          firstName: row.first_name || row.firstName || '',
          phone: row.phone || '',
          city: row.city || '',
          source: row.source || 'website',
          status: row.status || 'active',
          active: (row.status || 'active') === 'active',
          subscribedAt: row.subscribed_at || row.created_at || ''
        }));
      }
      if (Array.isArray(data.blacklist)) {
        this.blacklist = data.blacklist.map((row: any) => {
          const fullName = String(row.full_name || row.fullName || '').trim();
          const nameParts = fullName.split(/\s+/).filter(Boolean);
          const blockedUntil = row.blocked_until || row.blockedUntil || '';
          return {
            id: row.id,
            fullName,
            lastName: row.last_name || row.lastName || nameParts[0] || '',
            firstName: row.first_name || row.firstName || nameParts.slice(1).join(' ') || nameParts[0] || '',
            email: row.email || '',
            phone: row.phone || '',
            normalizedPhone: (row.phone || '').replace(/\D/g, ''),
            birthDate: row.birth_date || row.birthDate || '',
            reason: row.reason || '',
            publicMessage: row.public_message || row.publicMessage || '',
            isPermanent: row.is_permanent ?? !blockedUntil,
            blockedUntil: blockedUntil || undefined,
            active: row.active ?? true,
            createdAt: row.blocked_at || row.createdAt || new Date().toISOString()
          };
        });
      }
      if (Array.isArray(data.promocodes)) {
        this.promoCodes = data.promocodes.map((row: any) => ({
          id: row.id,
          code: row.code,
          discountType: row.discount_type || row.discountType,
          discountValue: Number(row.discount_value ?? row.discountValue ?? 0),
          eventId: row.event_id || row.eventId || undefined,
          maxUses: row.max_uses ?? row.maxUses ?? undefined,
          usedCount: Number(row.used_count ?? row.usedCount ?? 0),
          active: Boolean(row.active),
          description: row.description || ''
        }));
      }
      if (Array.isArray(data.volunteers)) {
        this.volunteers = data.volunteers.map((row: any) => ({
          id: row.id,
          username: row.username,
          displayName: row.display_name || row.displayName || row.username,
          active: Boolean(row.active),
          createdAt: row.created_at || row.createdAt || ''
        }));
      }
      if (Array.isArray(data.expoLogs)) {
        this.expoLogs = data.expoLogs.map((row: any) => ({
          id: row.id,
          eventId: row.event_id || row.eventId || '',
          participantId: row.participant_id || row.participantId || '',
          bibNumber: row.bib_number || row.bibNumber || '',
          participantName: row.participant_name || row.participantName || '',
          distanceName: row.distance_name || row.distanceName || '',
          volunteerUsername: row.volunteer_username || row.volunteerUsername || '',
          action: row.action === 'unchecked' ? 'unchecked' : 'checked_in',
          createdAt: row.created_at || row.createdAt || ''
        }));
      }
      window.dispatchEvent(new Event('marathon-storage-update'));
      return true;
    } catch {
      return false;
    }
  }

  public getExpoVolunteers(): ExpoVolunteer[] {
    return [...this.volunteers];
  }

  public getExpoLogs(): ExpoCheckinLog[] {
    return [...this.expoLogs];
  }

  public async createExpoVolunteer(input: { username: string; displayName: string; password: string }): Promise<{ success: boolean; error?: string }> {
    if (!supabase) return { success: false, error: 'Supabase не настроен' };
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) return { success: false, error: 'Нет активной сессии администратора' };
      const resp = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'create_volunteer', payload: input })
      });
      const resData = await resp.json();
      if (!resp.ok || !resData?.success) {
        return { success: false, error: resData?.error || 'Не удалось создать волонтёра' };
      }
      if (resData.volunteer) {
        this.volunteers.push(resData.volunteer);
        window.dispatchEvent(new Event('marathon-storage-update'));
      }
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Ошибка сети' };
    }
  }

  public async updateExpoVolunteer(id: string, updates: { displayName?: string; active?: boolean; password?: string }): Promise<{ success: boolean; error?: string }> {
    if (!supabase) return { success: false, error: 'Supabase не настроен' };
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) return { success: false, error: 'Нет активной сессии администратора' };
      const resp = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'update_volunteer', payload: { id, ...updates } })
      });
      const resData = await resp.json();
      if (!resp.ok || !resData?.success) {
        return { success: false, error: resData?.error || 'Ошибка обновления' };
      }
      this.volunteers = this.volunteers.map(v =>
        v.id === id
          ? {
              ...v,
              ...(updates.displayName !== undefined ? { displayName: updates.displayName } : {}),
              ...(updates.active !== undefined ? { active: updates.active } : {})
            }
          : v
      );
      window.dispatchEvent(new Event('marathon-storage-update'));
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Ошибка сети' };
    }
  }

  public async deleteExpoVolunteer(id: string): Promise<void> {
    this.volunteers = this.volunteers.filter(v => v.id !== id);
    window.dispatchEvent(new Event('marathon-storage-update'));
    await this.callAdminApi('delete_volunteer', { id });
  }

  public async refreshAdminDashboard(): Promise<void> {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    if (data?.session?.access_token) {
      await this.loadAdminDashboardData(data.session.access_token);
    }
  }

  public clearAdminMemory(): void {
    this.participants = [];
    this.subscribers = [];
    this.blacklist = [];
    this.promoCodes = [];
    this.volunteers = [];
    this.expoLogs = [];
    window.dispatchEvent(new Event('marathon-storage-update'));
  }
}

export const marathonStorage = new MarathonStorage();
