import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  ESKI_YARDIMCI_OKUMA_ILETISI, GONDERILMEDI_BASLIGI, HIZMET_KARSILAMA_ILETISI, HIZMET_TALEBI_ESKI_YARDIMCI, hizmetDenetimKarari, hizmetTalebiOncusu,
  ilkHizmetTalebiBekleniyor, sonucBasligi, talepGovdesi, talepHizmetDenetiminiAyikla, YARDIMCIDA_YOK_ILETISI, type GonderilecekTalep,
} from './kurallar.ts';

// 4667: hizmet kalemli talep Logo'ya hizmet satırı olarak gider (saf kurallar).
const talep = (satirlar: GonderilecekTalep['satirlar']): GonderilecekTalep => ({ id: 1, no: 'ORN-T-1', tarih: '2026-12-21', ihtiyacTarihi: null, satirlar });
const malzeme = { satirId: 11, stokKodu: 'ORN-HM-1', miktar: '2', birim: 'adet' };
const hizmet = { satirId: 12, stokKodu: 'ORN-HZ-1', hizmet: true, miktar: '1', birim: 'adet' };
const govde = (t: GonderilecekTalep): Record<string, unknown> => { const r = talepGovdesi(t); assert.ok('govde' in r); return r.govde; };
const satirlar = (g: Record<string, unknown>): Record<string, unknown>[] => g['lines'] as Record<string, unknown>[];

describe('4667 talep satır türü', () => {
  test('TH-1 yalnız malzemeli talebin gövdesi tür alanı taşımaz (kabul 8)', () => {
    const g = govde(talep([malzeme, { ...malzeme, satirId: 13, hizmet: false }]));
    for (const x of satirlar(g)) assert.equal('lineType' in x, false);
  });
  test('TH-2 hizmetli talepte her satır kendi türüyle: malzeme 0, hizmet 4; tek gövde (kabul 1, 2)', () => {
    const g = govde(talep([malzeme, hizmet]));
    assert.deepEqual(satirlar(g).map((x) => [x['itemCode'], x['lineType']]), [['ORN-HM-1', 0], ['ORN-HZ-1', 4]]);
    assert.deepEqual(satirlar(govde(talep([hizmet]))).map((x) => x['lineType']), [4]);
  });
  test('TH-3 karta bağlı olmayan kalem reddedilir (malzeme ya da hizmet)', () => {
    assert.deepEqual(talepGovdesi(talep([{ ...hizmet, stokKodu: null }])), { hata: 'Kalem 1: karta bağlı değil.' });
  });
});

describe('4667 hizmet satırı denetimi', () => {
  test('TH-4 cevap ayıklama: biçim dışı null; türler tekil ve sıralı', () => {
    assert.equal(talepHizmetDenetiminiAyikla({ found: 'evet', seenTypes: [] }), null);
    assert.equal(talepHizmetDenetiminiAyikla([]), null);
    assert.deepEqual(talepHizmetDenetiminiAyikla({ found: false, seenTypes: [4, 0, 0, 'x'] }), { bulundu: false, gorulenTurler: [0, 4] });
  });
  test('TH-5 karar: bulundu gider; bulunmadı durur ve görülen türleri yazar (kabul 9); eski yardımcı bekler (kabul 4); okuma hatası bekler', () => {
    assert.deepEqual(hizmetDenetimKarari({ tur: 'basarili', veri: { bulundu: true, gorulenTurler: [0, 4] } }), { tur: 'gider' });
    const dur = hizmetDenetimKarari({ tur: 'basarili', veri: { bulundu: false, gorulenTurler: [0, 1] } });
    assert.equal(dur.tur, 'durur');
    assert.match('ileti' in dur ? dur.ileti : '', /^Gönderilmedi: .*görülen türler: 0, 1\)/);
    const bos = hizmetDenetimKarari({ tur: 'basarili', veri: { bulundu: false, gorulenTurler: [] } });
    assert.match('ileti' in bos ? bos.ileti : '', /talep satırı türü okunamadı/);
    for (const ileti of [ESKI_YARDIMCI_OKUMA_ILETISI, YARDIMCIDA_YOK_ILETISI]) {
      assert.deepEqual(hizmetDenetimKarari({ tur: 'reddedildi', ileti }), { tur: 'bekler', ileti: HIZMET_TALEBI_ESKI_YARDIMCI, beklemeMs: 600_000 });
    }
    const hata = hizmetDenetimKarari({ tur: 'okuma-hatasi', ileti: 'Logo okuması başarısız (500).' });
    assert.equal(hata.tur, 'bekler');
    assert.match('ileti' in hata ? hata.ileti : '', /^Gönderilmedi: hizmet satırı denetimi okunamadı/);
  });
});

describe('4667 ilk deneme kapısı', () => {
  const k = [{ id: 1, hizmetli: false }, { id: 2, hizmetli: true }, { id: 3, hizmetli: true }, { id: 4, hizmetli: true }];
  test('TH-6 hiçbiri denenmemişse sıradaki ilk hizmetli öncüdür; malzemeli öncü olmaz', () => {
    assert.equal(hizmetTalebiOncusu(k, () => false), 2);
    assert.equal(hizmetTalebiOncusu([{ id: 1, hizmetli: false }], () => false), null);
  });
  test('TH-7 denenmiş (niyetli ya da sonuçlu) hizmetli varsa o öncüdür; ötekiler bekler (kabul 10)', () => {
    assert.equal(hizmetTalebiOncusu(k, (id) => id === 3), 3);
    assert.equal(hizmetTalebiOncusu(k, (id) => id === 3 || id === 4), 3);
    assert.match(ilkHizmetTalebiBekleniyor('ORN-T-3'), /^İlk hizmet talebinin sonucu bekleniyor \(ORN-T-3\)/);
  });
});

describe('4667 D5 yazılar', () => {
  test('TH-8 CORE\'un durdurduğu belgenin başlığı "Gönderilmedi"; Logo\'nun reddi "Logo reddetti" kalır', () => {
    assert.equal(sonucBasligi('ulasilamadi', HIZMET_TALEBI_ESKI_YARDIMCI), GONDERILMEDI_BASLIGI);
    assert.equal(sonucBasligi('reddedildi', HIZMET_KARSILAMA_ILETISI), GONDERILMEDI_BASLIGI);
    assert.equal(sonucBasligi('reddedildi', 'Logo reddetti: Kayit kilitli'), 'Logo reddetti');
  });
});
