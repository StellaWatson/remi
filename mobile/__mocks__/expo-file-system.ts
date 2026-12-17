// Jest stand-in for expo-file-system's File/Paths API, backed by a Map.
export const files = new Map<string, Uint8Array>();

export const Paths = { cache: { uri: 'file:///cache/' } };

export class File {
  uri: string;
  constructor(dir: { uri: string }, name: string) {
    this.uri = `${dir.uri}${name}`;
  }
  get exists() {
    return files.has(this.uri);
  }
  write(bytes: Uint8Array) {
    files.set(this.uri, bytes);
  }
}
