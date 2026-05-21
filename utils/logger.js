const LOG_LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
const level = process.env.LOG_LEVEL || 'info';

const shouldLog = (lvl) => (LOG_LEVELS[lvl] || 0) <= (LOG_LEVELS[level] || 2);

const format = (lvl, msg, meta) => {
  const ts = new Date().toISOString();
  const metaStr = meta ? ` ${JSON.stringify(meta)}` : '';
  return `[${ts}] [${lvl.toUpperCase()}] ${msg}${metaStr}`;
};

module.exports = {
  error: (msg, meta) => shouldLog('error') && console.error(format('error', msg, meta)),
  warn: (msg, meta) => shouldLog('warn') && console.warn(format('warn', msg, meta)),
  info: (msg, meta) => shouldLog('info') && console.info(format('info', msg, meta)),
  debug: (msg, meta) => shouldLog('debug') && console.debug(format('debug', msg, meta)),
};
