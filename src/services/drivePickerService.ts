export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType?: string;
  url?: string;
}

interface GooglePickerDocument {
  id?: string;
  name?: string;
  mimeType?: string;
  url?: string;
}

interface GooglePickerCallbackData {
  action?: string;
  docs?: GooglePickerDocument[];
}

interface GooglePickerInstance {
  setVisible: (visible: boolean) => void;
}

interface GooglePickerBuilder {
  addView: (view: unknown) => GooglePickerBuilder;
  setOAuthToken: (token: string) => GooglePickerBuilder;
  setCallback: (cb: (data: GooglePickerCallbackData) => void) => GooglePickerBuilder;
  setOrigin: (origin: string) => GooglePickerBuilder;
  setLocale: (locale: string) => GooglePickerBuilder;
  setTitle: (title: string) => GooglePickerBuilder;
  build: () => GooglePickerInstance;
}

interface GoogleDocsView {
  setMimeTypes: (mimeTypes: string) => GoogleDocsView;
  setIncludeFolders: (include: boolean) => GoogleDocsView;
}

declare global {
  interface Window {
    gapi?: {
      load: (
        apiName: string,
        options:
          | (() => void)
          | {
              callback?: () => void;
              onerror?: () => void;
              timeout?: number;
              ontimeout?: () => void;
            },
      ) => void;
    };
    google?: {
      picker?: {
        PickerBuilder: new () => GooglePickerBuilder;
        DocsView: new (viewId?: string) => GoogleDocsView;
        ViewId: {
          DOCS: string;
        };
        Action: {
          PICKED: string;
          CANCEL: string;
        };
      };
    };
  }
}

let pickerLoadPromise: Promise<void> | null = null;

export function loadGooglePickerApi(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('ব্রাউজার পরিবেশ পাওয়া যায়নি।'));
  }

  if (window.google?.picker) {
    return Promise.resolve();
  }

  if (pickerLoadPromise) {
    return pickerLoadPromise;
  }

  pickerLoadPromise = new Promise<void>((resolve, reject) => {
    const loadPickerModule = () => {
      if (!window.gapi?.load) {
        pickerLoadPromise = null;
        reject(new Error('Google API ক্লায়েন্ট লোড করা যায়নি।'));
        return;
      }
      window.gapi.load('picker', {
        callback: () => {
          if (window.google?.picker) {
            resolve();
          } else {
            pickerLoadPromise = null;
            reject(new Error('Google Picker মডিউল পাওয়া যায়নি।'));
          }
        },
        onerror: () => {
          pickerLoadPromise = null;
          reject(new Error('Google Picker লোড করতে সমস্যা হয়েছে।'));
        },
        timeout: 10000,
        ontimeout: () => {
          pickerLoadPromise = null;
          reject(new Error('Google Picker লোড হতে বেশি সময় লাগছে।'));
        },
      });
    };

    if (window.gapi?.load) {
      loadPickerModule();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://apis.google.com/js/api.js"]',
    );
    if (existingScript) {
      existingScript.addEventListener('load', loadPickerModule, { once: true });
      existingScript.addEventListener(
        'error',
        () => {
          pickerLoadPromise = null;
          reject(new Error('Google API স্ক্রিপ্ট লোড করা যায়নি।'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = loadPickerModule;
    script.onerror = () => {
      pickerLoadPromise = null;
      reject(new Error('Google API স্ক্রিপ্ট লোড করা যায়নি।'));
    };
    document.head.appendChild(script);
  });

  return pickerLoadPromise;
}

export async function openDriveFilePicker(
  accessToken: string,
): Promise<PickedDriveFile | null> {
  await loadGooglePickerApi();

  const pickerNs = window.google?.picker;
  if (!pickerNs) {
    throw new Error('Google Picker প্রস্তুত নয়।');
  }

  const pickerOrigin =
    window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0
      ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
      : window.location.origin;

  return new Promise<PickedDriveFile | null>((resolve) => {
    const jsonView = new pickerNs.DocsView(pickerNs.ViewId.DOCS)
      .setIncludeFolders(true)
      .setMimeTypes('application/json');

    const picker = new pickerNs.PickerBuilder()
      .setTitle('গৃহকোষ ব্যাকআপ ফাইল নির্বাচন করুন')
      .addView(jsonView)
      .addView(pickerNs.ViewId.DOCS)
      .setOAuthToken(accessToken)
      .setOrigin(pickerOrigin)
      .setLocale('bn')
      .setCallback((data: GooglePickerCallbackData) => {
        if (data.action === pickerNs.Action.PICKED && data.docs && data.docs.length > 0) {
          const docItem = data.docs[0];
          if (docItem.id) {
            resolve({
              id: docItem.id,
              name: docItem.name || 'backup.json',
              mimeType: docItem.mimeType,
              url: docItem.url,
            });
            return;
          }
        }
        if (data.action === pickerNs.Action.CANCEL || data.action === pickerNs.Action.PICKED) {
          resolve(null);
        }
      })
      .build();

    picker.setVisible(true);
  });
}
