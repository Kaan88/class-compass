/** Look-editor state belongs to the signed-in account and this tab, not to the device. */
export function readLookTab(key: string) {
  try { return sessionStorage.getItem('cc-look.' + key); } catch { return null; }
}
export function writeLookTab(key: string, value: string) {
  try { claimLookTab(); sessionStorage.setItem('cc-look.' + key, value); } catch { /* Tab storage disabled. */ }
}
/** The signed-in account, in memory: only an account that keeps something in the tab is named there. */
let owner: string | null = null;
/** Call before anything is kept under `cc-look.`; a reload then knows whose it is. */
export function claimLookTab() {
  if (owner !== null) sessionStorage.setItem('cc-look.account', owner);
}
let generation = 0;
export const lookTabGeneration = () => generation;

export function clearLookTab() {
  generation++;
  owner = null;
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith('cc-look.')) sessionStorage.removeItem(key);
    }
  } catch { /* Tab storage disabled. */ }
}
export function ownLookTab(account: string) {
  // Nothing kept and nobody in memory (a new page): clear as well, in case something was left without a name.
  if ((readLookTab('account') ?? owner) !== account) clearLookTab();
  owner = account;
}
