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
import { MALZEME_ARAMA_KISI_DAKIKA, MALZEME_ARAMA_ONBELLEK_MS } from './kurallar.ts';
import type { LogoCari } from './kurallar.ts';
import { cariAramaBelleginiSifirla, cariAramaKuyrugu, logoCariAra, logoMalzemeAra, malzemeAramaBelleginiSifirla } from './servis.ts';

// 5360: firma formu ad yazıldıkça Logo'da arar; malzeme aramasının (4463) korumaları cari aramasında da geçerlidir. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const T0 = Date.parse('2026-12-27T09:00:00Z');
interface Cagri { metin: string; bitir: (r: OkumaSonucu<LogoCari[]>) => void }
function taklitKopru(): { kopru: KopruIstemcisi; cagrilar: Cagri[] } {
  const cagrilar: Cagri[] = [];
  const kopru = {
    cariAra: (metin: string) => new Promise<OkumaSonucu<LogoCari[]>>((coz) => { cagrilar.push({ metin, bitir: coz }); }),
    malzemeAra: () => Promise.resolve({ tur: 'basarili', veri: [] }),
  } as unknown as KopruIstemcisi;
  return { kopru, cagrilar };
}
const tamam = (...kodlar: string[]): OkumaSonucu<LogoCari[]> =>
  ({ tur: 'basarili', veri: kodlar.map((kod, i) => ({ logoKayitNo: i + 1, kod, ad: `ORN ${kod}` })) as unknown as LogoCari[] });
async function kadar(kosul: () => boolean): Promise<void> {
  for (let i = 0; i < 1000 && !kosul(); i += 1) await new Promise((c) => setTimeout(c, 5));
  assert.ok(kosul(), 'beklenen durum oluşmadı');
}

describe('5360 Logo cari araması önbellek, sıra ve kişi sınırı (gerçek PostgreSQL)', () => {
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
  const ara = (k: KopruIstemcisi | null, kisi: number, q: string) => logoCariAra(vt(), k, kisi, q, () => saat);
  const kodlar = (r: Awaited<ReturnType<typeof ara>>) => (r.tur === 'tamam' ? r.veri.map((c) => c.kod) : r.tur);

  before(async () => {
    ortam = await testVeritabaniKur('logocarikoruma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Koruma', kullaniciAdi: 'lck-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'lck-yonetici', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez = String(c.headers['set-cookie']).split(';')[0] ?? '';
    for (const a of ['logo.baglanti', 'logo.cari-aramasi', 'logo.malzeme-aramasi']) await ayar(a, true);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(() => { cariAramaBelleginiSifirla(); malzemeAramaBelleginiSifirla(); saat += 3_600_000; });

  test('aynı metin 10 dakika Logo\'ya ikinci kez gitmez; ayar kapanınca önbellekten de dönmez; hata saklanmaz', async () => {
    const t = taklitKopru();
    const ilk = ara(t.kopru, 1, 'Çelik');
    await kadar(() => t.cagrilar.length === 1);
    t.cagrilar[0]!.bitir(tamam('ORN-C1'));
    assert.deepEqual(kodlar(await ilk), ['ORN-C1']);
    assert.deepEqual(kodlar(await ara(t.kopru, 2, ' ÇELİK ')), ['ORN-C1']);
    assert.equal(t.cagrilar.length, 1);
    await ayar('logo.cari-aramasi', false);
    try { assert.equal(kodlar(await ara(t.kopru, 2, 'çelik')), 'kapali'); } finally { await ayar('logo.cari-aramasi', true); }
    saat += MALZEME_ARAMA_ONBELLEK_MS;
    const hata = ara(t.kopru, 1, 'çelik');
    await kadar(() => t.cagrilar.length === 2);
    t.cagrilar[1]!.bitir({ tur: 'belirsiz', ileti: 'ulaşılamadı' });
    assert.equal(kodlar(await hata), 'hata');
    const yeniden = ara(t.kopru, 1, 'çelik');
    await kadar(() => t.cagrilar.length === 3);
    t.cagrilar[2]!.bitir(tamam());
    assert.deepEqual(kodlar(await yeniden), []);
  });

  test('süren aynı aramaya katılır; iki arama beklerken üçüncü beklemeden "Logo meşgul" alır', async () => {
    const t = taklitKopru();
    const [a, b] = [ara(t.kopru, 1, 'ORN-A'), ara(t.kopru, 2, 'ORN-B')];
    await kadar(() => cariAramaKuyrugu() === 2);
    const ayniB = ara(t.kopru, 3, 'orn-b');
    const c = await ara(t.kopru, 4, 'ORN-C');
    assert.equal(c.tur, 'mesgul');
    assert.match(c.tur === 'mesgul' ? c.ileti : '', /Logo meşgul/);
    for (const x of t.cagrilar) x.bitir(tamam(x.metin));
    assert.deepEqual([kodlar(await a), kodlar(await b), kodlar(await ayniB)], [['ORN-A'], ['ORN-B'], ['ORN-B']]);
    assert.equal(t.cagrilar.length, 2);
  });

  test('kişi dakikada 6 kez gider: dokuz harf tek tek yazılsa da Logo 6 istek alır; malzeme araması etkilenmez', async () => {
    const t = taklitKopru();
    const turler: string[] = [];
    for (let i = 3; i <= 11; i += 1) {
      const onceki = t.cagrilar.length;
      const p = ara(t.kopru, 7, 'ornekfirmam'.slice(0, i));
      await Promise.race([p, kadar(() => t.cagrilar.length > onceki)]);
      t.cagrilar[onceki]?.bitir(tamam());
      turler.push((await p).tur);
    }
    assert.equal(t.cagrilar.length, MALZEME_ARAMA_KISI_DAKIKA);
    assert.deepEqual(turler.slice(MALZEME_ARAMA_KISI_DAKIKA), ['mesgul', 'mesgul', 'mesgul']);
    assert.equal((await logoMalzemeAra(vt(), t.kopru, 7, 'ORN', () => saat)).tur, 'tamam');
  });
});
