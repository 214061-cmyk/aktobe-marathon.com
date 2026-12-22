import React, { useState, useEffect } from 'react';
import { marathonStorage } from './services/marathonStorage';
import { supabase } from './services/supabaseClient';
import { MarathonEvent } from './types/marathon';
import { Navbar } from './components/Layout/Navbar';
import { HeroSection } from './components/Hero/HeroSection';
import { EventsShowcase } from './components/Events/EventsShowcase';
import { DistancesGrid } from './components/Distances/DistancesGrid';
import { RouteMap } from './components/Map/RouteMap';
import { RaceSchedule } from './components/Schedule/RaceSchedule';
import { ParticipantsList } from './components/Participants/ParticipantsList';
import { PaceCalculator } from './components/Tools/PaceCalculator';
import { Footer } from './components/Layout/Footer';
import { RegistrationModal } from './components/Registration/RegistrationModal';
import { AdminPanel } from './components/Admin/AdminPanel';
import { AdminLogin } from './components/Admin/AdminLogin';
import { ExpoPortal } from './components/Expo/ExpoPortal';
import { DocumentModal } from './components/Legal/DocumentModal';
import { OffSeasonView } from './components/OffSeason/OffSeasonView';
import { Trophy } from 'lucide-react';

export function App() {
  const [isAdminView, setIsAdminView] = useState(false);
  const [isExpoView, setIsExpoView] = useState(false);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [activeEventId, setActiveEventId] = useState('aktobe-2026');
  const [events, setEvents] = useState<MarathonEvent[]>([]);
  const [isRegistrationOpen, setIsRegistrationOpen] = useState(false);
  const [selectedDistanceId, setSelectedDistanceId] = useState<string | undefined>();
  const [activeDocumentKey, setActiveDocumentKey] = useState<'regulation' | 'offer' | 'privacy' | 'medical' | 'transfer' | null>(null);
  const [resultsNoticeOpen, setResultsNoticeOpen] = useState(false);

  const handleOpenResults = () => {
    const raw = activeEvent?.resultsUrl || marathonStorage.getResultsUrl(activeEvent?.id);
    if (raw && raw.trim()) {
      let finalUrl = raw.trim();
      if (!/^https?:\/\//i.test(finalUrl)) {
        finalUrl = 'https://' + finalUrl;
      }
      window.open(finalUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    setResultsNoticeOpen(true);
  };

  const loadData = () => {
    const list = marathonStorage.getEvents();
    setEvents(list);
    // Prefer first active event if current selection is invalid or archived
    setActiveEventId(prev => {
      const current = list.find(e => e.id === prev);
      if (!current || current.status === 'completed') {
        const firstActive = list.find(e => e.status !== 'completed');
        return firstActive ? firstActive.id : prev;
      }
      return prev;
    });
  };

  useEffect(() => {
    loadData();

    // Clean legacy insecure client-side admin flag if present
    sessionStorage.removeItem('marathon_admin_authenticated');

    const syncAdminSession = async () => {
      if (!supabase) {
        setIsAdminAuthenticated(false);
        return;
      }
      const { data } = await supabase.auth.getSession();
      const session = data?.session;
      const isAdmin = Boolean(session && session.user?.app_metadata?.role === 'admin');
      setIsAdminAuthenticated(isAdmin);
      if (isAdmin && session) {
        marathonStorage.loadAdminDashboardData(session.access_token);
      }
    };

    syncAdminSession();

    const authListener = supabase
      ? supabase.auth.onAuthStateChange((event, session) => {
          if (event === 'PASSWORD_RECOVERY') {
            setIsAdminView(true);
            setIsAdminAuthenticated(false);
            return;
          }
          if (event === 'SIGNED_OUT') {
            setIsAdminAuthenticated(false);
            marathonStorage.clearAdminMemory();
            return;
          }
          // Let AdminLogin.handleSubmit finish server /api/admin?resource=verify before switching views
          if (event === 'SIGNED_IN') {
            return;
          }
          const isAdmin = Boolean(session && session.user?.app_metadata?.role === 'admin');
          setIsAdminAuthenticated(isAdmin);
          if (isAdmin && session) {
            marathonStorage.loadAdminDashboardData(session.access_token);
          }
        })
      : null;

    // Open admin login view only on #admin or ?admin=1 or recovery redirect; #expo / #checkin opens volunteer Expo portal
    const checkHashRoute = () => {
      const hash = (window.location.hash || '').toLowerCase();
      const params = new URLSearchParams(window.location.search);
      if (hash === '#expo' || hash.startsWith('#expo?') || hash === '#checkin' || params.get('expo') === '1') {
        setIsExpoView(true);
        setIsAdminView(false);
        return;
      }
      if (
        hash === '#admin' ||
        hash.startsWith('#admin?') ||
        hash.includes('type=recovery') ||
        params.get('admin') === '1'
      ) {
        setIsExpoView(false);
        setIsAdminView(true);
      }
    };

    checkHashRoute();
    window.addEventListener('hashchange', checkHashRoute);

    const handleStorageUpdate = () => {
      loadData();
      checkHashRoute();
    };
    window.addEventListener('marathon-storage-update', handleStorageUpdate);

    return () => {
      authListener?.data.subscription.unsubscribe();
      window.removeEventListener('hashchange', checkHashRoute);
      window.removeEventListener('marathon-storage-update', handleStorageUpdate);
    };
  }, []);

  const handleBackToSite = () => {
    if (window.location.hash) {
      window.history.pushState(null, '', window.location.pathname);
    }
    setIsAdminView(false);
    setIsExpoView(false);
  };

  const handleLoginSuccess = async () => {
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) {
        await marathonStorage.loadAdminDashboardData(data.session.access_token);
      }
    }
    setIsAdminAuthenticated(true);
    setIsAdminView(true);
  };

  const handleLogout = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    marathonStorage.clearAdminMemory();
    setIsAdminAuthenticated(false);
    handleBackToSite();
  };

  const publicEvents = events.filter(e => e.status !== 'completed');
  const activeEvent = isAdminView
    ? (events.find(e => e.id === activeEventId) || events[0])
    : (publicEvents.find(e => e.id === activeEventId) || publicEvents[0]);

  // Separate Volunteer Expo Check-In Portal (#expo)
  if (isExpoView) {
    return <ExpoPortal onBackToSite={handleBackToSite} />;
  }

  // Admin View: If user requested admin, check if authenticated
  if (isAdminView) {
    if (!isAdminAuthenticated) {
      return (
        <AdminLogin
          onLoginSuccess={handleLoginSuccess}
          onBackToSite={handleBackToSite}
        />
      );
    }

    return (
      <AdminPanel
        onBackToSite={handleBackToSite}
        onLogout={handleLogout}
        activeEventId={activeEvent?.id || events[0]?.id || 'aktobe-2026'}
        onSelectEvent={(id) => setActiveEventId(id)}
      />
    );
  }

  // Fallback sponsors from events
  const allSponsors = events.find(e => e.sponsors && e.sponsors.length > 0)?.sponsors || events[0]?.sponsors || [];

  // If on public site and no active public events exist (all in archive / off-season)
  if (!activeEvent) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-red-600 selection:text-white">
        {/* Top Navbar */}
        <Navbar
          onOpenRegistration={() => {
            setSelectedDistanceId(undefined);
            setIsRegistrationOpen(true);
          }}
          onOpenResults={handleOpenResults}
          resultsUrl={marathonStorage.getResultsUrl()}
        />

        {/* Main Off-Season View */}
        <main className="space-y-24 pb-20">
          <OffSeasonView
            completedEvents={events}
            sponsors={allSponsors}
            onOpenResults={handleOpenResults}
          />
        </main>

        {/* Footer */}
        <Footer
          sponsors={allSponsors}
          onOpenDocument={(key) => setActiveDocumentKey(key)}
        />

        {/* Legal & Regulation Document Modal */}
        <DocumentModal
          isOpen={activeDocumentKey !== null}
          onClose={() => setActiveDocumentKey(null)}
          documentKey={activeDocumentKey}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-red-600 selection:text-white">
      
      {/* Top Navbar */}
      <Navbar
        onOpenRegistration={() => {
          setSelectedDistanceId(undefined);
          setIsRegistrationOpen(true);
        }}
        onOpenResults={handleOpenResults}
        resultsUrl={activeEvent?.resultsUrl || marathonStorage.getResultsUrl(activeEvent?.id)}
      />

      {/* Main Public Hero & Content Container (with continuous red-white speed stripes down to Partners & Sponsors) */}
      <main className="relative overflow-hidden bg-gradient-to-b from-slate-100 via-white to-slate-50">
        {/* Continuous Background Speed Lines (красно-белый полосатый фон) & Athletic Glows */}
        <div className="absolute inset-0 bg-speed-lines pointer-events-none opacity-80" />
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[450px] bg-red-500/10 rounded-full blur-[140px] pointer-events-none" />
        <div className="absolute top-[18%] -left-40 w-[600px] h-[600px] bg-rose-500/5 rounded-full blur-[160px] pointer-events-none" />
        <div className="absolute top-[38%] -right-40 w-[600px] h-[600px] bg-red-600/5 rounded-full blur-[160px] pointer-events-none" />
        <div className="absolute top-[62%] -left-40 w-[600px] h-[600px] bg-rose-500/5 rounded-full blur-[160px] pointer-events-none" />
        <div className="absolute top-[82%] -right-40 w-[600px] h-[600px] bg-red-600/5 rounded-full blur-[160px] pointer-events-none" />

        <div className="relative z-10">
          <HeroSection
            event={activeEvent}
            onRegisterClick={() => {
              setSelectedDistanceId(undefined);
              setIsRegistrationOpen(true);
            }}
            onExploreMapClick={() => {
              document.getElementById('map')?.scrollIntoView({ behavior: 'smooth' });
            }}
          />

          {/* Content Container */}
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-24 py-16">
            
            {/* Section 0: All Marathon Events Calendar */}
            <EventsShowcase
              events={publicEvents}
              activeEventId={activeEvent.id}
              onSelectEvent={(id) => setActiveEventId(id)}
              onOpenRegistration={(id) => {
                setActiveEventId(id);
                setSelectedDistanceId(undefined);
                setIsRegistrationOpen(true);
              }}
            />

            {/* Section 1: Distances & Pricing */}
            <section id="distances" className="scroll-mt-24">
              <DistancesGrid
                distances={activeEvent.distances}
                eventStatus={activeEvent.status}
                onSelectDistance={(distId) => {
                  setSelectedDistanceId(distId);
                  setIsRegistrationOpen(true);
                }}
              />
            </section>

            {/* Section 2: Interactive Route Map */}
            <section id="map" className="scroll-mt-24">
              <RouteMap
                distances={activeEvent.distances}
                centerCoords={activeEvent.centerCoords}
                city={activeEvent.city}
              />
            </section>

            {/* Section 3: Race Weekend Schedule */}
            <section id="schedule" className="scroll-mt-24">
              <RaceSchedule schedule={activeEvent.schedule} />
            </section>

            {/* Section 4: Public Registered Athletes / Start Protocol List */}
            <ParticipantsList
              event={activeEvent}
              onRegisterClick={() => {
                setSelectedDistanceId(undefined);
                setIsRegistrationOpen(true);
              }}
            />

            {/* Section 5: Athlete Pace & Splits Calculator */}
            <section id="calculator" className="scroll-mt-24">
              <PaceCalculator />
            </section>

          </div>
        </div>
      </main>

      {/* Footer */}
      <Footer
        sponsors={activeEvent.sponsors}
        onOpenDocument={(key) => setActiveDocumentKey(key)}
      />

      {/* Registration Modal Wizard */}
      <RegistrationModal
        isOpen={isRegistrationOpen}
        onClose={() => setIsRegistrationOpen(false)}
        event={activeEvent}
        initialDistanceId={selectedDistanceId}
        onRegistrationSuccess={() => {
          loadData();
        }}
      />

      {/* Legal & Regulation Document Modal */}
      <DocumentModal
        isOpen={activeDocumentKey !== null}
        onClose={() => setActiveDocumentKey(null)}
        documentKey={activeDocumentKey}
      />

      {/* Friendly Notice Modal when Results Link is not published yet */}
      {resultsNoticeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div className="relative w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-4">
            <div className="w-16 h-16 rounded-3xl bg-red-50 text-red-600 flex items-center justify-center mx-auto border border-red-100 shadow-md">
              <Trophy className="w-8 h-8" />
            </div>
            <div>
              <span className="text-xs uppercase font-bold text-red-600 tracking-widest block mb-1">
                Официальный хронометраж
              </span>
              <h3 className="text-xl sm:text-2xl font-black font-athletic text-slate-900">
                РЕЗУЛЬТАТЫ ЗАБЕГА
              </h3>
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                Итоговые протоколы и результаты финишеров будут опубликованы организаторами сразу после завершения забега.
              </p>
            </div>
            <button
              onClick={() => setResultsNoticeOpen(false)}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-red-600 to-rose-600 text-white font-black text-xs uppercase tracking-wider hover:from-red-500 hover:to-rose-500 transition-all shadow-lg shadow-red-500/25 cursor-pointer"
            >
              Понятно
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default App;
