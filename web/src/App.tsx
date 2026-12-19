import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Disc3 } from 'lucide-react';
import { PassphraseGate } from './components/auth/PassphraseGate';
import { MobileNav } from './components/layout/MobileNav';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { EQPanel } from './components/player/EQPanel';
import { NowPlaying } from './components/player/NowPlaying';
import { PlayerBar } from './components/player/PlayerBar';
import { QueueDrawer } from './components/player/QueueDrawer';
import { InstallBanner } from './components/pwa/InstallBanner';
import { useMediaSession } from './lib/hooks/useMediaSession';
import { useShortcuts } from './lib/hooks/useShortcuts';
import { Home } from './routes/Home';
import { Library } from './routes/Library';
import { Playlist } from './routes/Playlist';
import { Search } from './routes/Search';
import { Stats } from './routes/Stats';
import { Video } from './routes/Video';
import { usePlayerStore } from './store/player';
import { useUiStore } from './store/ui';

function AuthenticatedDeck() {
  useMediaSession();
  useShortcuts();
  const hasQueue = usePlayerStore((s) => s.queue.length > 0);

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-[#0a0a0a] text-zinc-100 flex">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <TopBar />
          <main
            id="main-scroll"
            className={`flex-1 overflow-y-auto p-4 lg:p-8 ${
              hasQueue ? 'pb-40 lg:pb-28' : 'pb-24 lg:pb-8'
            }`}
          >
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/search" element={<Search />} />
              <Route path="/library" element={<Library />} />
              <Route path="/playlist/:id" element={<Playlist />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="/video" element={<Video />} />
              <Route path="/video/:videoId" element={<Video />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
        <QueueDrawer />
        <EQPanel />
        <NowPlaying />
        <InstallBanner />
        <PlayerBar />
        <MobileNav />
      </div>
    </BrowserRouter>
  );
}

export function App() {
  const { authStatus, initAuth, refreshHealth, setOnline } = useUiStore();

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void refreshHealth();
    };
    const onOffline = () => {
      setOnline(false);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void refreshHealth();
    void initAuth();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [initAuth, refreshHealth, setOnline]);

  if (authStatus === 'checking') {
    return (
      <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center text-zinc-400">
        <div className="flex items-center gap-3 text-sm">
          <Disc3 className="h-5 w-5 text-[#1ed760] animate-spin" />
          <span>Connecting to deck...</span>
        </div>
      </div>
    );
  }

  if (authStatus === 'locked') {
    return <PassphraseGate />;
  }

  return <AuthenticatedDeck />;
}

export default App;
