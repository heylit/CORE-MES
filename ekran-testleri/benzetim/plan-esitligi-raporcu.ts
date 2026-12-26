import type { TestOlayi } from './plan-esitligi.ts';

// Test koşucusunun olaylarını satır başına bir JSON olarak verir; `plan-esitligi.ts` bunları koşu kaydına yazar.
export default async function* raporcu(olaylar: AsyncIterable<TestOlayi>): AsyncGenerator<string> {
  for await (const o of olaylar) {
    if (o.type !== 'test:pass' && o.type !== 'test:fail') continue;
    const { name, skip, todo, details } = o.data;
    const e = details?.error;
    yield `${JSON.stringify({ type: o.type, data: { name, skip, todo, details: { duration_ms: details?.duration_ms, type: details?.type, ...(e === undefined ? {} : { error: { message: e.message, ...(e.cause === undefined ? {} : { cause: { message: e.cause.message } }) } }) } } })}\n`;
  }
}
