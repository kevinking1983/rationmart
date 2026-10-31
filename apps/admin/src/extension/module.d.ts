// The module next.config.ts provides: a built-in extension's src/index.tsx, or none.ts.
declare module "@ration/console-extension" {
  const extension: import("./types").ConsoleExtension;
  export default extension;
}
