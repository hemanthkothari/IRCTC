import type { MessageType, ExtensionMessage, ExtensionResponse } from '../types';

/**
 * Send a message to the service worker and return the typed response.
 * Wraps chrome.runtime.sendMessage for popup ↔ service-worker communication.
 */
export async function sendMessage<T = unknown>(
  type: MessageType,
  payload?: unknown,
): Promise<ExtensionResponse<T>> {
  const message: ExtensionMessage = { type, payload };
  try {
    const response = await chrome.runtime.sendMessage(message);
    return response as ExtensionResponse<T>;
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown messaging error',
    };
  }
}

/**
 * Convenience helpers for common message types.
 */
export const messaging = {
  deriveKey: (passphrase: string) =>
    sendMessage('DERIVE_KEY', { passphrase }),

  lock: () => sendMessage('LOCK'),

  getProfile: (id: string) =>
    sendMessage('GET_PROFILE', { id }),

  listProfiles: () =>
    sendMessage('LIST_PROFILES'),

  saveProfile: (profile: unknown, isNew = false) =>
    sendMessage('SAVE_PROFILE', { profile, isNew }),

  deleteProfile: (id: string) =>
    sendMessage('DELETE_PROFILE', { id }),

  setDefaultProfile: (id: string) =>
    sendMessage('SET_DEFAULT_PROFILE', { id }),

  getSettings: () => sendMessage('GET_SETTINGS'),

  saveSettings: (settings: unknown) =>
    sendMessage('SAVE_SETTINGS', { settings }),

  getDebugLog: () => sendMessage('GET_DEBUG_LOG'),

  exportDebugLog: () => sendMessage('EXPORT_DEBUG_LOG'),

  checkStorage: () => sendMessage('CHECK_STORAGE'),

  exportProfiles: (password?: string) =>
    sendMessage('EXPORT_PROFILES', { password }),

  importProfiles: (data: string, password?: string) =>
    sendMessage('IMPORT_PROFILES', { data, password }),
};
