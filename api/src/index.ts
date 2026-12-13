import { app } from './app';

/**
 * Bun で動かすときのエントリ。web と Android アプリの両方から使う想定。
 */
export default { port: Number(process.env.PORT ?? 8787), fetch: app.fetch };
