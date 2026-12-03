import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { sahteTalepFisiKur } from './sahte-talep-fisi.ts';
import type { LogoTalepFisi } from './talep-fisi.ts';
import type { SahteTalep } from './sahte-talep-fisi.ts';
import {
  TALEP_GUNCELLEME_AYARI, TALEP_OKUMA_AYARI, talepBasliklariniAyikla, talepBul, talepBulgusunuAyikla, talepDurumuYaz, talepGuncelle, talepListesi,
  talepUyusmazligi,
} from './talep-fisi.ts';

// 4172-3: talep fişi köprü işlevleri. Her okuma ve yazma kendi anahtarıyla açılır (varsayılan kapalı); ağ yalnız 127.0.0.1'deki sahte köprü.

describe('4172-3 talep fişi: ayıklama', () => {
  test('bulma cevabı: biçim dışı cevap okunmadı sayılır, eksik alan uydurulmaz', () => {
    assert.deepEqual(talepBulgusunuAyikla({ found: false }), { bulundu: false });
    assert.equal(talepBulgusunuAyikla({ error: 'Not found' }), null, 'found yoksa okunmadı');
    assert.equal(talepBulgusunuAyikla({ found: true, logicalRef: 5, status: 1 }), null, 'satırsız cevap okunmadı');
    assert.equal(talepBulgusunuAyikla({ found: true, logicalRef: 5, status: 1, lines: [{ logicalRef: 6, lineNo: 1 }] }), null, 'miktarsız satır');
    const r = talepBulgusunuAyikla({ found: true, logicalRef: 5, number: ' TLP-ORN-1 ', status: 1, lines: [{ logicalRef: 6, lineNo: 1, amount: 2 }] });
    assert.deepEqual(r, { bulundu: true, fis: { logicalRef: 5, no: 'TLP-ORN-1', tarih: null, durum: 1, projeKodu: null, satirlar: [{ logicalRef: 6, satirNo: 1, kod: null, miktar: 2, karsilanan: 0, durum: 0 }] } });
  });

  test('bulunan fiş gövdeyle karşılaştırılır: satır sayısı, sırayla kod ve miktar, proje; ilk fark yazılır', () => {
    const fis = (projeKodu: string | null): LogoTalepFisi => ({ logicalRef: 5, no: 'TLP-ORN-1', tarih: null, durum: 1, projeKodu, satirlar: [
      { logicalRef: 7, satirNo: 2, kod: 'HM-DEN-00002', miktar: 1.5, karsilanan: 0, durum: 1 },
      { logicalRef: 6, satirNo: 1, kod: 'HM-DEN-00001', miktar: 3, karsilanan: 0, durum: 1 },
    ] });
    const govde = (satirlar: [string, number][], projectCode?: string) => ({ number: 'TLP-ORN-1', lines: satirlar.map(([itemCode, amount]) => ({ itemCode, amount })), ...(projectCode ? { projectCode } : {}) });
    assert.equal(talepUyusmazligi(fis(null), govde([['HM-DEN-00001', 3], ['HM-DEN-00002', 1.5]])), null, 'aynı içerik, satır sırası lineNo ile');
    assert.equal(talepUyusmazligi(fis('PRJ-ORN-1'), govde([['HM-DEN-00001', 3], ['HM-DEN-00002', 1.5]], 'PRJ-ORN-1')), null);
    assert.match(talepUyusmazligi(fis(null), govde([['HM-DEN-00001', 3]])) ?? '', /2 satır var, bu talepte 1/);
    assert.match(talepUyusmazligi(fis(null), govde([['HM-DEN-00002', 3], ['HM-DEN-00001', 1.5]])) ?? '', /Satır 1: Logo'da HM-DEN-00001, bu talepte HM-DEN-00002/);
    assert.match(talepUyusmazligi(fis(null), govde([['HM-DEN-00001', 3], ['HM-DEN-00002', 2]])) ?? '', /Satır 2: Logo'da miktar 1.5, bu talepte 2/);
    assert.match(talepUyusmazligi(fis('PRJ-ORN-2'), govde([['HM-DEN-00001', 3], ['HM-DEN-00002', 1.5]], 'PRJ-ORN-1')) ?? '', /Proje kodu Logo'da PRJ-ORN-2, bu talepte PRJ-ORN-1/);
    assert.match(talepUyusmazligi(fis('PRJ-ORN-2'), govde([['HM-DEN-00001', 3], ['HM-DEN-00002', 1.5]])) ?? '', /Proje kodu/, 'projesiz talep projeli fişe bağlanmaz');
  });

  test('liste cevabı: kayıt numarasız başlık okunmadı sayılır; imleç yoksa null', () => {
    assert.equal(talepBasliklariniAyikla({ data: [{ number: 'TLP-ORN-1' }] }), null);
    assert.deepEqual(talepBasliklariniAyikla({ data: [], next: null }), { basliklar: [], sonraki: null });
  });
});

describe('4172-3 talep fişi: anahtar ve köprü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kopru: SahteKopru;
  let sahte: SahteTalep;
  let yoneticiId = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const ayar = (anahtar: string, deger: boolean) => ortam!.sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [anahtar, JSON.stringify(deger), yoneticiId]);
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { yardimciSurumDurumu: () => 'ayni' });
  const talepYollari = () => kopru.istekler.filter((i) => i.yol.startsWith('/api/DemandFiche/'));

  before(async () => {
    ortam = await testVeritabaniKur('logotalepfisi');
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Talep', kullaniciAdi: 'tf-yonetici', parola: 'dogru-parola-1' }));
  });
  after(async () => { await kopru?.kapat(); await ortam?.kaldir(); });
  beforeEach(async () => {
    await kopru?.kapat();
    kopru = await sahteKopruAc();
    sahte = sahteTalepFisiKur(kopru);
    kopru.talepler.set('TLP-ORN-1', { ref: 501, satirlar: [502, 503] });
    for (const a of ['logo.baglanti', 'logo.satin-alma-gonderimi', TALEP_OKUMA_AYARI, TALEP_GUNCELLEME_AYARI]) await ayar(a, false);
  });

  test('anahtarlar kapalıyken okuma ve yazma köprüye gitmez', async () => {
    await ayar('logo.baglanti', true);
    assert.deepEqual(await talepBul(vt(), istemci(), 'TLP-ORN-1'), { tur: 'kapali' });
    assert.deepEqual(await talepListesi(vt(), istemci(), 0, '2026-01-01'), { tur: 'kapali' });
    await ayar(TALEP_GUNCELLEME_AYARI, true);
    assert.deepEqual((await talepDurumuYaz(vt(), istemci(), 'TLP-ORN-1', 0)).sonuc, { tur: 'kapali' }, 'satın alma gönderimi kapalı');
    await ayar('logo.satin-alma-gonderimi', true);
    await ayar('logo.baglanti', false);
    assert.deepEqual((await talepGuncelle(vt(), istemci(), { number: 'TLP-ORN-1' })).sonuc, { tur: 'kapali' }, 'bağlantı kapalı');
    await ayar('logo.baglanti', true);
    await ayar('logo.satin-alma-gonderimi', false);
    assert.deepEqual((await talepGuncelle(vt(), istemci(), { number: 'TLP-ORN-1' })).sonuc, { tur: 'kapali' }, 'güncellemede de satın alma gönderimi gerekir');
    await ayar(TALEP_OKUMA_AYARI, true);
    await ayar('logo.baglanti', false);
    assert.deepEqual(await talepBul(vt(), istemci(), 'TLP-ORN-1'), { tur: 'kapali' }, 'okuma açık, bağlantı kapalı');
    assert.deepEqual(await talepListesi(vt(), istemci(), 0, '2026-01-01'), { tur: 'kapali' });
    assert.equal(talepYollari().length, 0);
  });

  test('okuma açık: numarayla bulur, olmayan numara "bulunamadı", liste imleçle gelir', async () => {
    await ayar('logo.baglanti', true);
    await ayar(TALEP_OKUMA_AYARI, true);
    const r = await talepBul(vt(), istemci(), 'TLP-ORN-1');
    assert.ok(r.tur === 'basarili' && r.veri.bulundu);
    assert.equal(r.veri.fis.logicalRef, 501);
    assert.deepEqual(await talepBul(vt(), istemci(), 'TLP-ORN-YOK'), { tur: 'basarili', veri: { bulundu: false } });
    const l = await talepListesi(vt(), istemci(), 0, '2026-01-01');
    assert.ok(l.tur === 'basarili');
    assert.deepEqual(l.veri.basliklar.map((b) => [b.logicalRef, b.satirSayisi]), [[501, 2]]);
    assert.equal(kopru.istekler.at(-1)?.yol, '/api/DemandFiche/list');
  });

  test('güncelleme ve durum açık: gövde aynen gider, satır kayıtları cevaptan okunur', async () => {
    for (const a of ['logo.baglanti', 'logo.satin-alma-gonderimi', TALEP_GUNCELLEME_AYARI]) await ayar(a, true);
    const g = await talepGuncelle(vt(), istemci(), { logicalRef: 501, number: 'TLP-ORN-1', lines: [{ logicalRef: 502, itemCode: 'HM-DEN-00001', amount: 3 }] });
    assert.equal(g.sonuc.tur, 'basarili');
    assert.deepEqual(g.satirRefleri, [502, 503]);
    assert.equal(sahte.guncellemeler.length, 1);
    const d = await talepDurumuYaz(vt(), istemci(), 'TLP-ORN-1', 0);
    assert.equal(d.sonuc.tur, 'basarili');
    assert.equal(sahte.durumlar.get('TLP-ORN-1'), 0);
    assert.notEqual((await talepDurumuYaz(vt(), istemci(), 'TLP-ORN-YOK', 1)).sonuc.tur, 'basarili');
  });
});
