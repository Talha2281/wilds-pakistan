import { Suspense, lazy, useEffect, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PasswordRecoveryModal } from './components/PasswordRecoveryModal';
import { AuthAccount, loadActiveAccount } from './data/auth';
import { useLanguage } from './data/i18n';
import { normalizeGameMode } from './data/records';
import { LandingPage } from './pages/LandingPage';
import { GameMode } from './types/game';

const GamePage = lazy(() =>
  import('./pages/GamePage').then((m) => ({ default: m.GamePage })),
);

function isGameRoute(pathname: string): boolean {
  return /\/game\/?(index\.html)?$/i.test(pathname);
}

function getInitialPresetMode(): GameMode {
  try {
    const params = new URLSearchParams(window.location.search);
    const m = params.get('mode');
    if (m) return normalizeGameMode(m);
  } catch {
    // ignore
  }
  return 'wild_life';
}

function getInitialDailyFlag(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('daily') === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const [lang] = useLanguage();
  const [onGame, setOnGame] = useState<boolean>(() => isGameRoute(window.location.pathname));
  const [presetMode, setPresetMode] = useState<GameMode>(() => getInitialPresetMode());
  const [presetDaily, setPresetDaily] = useState<boolean>(() => getInitialDailyFlag());

  const [account, setAccount] = useState<AuthAccount | null>(() => loadActiveAccount());
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authPrompt, setAuthPrompt] = useState('');

  useEffect(() => {
    const onPop = () => {
      setOnGame(isGameRoute(window.location.pathname));
      setPresetMode(getInitialPresetMode());
      setPresetDaily(getInitialDailyFlag());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const performNavigateToGame = (mode?: GameMode, opts?: { daily?: boolean }) => {
    const chosenMode = mode ?? 'wild_life';
    const isDaily = Boolean(opts?.daily);
    setPresetMode(chosenMode);
    setPresetDaily(isDaily);
    const base = window.location.pathname.replace(/\/(index\.html)?$/i, '/');
    const qs = new URLSearchParams();
    if (mode) qs.set('mode', mode);
    if (isDaily) qs.set('daily', '1');
    const queryStr = qs.toString();
    const gameUrl = `${base.endsWith('/game/') ? base : `${base}game/`}${
      queryStr ? `?${queryStr}` : ''
    }`;
    window.history.pushState({}, '', gameUrl);
    setOnGame(true);
    window.scrollTo(0, 0);
  };

  // Guests can jump directly into gameplay with zero forced sign-up gate
  const requestNavigateToGame = (mode?: GameMode, opts?: { daily?: boolean }) => {
    performNavigateToGame(mode, opts);
  };

  const navigateToHome = () => {
    const homeUrl = window.location.pathname.replace(/\/game\/?(index\.html)?$/i, '/');
    window.history.pushState({}, '', homeUrl || '/');
    setOnGame(false);
    window.scrollTo(0, 0);
  };

  const handleAuthChange = (next: AuthAccount | null) => {
    setAccount(next);
    if (next) {
      setShowAuthModal(false);
      setAuthPrompt('');
    }
  };

  const openAuthModal = (customPrompt?: string) => {
    setAuthPrompt(typeof customPrompt === 'string' ? customPrompt : '');
    setShowAuthModal(true);
  };

  return (
    <>
      {onGame ? (
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm font-semibold text-emerald-300">
              Loading 3D Wilderness...
            </div>
          }
        >
          <GamePage
            account={account}
            onOpenAuth={() => openAuthModal('Create a free account or sign in to save your score, coins & XP.')}
            initialMode={presetMode}
            initialDaily={presetDaily}
            onNavigateHome={navigateToHome}
          />
        </Suspense>
      ) : (
        <LandingPage
          account={account}
          onOpenAuth={() => openAuthModal()}
          onNavigateGame={requestNavigateToGame}
        />
      )}

      <PasswordRecoveryModal />
      {showAuthModal && (
        <AuthModal
          account={account}
          promptMessage={authPrompt || undefined}
          allowClose
          onPlayAsGuest={() => {
            setShowAuthModal(false);
            setAuthPrompt('');
            if (!onGame) {
              performNavigateToGame();
            }
          }}
          onAuthChange={handleAuthChange}
          onClose={() => {
            setShowAuthModal(false);
            setAuthPrompt('');
          }}
        />
      )}

      <OfflineIndicator lang={lang} />
    </>
  );
}
