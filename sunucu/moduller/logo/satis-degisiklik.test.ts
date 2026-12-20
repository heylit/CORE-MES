import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { modulAyariDegistir } from '../ayarlar/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { LOGO_AKISLARI } from './kurallar.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { sahteSatisDegisiklikKur } from './sahte-satis-degisiklik.ts';
import type { SahteDegisiklikVerisi } from './sahte-satis-degisiklik.ts';
import {
  siparisDegisebilirligiOku, siparisDegisikligiGonder, siparisIptaliGonder, teklifDegisebilirligiOku, teklifDegisikligiGonder, teklifDurumuGonder,
} from './satis-degisiklik.ts';
import { degisebilirligiAyikla } from './satis-degisiklik-sozlesmesi.ts';
import type { SatisSatirDegisikligi } from './satis-degisiklik-sozlesmesi.ts';

// 4172-4: satış teklifi ve siparişi değişikliği, teklif durumu, sipariş iptali. Her gönderim "Logo bağlantısı", "Logo: satış gönderimi" ve kendi
// anahtarıyla açılır; kapalıyken istek çıkmaz. Silme ucu yoktur. Ağ yalnız 127.0.0.1'deki sahte köprü; saat kullanılmaz.

const satir = (logoRef: number | undefined, miktar: number, fiyat: number): SatisSatirDegisikligi =>
  ({ ...(logoRef === undefined ? {} : { logoRef }), tur: 0, kod: 'ORN-MLZ-1', miktar, fiyat, birim: 'ADET' });

describe('4172-4: satış teklifi ve siparişi değişikliği', () => {
  let ortam: TestVeritabani;
  let sahte: SahteKopru;
  let veri: SahteDegisiklikVerisi;
  let kisiId: number;
  const kopru = () => kopruIstemcisiKur({ adres: sahte.adres, anahtar: sahte.anahtar }, { yardimciSurumDurumu: () => 'ayni' });
  type Anahtar = 'logo.baglanti' | 'logo.satis-gonderimi' | 'logo.satis-degisiklik-gonderimi' | 'logo.teklif-kapatma-gonderimi' | 'logo.satis-siparisi-iptal-gonderimi';
  const ayar = async (a: Anahtar, deger: boolean): Promise<void> => {
    await ortam.vt.tx((db) => modulAyariDegistir(db, kisiId, a, deger, !deger, { modul: 'logo', yetki: 'ayarlar.yaz', yol: '/test' }));
  };
  const istekSayisi = () => sahte.istekler.filter((i) => /^\/api\/Sales(Offer|Order)\/\d+/.test(i.yol)).length;
  const kur = (): void => {
    veri.teklifler.clear();
    veri.siparisler.clear();
    veri.teklifler.set(801, { durum: 1, iptal: false, satirlar: [
      { ref: 811, kod: 'ORN-MLZ-1', miktar: 5, fiyat: 100, kilit: null, kapali: false },
      { ref: 812, kod: 'ORN-MLZ-1', miktar: 3, fiyat: 50, kilit: 'siparişe dönmüş', kapali: false },
    ] });
    veri.siparisler.set(701, { durum: 4, iptal: false, satirlar: [
      { ref: 711, kod: 'ORN-MLZ-1', miktar: 10, fiyat: 100, kilit: null, kapali: false },
      { ref: 712, kod: 'ORN-MLZ-1', miktar: 5, fiyat: 20, kilit: null, kapali: false },
      { ref: 713, kod: 'ORN-MLZ-1', miktar: 2, fiyat: 30, kilit: 'sevk edilmiş', kapali: false },
    ] });
  };

  before(async () => {
    ortam = await testVeritabaniKur('logosatisdegisiklik');
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'sd-yonetici', parola: 'dogru-parola-1' }));
    sahte = await sahteKopruAc();
    veri = sahteSatisDegisiklikKur(sahte);
    kur();
  });
  after(async () => {
    await sahte.kapat();
    await ortam.kaldir();
  });

  test('Logo bağlantısı kapalıyken öteki anahtarlar açık olsa da istek çıkmaz', async () => {
    const acik: Anahtar[] = ['logo.satis-gonderimi', 'logo.satis-degisiklik-gonderimi', 'logo.teklif-kapatma-gonderimi', 'logo.satis-siparisi-iptal-gonderimi'];
    for (const a of acik) await ayar(a, true);
    const once = istekSayisi();
    assert.equal((await teklifDurumuGonder(ortam.vt, kopru(), 801, 'onaylandi')).tur, 'kapali');
    assert.equal((await teklifDurumuGonder(ortam.vt, kopru(), 801, 'onaylanmadi')).tur, 'kapali');
    assert.equal((await teklifDegisebilirligiOku(ortam.vt, kopru(), 801)).tur, 'kapali');
    assert.equal((await teklifDegisikligiGonder(ortam.vt, kopru(), 801, { satirlar: [] })).tur, 'kapali');
    assert.equal((await siparisDegisikligiGonder(ortam.vt, kopru(), 701, { satirlar: [] })).tur, 'kapali');
    assert.equal((await siparisIptaliGonder(ortam.vt, kopru(), 701)).tur, 'kapali');
    assert.equal(istekSayisi(), once, 'bağlantı kapalıyken Logo\'ya istek gitmez');
    for (const a of acik) await ayar(a, false);
  });

  test('anahtarlar kapalıyken istek çıkmaz; bağlantı ve satış gönderimi açık da yetmez', async () => {
    const once = istekSayisi();
    await ayar('logo.baglanti', true);
    await ayar('logo.satis-gonderimi', true);
    assert.equal((await teklifDurumuGonder(ortam.vt, kopru(), 801, 'onaylandi')).tur, 'kapali');
    assert.equal((await teklifDurumuGonder(ortam.vt, kopru(), 801, 'onaylanmadi')).tur, 'kapali');
    assert.equal((await teklifDegisebilirligiOku(ortam.vt, kopru(), 801)).tur, 'kapali');
    assert.equal((await siparisDegisikligiGonder(ortam.vt, kopru(), 701, { satirlar: [] })).tur, 'kapali');
    assert.equal((await siparisIptaliGonder(ortam.vt, kopru(), 701)).tur, 'kapali');
    assert.equal(istekSayisi(), once, 'kapalıyken Logo\'ya istek gitmez');
  });

  test('satış gönderimi kapalıyken değişiklik anahtarı tek başına yetmez', async () => {
    await ayar('logo.satis-degisiklik-gonderimi', true);
    await ayar('logo.satis-gonderimi', false);
    const once = istekSayisi();
    const r = await teklifDegisikligiGonder(ortam.vt, kopru(), 801, { satirlar: [] });
    assert.equal(r.tur, 'kapali');
    assert.equal(istekSayisi(), once);
    await ayar('logo.satis-gonderimi', true);
  });

  test('teklif kapatma (onaylanmadı) yalnız kapatma anahtarıyla; öteki durumlar değişiklik anahtarıyla', async () => {
    assert.equal((await teklifDurumuGonder(ortam.vt, kopru(), 801, 'onaylanmadi')).tur, 'kapali', 'kapatma anahtarı kapalı');
    assert.deepEqual(await teklifDurumuGonder(ortam.vt, kopru(), 801, 'onaylandi'), { tur: 'basarili', logicalRef: 801 });
    assert.equal(veri.teklifler.get(801)?.durum, 4);
    await ayar('logo.teklif-kapatma-gonderimi', true);
    assert.equal((await teklifDurumuGonder(ortam.vt, kopru(), 801, 'onaylanmadi')).tur, 'basarili');
    assert.equal(veri.teklifler.get(801)?.durum, 2);
    assert.deepEqual(veri.govdeler.at(-1), { yontem: 'POST', yol: '/api/SalesOffer/801/status', govde: { status: 2 } });
  });

  test('değişebilirlik satır kilidini ve nedenini taşır; olmayan kayıt null', async () => {
    const t = await teklifDegisebilirligiOku(ortam.vt, kopru(), 801);
    assert.ok(t.tur === 'basarili' && t.veri !== null);
    if (t.tur !== 'basarili' || t.veri === null) return;
    assert.equal(t.veri.degisir, true);
    assert.deepEqual(t.veri.satirlar.map((s) => [s.logoRef, s.degisir, s.neden]), [[811, true, null], [812, false, 'siparişe dönmüş']]);
    const o = await siparisDegisebilirligiOku(ortam.vt, kopru(), 701);
    assert.ok(o.tur === 'basarili' && o.veri?.satirlar.find((s) => s.logoRef === 713)?.neden === 'sevk edilmiş');
    assert.deepEqual(await siparisDegisebilirligiOku(ortam.vt, kopru(), 799), { tur: 'basarili', veri: null });
  });

  test('teklif değişikliği PUT ile yardımcının alan adlarıyla gider; kilitli satır değişirse ret iletisi gelir', async () => {
    const r = await teklifDegisikligiGonder(ortam.vt, kopru(), 801, { gecerlilik: '2026-12-31', satirlar: [satir(811, 7, 110), satir(812, 3, 50), satir(undefined, 2, 10)] });
    assert.deepEqual(r, { tur: 'basarili', logicalRef: 801 });
    const g = veri.govdeler.at(-1);
    assert.equal(g?.yontem, 'PUT');
    assert.equal(g?.yol, '/api/SalesOffer/801');
    assert.deepEqual((g?.govde as { lines: unknown[] }).lines[0], { logicalRef: 811, type: 0, masterCode: 'ORN-MLZ-1', quantity: 7, price: 110, unitCode: 'ADET' });
    assert.equal((g?.govde as { validUntil: string }).validUntil, '2026-12-31');
    const k = await teklifDegisikligiGonder(ortam.vt, kopru(), 801, { satirlar: [satir(811, 7, 110), satir(812, 4, 50), satir(813, 2, 10)] });
    assert.equal(k.tur, 'reddedildi');
    assert.ok(k.tur === 'reddedildi' && k.ileti.includes('siparişe dönmüş'), JSON.stringify(k));
  });

  test('sipariş değişikliği: yalnız closeLines satırı kapanır, bilinmeyen satır ret, sevkli satır dokunulmaz, sevkli satır değişirse ret', async () => {
    const b = await siparisDegisikligiGonder(ortam.vt, kopru(), 701, { durum: 1, satirlar: [satir(711, 12, 100), satir(713, 2, 30)] });
    assert.ok(b.tur === 'reddedildi' && b.ileti.includes('712 gövdede yok'), JSON.stringify(b));
    assert.equal(veri.siparisler.get(701)?.satirlar.find((s) => s.ref === 712)?.kapali, false, 'sessizce kapanmaz');
    const r = await siparisDegisikligiGonder(ortam.vt, kopru(), 701, { durum: 1, satirlar: [satir(711, 12, 100), satir(713, 2, 30)], kapatilacak: [712] });
    assert.deepEqual(r, { tur: 'basarili', logicalRef: 701 });
    assert.deepEqual((veri.govdeler.at(-1)?.govde as { closeLines: number[] }).closeLines, [712]);
    const o = veri.siparisler.get(701);
    assert.deepEqual(o?.satirlar.map((s) => [s.ref, s.miktar, s.kapali]), [[711, 12, false], [712, 5, true], [713, 2, false]]);
    assert.equal((veri.govdeler.at(-1)?.govde as { orderStatus: number }).orderStatus, 1);
    const k = await siparisDegisikligiGonder(ortam.vt, kopru(), 701, { satirlar: [satir(711, 12, 100), satir(713, 3, 30)] });
    assert.ok(k.tur === 'reddedildi' && k.ileti.includes('sevk edilmiş'), JSON.stringify(k));
  });

  test('sipariş iptali kendi anahtarıyla; sevkli sipariş iptal edilmez, sevksiz iptal edilir (silme değil)', async () => {
    assert.equal((await siparisIptaliGonder(ortam.vt, kopru(), 701)).tur, 'kapali');
    await ayar('logo.satis-siparisi-iptal-gonderimi', true);
    const k = await siparisIptaliGonder(ortam.vt, kopru(), 701);
    assert.ok(k.tur === 'reddedildi' && k.ileti.includes('kalan satırları kapatın'), JSON.stringify(k));
    const o = veri.siparisler.get(701);
    if (o) o.satirlar = o.satirlar.filter((s) => s.kilit === null);
    assert.deepEqual(await siparisIptaliGonder(ortam.vt, kopru(), 701), { tur: 'basarili', logicalRef: 701 });
    assert.equal(veri.siparisler.get(701)?.iptal, true);
    assert.equal(veri.govdeler.at(-1)?.yol, '/api/SalesOrder/701/cancel');
    assert.ok(!sahte.istekler.some((i) => i.yontem === 'DELETE'), 'silme isteği hiç çıkmaz');
  });

  test('akışlar Hazırlık\'ta kod var, bağlanmadı (Siparişler ekranı ayrı iş); teklif durumu 4636 A ile bağlı', () => {
    for (const a of ['satis-degisiklik', 'satis-siparisi-iptal']) assert.equal(LOGO_AKISLARI.find((x) => x.anahtar === a)?.kaynak, 'baglanmadi', a);
    assert.equal(LOGO_AKISLARI.find((x) => x.anahtar === 'teklif-kapatma')?.kaynak, 'bagli');
  });
});

describe('4172-4: değişebilirlik cevabı ayıklama', () => {
  test('satır nedeni metin ya da null; bozuk satır tüm cevabı okunmamış sayar', () => {
    const iyi = { editable: true, reason: null, lines: [{ logicalRef: 1, editable: false, reason: 'sevk edilmiş' }] };
    assert.deepEqual(degisebilirligiAyikla(iyi), { degisir: true, neden: null, satirlar: [{ logoRef: 1, degisir: false, neden: 'sevk edilmiş' }] });
    assert.equal(degisebilirligiAyikla({ ...iyi, lines: [{ logicalRef: 1 }] }), null);
    assert.equal(degisebilirligiAyikla({ editable: 'evet', lines: [] }), null);
  });
});
