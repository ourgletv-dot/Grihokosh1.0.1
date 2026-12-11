import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

interface OfflineIndicatorProps {
  hasPendingWrites?: boolean;
}

export function OfflineIndicator({ hasPendingWrites = false }: OfflineIndicatorProps) {
  const isOnline = useOnlineStatus();
  const [justSynced, setJustSynced] = useState(false);
  const wasOfflineOrPendingRef = useRef(false);

  useEffect(() => {
    if (!isOnline || hasPendingWrites) {
      wasOfflineOrPendingRef.current = true;
      setJustSynced(false);
      return;
    }

    if (wasOfflineOrPendingRef.current) {
      wasOfflineOrPendingRef.current = false;
      setJustSynced(true);
      const timer = window.setTimeout(() => {
        setJustSynced(false);
      }, 3000);
      return () => window.clearTimeout(timer);
    }
  }, [isOnline, hasPendingWrites]);

  if (!isOnline) {
    return (
      <div
        role="status"
        className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 left-4 right-4 sm:right-auto z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white border border-amber-700 shadow-sm"
      >
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        <span>
          {hasPendingWrites
            ? 'অফলাইন মোড — পরিবর্তন ডিভাইসে সংরক্ষিত (অনলাইনে সিঙ্ক হবে)'
            : 'অফলাইন মোড — সংরক্ষিত ডাটা ব্যবহৃত হচ্ছে'}
        </span>
      </div>
    );
  }

  if (hasPendingWrites) {
    return (
      <div
        role="status"
        className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 left-4 right-4 sm:right-auto z-50 flex items-center gap-2 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-medium text-white border border-[#0D9488] shadow-sm"
      >
        <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
        <span>অনলাইন — অফলাইন ডাটা ক্লাউডে সিঙ্ক হচ্ছে...</span>
      </div>
    );
  }

  if (justSynced) {
    return (
      <div
        role="status"
        className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 left-4 right-4 sm:right-auto z-50 flex items-center gap-2 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white border border-emerald-800 shadow-sm"
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>সকল অফলাইন ডাটা ক্লাউডে সিঙ্ক হয়েছে</span>
      </div>
    );
  }

  return null;
}
