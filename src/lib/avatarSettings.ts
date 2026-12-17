export const LOAD_PROFILE_PICTURES_STORAGE_KEY = 'hinotr_load_profile_pictures';
export const AVATAR_SETTINGS_CHANGED_EVENT = 'hinotr:avatar-settings-changed';

export function loadProfilePicturesSetting(): boolean {
  try {
    const raw = localStorage.getItem(LOAD_PROFILE_PICTURES_STORAGE_KEY);
    if (raw === null) return true; // デフォルトはオン（読み込み）
    return raw === 'true';
  } catch {
    return true;
  }
}

export function saveProfilePicturesSetting(enabled: boolean): void {
  try {
    localStorage.setItem(LOAD_PROFILE_PICTURES_STORAGE_KEY, String(enabled));
  } catch {}

  try {
    window.dispatchEvent(
      new CustomEvent<boolean>(AVATAR_SETTINGS_CHANGED_EVENT, { detail: enabled })
    );
  } catch {}
}
