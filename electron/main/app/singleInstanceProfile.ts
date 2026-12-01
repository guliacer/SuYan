type SingleInstanceApp = {
  setPath(name: "userData", value: string): void;
  requestSingleInstanceLock(): boolean;
};

/** Portable profiles must not all contend for the old default AppData lock. */
export function acquireSingleInstanceForProfile(app: SingleInstanceApp, userDataPath: string): boolean {
  app.setPath("userData", userDataPath);
  return app.requestSingleInstanceLock();
}
