/** Look-editor state belongs to the signed-in account and this tab, not to the device. */
export function readLookTab(key: string) {
  try { return sessionStorage.getItem('cc-look.' + key); } catch { return null; }
}
export function writeLookTab(key: string, value: string) {
  try { sessionStorage.setItem('cc-look.' + key, value); } catch { /* Tab storage disabled. */ }
}
let generation = 0;
export const lookTabGeneration = () => generation;

export function clearLookTab() {
  generation++;
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith('cc-look.')) sessionStorage.removeItem(key);
    }
  } catch { /* Tab storage disabled. */ }
}
export function ownLookTab(account: string) {
  const previous = readLookTab('account');
  if (previous !== account) {
    clearLookTab();
    writeLookTab('account', account);
  }
}
