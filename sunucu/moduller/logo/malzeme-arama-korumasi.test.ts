import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import type { KopruIstemcisi, OkumaSonucu } from './kopru.ts';
import {
  MALZEME_ARAMA_KISI_DAKIKA, MALZEME_ARAMA_ONBELLEK_EN_COK, MALZEME_ARAMA_ONBELLEK_MS, MALZEME_ARAMA_PENCERE_MS, aramaAnahtari, atilacakAnahtarlar,
  kisiGidisleri, kisiSiniriDolu, onbellekTaze,
} from './kurallar.ts';
import type { LogoMalzemeKarti } from './kurallar.ts';
import { logoAramaSonucunuEkle, logoMalzemeAra, malzemeAramaBelleginiSifirla, malzemeAramaKuyrugu } from './servis.ts';

// 4463 (kart B + a, 14.12): malzeme araması her aramada Logo'ya gidebildiği için yardımcı korunur. Saat parametreyle verilir, duvar saatine
// bağlı değil. Köprü yalnız malzemeAra'sı olan taklittir: çağrılar sayılır, cevap testin elinde bekletilir. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const T0 = Date.parse('2026-12-14T09:00:00Z');

describe('4463 Logo malzeme araması koruma kuralları (saf)', () => {
  test('T1 anahtar: kırpılır, iç boşluk teke iner, Türkçe küçük harf; "MIL" ile "MİL" ayrı', () => {
    assert.equal(aramaAnahtari('Mil'), 'mil');
    assert.equal(aramaAnahtari('  MİL  '), 'mil');
    assert.equal(aramaAnahtari('ORN   rulman\t6204'), 'orn rulman 6204');
    assert.equal(aramaAnahtari('MIL'), 'mıl');
  });
  test('T1 önbellek tazeliği 10 dk; 10 dk dolunca bayat', () => {
    assert.equal(onbellekTaze(T0, T0), true);
    assert.equal(onbellekTaze(T0, T0 + MALZEME_ARAMA_ONBELLEK_MS - 1), true);
    assert.equal(onbellekTaze(T0, T0 + MALZEME_ARAMA_ONBELLEK_MS), false);
    assert.equal(onbellekTaze(T0, T0 - 1), false, 'ileri tarihli kayıt taze sayılmaz');
  });
  test('T3 kişi sınırı yalnız son bir dakikayı sayar', () => {
    const alti = Array.from({ length: MALZEME_ARAMA_KISI_DAKIKA }, (_, i) => T0 + i * 1000);
    assert.equal(kisiSiniriDolu(alti.slice(0, -1), T0 + 10_000), false);
    assert.equal(kisiSiniriDolu(alti, T0 + 10_000), true);
    assert.equal(kisiSiniriDolu(alti, T0 + MALZEME_ARAMA_PENCERE_MS + 1000), false, 'pencere dışına çıkan sayılmaz');
    assert.deepEqual(kisiGidisleri(alti, T0 + MALZEME_ARAMA_PENCERE_MS + 2500), alti.slice(3));
  });
  test('önbellek sınırı aşılınca en eski anahtarlar atılır', () => {
    const a = Array.from({ length: MALZEME_ARAMA_ONBELLEK_EN_COK + 2 }, (_, i) => `k${String(i)}`);
    assert.deepEqual(atilacakAnahtarlar(a), ['k0', 'k1']);
    assert.deepEqual(atilacakAnahtarlar(a.slice(0, 5)), []);
  });
});

interface Cagri { metin: string; bitir: (r: OkumaSonucu<LogoMalzemeKarti[]>) => void }
function taklitKopru(): { kopru: KopruIstemcisi; cagrilar: Cagri[]; ayni: () => number } {
  const cagrilar: Cagri[] = [];
  let suren = 0;
  let enCok = 0;
  const kopru = {
    malzemeAra: (metin: string) => new Promise<OkumaSonucu<LogoMalzemeKarti[]>>((coz) => {
      suren += 1;
      enCok = Math.max(enCok, suren);
      cagrilar.push({ metin, bitir: (r) => { suren -= 1; coz(r); } });
    }),
  } as unknown as KopruIstemcisi;
  return { kopru, cagrilar, ayni: () => enCok };
}
const kart = (n: number, kod: string): LogoMalzemeKarti => ({
  logoKayitNo: n, kod, ad: `ORN ${kod}`, aciklama2: null, aciklama3: null, kartTuru: 1, birimSeti: 'ADET', aktif: true,
});
const tamam = (...k: LogoMalzemeKarti[]): OkumaSonucu<LogoMalzemeKarti[]> => ({ tur: 'basarili', veri: k });
// Ayar okuması veritabanından geldiği için arama köprüye birkaç döngü sonra varır; koşul sağlanana kadar beklenir (en çok 5 sn).
async function kadar(kosul: () => boolean): Promise<void> {
  for (let i = 0; i < 1000 && !kosul(); i += 1) await new Promise((c) => setTimeout(c, 5));
  assert.ok(kosul(), 'beklenen durum oluşmadı');
}

// Köprü sırası (isler.ts sirali) gibi: önceki bitmeden sonraki köprüye gitmez.
function sira(): <T>(is: () => Promise<T>) => Promise<T> {
  let son: Promise<unknown> = Promise.resolve();
  return <T>(is: () => Promise<T>) => {
    const bu = son.then(is, is);
    son = bu.catch(() => undefined);
    return bu;
  };
}

describe('4463 Logo malzeme araması önbellek, sıra ve kişi sınırı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let saat = T0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const ayar = async (anahtar: string, deger: boolean): Promise<void> => {
    const c = await app.inject({
      method: 'POST', url: `/api/ayarlar/${anahtar}/degistir`, headers: { cookie: cerez, 'istek-kimligi': randomUUID() }, payload: { deger },
    });
    assert.equal(c.statusCode, 200, `${anahtar}: ${c.body}`);
  };
  const ara = (k: KopruIstemcisi | null, kisi: number, q: string, s = sira()) => logoMalzemeAra(vt(), k, kisi, q, () => saat, s);

  before(async () => {
    ortam = await testVeritabaniKur('logoaramakoruma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Koruma', kullaniciAdi: 'lak-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'lak-yonetici', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez = String(c.headers['set-cookie']).split(';')[0] ?? '';
    await ayar('logo.baglanti', true);
    await ayar('logo.malzeme-aramasi', true);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(() => { malzemeAramaBelleginiSifirla(); saat += 3_600_000; });

  test('T1, T5 aynı anahtar 10 dk köprüye ikinci kez gitmez; önbellekten dönen ikinci kişinin belleğini doldurur, ekleme çalışır', async () => {
    const t = taklitKopru();
    const ilk = ara(t.kopru, 1, 'Mil');
    await kadar(() => t.cagrilar.length === 1);
    t.cagrilar[0]!.bitir(tamam(kart(41, 'ORN-MIL-1')));
    assert.equal((await ilk).tur, 'tamam');
    const ikinci = await ara(t.kopru, 2, '  MİL ');
    assert.deepEqual(ikinci.tur === 'tamam' ? ikinci.veri.map((k) => k.kod) : ikinci, ['ORN-MIL-1']);
    assert.equal(t.cagrilar.length, 1, 'önbellekten döndü');
    assert.equal(await vt().tx((db) => logoAramaSonucunuEkle(db, 2, [41], new Date(saat))), 1, 'ikinci kişinin belleği doldu');
    saat += MALZEME_ARAMA_ONBELLEK_MS;
    const ucuncu = ara(t.kopru, 2, 'mil');
    await kadar(() => t.cagrilar.length === 2);
    t.cagrilar[1]!.bitir(tamam());
    await ucuncu;
  });

  test('T2 köprüye aynı anda tek arama; ikinci bekler; üçüncü meşgul ve köprüye gitmez; aynı metin süren aramaya katılır', async () => {
    const t = taklitKopru();
    const s = sira();
    const a = ara(t.kopru, 1, 'ORN-A', s);
    await kadar(() => t.cagrilar.length === 1);
    const b = ara(t.kopru, 2, 'ORN-B', s);
    await kadar(() => malzemeAramaKuyrugu() === 2);
    const ayniB = ara(t.kopru, 3, 'orn-b', s);
    const c = await ara(t.kopru, 4, 'ORN-C', s);
    assert.equal(c.tur, 'mesgul');
    assert.deepEqual(t.cagrilar.map((x) => x.metin), ['ORN-A'], 'ikinci sırada, köprüye gitmedi');
    t.cagrilar[0]!.bitir(tamam(kart(1, 'ORN-A1')));
    await a;
    await kadar(() => t.cagrilar.length === 2);
    assert.deepEqual(t.cagrilar.map((x) => x.metin), ['ORN-A', 'ORN-B']);
    t.cagrilar[1]!.bitir(tamam(kart(2, 'ORN-B1')));
    const [rb, rAyni] = await Promise.all([b, ayniB]);
    assert.equal(rb.tur === 'tamam' && rAyni.tur === 'tamam' ? rAyni.veri[0]!.kod : null, 'ORN-B1');
    assert.equal(t.cagrilar.length, 2, 'aynı metin tek çağrı');
    assert.equal(t.ayni(), 1, 'köprüye eş zamanlı en çok bir çağrı');
  });

  test('T3 kişi dakikada 6 Logo araması; 7. meşgul, önbellekteki yine döner, başka kişi etkilenmez', async () => {
    const t = taklitKopru();
    for (let i = 0; i < MALZEME_ARAMA_KISI_DAKIKA; i += 1) {
      const p = ara(t.kopru, 7, `ORN-K${String(i)}`);
      await kadar(() => t.cagrilar.length === i + 1);
      t.cagrilar[i]!.bitir(tamam(kart(100 + i, `ORN-K${String(i)}`)));
      assert.equal((await p).tur, 'tamam');
    }
    assert.equal((await ara(t.kopru, 7, 'ORN-YENI')).tur, 'mesgul');
    assert.equal((await ara(t.kopru, 7, 'orn-k0')).tur, 'tamam', 'önbellekten dönen sayılmaz');
    const baska = ara(t.kopru, 8, 'ORN-YENI');
    await kadar(() => t.cagrilar.length === MALZEME_ARAMA_KISI_DAKIKA + 1);
    t.cagrilar.at(-1)!.bitir(tamam());
    assert.equal((await baska).tur, 'tamam');
    assert.equal(t.cagrilar.length, MALZEME_ARAMA_KISI_DAKIKA + 1);
    saat += MALZEME_ARAMA_PENCERE_MS;
    const sonra = ara(t.kopru, 7, 'ORN-YENI2');
    await kadar(() => t.cagrilar.length === MALZEME_ARAMA_KISI_DAKIKA + 2);
    t.cagrilar.at(-1)!.bitir(tamam());
    assert.equal((await sonra).tur, 'tamam', 'dakika dolunca yeniden');
  });

  test('T6 hata önbelleğe yazılmaz; ayar kapalıyken önbellekten de dönmez; köprü yoksa istek yok', async () => {
    const t = taklitKopru();
    const h = ara(t.kopru, 1, 'ORN-H');
    await kadar(() => t.cagrilar.length === 1);
    t.cagrilar[0]!.bitir({ tur: 'belirsiz', ileti: 'ulaşılamadı' });
    assert.equal((await h).tur, 'hata');
    const yeniden = ara(t.kopru, 1, 'ORN-H');
    await kadar(() => t.cagrilar.length === 2);
    t.cagrilar[1]!.bitir(tamam(kart(5, 'ORN-H1')));
    assert.equal((await yeniden).tur, 'tamam');
    await ayar('logo.malzeme-aramasi', false);
    try {
      assert.equal((await ara(t.kopru, 1, 'ORN-H')).tur, 'kapali', 'ayar önce');
    } finally {
      await ayar('logo.malzeme-aramasi', true);
    }
    assert.equal((await ara(null, 1, 'ORN-Z')).tur, 'ortam-degiskeni-yok');
    assert.equal(t.cagrilar.length, 2);
  });

  test('T7 üç karakterden kısa metin köprüye gitmez', async () => {
    const t = taklitKopru();
    await assert.rejects(ara(t.kopru, 1, ' ab '));
    assert.equal(t.cagrilar.length, 0);
  });
});
