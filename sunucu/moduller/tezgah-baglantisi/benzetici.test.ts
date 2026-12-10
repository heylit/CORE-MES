import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { benzeticiAc, benzeticiIzni } from './benzetici.ts';
import { ORN_PROGRAM, SENARYOLAR } from './benzetici-senaryo.ts';
import type { Senaryo } from './benzetici-senaryo.ts';
import { artislar } from './deneme-kurallar.ts';
import { tezgahIstemcisiKur } from './istemci.ts';
import { okumaTuru, yeniTurBellegi } from './servis.ts';
import { sayacArtislari } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';

test('benzetici yalnız geliştirme ve test ortamında açılır; canlıda ve ortam bilinmezken açılmaz', () => {
  assert.equal(benzeticiIzni('gelistirme'), null);
  assert.equal(benzeticiIzni('test'), null);
  assert.match(benzeticiIzni('canli') ?? '', /canlı/);
  assert.match(benzeticiIzni(undefined) ?? '', /bilinmiyor/);
});

test('senaryolarda yalnız ORN- tezgâh adı vardır', () => {
  for (const s of SENARYOLAR) for (const t of s.tezgahlar) assert.match(t.ad, /^ORN-/, `${s.ad}: ${t.ad}`);
});

test('benzetici soketi yalnız 127.0.0.1\'de dinler', async () => {
  const b = await benzeticiAc(SENARYOLAR[0]!);
  try {
    assert.equal(b.dinlenen, '127.0.0.1');
    assert.equal(b.sahte.dinlenen, '127.0.0.1');
  } finally {
    await b.kapat();
  }
});

test('oynat adımları saniye sırasıyla uygular ve aradaki süreyi hızla böler', async () => {
  const s: Senaryo = {
    ...SENARYOLAR[0]!, ad: 'sira',
    tezgahlar: [{ ad: 'ORN-SIRA', mod: 'AUTOMATIC', program: ORN_PROGRAM, sayac: '100' }],
    adimlar: [
      { saniye: 20, degisiklik: { tur: 'alan', tezgah: 0, alanlar: { sayac: '102' } } },
      { saniye: 10, degisiklik: { tur: 'alan', tezgah: 0, alanlar: { sayac: '101' } } },
    ],
  };
  const b = await benzeticiAc(s);
  try {
    const iz: string[] = [];
    await b.oynat(10, async (ms) => { iz.push(`${String(ms)}:${b.sahte.tezgahlar[0]?.sayac ?? ''}`); });
    assert.deepEqual(iz, ['1000:100', '1000:101']);
    assert.equal(b.sahte.tezgahlar[0]?.sayac, '102');
    assert.equal(s.tezgahlar[0]?.sayac, '100', 'senaryo nesnesi değişmez');
  } finally {
    await b.kapat();
  }
});

describe('tezgâh benzeticisi senaryoları CORE okumasından geçer (kart 4347, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  before(async () => {
    ortam = await testVeritabaniKur('tezbenz');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Benzetici', kullaniciAdi: 'tz-benz', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'tz-benz', parola: PAROLA } });
    const cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    const c = await app.inject({ method: 'POST', url: '/api/ayarlar/tezgah-baglantisi.okuma/degistir', headers: { cookie: cerez }, payload: { deger: true } });
    assert.equal(c.statusCode, 200, c.body);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  // Aynı saniyedeki adımlar tek okuma aralığına düşer; her saniye grubundan sonra bir okuma turu koşar.
  async function kos(s: Senaryo) {
    const bas = Date.parse('2026-11-10T06:00:00Z');
    const b = await benzeticiAc(s, { saatMs: bas });
    try {
      assert.match(b.adres, /^http:\/\/127\.0\.0\.1:\d+$/);
      const bellek = yeniTurBellegi();
      const istemci = tezgahIstemcisiKur(b.adres, { istekSuresiMs: 2000 });
      let simdi = bas;
      const tur = async () => { const r = await okumaTuru(vt(), { istemci, saat: () => new Date(simdi), bellek }); assert.equal(r.tur, 'okundu', JSON.stringify(r)); };
      await tur();
      const gruplar = new Map<number, typeof s.adimlar>();
      for (const a of s.adimlar) gruplar.set(a.saniye, [...(gruplar.get(a.saniye) ?? []), a]);
      for (const [saniye, adimlar] of [...gruplar].sort((x, y) => x[0] - y[0])) {
        for (const a of adimlar) b.uygula(a);
        simdi = bas + (saniye + 1) * 1000;
        await tur();
      }
      const satirlar = await vt().tx((db) => sayacArtislari(db, s.tezgahlar.map((t) => t.ad), new Date(bas - 1000), new Date(simdi + 1000)));
      return s.tezgahlar.map((t) => {
        const a = artislar(satirlar.filter((r) => r.cihazAdi === t.ad).map((r) => ({ ...r, zaman: Date.parse(r.zaman) })));
        return {
          tezgah: t.ad,
          uretimArtisi: a.filter((x) => x.uretim).reduce((n, x) => n + x.adet, 0),
          denemeArtisi: a.filter((x) => !x.uretim).reduce((n, x) => n + x.adet, 0),
          geriGitti: a.some((x) => x.geriGitti),
        };
      });
    } finally {
      await b.kapat();
    }
  }

  for (const s of SENARYOLAR) {
    test(`${s.ad}: ${s.baslik}`, async () => {
      assert.deepEqual(await kos(s), s.beklenen);
    });
  }
});
