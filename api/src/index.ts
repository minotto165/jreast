import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { proxy } from './routes/proxy';
import { routes } from './routes/routes';
import { suggest } from './routes/suggest';
import { trip } from './routes/trip';

/**
 * JR東日本アプリの API を集約するサーバ。
 * web（サンプル実装）と Android アプリの両方から使う想定。
 */
const app = new Hono();

app.use('*', logger());
app.use('*', cors({ origin: '*' }));

app.get('/health', (c) => c.json({ ok: true }));
app.route('/v1/routes', routes);
app.route('/v1/suggest', suggest);
app.route('/v1/trip', trip);
app.route('/v1/proxy', proxy);

app.notFound((c) => c.json({ error: 'not found' }, 404));
app.onError((err, c) => c.json({ error: String(err) }, 500));

export default { port: Number(process.env.PORT ?? 8787), fetch: app.fetch };
