/**
 * Minimal logger. Routed through one module so that later phases can add a
 * ring buffer for the on-device debug screen without touching call sites.
 *
 * Never log credentials, tokens, precise coordinates, or audio transcripts.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';

function emit(level: Level, scope: string, message: string, detail?: unknown) {
  if (!__DEV__ && level === 'debug') return;
  const line = `[${scope}] ${message}`;
  if (level === 'error') console.error(line, detail ?? '');
  else if (level === 'warn') console.warn(line, detail ?? '');
  else console.log(line, detail ?? '');
}

export const logger = {
  debug: (scope: string, msg: string, detail?: unknown) => emit('debug', scope, msg, detail),
  info: (scope: string, msg: string, detail?: unknown) => emit('info', scope, msg, detail),
  warn: (scope: string, msg: string, detail?: unknown) => emit('warn', scope, msg, detail),
  error: (scope: string, msg: string, detail?: unknown) => emit('error', scope, msg, detail),
};
