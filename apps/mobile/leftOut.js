// What the phone app's JavaScript leaves out, as nothing in the app calls it (21 December, the
// smaller app). metro.config.js puts an empty file in its place; the web preview keeps it all.
//
// Sentry's rules are its own, from @sentry/react-native/metro, written again here because those
// look for forward slashes: on Windows they left out only half, and the app crashed as it opened.

/** Server code inside @sentry/core: web frameworks, databases and AI clients. */
const SENTRY_SERVER = /\/(mcp-server|integrations\/(http|express|postgresjs|requestdata|consola|spanStreaming)|tracing\/(vercel-ai|openai|anthropic-ai|google-genai|langchain|langgraph)|utils\/ai)(\/|\.js|$)/;

/** Whether the file that `name` points to, imported by the file at `origin`, is left out. */
function isLeftOut(origin, name) {
    const from = origin.replaceAll('\\', '/');
    // Zod's error messages in some 60 languages. English, the one it uses, is a file of its own.
    if (from.includes('/zod/v4/') && name === '../locales/index.js') return true;
    // Recording and replaying a browser page, and a feedback form for websites. @sentry/browser
    // calls the form's package as it loads, so the files that do go with it.
    if (/^@sentry(-internal)?\/(replay|feedback)/.test(name)) return true;
    if (from.includes('/@sentry/browser/') && /\/feedback(Sync|Async)/.test(name)) return true;
    return from.includes('/@sentry/core/') && SENTRY_SERVER.test(name);
}

module.exports = { isLeftOut };
