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
import { artislar, dogrudanKarari, durumCizgisi, kaynakDegisimleri, sayacUyarilari, terminalFarki } from './deneme-kurallar.ts';
import { tezgahIstemcisiKur } from './istemci.ts';
import { okumaTuru, yeniTurBellegi } from './servis.ts';
import { sayilmayanProgramlar } from './sayilmayan.ts';
import { durumOrnekleri, sayacArtislari } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';

test('benzetici yalnız geliştirme ve test ortamında açılır; canlıda ve ortam bilinmezken açılmaz', () => {
  assert.equal(benzeticiIzni('gelistirme'), null);
  assert.equal(benzeticiIzni('test'), null);
  assert.match(benzeticiIzni('canli') ?? '', /canlı/);
  assert.match(benzeticiIzni(undefined) ?? '', /bilinmiyor/);
});

test('senaryolarda yalnız ORN- tezgâh ve program adı vardır', () => {
  for (const s of SENARYOLAR) {
    for (const t of s.tezgahlar) assert.match(t.ad, /^ORN-/, `${s.ad}: ${t.ad}`);
    for (const t of s.tezgahlar) if (t.program !== undefined) assert.match(t.program, /^ORN-/, `${s.ad}: ${t.program}`);
    for (const a of s.adimlar) if (a.degisiklik.tur === 'alan' && a.degisiklik.alanlar.program !== undefined) assert.match(a.degisiklik.alanlar.program, /^ORN-/, s.ad);
  }
});

// Senaryo tablosu kendi içinde tutarlı: bugünkü sayım gerçekten ayrışıyorsa nedeni yazılıdır; eksik işaretli satır gerçekten ayrışır.
test('gerçekten ayrışan her senaryonun nedeni yazılı, eksik işaretli senaryo gerçekten ayrışır; adlar tekildir', () => {
  assert.equal(new Set(SENARYOLAR.map((s) => s.ad)).size, SENARYOLAR.length);
  for (const s of SENARYOLAR) {
    for (const b of s.beklenen) {
      const gercek = s.terminal.saglam + s.terminal.hurda;
      const ayrisir = b.tezgahAdedi !== gercek || b.terminalFarki !== 0 || b.dogrudan !== `yaz ${String(gercek)}`;
      if (ayrisir) assert.notEqual(s.neden, null, `${s.ad}: bugünkü sayım gerçekten ayrışıyor, neden yazılmalı`);
      if (s.eksik !== null) assert.ok(ayrisir, `${s.ad}: eksik işaretli ama ayrışmıyor`);
    }
  }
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
  let cerez = '';
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  before(async () => {
    ortam = await testVeritabaniKur('tezbenz');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Benzetici', kullaniciAdi: 'tz-benz', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'tz-benz', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    const c = await app.inject({ method: 'POST', url: '/api/ayarlar/tezgah-baglantisi.okuma/degistir', headers: { cookie: cerez }, payload: { deger: true } });
    assert.equal(c.statusCode, 200, c.body);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  // Aynı saniyedeki adımlar tek okuma aralığına düşer; her saniye grubundan sonra bir okuma turu koşar.
  async function kos(s: Senaryo) {
    const bas = Date.parse('2026-11-10T06:00:00Z');
    const ayar = await app.inject({ method: 'POST', url: '/api/ayarlar/tezgah-baglantisi.sayilmayan-programlar/degistir', headers: { cookie: cerez }, payload: { deger: s.sayilmayanlar.join('\n') } });
    assert.equal(ayar.statusCode, 200, ayar.body);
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
        // Okuma servisi gibi en geç 5 sn'de bir okunur: daha seyrek okuma 4400'ten beri okuma boşluğu (bağlantı yok) sayılır.
        const hedef = bas + (saniye + 1) * 1000;
        while (simdi + 5000 < hedef) { simdi += 5000; await tur(); }
        for (const a of adimlar) b.uygula(a);
        simdi = hedef;
        await tur();
      }
      const adlar = s.tezgahlar.map((t) => t.ad);
      const aralik = [new Date(bas - 1000), new Date(simdi + 1000)] as const;
      const satirlar = await vt().tx((db) => sayacArtislari(db, adlar, ...aralik));
      const ornekler = await vt().tx((db) => durumOrnekleri(db, adlar, ...aralik));
      const sayilmayanlar = await vt().tx((db) => sayilmayanProgramlar(db));
      const pencere = { bas, bit: simdi + 1000 };
      return s.tezgahlar.map((t) => {
        const kendi = satirlar.filter((r) => r.cihazAdi === t.ad).map((r) => ({ ...r, zaman: Date.parse(r.zaman) }));
        const a = artislar(kendi, sayilmayanlar);
        const cizgi = durumCizgisi(ornekler.filter((o) => o.cihazAdi === t.ad).map((o) => ({ zaman: Date.parse(o.zaman), durum: o.durum })), pencere, null);
        const uretimArtisi = a.filter((x) => x.uretim).reduce((n, x) => n + x.adet, 0);
        // Onayla: operatör gerçeği girmiştir; Doğrudan: terminalde henüz bir şey yoktur.
        const fark = (adet: number) => terminalFarki({ artislar: a, baslangic: bas, cevrimdeParca: s.cevrimdeParca, makineId: 1, sayimlar: adet === 0 ? [] : [{ makineId: 1, adet }], okumaVar: true });
        const d = dogrudanKarari({ artislar: a, cevrimdeParca: s.cevrimdeParca, fark: fark(0) });
        return {
          tezgah: t.ad,
          uretimArtisi,
          denemeArtisi: a.filter((x) => !x.uretim).reduce((n, x) => n + x.adet, 0),
          geriGitti: a.some((x) => x.geriGitti),
          tezgahAdedi: uretimArtisi * s.cevrimdeParca,
          enBuyukArtis: a.reduce((n, x) => Math.max(n, x.adet), 0),
          baglantiYok: ornekler.some((o) => o.cihazAdi === t.ad && o.durum === 'baglanti-yok'),
          terminalFarki: fark(s.terminal.saglam + s.terminal.hurda).fark,
          dogrudan: d.tur === 'yaz' ? `yaz ${String(d.adet)}` : d.tur === 'bekle' ? `bekle ${d.bekleme}` : d.tur,
          uyarilar: sayacUyarilari({
            ...pencere, artis: a, kaynakDegisimleri: kaynakDegisimleri(kendi), calisma: cizgi.filter((p) => p.hal === 'calisiyor'), standartCevrimSn: 60,
          }),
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
