// Jest stand-in for expo-audio (native). Players finish only when a test says so.
type Listener = (status: { didJustFinish: boolean }) => void;

export const players: MockPlayer[] = [];

export class MockPlayer {
  uri: string;
  listeners: Listener[] = [];
  play = jest.fn();
  pause = jest.fn();
  remove = jest.fn();
  constructor(uri: string) {
    this.uri = uri;
  }
  addListener(_event: string, listener: Listener) {
    this.listeners.push(listener);
    return { remove: jest.fn() };
  }
  /** Test helper: pretend playback reached the end. */
  finish() {
    this.listeners.forEach((listener) => listener({ didJustFinish: true }));
  }
}

export const createAudioPlayer = jest.fn((uri: string) => {
  const player = new MockPlayer(uri);
  players.push(player);
  return player;
});

export const setAudioModeAsync = jest.fn(async () => undefined);
