export const taskKeys = {
  /** Server task list (filter=all; the UI splits it into buckets). */
  all: ['tasks'] as const,
  /** Pending offline mutations, read from SQLite. */
  queue: ['tasks', 'queue'] as const,
};
