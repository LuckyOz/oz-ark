// Mock @tauri-apps/api for Vitest
export const invoke = vi.fn().mockResolvedValue(null);
export const getVersion = vi.fn().mockResolvedValue("0.0.0-test");
export const homeDir = vi.fn().mockResolvedValue("/home/test");
export const join = vi.fn(async (...parts: string[]) => parts.join("/"));
export const listen = vi.fn().mockResolvedValue(() => {});
export const event = {
  listen,
  emit: vi.fn(),
};
export function mockInvoke(command: string, result: unknown) {
  invoke.mockImplementation(async (cmd: string) => {
    if (cmd === command) return result;
    return null;
  });
}
