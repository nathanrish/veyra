/** The built player, as text, keyed by file name. Made by the plugin in vite.config.ts. */
declare module 'virtual:veyra-player' {
  const files: Record<string, string>;
  export default files;
}
