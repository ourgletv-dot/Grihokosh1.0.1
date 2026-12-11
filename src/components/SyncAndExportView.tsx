import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FolderSearch,
  RefreshCw,
  Smartphone,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  Account,
  BudgetItem,
  Deposit,
  Expense,
  MonthlyBudget,
  UserWorkspace,
} from '../types/budget';
import { connectGoogleDrive, getDriveAccessToken, setDriveAccessToken } from '../firebase/config';
import { restoreBackupToFirestore } from '../firebase/budgetService';
import {
  buildFamilyBudgetBackupPayload,
  downloadDriveBackup,
  DRIVE_BACKUP_FILENAME,
  findDriveBackupFile,
  uploadDriveBackup,
  type DriveBackupFileMeta,
  type FamilyBudgetBackupPayload,
} from '../services/driveSyncService';
import { openDriveFilePicker } from '../services/drivePickerService';
import { toBnDigits } from '../utils/formatters';
import { PWAInstallButton } from './PWAInstallButton';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type { AutoDriveSyncController } from '../hooks/useAutoDriveSync';

interface SyncAndExportViewProps {
  uid: string;
  workspace: UserWorkspace | null;
  accounts: Account[];
  budgets: MonthlyBudget[];
  budgetItems: BudgetItem[];
  expenses: Expense[];
  deposits: Deposit[];
  autoSync: AutoDriveSyncController;
}

type ConfirmModalState =
  | {
      type: 'overwrite_drive';
      existingFile: DriveBackupFileMeta;
      payload: FamilyBudgetBackupPayload;
    }
  | {
      type: 'restore_backup';
      sourceLabel: string;
      backup: FamilyBudgetBackupPayload;
    }
  | null;

function formatIsoDateBn(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const formatted = d.toLocaleString('bn-BD', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return toBnDigits(formatted);
}

export function SyncAndExportView({
  uid,
  workspace,
  accounts,
  budgets,
  budgetItems,
  expenses,
  deposits,
  autoSync,
}: SyncAndExportViewProps) {
  const isOnline = useOnlineStatus();
  const [driveConnected, setDriveConnected] = useState(() => Boolean(getDriveAccessToken()));
  const [driveFile, setDriveFile] = useState<DriveBackupFileMeta | null>(null);
  const [checkingDrive, setCheckingDrive] = useState(false);
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadingKotlinZip, setDownloadingKotlinZip] = useState(false);

  const ensureDriveToken = useCallback(async (): Promise<string> => {
    const existing = getDriveAccessToken();
    if (existing) {
      setDriveConnected(true);
      return existing;
    }
    const freshToken = await connectGoogleDrive();
    setDriveConnected(true);
    return freshToken;
  }, []);

  const refreshDriveStatus = useCallback(async () => {
    const token = getDriveAccessToken();
    if (!token) {
      setDriveConnected(false);
      return;
    }
    setCheckingDrive(true);
    setErrorMsg(null);
    try {
      const found = await findDriveBackupFile(token);
      setDriveFile(found);
      setDriveConnected(true);
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        setDriveAccessToken(null);
        setDriveFile(null);
        setDriveConnected(false);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Google Drive তথ্য পরীক্ষা করা যায়নি।');
      }
    } finally {
      setCheckingDrive(false);
    }
  }, []);

  useEffect(() => {
    if (getDriveAccessToken()) {
      void refreshDriveStatus();
    }
  }, [refreshDriveStatus]);

  useEffect(() => {
    if (autoSync.lastSyncedFile) {
      setDriveFile(autoSync.lastSyncedFile);
    }
  }, [autoSync.lastSyncedFile]);

  const handleConnectDrive = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setCheckingDrive(true);
    try {
      const token = await connectGoogleDrive();
      const found = await findDriveBackupFile(token);
      setDriveConnected(true);
      setDriveFile(found);
      autoSync.notifyDriveConnected();
      setStatusMsg('Google Drive সফলভাবে সংযুক্ত হয়েছে।');
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        setDriveAccessToken(null);
        setDriveConnected(false);
        setErrorMsg('অনুগ্রহ করে Google পপ-আপে Google Drive ফাইল অ্যাক্সেসের অনুমতি (চেকবক্স) দিয়ে আবার চেষ্টা করুন।');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Google Drive সংযুক্ত করা যায়নি।');
      }
    } finally {
      setCheckingDrive(false);
    }
  };

  const handleStartUploadToDrive = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSyncingDrive(true);
    try {
      let token = await ensureDriveToken();
      let existingFile: DriveBackupFileMeta | null = null;
      try {
        existingFile = await findDriveBackupFile(token);
      } catch (err) {
        if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
          setDriveAccessToken(null);
          token = await connectGoogleDrive();
          setDriveConnected(true);
          existingFile = await findDriveBackupFile(token);
        } else {
          throw err;
        }
      }

      const payload = buildFamilyBudgetBackupPayload({
        workspace,
        accounts,
        budgets,
        budgetItems,
        expenses,
        deposits,
      });

      if (existingFile) {
        setDriveFile(existingFile);
        setConfirmModal({
          type: 'overwrite_drive',
          existingFile,
          payload,
        });
      } else {
        const created = await uploadDriveBackup(token, payload);
        setDriveFile(created);
        autoSync.markManualSyncSuccess(created);
        setStatusMsg('নতুন ব্যাকআপ ফাইল Google Drive-এ সফলভাবে সংরক্ষিত হয়েছে।');
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        setDriveAccessToken(null);
        setDriveConnected(false);
        setErrorMsg('Google Drive অ্যাক্সেসের অনুমতি পাওয়া যায়নি। অনুগ্রহ করে আবার সংযুক্ত করে চেষ্টা করুন।');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Google Drive-এ সিঙ্ক করা যায়নি।');
      }
    } finally {
      setSyncingDrive(false);
    }
  };

  const handleStartRestoreFromDrive = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSyncingDrive(true);
    try {
      let token = await ensureDriveToken();
      let existingFile: DriveBackupFileMeta | null = null;
      try {
        existingFile = await findDriveBackupFile(token);
      } catch (err) {
        if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
          setDriveAccessToken(null);
          token = await connectGoogleDrive();
          setDriveConnected(true);
          existingFile = await findDriveBackupFile(token);
        } else {
          throw err;
        }
      }

      if (!existingFile) {
        setErrorMsg('Google Drive-এ কোনো গৃহকোষ ব্যাকআপ ফাইল পাওয়া যায়নি। প্রথমে সিঙ্ক/আপলোড করুন।');
        return;
      }

      setDriveFile(existingFile);
      const backup = await downloadDriveBackup(token, existingFile.id);
      setConfirmModal({
        type: 'restore_backup',
        sourceLabel: 'Google Drive',
        backup,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        setDriveAccessToken(null);
        setDriveConnected(false);
        setErrorMsg('Google Drive অ্যাক্সেসের অনুমতি মেয়াদোত্তীর্ণ বা অসম্পূর্ণ। অনুগ্রহ করে আবার সংযুক্ত করুন।');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Google Drive থেকে ব্যাকআপ আনা যায়নি।');
      }
    } finally {
      setSyncingDrive(false);
    }
  };

  const handlePickBackupFromDrive = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSyncingDrive(true);
    try {
      let token = await ensureDriveToken();
      let picked = await openDriveFilePicker(token);
      if (!picked) {
        return;
      }

      let backup: FamilyBudgetBackupPayload;
      try {
        backup = await downloadDriveBackup(token, picked.id);
      } catch (err) {
        if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
          setDriveAccessToken(null);
          token = await connectGoogleDrive();
          setDriveConnected(true);
          backup = await downloadDriveBackup(token, picked.id);
        } else {
          throw err;
        }
      }

      setDriveFile({
        id: picked.id,
        name: picked.name,
      });
      setConfirmModal({
        type: 'restore_backup',
        sourceLabel: `Google Drive (${picked.name})`,
        backup,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        setDriveAccessToken(null);
        setDriveConnected(false);
        setErrorMsg('Google Drive ও Picker-এর অনুমতি মেয়াদোত্তীর্ণ বা অসম্পূর্ণ। অনুগ্রহ করে আবার সংযুক্ত করুন।');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Google Picker থেকে ফাইল আনা যায়নি।');
      }
    } finally {
      setSyncingDrive(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmModal) return;
    setSyncingDrive(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (confirmModal.type === 'overwrite_drive') {
        let token = await ensureDriveToken();
        let updated: DriveBackupFileMeta;
        try {
          updated = await uploadDriveBackup(
            token,
            confirmModal.payload,
            confirmModal.existingFile.id,
          );
        } catch (err) {
          if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
            setDriveAccessToken(null);
            token = await connectGoogleDrive();
            setDriveConnected(true);
            updated = await uploadDriveBackup(
              token,
              confirmModal.payload,
              confirmModal.existingFile.id,
            );
          } else {
            throw err;
          }
        }
        setDriveFile(updated);
        autoSync.markManualSyncSuccess(updated);
        setStatusMsg('Google Drive-এর ব্যাকআপ ফাইল সফলভাবে আপডেট করা হয়েছে।');
      } else {
        const result = await restoreBackupToFirestore(uid, confirmModal.backup, {
          accounts,
          budgets,
          expenses,
          deposits,
        });
        setStatusMsg(
          `${confirmModal.sourceLabel} থেকে সিঙ্ক সম্পন্ন: ${toBnDigits(result.importedBudgets)}টি বাজেট, ${toBnDigits(result.importedExpenses)}টি নতুন খরচ ও ${toBnDigits(result.importedDeposits)}টি জমা যুক্ত হয়েছে।`,
        );
      }
      setConfirmModal(null);
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        setDriveAccessToken(null);
        setDriveConnected(false);
        setErrorMsg('Google Drive অ্যাক্সেস পুনরায় অনুমোদন করা প্রয়োজন। অনুগ্রহ করে আবার সংযুক্ত করুন।');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'অপারেশনটি সম্পন্ন করা যায়নি।');
      }
      setConfirmModal(null);
    } finally {
      setSyncingDrive(false);
    }
  };

  const triggerBlobOrApkDownload = (blob: Blob, filename: string) => {
    const win = window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    };
    const isWebViewApk =
      win.Capacitor?.isNativePlatform?.() === true ||
      /;\s*wv\)/i.test(window.navigator.userAgent);

    if (isWebViewApk) {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      const nav = navigator as Navigator & {
        canShare?: (data: { files: File[] }) => boolean;
      };
      if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
        void nav.share({ files: [file], title: filename }).catch(() => undefined);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') return;
        const a = document.createElement('a');
        a.href = reader.result;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      };
      reader.readAsDataURL(blob);
      return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  };

  const handleDownloadLocalJson = () => {
    const payload = buildFamilyBudgetBackupPayload({
      workspace,
      accounts,
      budgets,
      budgetItems,
      expenses,
      deposits,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    triggerBlobOrApkDownload(
      blob,
      `grihakosh-backup-${new Date().toISOString().slice(0, 10)}.json`,
    );
  };

  const triggerZipBlobDownload = (buffer: ArrayBuffer) => {
    const blob = new Blob([buffer], { type: 'application/zip' });
    triggerBlobOrApkDownload(blob, 'grihakosh-editable-code.zip');
  };

  const isValidZipBuffer = (buffer: ArrayBuffer): boolean => {
    const bytes = new Uint8Array(buffer);
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  };

  const handleDownloadSourceZip = async () => {
    if (downloadingZip) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setDownloadingZip(true);
    try {
      const response = await fetch(`/grihakosh-editable-code.zip?v=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`সার্ভার থেকে ফাইল পাওয়া যায়নি (${response.status})।`);
      }
      const buffer = await response.arrayBuffer();
      if (!isValidZipBuffer(buffer)) {
        throw new Error('সঠিক ZIP ফাইল পাওয়া যায়নি। পেজটি রিলোড করে আবার চেষ্টা করুন।');
      }
      triggerZipBlobDownload(buffer);
      setStatusMsg('Editable Source Code (.zip) ডাউনলোড শুরু হয়েছে।');
    } catch (err) {
      try {
        const cachedRes = await fetch('/grihakosh-editable-code.zip');
        if (cachedRes.ok) {
          const buffer = await cachedRes.arrayBuffer();
          if (isValidZipBuffer(buffer)) {
            triggerZipBlobDownload(buffer);
            setStatusMsg('Editable Source Code (.zip) ডাউনলোড শুরু হয়েছে।');
            return;
          }
        }
      } catch {
        // Ignore cache fallback error and surface original error
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Editable Source Code ফাইল ডাউনলোড করা যায়নি।',
      );
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleDownloadKotlinZip = async () => {
    if (downloadingKotlinZip) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setDownloadingKotlinZip(true);
    const filename = 'grihakosh-kotlin-android.zip';
    try {
      const response = await fetch(`/${filename}?v=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`সার্ভার থেকে ফাইল পাওয়া যায়নি (${response.status})।`);
      }
      const buffer = await response.arrayBuffer();
      if (!isValidZipBuffer(buffer)) {
        throw new Error('সঠিক ZIP ফাইল পাওয়া যায়নি। পেজটি রিলোড করে আবার চেষ্টা করুন।');
      }
      triggerBlobOrApkDownload(new Blob([buffer], { type: 'application/zip' }), filename);
      setStatusMsg('Kotlin Android Studio প্রজেক্ট (.zip) ডাউনলোড শুরু হয়েছে।');
    } catch (err) {
      try {
        const cachedRes = await fetch(`/${filename}`);
        if (cachedRes.ok) {
          const buffer = await cachedRes.arrayBuffer();
          if (isValidZipBuffer(buffer)) {
            triggerBlobOrApkDownload(new Blob([buffer], { type: 'application/zip' }), filename);
            setStatusMsg('Kotlin Android Studio প্রজেক্ট (.zip) ডাউনলোড শুরু হয়েছে।');
            return;
          }
        }
      } catch {
        // Ignore cache fallback error and surface original error
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Kotlin Android প্রজেক্ট ফাইল ডাউনলোড করা যায়নি।',
      );
    } finally {
      setDownloadingKotlinZip(false);
    }
  };

  const handleUploadLocalJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<FamilyBudgetBackupPayload>;
      if (
        parsed.app !== 'grihakosh-family-budget' ||
        !Array.isArray(parsed.accounts) ||
        !Array.isArray(parsed.budgets) ||
        !Array.isArray(parsed.expenses)
      ) {
        throw new Error('ফাইলটি সঠিক গৃহকোষ JSON ব্যাকআপ নয়।');
      }
      setConfirmModal({
        type: 'restore_backup',
        sourceLabel: 'লোকাল JSON ফাইল',
        backup: parsed as FamilyBudgetBackupPayload,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'JSON ফাইল পড়া যায়নি।');
    }
  };

  const appOriginUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyUrl = async () => {
    if (!appOriginUrl) return;
    try {
      await navigator.clipboard.writeText(appOriginUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="flex items-start gap-2.5 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Google Drive Synchronization */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#CCFBF1]/70 text-[#0F766E] flex items-center justify-center shrink-0">
                <Cloud className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Google Drive Synchronization</h2>
                <p className="text-xs text-slate-500">
                  আপনার বাজেট, অ্যাকাউন্ট ও খরচের সম্পূর্ণ ডাটাবেজ Google Drive-এ সিঙ্ক ও ব্যাকআপ রাখুন
                </p>
              </div>
            </div>

            {driveConnected && (
              <button
                type="button"
                onClick={() => void refreshDriveStatus()}
                disabled={checkingDrive}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingDrive ? 'animate-spin' : ''}`} />
                রিফ্রেশ
              </button>
            )}
          </div>

          <div className="p-4 sm:p-5 space-y-5">
            {/* Local Data Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-center">
              <div>
                <div className="text-xs text-slate-500">অ্যাকাউন্ট</div>
                <div className="text-base font-mono font-bold tabular-nums text-slate-900">
                  {toBnDigits(accounts.length)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">মাসিক বাজেট</div>
                <div className="text-base font-mono font-bold tabular-nums text-slate-900">
                  {toBnDigits(budgets.length)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">দৈনিক খরচ</div>
                <div className="text-base font-mono font-bold tabular-nums text-slate-900">
                  {toBnDigits(expenses.length)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">আয় / জমা</div>
                <div className="text-base font-mono font-bold tabular-nums text-slate-900">
                  {toBnDigits(deposits.length)}
                </div>
              </div>
            </div>

            {!isOnline && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 leading-relaxed">
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  অফলাইন মোড চালু আছে — ইন্টারনেট সংযোগ ফিরলে Google Drive সিঙ্ক ব্যবহার করতে পারবেন। আপনার সব হিসাব ডিভাইসে নিরাপদে সংরক্ষিত আছে এবং নিচে অফলাইন JSON ব্যাকআপ নিতে পারবেন।
                </span>
              </div>
            )}

            {!driveConnected ? (
              <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-3 text-center">
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Google Drive-এ ফাইল সংরক্ষণ ও সিঙ্ক করতে আপনার Google অ্যাকাউন্ট দিয়ে একবার অনুমতি নিশ্চিত করুন।
                </p>
                <button
                  type="button"
                  onClick={() => void handleConnectDrive()}
                  disabled={checkingDrive || !isOnline}
                  className="inline-flex items-center justify-center gap-2.5 px-5 py-2.5 text-sm font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-60 rounded-xl transition-colors cursor-pointer shadow-xs"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  <span>
                    {checkingDrive ? 'সংযোগ করা হচ্ছে...' : 'Sign in with Google & Connect Drive'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">
                      ফাইলের নাম: <span className="font-mono">{DRIVE_BACKUP_FILENAME}</span>
                    </span>
                    <span className="text-emerald-700 font-semibold">Google Drive সংযুক্ত</span>
                  </div>
                  <div className="text-slate-500">
                    সর্বশেষ সিঙ্ক:{' '}
                    {driveFile ? formatIsoDateBn(driveFile.modifiedTime) : 'এখনো কোনো ফাইল আপলোড হয়নি'}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={syncingDrive || !isOnline}
                    onClick={() => void handleStartUploadToDrive()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D9488] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                  >
                    <CloudUpload className="w-4 h-4 shrink-0" />
                    <span>{syncingDrive ? 'সিঙ্ক হচ্ছে...' : 'Drive-এ আপলোড / সিঙ্ক করুন'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={syncingDrive || !isOnline}
                    onClick={() => void handleStartRestoreFromDrive()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#0F766E] bg-[#CCFBF1]/60 hover:bg-[#CCFBF1] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                  >
                    <CloudDownload className="w-4 h-4 shrink-0" />
                    <span>Drive থেকে রিস্টোর করুন</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={syncingDrive || !isOnline}
                  onClick={() => void handlePickBackupFromDrive()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                >
                  <FolderSearch className="w-4 h-4 shrink-0 text-[#0F766E]" />
                  <span>Google Picker দিয়ে Drive ফাইল বেছে নিন</span>
                </button>
              </div>
            )}

            {/* Auto Synchronization Option (Daily after 11:00 PM) */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-[#0F766E] flex items-center justify-center shrink-0 mt-0.5">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      Auto Synchronization
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      প্রতিদিন রাত ১১:০০ (11 PM)-এর পর স্বয়ংক্রিয়ভাবে Google Drive-এ সিঙ্ক হবে
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSync.settings.enabled}
                  aria-label="Auto Synchronization চালু বা বন্ধ করুন"
                  onClick={() => autoSync.toggleAutoSync(!autoSync.settings.enabled)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:ring-offset-1 ${
                    autoSync.settings.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-xs ${
                      autoSync.settings.enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="pl-10 text-xs space-y-1.5">
                {!autoSync.settings.enabled ? (
                  <p className="text-slate-500">
                    বন্ধ আছে — চালু করলে প্রতিদিন রাত ১১:০০-এর পর স্বয়ংক্রিয়ভাবে ব্যাকআপ আপডেট হবে।
                  </p>
                ) : autoSync.autoSyncing ? (
                  <p className="text-[#0F766E] font-medium flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                    অটো সিঙ্ক চলছে...
                  </p>
                ) : autoSync.pendingNeedReconnect || (!driveConnected && autoSync.settings.lastStatus === 'auth_required') ? (
                  <div className="space-y-1.5">
                    <p className="text-amber-700 font-medium">
                      রাত ১১টার পরের অটো সিঙ্ক অপেক্ষমাণ — Google Drive সংযুক্ত করলেই স্বয়ংক্রিয় সিঙ্ক সম্পন্ন হবে।
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleConnectDrive()}
                      disabled={checkingDrive}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#0F766E] bg-white border border-[#0F766E]/30 hover:bg-[#CCFBF1]/40 rounded-lg cursor-pointer"
                    >
                      Google Drive সংযুক্ত করে সিঙ্ক করুন
                    </button>
                  </div>
                ) : autoSync.settings.lastStatus === 'error' && autoSync.settings.lastError ? (
                  <p className="text-red-700">
                    সর্বশেষ অটো সিঙ্ক ত্রুটি: {autoSync.settings.lastError}
                  </p>
                ) : (
                  <div className="space-y-1 text-slate-600">
                    <p className="text-emerald-700 font-medium">
                      {autoSync.isCurrentCycleSynced
                        ? 'চালু আছে · আজ রাত ১১:০০-এর পরের অটো সিঙ্ক সম্পন্ন হয়েছে'
                        : new Date().getHours() >= 23
                        ? 'চালু আছে · পরবর্তী অটো সিঙ্ক আগামীকাল রাত ১১:০০-এর পর'
                        : 'চালু আছে · পরবর্তী অটো সিঙ্ক আজ রাত ১১:০০-এর পর'}
                    </p>
                    {autoSync.settings.lastSyncedAt && (
                      <p className="text-slate-500">
                        সর্বশেষ অটো সিঙ্ক: {formatIsoDateBn(autoSync.settings.lastSyncedAt)}
                      </p>
                    )}
                    {!driveConnected && (
                      <p className="text-slate-500">
                        অটো সিঙ্ক স্বয়ংক্রিয়ভাবে চলতে Google Drive সংযুক্ত রাখুন।
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Offline JSON Backup */}
            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                চাইলে ফোনে অফলাইন JSON ব্যাকআপ ফাইলও সংরক্ষণ বা রিস্টোর করতে পারেন:
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadLocalJson}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  JSON ডাউনলোড
                </button>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  JSON থেকে রিস্টোর
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => void handleUploadLocalJson(e)}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* Editable Source Code & Mobile App / APK Guide */}
        <section className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <FileCode2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Editable Source Code ফাইল</h2>
                <p className="text-xs text-slate-500">
                  সম্পূর্ণ React, TypeScript, Tailwind ও Firebase কোড ডাউনলোড করে এডিট করুন
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              নিচের বাটনে ক্লিক করলে পুরো অ্যাপের এডিটেবল প্রজেক্ট ফাইল (<span className="font-mono">.zip</span>) ডাউনলোড হবে। আপনার কম্পিউটারে আনজিপ করে <span className="font-mono">npm install</span> এবং <span className="font-mono">npm run dev</span> চালিয়ে যেকোনো পরিবর্তন করতে পারবেন।
            </p>

            <button
              type="button"
              onClick={() => void handleDownloadSourceZip()}
              disabled={downloadingZip}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>
                {downloadingZip
                  ? 'Source Code প্রস্তুত হচ্ছে...'
                  : 'Editable Source Code (.zip) ডাউনলোড করুন'}
              </span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#CCFBF1]/70 text-[#0F766E] flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Android মোবাইল অ্যাপ ও APK</h2>
                <p className="text-xs text-slate-500">
                  সরাসরি ফোনে ইনস্টল অথবা Android APK তৈরির পদ্ধতি
                </p>
              </div>
            </div>

            <PWAInstallButton variant="sidebar" />

            <button
              type="button"
              onClick={() => void handleDownloadKotlinZip()}
              disabled={downloadingKotlinZip}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D9488] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>
                {downloadingKotlinZip
                  ? 'Kotlin Android প্রজেক্ট প্রস্তুত হচ্ছে...'
                  : 'Kotlin Android Studio প্রজেক্ট (.zip) ডাউনলোড করুন'}
              </span>
            </button>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs text-slate-600 leading-relaxed">
              <p className="font-semibold text-slate-800">ডাউনলোডযোগ্য .apk ফাইল সম্পর্কে:</p>
              <p>
                এই ওয়েব সার্ভারটিতে Android SDK ও Gradle না থাকায় এখান থেকে সরাসরি সাইন করা <span className="font-mono">.apk</span> বাইনারি তৈরি করা সম্ভব নয়। তবে দুটি সহজ উপায়ে আপনার ফোনে অ্যাপটি ব্যবহার বা <span className="font-mono">.apk</span> তৈরি করতে পারবেন:
              </p>
              <ol className="list-decimal list-inside space-y-1">
                <li>
                  <strong>তাৎক্ষণিক ইনস্টল (PWA):</strong> Android Chrome মেনু থেকে <em>Install app</em> / <em>Add to Home screen</em> চাপলে এটি সরাসরি অ্যাপ আইকনসহ পূর্ণাঙ্গ মোবাইল অ্যাপ হিসেবে চলবে।
                </li>
                <li>
                  <strong>PWABuilder দিয়ে APK:</strong> নিচের অ্যাপ URL কপি করে <a href="https://www.pwabuilder.com" target="_blank" rel="noopener noreferrer" className="text-[#0F766E] font-semibold hover:underline">pwabuilder.com</a>-এ পেস্ট করলে Android <span className="font-mono">.apk</span> প্যাকেজ ডাউনলোড করতে পারবেন।
                </li>
              </ol>

              {appOriginUrl && (
                <div className="pt-2 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={appOriginUrl}
                    aria-label="অ্যাপ URL"
                    className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-white border border-slate-300 rounded-lg text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedUrl ? 'কপি হয়েছে' : 'কপি'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Mandatory Confirmation Dialog for Drive Overwrite or Data Restore */}
      {confirmModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900">
                {confirmModal.type === 'overwrite_drive'
                  ? 'Google Drive ব্যাকআপ আপডেট নিশ্চিত করুন'
                  : `${confirmModal.sourceLabel} থেকে ডাটা রিস্টোর নিশ্চিত করুন`}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {confirmModal.type === 'overwrite_drive' ? (
              <div className="text-xs sm:text-sm text-slate-600 space-y-2 leading-relaxed">
                <p>
                  Google Drive-এ পূর্বের <span className="font-mono text-slate-800">{confirmModal.existingFile.name}</span> ফাইলটি (সর্বশেষ আপডেট: {formatIsoDateBn(confirmModal.existingFile.modifiedTime)}) নতুন তথ্য দিয়ে আপডেট করা হবে।
                </p>
                <p className="text-xs text-slate-500">
                  এতে {toBnDigits(confirmModal.payload.accounts.length)}টি অ্যাকাউন্ট, {toBnDigits(confirmModal.payload.budgets.length)}টি বাজেট এবং {toBnDigits(confirmModal.payload.expenses.length)}টি খরচ সংরক্ষিত হবে।
                </p>
              </div>
            ) : (
              <div className="text-xs sm:text-sm text-slate-600 space-y-2 leading-relaxed">
                <p>
                  <strong>{confirmModal.sourceLabel}</strong>-এর ব্যাকআপ (তারিখ: {formatIsoDateBn(confirmModal.backup.syncedAt)}) আপনার অ্যাকাউন্টে যুক্ত ও আপডেট করা হবে।
                </p>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
                  <div>পরিবার: {confirmModal.backup.workspace?.familyName || '—'}</div>
                  <div>
                    অ্যাকাউন্ট: {toBnDigits(confirmModal.backup.accounts.length)}টি · বাজেট:{' '}
                    {toBnDigits(confirmModal.backup.budgets.length)}টি · খরচ:{' '}
                    {toBnDigits(confirmModal.backup.expenses.length)}টি
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={syncingDrive}
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={syncingDrive}
                onClick={() => void handleConfirmAction()}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D9488] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {syncingDrive
                  ? 'সম্পন্ন হচ্ছে...'
                  : confirmModal.type === 'overwrite_drive'
                  ? 'নিশ্চিত ও আপডেট করুন'
                  : 'রিস্টোর নিশ্চিত করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
