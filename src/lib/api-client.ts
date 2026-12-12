/**
 * Thin typed client for internal Next.js API routes.
 * Keeps raw `fetch('/api/...')` and JSON/timeout error handling out of UI pages.
 */

export interface ApiResponse<T = any> {
  ok: boolean;
  status: number;
  data: T;
}

export async function apiJson<T = any>(
  url: string,
  init?: RequestInit
): Promise<ApiResponse<T>> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (res.status === 504 || text.includes('504 Gateway Time-out')) {
      throw new Error(
        'El servidor tardó más del tiempo límite de conexión (504 Gateway Timeout). El escaneo de facturas puede haberse completado o continuar en curso en el servidor.'
      );
    }
    throw new Error(`Error inesperado del servidor (${res.status}): ${text.slice(0, 150)}`);
  }
  return { ok: res.ok, status: res.status, data: data as T };
}

export function postJson<T = any>(url: string, body: unknown): Promise<ApiResponse<T>> {
  return apiJson<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export const settingsApi = {
  get: () => apiJson<{ success: boolean; settings?: any; error?: string }>('/api/settings'),
  save: (payload: Record<string, any>) =>
    postJson<{ success: boolean; settings?: any; error?: string }>('/api/settings', payload),
  testSmtp: (payload: Record<string, any>) =>
    postJson<{ success: boolean; message: string; error?: string }>('/api/settings/test-smtp', payload),
  testImap: (payload: Record<string, any>) =>
    postJson<{ success: boolean; message: string; mailboxes?: string[]; error?: string }>('/api/settings/test-imap', payload),
};

export const inboxApi = {
  getFolders: () => apiJson<{ success: boolean; folders?: string[]; message?: string; error?: string }>('/api/inbox/folders'),
  detectFolders: (payload: Record<string, any>) =>
    postJson<{ success: boolean; folders?: string[]; message?: string; error?: string }>('/api/inbox/folders', payload),
  sync: (payload: Record<string, any> = {}) =>
    postJson<{ success: boolean; invoicesCreated?: any[]; folderScanned?: string; message?: string; errors?: string[]; error?: string }>('/api/inbox/sync', payload),
};

export const authApi = {
  me: () => apiJson<{ authenticated?: boolean; user?: any }>('/api/auth/me'),
  listUsers: () => apiJson<{ success: boolean; users?: any[]; error?: string }>('/api/auth/users'),
  createUser: (payload: { username: string; password: string }) =>
    postJson<{ success: boolean; message: string; error?: string }>('/api/auth/users', payload),
  deleteUser: (username: string) =>
    apiJson<{ success: boolean; message: string; error?: string }>('/api/auth/users', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username }),
    }),
  changeCredentials: (payload: Record<string, any>) =>
    postJson<{ success: boolean; username?: string; message?: string; error?: string }>('/api/auth/change-credentials', payload),
};

export const invoicesApi = {
  ocr: (formData: FormData) =>
    apiJson<{ success: boolean; data?: any; fileInfo?: any; isAiError?: boolean; error?: string }>(
      '/api/invoices/ocr',
      { method: 'POST', body: formData }
    ),
  create: (payload: Record<string, any>) =>
    postJson<{ success: boolean; invoice?: any; isDuplicate?: boolean; duplicateWarning?: any; error?: string }>(
      '/api/invoices',
      payload
    ),
};
