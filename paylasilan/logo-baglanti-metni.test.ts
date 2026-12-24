import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { OKUMA_SURUYOR, baglantiHatasiMetni, baglantiHatasiOzeti, lisansDoluMu, yazilamiyorSatirlari, yazmaOturumu, yazmaOturumuCumlesi } from './logo-baglanti-metni.ts';
import type { LogoYardimciBaglantiHatasi } from './sozlesme/logo.ts';

const hata: LogoYardimciBaglantiHatasi = {
  zaman: '2026-11-25T09:14:00.000Z', adim: 'UserLogin', kod: -93, ileti: '[code=-93] Kullanıcı sayısı limiti aşılmıştır',
  aciklama: 'Logo lisansı dolu ya da oturum başka yerde açık.', yenidenDeneme: '2026-11-25T09:19:00.000Z',
};

describe('Logo bağlantı hatası metni (3698)', () => {
  test('zaman tesis saatiyle, adım, kod, açıklama ve yeniden deneme saati yazılır', () => {
    const m = baglantiHatasiMetni(hata, new Date('2026-11-25T09:15:00.000Z'));
    assert.deepEqual(m, { baslik: '25.11.2026 12:14 · UserLogin · kod -93', ayrinti: 'Logo lisansı dolu ya da oturum başka yerde açık', yenidenDeneme: '12:19', gecti: false });
    assert.equal(baglantiHatasiOzeti(hata, new Date('2026-11-25T09:15:00.000Z')),
      'Logo lisansı dolu ya da oturum başka yerde açık. 25.11.2026 12:14 · UserLogin · kod -93 · Logo: [code=-93] Kullanıcı sayısı limiti aşılmıştır · Yeniden deneme: 12:19');
  });
  test('bilinmeyen kod düz gösterilir: açıklama yoksa Logo\'nun metni, ikisi de yoksa boş; bekleme bildirilmediyse yeniden deneme yok', () => {
    const m = baglantiHatasiMetni({ ...hata, kod: null, aciklama: null, yenidenDeneme: null });
    assert.equal(m.baslik, '25.11.2026 12:14 · UserLogin · kod okunamadı');
    assert.equal(m.ayrinti, '[code=-93] Kullanıcı sayısı limiti aşılmıştır');
    assert.equal(m.yenidenDeneme, null);
    assert.equal(m.gecti, false);
    assert.equal(baglantiHatasiMetni({ ...hata, adim: null, aciklama: null, ileti: null }).ayrinti, '');
  });
  test('yeniden deneme saati geçtiyse işaretlenir', () => {
    assert.equal(baglantiHatasiMetni(hata, new Date('2026-11-25T09:20:00.000Z')).gecti, true);
    assert.match(baglantiHatasiOzeti(hata, new Date('2026-11-25T09:20:00.000Z')), /zamanı geçti/);
  });
  test('yazılamıyor uyarısı üç satırdır: özet, neden, teknik ayrıntı; çift nokta olmaz', () => {
    const m = yazilamiyorSatirlari(hata, new Date('2026-11-25T09:15:00.000Z'));
    assert.equal(m.ozet, 'Logo lisansı dolu: okuma sürüyor, giden belgeler bekliyor.', '4092: -93 lisans doludur');
    assert.equal(yazilamiyorSatirlari({ ...hata, kod: -7, ileti: 'Parola hatalı.' }).ozet, "Logo'ya yazılamıyor: oturum açılamıyor, giden belgeler bekliyor.");
    assert.equal(m.neden, 'Logo lisansı dolu ya da oturum başka yerde açık');
    assert.equal(m.teknik, '25.11.2026 12:14 · UserLogin · kod -93 · Logo: [code=-93] Kullanıcı sayısı limiti aşılmıştır · Yeniden deneme: 12:19');
    const noktali = yazilamiyorSatirlari({ ...hata, aciklama: null, ileti: 'Parola hatalı.' }, new Date('2026-11-25T09:15:00.000Z'));
    assert.equal(noktali.neden, 'Parola hatalı');
    assert.ok(!noktali.teknik.includes('..') && !baglantiHatasiOzeti({ ...hata, aciklama: null, ileti: 'Parola hatalı.' }).includes('..'));
  });
});

describe('4092: Logo lisansı dolu ve yazma oturumu satırı', () => {
  test('lisans dolu: yeni yardımcıda kod -93, eski yardımcıda Logo\'nun metni ([code=-93] ya da "Kullanıcı sayısı limiti"); başka kod lisans sayılmaz', () => {
    assert.equal(lisansDoluMu({ kod: -93, ileti: null }), true);
    assert.equal(lisansDoluMu({ kod: null, ileti: 'Logo Connect false: Kullanıcı sayısı limiti aşılmıştır.' }), true);
    assert.equal(lisansDoluMu({ kod: null, ileti: '[code=-93] Kullanici sayisi limiti asilmistir' }), true);
    assert.equal(lisansDoluMu({ kod: -7, ileti: 'Firma açılamadı' }), false);
    assert.equal(lisansDoluMu({ kod: null, ileti: null }), false);
  });
  test('yazma oturumu: lisans dolu (son deneme saati), eski yardımcı, açılamıyor, açık, henüz denenmedi; okuma ayrıca sürer', () => {
    assert.deepEqual(yazmaOturumu({ baglanti: 'acik', yazilamiyor: hata, yardimciEski: false, yazmaAcik: null }), { durum: 'lisans-dolu', metin: 'lisans dolu (son deneme 12:14)' });
    assert.equal(yazmaOturumu({ baglanti: 'acik', yazilamiyor: hata, yardimciEski: true }).durum, 'lisans-dolu', 'eski yardımcıda da lisans metni tanınır');
    assert.equal(yazmaOturumu({ baglanti: 'acik', yazilamiyor: null, yardimciEski: true }).metin, 'eski yardımcı (oturum durumunu bildirmiyor)');
    assert.deepEqual(yazmaOturumu({ baglanti: 'acik', yazilamiyor: { ...hata, kod: -7, ileti: 'x' }, yardimciEski: false }), { durum: 'acilamiyor', metin: 'açılamıyor (son deneme 12:14)' });
    assert.deepEqual(yazmaOturumu({ baglanti: 'acik', yazilamiyor: null, yardimciEski: false, yazmaAcik: '2026-11-25T09:30:00.000Z' }), { durum: 'acik', metin: 'açık (son 12:30)' });
    assert.equal(yazmaOturumu({ baglanti: 'acik', yardimciEski: false }).durum, 'bilinmiyor');
    // 4947: bağlantı kapalı ya da köprü ayarı eksikken önceki açık oturum ya da hata gösterilmez, "okuma sürer" de yazılmaz.
    for (const [baglanti, metin] of [['kapali', 'kapalı (Logo bağlantısı kapalı)'], ['ortam-degiskeni-yok', 'kapalı (köprü adresi ya da anahtarı eksik)']] as const) {
      const o = yazmaOturumu({ baglanti, yazilamiyor: hata, yardimciEski: true, yazmaAcik: '2026-11-25T09:30:00.000Z' });
      assert.deepEqual(o, { durum: 'kapali', metin });
      assert.equal(yazmaOturumuCumlesi(o), `${metin}.`);
    }
    assert.equal(yazmaOturumuCumlesi(yazmaOturumu({ baglanti: 'acik', yardimciEski: false })), `henüz denenmedi. ${OKUMA_SURUYOR}`);
    assert.match(OKUMA_SURUYOR, /Okuma .*sürer/);
  });
});
