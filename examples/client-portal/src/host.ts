declare const __AGO_DEMO_ACCOUNTS__: number;
export const meta = (name: string) =>
  document.querySelector<HTMLMetaElement>('meta[name="ago-' + name + '"]')
    ?.content;
export const brand = {
  name: meta("name") || "AGO",
  logo: meta("logo") || "/ago-logo.png",
  icon: meta("icon") || "/sparkle_dark.svg",
  color: meta("color"),
};
const sessionPath = meta("session");
export const sessionURL = sessionPath
  ? new URL(sessionPath, location.origin)
  : null;
if (sessionURL && sessionURL.origin !== location.origin)
  throw Error("Session URL must be same-origin");
export const demoAccounts = sessionURL ? 0 : __AGO_DEMO_ACCOUNTS__;
export const anonymous =
  !sessionURL && !demoAccounts && meta("mode") === "anonymous";
export const loginURL = meta("login") || "/login";
export const demoAccountKey = "ago-demo-account";
export function resetPage() {
  window.history.replaceState(null, "", "/");
  window.location.replace("/");
}
export function changeAccount(subject: string) {
  sessionStorage.setItem(demoAccountKey, subject);
  resetPage();
}
