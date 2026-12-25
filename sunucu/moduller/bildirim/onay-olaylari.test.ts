import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ANAHTARLI_TURLER, BILDIRIM_TURLERI, EK_ALICI_GORME_ISLEMLERI, ekAliciTuruMu, type BildirimTuru, type BildirimTuruTanimi } from '#paylasilan/sozlesme/bildirim.ts';
import { turKonusu, turOnayi } from '#paylasilan/sozlesme/bildirim-eposta.ts';
import { ekAlicilariEkle, varsayilanTetikleyici } from './kurallar.ts';

// 4445: onaya giden kaydın beklediği ve kararın sonucu. Yeni türler kapalı gelir (anahtarlı), e-postası açıktır.
const BEKLIYOR = ['plan.taslak-onay-bekliyor', 'rota.revizyon-onay-bekliyor', 'formlar.kayit-onay-bekliyor', 'finans.onay-bekliyor', 'stok.sayim-farki-onay-bekliyor'] as const;
const SONUC = [
  'plan.taslak-onaylandi', 'plan.taslak-geri-gonderildi', 'rota.revizyon-onaylandi', 'rota.revizyon-geri-gonderildi', 'formlar.kayit-onaylandi',
  'formlar.kayit-geri-gonderildi', 'finans.onaylandi', 'finans.reddedildi', 'stok.sayim-farki-onaylandi', 'stok.sayim-farki-reddedildi',
] as const;
const ESKI_SONUC = [
  'satin-alma.talep-onaylandi', 'satin-alma.talep-reddedildi', 'malzemeler.kart-onaylandi', 'malzemeler.kart-reddedildi', 'siparisler.siparis-onaylandi',
  'siparisler.siparis-iptal-edildi', 'siparisler.iskonto-onaylandi', 'siparisler.termin-onaylandi', 'ik.izin-onaylandi', 'ik.izin-reddedildi', 'projeler.gorev-onaylandi',
] as const;
const YENI: readonly BildirimTuru[] = [...BEKLIYOR, ...SONUC];

describe('onay olayları (4445)', () => {
  test('T1: yeni türler anahtarlıdır (olay anahtarı satırsız kapalı), e-posta tetikleyicisi açıktır', () => {
    for (const tur of YENI) {
      assert.ok((ANAHTARLI_TURLER as readonly string[]).includes(tur), tur);
      assert.equal(varsayilanTetikleyici(tur).eposta, true, tur);
      assert.equal(varsayilanTetikleyici(tur).zaman, 'hemen', tur);
    }
  });

  test('T1: var olan onay sonucu türlerinde e-posta varsayılanı açık; olay anahtarı yine anahtarlı (kapalı)', () => {
    for (const tur of ESKI_SONUC) {
      assert.equal(BILDIRIM_TURLERI[tur].varsayilan.eposta, true, tur);
      assert.ok((ANAHTARLI_TURLER as readonly string[]).includes(tur), tur);
    }
    assert.equal(BILDIRIM_TURLERI['malzemeler.kart-onay-bekliyor'].varsayilan.eposta, true);
  });

  test('bekliyor görevdir ve onay işlemine gider; sonuç kayda bağlıdır (alan işlemi yok)', () => {
    const alan: Record<(typeof BEKLIYOR)[number], readonly string[]> = {
      'plan.taslak-onay-bekliyor': ['plan.canliya-al'], 'rota.revizyon-onay-bekliyor': ['rota.onayla'],
      'formlar.kayit-onay-bekliyor': [], 'finans.onay-bekliyor': ['finans.onay'], 'stok.sayim-farki-onay-bekliyor': ['stok.sayim-onayla'],
    };
    for (const tur of BEKLIYOR) {
      assert.equal(BILDIRIM_TURLERI[tur].sinif, 'gorev', tur);
      assert.deepEqual(BILDIRIM_TURLERI[tur].alanIslemler, alan[tur], tur);
    }
    for (const tur of SONUC) assert.deepEqual(BILDIRIM_TURLERI[tur].alanIslemler, [], tur);
  });

  test('T2: konu eşlemesi; plan ve rota Planlama, stok Üretim, form ve finans Genel', () => {
    assert.equal(turKonusu('plan.taslak-onay-bekliyor'), 'planlama');
    assert.equal(turKonusu('rota.revizyon-onaylandi'), 'planlama');
    assert.equal(turKonusu('stok.sayim-farki-reddedildi'), 'uretim');
    assert.equal(turKonusu('formlar.kayit-onaylandi'), 'genel');
    assert.equal(turKonusu('finans.onay-bekliyor'), 'genel');
  });

  test('T4: yeni türlerin ekranı ?eylem= bilmez; e-postada Onayla/Reddet düğmesi yok', () => {
    for (const tur of YENI) assert.equal(turOnayi(tur), null, tur);
    assert.deepEqual(turOnayi('satin-alma.talep-onay-bekliyor'), { reddet: true });
  });

  test('T5: ek alıcı yalnız sonuç türlerinde; kaydı okuyan işlemi taşımayan seçilen kişi almaz (R3)', () => {
    for (const tur of SONUC) assert.ok(ekAliciTuruMu(tur), tur);
    for (const tur of BEKLIYOR) assert.equal(ekAliciTuruMu(tur), false, tur);
    assert.equal(EK_ALICI_GORME_ISLEMLERI['finans.reddedildi'], 'finans.oku');
    assert.equal(EK_ALICI_GORME_ISLEMLERI['stok.sayim-farki-onaylandi'], 'stok.sayim');
    const islemler = new Map<number, readonly ('finans.oku' | 'finans.yaz')[]>([[2, ['finans.oku']], [3, ['finans.yaz']]]);
    assert.deepEqual(ekAlicilariEkle([1], [2, 3], islemler, 'finans.oku'), [1, 2]);
  });

  test('5046: onay sonucu bayrağı bütün sonuç türlerindedir ve yalnız kayda bağlı bilgi türünde durur', () => {
    const tanimlar: Record<string, BildirimTuruTanimi> = BILDIRIM_TURLERI;
    for (const tur of [...SONUC, ...ESKI_SONUC, 'stok.teslim-reddedildi'] as const) assert.equal(tanimlar[tur]?.onaySonucu, true, tur);
    for (const tur of BEKLIYOR) assert.equal(tanimlar[tur]?.onaySonucu, undefined, tur);
    for (const [tur, t] of Object.entries(tanimlar)) {
      if (t.onaySonucu !== true) continue;
      assert.deepEqual([t.sinif ?? 'bilgi', t.alanIslemler.length, t.kapaliykenYazilmaz], ['bilgi', 0, undefined], tur);
    }
  });
});
