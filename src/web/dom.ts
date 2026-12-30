/** Small DOM, persistence and download utilities for the browser application. */

export const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
export const pct = (value: number, digits = 0): string => `${(value * 100).toFixed(digits)}%`;
export const number = (value: number, digits = 1): string =>
  Number.isFinite(value) ? value.toFixed(digits) : '—';
export function element<T extends HTMLElement = HTMLElement>(
  root: ParentNode,
  selector: string,
): T {
  const result = root.querySelector<T>(selector);
  if (!result) throw new Error(`Missing interface element ${selector}`);
  return result;
}
export function listen(
  root: ParentNode,
  selector: string,
  handler: (event: Event) => void,
  type = 'click',
): void {
  root.querySelectorAll(selector).forEach((node) => node.addEventListener(type, handler));
}
export function downloadJson(filename: string, data: unknown): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function readJsonFile(input: HTMLInputElement): Promise<unknown> {
  const file = input.files?.[0];
  if (!file) throw new Error('Select a JSON file.');
  return JSON.parse(await file.text());
}
export function loadLocal<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
export function saveLocal(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function pageUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;
}
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export function setText(root: ParentNode, selector: string, message: string): void {
  const node = root.querySelector(selector);
  if (node) node.textContent = message;
}
