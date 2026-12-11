import type {
  Account,
  BudgetItem,
  CurrencyCode,
  Deposit,
  Expense,
  MonthlyBudget,
  UserWorkspace,
} from '../types/budget';

export const DRIVE_BACKUP_FILENAME = 'grihakosh-family-budget-sync.json';

export interface DriveBackupFileMeta {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
}

export interface FamilyBudgetBackupPayload {
  app: 'grihakosh-family-budget';
  version: 1;
  syncedAt: string;
  workspace: {
    familyName: string;
    currency: CurrencyCode;
  };
  accounts: Omit<Account, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  budgets: Omit<MonthlyBudget, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  budgetItems: Omit<BudgetItem, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  expenses: Omit<Expense, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  deposits: Omit<Deposit, 'ownerId' | 'createdAt'>[];
}

export function buildFamilyBudgetBackupPayload(params: {
  workspace: UserWorkspace | null;
  accounts: Account[];
  budgets: MonthlyBudget[];
  budgetItems: BudgetItem[];
  expenses: Expense[];
  deposits: Deposit[];
}): FamilyBudgetBackupPayload {
  return {
    app: 'grihakosh-family-budget',
    version: 1,
    syncedAt: new Date().toISOString(),
    workspace: {
      familyName: params.workspace?.familyName || 'আমার পরিবার',
      currency: params.workspace?.currency || 'BDT',
    },
    accounts: params.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      accountType: a.accountType,
      balance: a.balance,
      initialBalance: a.initialBalance,
    })),
    budgets: params.budgets.map((b) => ({
      id: b.id,
      monthKey: b.monthKey,
      totalLimit: b.totalLimit,
      categoryLimits: b.categoryLimits,
      notes: b.notes,
    })),
    budgetItems: params.budgetItems.map((item) => ({
      id: item.id,
      monthKey: item.monthKey,
      categoryKey: item.categoryKey,
      nodeId: item.nodeId,
      parentId: item.parentId,
      level: item.level,
      name: item.name,
      limit: item.limit,
      ...(typeof item.hidden === 'boolean' ? { hidden: item.hidden } : {}),
    })),
    expenses: params.expenses.map((ex) => ({
      id: ex.id,
      accountId: ex.accountId,
      accountName: ex.accountName,
      category: ex.category,
      ...(ex.categoryName ? { categoryName: ex.categoryName } : {}),
      ...(ex.subCategoryId ? { subCategoryId: ex.subCategoryId } : {}),
      ...(ex.subCategoryName ? { subCategoryName: ex.subCategoryName } : {}),
      ...(ex.subSubCategoryId ? { subSubCategoryId: ex.subSubCategoryId } : {}),
      ...(ex.subSubCategoryName ? { subSubCategoryName: ex.subSubCategoryName } : {}),
      amount: ex.amount,
      date: ex.date,
      monthKey: ex.monthKey,
      title: ex.title,
      location: ex.location,
      member: ex.member,
    })),
    deposits: params.deposits.map((dep) => ({
      id: dep.id,
      accountId: dep.accountId,
      accountName: dep.accountName,
      amount: dep.amount,
      source: dep.source,
      date: dep.date,
      monthKey: dep.monthKey,
    })),
  };
}

async function throwDriveHttpError(res: Response, fallbackMessage: string): Promise<never> {
  if (res.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }

  let details = '';
  let reason = '';
  let status = '';
  try {
    const errJson = (await res.json()) as {
      error?: {
        status?: string;
        message?: string;
        errors?: { reason?: string }[];
      };
    };
    details = errJson.error?.message || '';
    status = errJson.error?.status || '';
    reason = errJson.error?.errors?.[0]?.reason || '';
  } catch {
    // Ignore non-JSON error body
  }

  if (
    res.status === 403 &&
    (reason === 'insufficientPermissions' ||
      status === 'PERMISSION_DENIED' ||
      details.toLowerCase().includes('insufficient') ||
      details.toLowerCase().includes('scope'))
  ) {
    if (reason === 'accessNotConfigured' || details.includes('has not been used in project')) {
      throw new Error('এই প্রজেক্টে Google Drive API সক্রিয় নেই। অনুগ্রহ করে একটু পর আবার চেষ্টা করুন।');
    }
    throw new Error('DRIVE_AUTH_EXPIRED');
  }

  throw new Error(`${fallbackMessage} (${res.status}${details ? `: ${details}` : ''})`);
}

export async function findDriveBackupFile(
  accessToken: string,
): Promise<DriveBackupFileMeta | null> {
  const query = encodeURIComponent(
    `name='${DRIVE_BACKUP_FILENAME}' and trashed=false`,
  );
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime%20desc&pageSize=5`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    await throwDriveHttpError(res, 'Google Drive ফাইল খুঁজতে সমস্যা হয়েছে');
  }

  const data = (await res.json()) as { files?: DriveBackupFileMeta[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function uploadDriveBackup(
  accessToken: string,
  payload: FamilyBudgetBackupPayload,
  existingFileId?: string,
): Promise<DriveBackupFileMeta> {
  const jsonContent = JSON.stringify(payload, null, 2);

  if (existingFileId) {
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=media&fields=id,name,modifiedTime,size`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: jsonContent,
      },
    );
    if (!res.ok) {
      await throwDriveHttpError(res, 'Google Drive ফাইল আপডেট করা যায়নি');
    }
    return (await res.json()) as DriveBackupFileMeta;
  }

  const boundary = `grihakosh_${Date.now()}`;
  const metadata = JSON.stringify({
    name: DRIVE_BACKUP_FILENAME,
    mimeType: 'application/json',
    description: 'গৃহকোষ পারিবারিক বাজেট ও খরচের সিঙ্ক ব্যাকআপ ফাইল',
  });

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonContent,
    `--${boundary}--`,
  ].join('\r\n');

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    },
  );

  if (!res.ok) {
    await throwDriveHttpError(res, 'Google Drive-এ ফাইল আপলোড করা যায়নি');
  }
  return (await res.json()) as DriveBackupFileMeta;
}

export async function downloadDriveBackup(
  accessToken: string,
  fileId: string,
): Promise<FamilyBudgetBackupPayload> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  if (!res.ok) {
    await throwDriveHttpError(res, 'Google Drive থেকে ব্যাকআপ নামানো যায়নি');
  }

  const parsed = (await res.json()) as Partial<FamilyBudgetBackupPayload>;
  if (
    parsed.app !== 'grihakosh-family-budget' ||
    !Array.isArray(parsed.accounts) ||
    !Array.isArray(parsed.budgets) ||
    !Array.isArray(parsed.expenses)
  ) {
    throw new Error('Google Drive-এর ফাইলটি সঠিক গৃহকোষ ব্যাকআপ ফরম্যাটে নেই।');
  }

  return parsed as FamilyBudgetBackupPayload;
}
