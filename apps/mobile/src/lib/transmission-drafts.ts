import * as SecureStore from 'expo-secure-store';

/**
 * A transmission being written, kept on this device only (the iOS Keychain, Android's encrypted
 * storage), as the website keeps its drafts in the browser: nothing leaves Solar before it is sent.
 * Removed once sent, or when the volunteer discards it.
 */
export type TransmissionDraft = {
  problematic: string;
  observations: string;
  info: string;
  categories: string[];
};

// SecureStore keys take letters, digits, ".", "-" and "_"
const key = (channelId: string) => `transmission-draft.${channelId.replace(/[^A-Za-z0-9._-]/g, '_')}`;

export async function loadDraft(channelId: string): Promise<TransmissionDraft | null> {
  try {
    const raw = await SecureStore.getItemAsync(key(channelId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<TransmissionDraft>;
    return {
      problematic: typeof d.problematic === 'string' ? d.problematic : '',
      observations: typeof d.observations === 'string' ? d.observations : '',
      info: typeof d.info === 'string' ? d.info : '',
      categories: Array.isArray(d.categories) ? d.categories.filter((c): c is string => typeof c === 'string') : [],
    };
  } catch {
    return null;
  }
}

export async function saveDraft(channelId: string, draft: TransmissionDraft): Promise<void> {
  const empty = !draft.problematic.trim() && !draft.observations.trim() && !draft.info.trim() && !draft.categories.length;
  try {
    if (empty) await SecureStore.deleteItemAsync(key(channelId));
    else await SecureStore.setItemAsync(key(channelId), JSON.stringify(draft));
  } catch {
    // The draft is a convenience: writing goes on without it
  }
}

export async function deleteDraft(channelId: string): Promise<void> {
  await SecureStore.deleteItemAsync(key(channelId)).catch(() => undefined);
}
