import React, { useState, useEffect } from 'react';
import { HomeScreen } from './components/HomeScreen';
import { SearchScreen } from './components/SearchScreen';
import { LibraryScreen } from './components/LibraryScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { MiniPlayer } from './components/MiniPlayer';
import { BottomNavBar } from './components/BottomNavBar';
import { FullScreenPlayer } from './components/FullScreenPlayer';
import { BottomSheetMenu } from './components/BottomSheetMenu';
import { AppLoadingScreen } from './components/AppLoadingScreen';
import { CompulsoryAuthScreen } from './components/CompulsoryAuthScreen';
import { GoogleAuthModal } from './components/GoogleAuthModal';
import { UpdateModal, UpdateInfo } from './components/UpdateModal';
import { AlbumDetailsView } from './components/AlbumDetailsView';
import { ArtistDetailsView } from './components/ArtistDetailsView';
import { QueueDrawer } from './components/QueueDrawer';
import { useMobilePlayerStore } from './store/useMobilePlayerStore';
import { useAuthStore } from './store/useAuthStore';
import { api } from './services/api';
import { MelodyxMedia } from './services/melodyxNativeMedia';

export const App: React.FC = () => {
  const { currentTab, selectedAlbum, selectedArtist, toastMessage, reloadUserScopedData } = useMobilePlayerStore();
  const { isAuthenticated, token, user, updateUser } = useAuthStore();
  const [isIntroLoading, setIsIntroLoading] = useState(true);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);

  useEffect(() => {
    reloadUserScopedData();
  }, [user?.id]);

  useEffect(() => {
    if (token) {
      api
        .getCurrentUser(token)
        .then(refreshedUser => {
          if (refreshedUser && refreshedUser.email) {
            updateUser(refreshedUser);
          }
        })
        .catch(() => {});
    }
  }, [token]);

  useEffect(() => {
    const timer = setTimeout(() => setIsIntroLoading(false), 1100);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const checkUpdatesOnStart = async () => {
      try {
        let currentVer = '2.2.0';
        let currentCode = 3;
        try {
          const verInfo = await MelodyxMedia.getAppVersion();
          if (verInfo && verInfo.versionName) {
            currentVer = verInfo.versionName;
            currentCode = Number(verInfo.versionCode) || 3;
          }
        } catch (e) { }

        const res = await api.checkForUpdates(currentVer, currentCode);
        if (res && res.isUpdateAvailable) {
          setUpdateInfo(res);
        }
      } catch (e) { }
    };

    const timer = setTimeout(checkUpdatesOnStart, 2000);
    return () => clearTimeout(timer);
  }, []);

  // Native Android Hardware Back Navigation Integration
  useEffect(() => {
    const handleBack = (): boolean => {
      const state = useMobilePlayerStore.getState();

      if (state.isOptionsMenuOpen) {
        state.closeOptionsMenu();
        return true;
      }

      if (state.isQueueOpen) {
        state.setQueueOpen(false);
        return true;
      }

      if (state.isFullScreenOpen) {
        state.setFullScreenOpen(false);
        return true;
      }

      if (state.selectedAlbum) {
        state.closeAlbum();
        return true;
      }

      if (state.selectedArtist) {
        state.closeArtist();
        return true;
      }

      if (state.selectedPlaylist) {
        state.setSelectedPlaylist(null);
        return true;
      }

      if (state.currentTab !== 'home') {
        state.setCurrentTab('home');
        return true;
      }

      return false;
    };

    (window as any).__handleHardwareBack = handleBack;

    const onBackButton = (e: Event) => {
      if (handleBack()) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    document.addEventListener('backbutton', onBackButton);
    window.addEventListener('popstate', onBackButton);

    return () => {
      document.removeEventListener('backbutton', onBackButton);
      window.removeEventListener('popstate', onBackButton);
      delete (window as any).__handleHardwareBack;
    };
  }, []);

  if (isIntroLoading) {
    return <AppLoadingScreen />;
  }

  if (!isAuthenticated) {
    return <CompulsoryAuthScreen />;
  }

  return (
    <div className="flex flex-col h-full w-full max-w-md mx-auto bg-[#0A0A0C] text-white overflow-hidden select-none relative shadow-2xl">
      {/* Global Non-Intrusive Toast Banner */}
      {toastMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full bg-white text-black text-xs font-extrabold shadow-2xl border border-white/20 animate-fadeIn pointer-events-none">
          {toastMessage}
        </div>
      )}

      {/* Active Screen Tab / Album or Artist Detail View inside main stage */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
        {selectedAlbum ? (
          <AlbumDetailsView />
        ) : selectedArtist ? (
          <ArtistDetailsView />
        ) : (
          <>
            {currentTab === 'home' && <HomeScreen />}
            {currentTab === 'search' && <SearchScreen />}
            {currentTab === 'library' && <LibraryScreen />}
            {currentTab === 'settings' && <SettingsScreen />}
          </>
        )}
      </div>

      {/* Floating Mini Player & Bottom Nav */}
      <MiniPlayer />
      <BottomNavBar />

      {/* Full-Screen Player & Queue Drawer */}
      <FullScreenPlayer />
      <QueueDrawer />

      {/* Bottom Sheet Menu */}
      <BottomSheetMenu />

      {/* Global Google Authentication Gate Modal */}
      <GoogleAuthModal />

      {/* In-App Release Update Modal */}
      <UpdateModal updateInfo={updateInfo} onClose={() => setUpdateInfo(null)} />
    </div>
  );
};

export default App;
