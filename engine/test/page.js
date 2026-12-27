const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const toText = (bytes) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
window.run = ({ script, files }) =>
  new Promise((done, fail) => {
    const worker = new Worker('/worker.js');
    worker.onerror = (event) => fail(new Error(event.message));
    worker.onmessage = ({ data }) => {
      worker.terminate();
      done({ ...data, files: Object.fromEntries(Object.entries(data.files).map(([name, bytes]) => [name, toText(bytes)])) });
    };
    worker.postMessage({ script, files: Object.fromEntries(Object.entries(files).map(([name, text]) => [name, toBytes(text)])) });
  });
