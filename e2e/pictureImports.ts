/**
 * Specs run in plain Node, without Vite. A spec that imports client code (`sound-loudness.spec.ts` reads
 * the theme registry) would stop the whole suite at an imported picture ("Unknown file extension
 * .webp"). Here such an import gives the file's address as a string, as Vite does in the app.
 * Import this from the Playwright config: it is evaluated in the runner and in every worker before a spec.
 */
import { registerHooks } from 'node:module';

const PICTURE = /\.(?:webp|png|jpe?g|svg)$/u;

registerHooks({
  load(url, context, nextLoad) {
    if (!PICTURE.test(new URL(url).pathname)) return nextLoad(url, context);
    return { format: 'module', source: `export default ${JSON.stringify(url)};`, shortCircuit: true };
  },
});
