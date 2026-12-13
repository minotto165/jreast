/** 依存を増やさない簡易レートリミッタ（プロセス内・固定ウィンドウ） */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const WINDOW = 60_000;
const LIMIT = 120;

export function allow(namespace: string, key: string): boolean {
	const now = Date.now();
	const id = `${namespace}:${key}`;
	const b = buckets.get(id);
	if (!b || b.resetAt <= now) {
		buckets.set(id, { count: 1, resetAt: now + WINDOW });
		if (buckets.size > 5000) {
			for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
		}
		return true;
	}
	if (b.count >= LIMIT) return false;
	b.count++;
	return true;
}
