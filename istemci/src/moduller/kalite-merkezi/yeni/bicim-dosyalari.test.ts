// Bir ekran kaldırılınca biçim dosyasını içe alan tek satır da gidebilir; dosya durur, onu kullanan belge biçimsiz basılır.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { expect, test } from 'vitest';

const KOK = join(import.meta.dirname, '..');
const dosyalar = readdirSync(KOK, { recursive: true, encoding: 'utf8' }).map((d) => join(KOK, d));

test('Kalite Merkezi\'nin her biçim dosyasını bir ekran yükler', () => {
  const yuklenen = new Set(dosyalar.filter((d) => /\.tsx?$/.test(d) && !d.includes('.test.')).flatMap((d) => [...readFileSync(d, 'utf8').matchAll(/^import '(\.[^']+\.css)';$/gm)].map((m) => normalize(join(dirname(d), m[1]!)))));
  expect(dosyalar.filter((d) => d.endsWith('.css') && !yuklenen.has(d))).toEqual([]);
});

test('form belgesi biçimini kendi yükler', () => {
  expect(readFileSync(join(KOK, 'yeni/formlar/FormBelgesi.tsx'), 'utf8')).toContain('import \'./formlar.css\';');
});
