/** A page that embeds the editor can replace what the browser would normally do. */
interface Host {
  saveFile(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  loadExample(): Promise<ArrayBuffer>;
}
declare global { interface Window { veyraHost?: Host } }

export async function saveFile(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  if (window.veyraHost) return window.veyraHost.saveFile(name, bytes);
  const url = URL.createObjectURL(new Blob([bytes], { type: /\.json$/.test(name) ? 'application/json' : 'application/zip' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function loadExample(): Promise<ArrayBuffer> {
  if (window.veyraHost) return window.veyraHost.loadExample();
  const response = await fetch('./example.veyra.zip');
  if (!response.ok) throw new Error('The example could not be loaded');
  return response.arrayBuffer();
}
