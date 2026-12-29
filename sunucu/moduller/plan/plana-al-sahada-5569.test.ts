import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isler, kokpit, SIMDI, type Kokpit, type Op } from './kokpit-taslagi-ortak.test.ts';

// 5569: taslakta plandan çıkarılıp yeniden plana alınan emrin operasyonu sahada başlar ya da biter, ardından ortak plan değişir. Gerçek motorla; veriler uydurmadır.
const emrinIsleri = (k: Kokpit, job: string): Op[] => Object.values(k.gorunum().plan.ops).filter((z) => z.job === job).sort((a, b) => a.S - b.S);
const baskasiYazar = (k: Kokpit, job: string, yon: string): void => { k.ortakYaz({ ...k.ortak(), w: { ...k.ortak().w, yonEmir: { [job]: yon } } }); };
async function hazirla(tohum: number, fason = false) {
  const k = await kokpit(tohum, { fason }), l = isler(k.gorunum()).filter((z) => z.S > SIMDI + 24);
  const x = l.find((z) => emrinIsleri(k, z.job).length > 1 && emrinIsleri(k, z.job)[0]!.id === z.id && (!fason || emrinIsleri(k, z.job)[1]!.fas === 1));
  const baska = l.find((z) => z.job !== x?.job);
  if (x === undefined || baska === undefined) return null;
  const hepsi = emrinIsleri(k, x.job).map((z) => z.id);
  for (const komut of [{ tur: 'plandan-cikar', emirler: [x.job] }, { tur: 'plana-al', emirId: x.job, tezgah: x.m, baslangic: x.S + 8 }] as const) {
    const s = k.yaz(komut as Parameters<Kokpit['yaz']>[0]);
    if (typeof s !== 'object' || s === null) return null;
  }
  await k.diz(); assert.deepEqual(k.hatalar(), []);
  return { k, x, baska, hepsi };
}
async function ornekler(ilk: number, n: number, fason = false) {
  const l = [];
  for (let tohum = ilk; tohum < ilk + 30 && l.length < n; tohum++) { const o = await hazirla(tohum, fason); if (o !== null) l.push(o); }
  assert.equal(l.length, n);
  return l;
}
const planaAlUyarisi = (k: Kokpit): string => { const i = k.satirlar().findIndex((s) => s.komut.tur === 'plana-al'); return k.oku().uyarilar[i] ?? ''; };
// Yalnız dizme satırı "yeniden dizin" diyebilir; dizince hepsi temizdir.
const yalnizDizme = (k: Kokpit): void => { const s = k.satirlar(); assert.ok(k.oku().hatalar.every((h, i) => h === null || s[i]!.komut.tur === 'diz'), JSON.stringify(k.hatalar())); };

describe('Kokpit: yeniden plana alınan emir sahada başlayınca (5569)', () => {
  test('ilk operasyon başlar ve başkası ilgisiz değiştirir: satır hata vermez, kalan operasyonlar planda kalır, Uygula yazar; sonraki değişiklikte de öyle', async () => {
    for (const { k, x, baska, hepsi } of await ornekler(9500, 4)) {
      k.sahada(x.id, { m: x.m, S: SIMDI + 0.1, n: 0, A: 8, kalan: 60 });
      for (const yon of ['ileri', 'geri']) {
        baskasiYazar(k, baska.job, yon); yalnizDizme(k);
        await k.diz(['*']); assert.deepEqual(k.hatalar(), []);
        assert.match(planaAlUyarisi(k), /sahada başladı \(.+\); plana alırken seçilen yer kullanılmadı, kalan operasyonların yerini plan bulur\.$/);
        assert.deepEqual(emrinIsleri(k, x.job).map((z) => z.id).sort(), [...hepsi].sort(), 'hiçbir operasyon plandan düşmez');
        const ilk = k.gorunum().plan.ops[x.id]!; assert.equal(ilk.act, 1);
        assert.equal(k.gorunum().locks[x.id], undefined, 'başlayan iş eski seçilen yere kilitlenmez');
      }
      assert.equal(k.uygula().durum, 'yaz');
    }
  });

  test('ilk operasyon biter: kalan operasyonlar planda kalır; emrin hepsi biterse satır yalnız bunu söyler', async () => {
    for (const { k, x, baska, hepsi } of await ornekler(9600, 3)) {
      k.sahada(x.id, 'bitti'); baskasiYazar(k, baska.job, 'ileri'); yalnizDizme(k);
      await k.diz(['*']); assert.deepEqual(k.hatalar(), []);
      assert.match(planaAlUyarisi(k), /sahada bitti; plana alırken seçilen yer kullanılmadı/);
      for (const id of hepsi) if (id !== x.id) assert.ok(k.gorunum().plan.ops[id] !== undefined, `${id} planda`);
      assert.equal(k.uygula().durum, 'yaz');
      for (const id of hepsi) k.sahada(id, 'bitti');
      baskasiYazar(k, baska.job, 'geri'); yalnizDizme(k);
      assert.match(planaAlUyarisi(k), /sahada bitti; bu değişikliğin hükmü kalmadı\.$/);
    }
  });

  test('sonraki operasyon fasondaysa ve ilk operasyon biterse: fason ve arkası planda kalır', async () => {
    for (const { k, x, baska, hepsi } of await ornekler(9800, 3, true)) {
      k.sahada(x.id, 'bitti'); baskasiYazar(k, baska.job, 'ileri'); yalnizDizme(k);
      await k.diz(['*']); assert.deepEqual(k.hatalar(), []);
      assert.match(planaAlUyarisi(k), /sahada bitti; plana alırken seçilen yer kullanılmadı/);
      for (const id of hepsi) if (id !== x.id) assert.ok(k.gorunum().plan.ops[id] !== undefined, `${id} planda`);
      assert.equal(k.uygula().durum, 'yaz');
    }
  });

  test('ortak plan değişti ama operasyon başlamadıysa seçilen yer yeniden hesaplanıp korunur', async () => {
    for (const { k, x, baska } of await ornekler(9700, 2)) {
      const once = k.gorunum().locks[x.id]; assert.ok(once !== undefined);
      baskasiYazar(k, baska.job, 'ileri'); yalnizDizme(k); await k.diz(['*']);
      assert.deepEqual(k.hatalar(), []); assert.deepEqual(k.gorunum().locks[x.id], once); assert.equal(planaAlUyarisi(k), '');
    }
  });
});
