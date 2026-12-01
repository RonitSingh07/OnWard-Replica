import legacy from 'url/';
export * from 'url/';
const URLClass = globalThis.URL;
const Params = globalThis.URLSearchParams;
export { URLClass as URL, Params as URLSearchParams };
export const fileURLToPath = (value) => new URLClass(String(value)).pathname;
export const pathToFileURL = (value) => new URLClass(`file://${value}`);
export default { ...legacy, URL: URLClass, URLSearchParams: Params, fileURLToPath, pathToFileURL };
