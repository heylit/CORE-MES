import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { SorunAyrintisi } from '#paylasilan/sozlesme/sorun.ts';
import { gelistirmePaketi, iletiParcala, konumSatirlari, maskele } from './paket.ts';
import type { PaketBilgisi } from './paket.ts';
import type { StokUyusmazligi } from './stok-uyusmazligi.ts';

const AN = '2026-06-15T09:00:00.000Z';
const BILGI: PaketBilgisi = { bilinenUcMu: (a) => ['POST /siparisler/:id/onayla', 'GET /siparisler/:id'].includes(a), kisit: 'siparis_no_benzersiz' };
const YOK = { ileti: false, not: false };
const TEMEL: SorunAyrintisi = {
  id: 7, tur: 'ekran', neden: 'bos-deger', baslik: 'Satış siparişleri ekranında hata: boş değer okundu', sayfa: '/siparisler/:id', uc: null, durum: 'yeni', surumSorusu: false,
  kez: 14, kisiSayisi: 6, ilkAn: AN, ilkSurum: '2026.06.14-1', sonAn: AN, sonSurum: '2026.06.15-1', gunler: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 9],
  not: null, duzeltmeAn: null, duzeltmeCommit: null, izlenenGun: 0, yokEsik: null, kullanim: null, eylemler: [], surum: 1,
  ornekler: [{
    an: AN, kisiId: 12, surum: '2026.06.15-1', hataKodu: null, ileti: 'TypeError: Cannot read properties of undefined',
    yigin: 'TypeError: Cannot read properties of undefined\n    at EmirSatiri (assets/Siparis-Bx31.js:12:3044)\n    at async Nesne.oku [as onClick] (sunucu/moduller/siparis/servis.ts:4:2)',
    adimlar: [{ an: '2026-06-15T08:59:48.000Z', yontem: 'POST', uc: '/siparisler/:id/onayla', durum: 409, sureMs: 40, kez: 1 }, { an: '2026-06-15T08:59:58.500Z', yontem: 'GET', uc: '/siparisler/:id', durum: 200, sureMs: 12, kez: 3 }],
  }],
};
const ornekli = (ek: Partial<SorunAyrintisi['ornekler'][number]>, ust: Partial<SorunAyrintisi> = {}): SorunAyrintisi =>
  ({ ...TEMEL, ...ust, ornekler: TEMEL.ornekler.map((o) => ({ ...o, ...ek })) });

describe('geliştirme paketi', () => {
  test('düzeltmeye yeten bilgiyi taşır: yer, sürüm, sayı, adımlar, hata türü ve konum', () => {
    const { metin, dosyaAdi } = gelistirmePaketi(TEMEL, YOK, BILGI);
    assert.equal(dosyaAdi, 'sorun-S-7.md');
    for (const parca of [
      '# Sorun S-7: boş değer okundu', 'ekranı (/siparisler/:id)', 'Görülme: 14 kez, 6 kişi', 'sürüm 2026.06.15-1',
      '- 12 sn önce: POST /siparisler/:id/onayla, sonuç 409, 40 ms', '- 1,5 sn önce: GET /siparisler/:id, sonuç 200, 12 ms, 3 kez',
      'Hata türü: TypeError', 'at EmirSatiri (assets/Siparis-Bx31.js:12:3044)', 'at Nesne.oku (sunucu/moduller/siparis/servis.ts:4:2)',
    ]) assert.ok(metin.includes(parca), `${parca}\n---\n${metin}`);
    assert.ok(!metin.includes('Cannot read'), 'yığının ilk satırı iletinin kendisidir');
    assert.ok(!metin.includes('12,'), 'kişi numarası girmez');
  });

  test('K6, T10: hangi alana konursa konsun değer varsayılan pakete girmez', () => {
    const D = 'ORN Metal Sanayi';
    const adim = TEMEL.ornekler[0]?.adimlar?.[0];
    assert.ok(adim !== undefined);
    const haller: Record<string, SorunAyrintisi> = {
      ileti: ornekli({ ileti: `TypeError: ${D} bulunamadı` }),
      'hata adı': ornekli({ ileti: `${D}: olmadı` }),
      'yığının ilk satırı': ornekli({ yigin: `Error: ${D}\n    at f (assets/a.js:1:1)` }),
      'çok satırlı ileti': ornekli({ yigin: `Error: x\n at ${D} (12)\n    at f (assets/a.js:1:1)` }),
      'işlev adı': ornekli({ yigin: `    at ${D} (assets/a.js:1:1)` }),
      'dosya yolu': ornekli({ yigin: `    at f (C:/${D}/a.js:1:1)\n    at f (https://${D.replaceAll(' ', '')}.example/a.js:1:1)` }),
      'ekran yolu': ornekli({}, { sayfa: `/siparisler/${D}/x` }),
      uç: ornekli({}, { tur: 'sunucu', sayfa: null, uc: `GET /siparisler/${D}` }),
      iş: ornekli({}, { tur: 'is', sayfa: null, uc: D }),
      kısıt: ornekli({ ileti: 'duplicate' }, { tur: 'sunucu', sayfa: null, uc: null }),
      not: { ...TEMEL, not: `${D} aradı` },
      başlık: { ...TEMEL, baslik: `${D} ekranında hata` },
      neden: { ...TEMEL, neden: D },
      sürüm: ornekli({ surum: D }, { ilkSurum: D, sonSurum: D }),
      'düzeltme commit': { ...TEMEL, duzeltmeCommit: D },
      'hata kodu': ornekli({ hataKodu: D }),
      'adım ucu': ornekli({ adimlar: [{ ...adim, uc: `/siparisler/${D}` }] }),
      'adım yöntemi': ornekli({ adimlar: [{ ...adim, yontem: D }] }),
    };
    for (const [yer, s] of Object.entries(haller)) {
      const { metin } = gelistirmePaketi(s, YOK, BILGI);
      for (const parca of ['ORN', 'Metal', 'Sanayi']) assert.ok(!metin.includes(parca), `${yer}: ${metin}`);
    }
  });

  test('kısıt adı yalnız şemada varsa girer; veritabanı kodu girer, değer girmez', () => {
    const s = (kisit: string) => ornekli({ ileti: `23505 ${kisit}: duplicate key value` }, { tur: 'sunucu', sayfa: null, uc: null, neden: 'beklenmeyen' });
    const bilinen = gelistirmePaketi(s('siparis_no_benzersiz'), YOK, BILGI).metin;
    assert.ok(bilinen.includes('Veritabanı hata kodu: 23505') && bilinen.includes('Kısıt: siparis_no_benzersiz'), bilinen);
    assert.ok(!gelistirmePaketi(s('orn_metal'), YOK, BILGI).metin.includes('orn_metal'));
  });

  test('K6: işaretlenen metin tek başına ve maskelenerek girer', () => {
    const s: SorunAyrintisi = { ...ornekli({ ileti: 'TypeError: Emir "ORN-9" 4123 açılmadı' }), not: 'Depodan arandı 0500' };
    const iletili = gelistirmePaketi(s, { ileti: true, not: false }, BILGI);
    assert.ok(iletili.metin.includes('## Hata metni (kişi ekledi)\nEmir [gizlendi] [gizlendi] açılmadı'), iletili.metin);
    assert.ok(!iletili.metin.includes('Depodan'));
    const notlu = gelistirmePaketi(s, { ileti: false, not: true }, BILGI).metin;
    assert.ok(notlu.includes('Depodan arandı [gizlendi]') && !notlu.includes('açılmadı'), notlu);
    assert.deepEqual([iletili.ileti, iletili.not], ['Emir [gizlendi] [gizlendi] açılmadı', 'Depodan arandı [gizlendi]'], 'kişi eklenecek hâli okur');
  });

  test('K7: kayda eklenen yeni alan pakete kendiliğinden girmez', () => {
    const yeni = { ...TEMEL, musteri: 'YENI-DEGER', ornekler: TEMEL.ornekler.map((o) => ({ ...o, govde: 'YENI-DEGER', adimlar: (o.adimlar ?? []).map((a) => ({ ...a, adres: 'YENI-DEGER' })) })) };
    assert.equal(gelistirmePaketi(yeni, { ileti: true, not: true }, BILGI).metin, gelistirmePaketi(TEMEL, { ileti: true, not: true }, BILGI).metin);
  });

  test('örneği silinmiş sorunun paketi de kurulur; takılmanın metni sorulmaz', () => {
    const { metin, ileti } = gelistirmePaketi({ ...TEMEL, ornekler: [] }, { ileti: true, not: true }, BILGI);
    assert.ok(metin.includes('Görülme: 14 kez') && !metin.includes('## Teknik'), metin);
    assert.equal(ileti, null);
    const takilma = gelistirmePaketi(ornekli({ ileti: 'Sunucu 2,4 saniye hiçbir isteğe cevap veremedi.', yigin: null, adimlar: null }, { tur: 'takilma', neden: 'takilma' }), YOK, BILGI);
    assert.equal(takilma.ileti, null);
    assert.ok(takilma.metin.includes('## Teknik\nSüre: 2,4 sn') && !takilma.metin.includes('Hata türü'), takilma.metin);
  });
});

test('maske: tırnak içi, sayı, e-posta, adres ve kod biçimi gizlenir; düz söz kalır', () => {
  assert.equal(maskele('Kayıt \'x y\' a@b.example 10.0.0.5 http://s/a AB-12.3 ORN-PARCA bulunamadı'), 'Kayıt [gizlendi] [gizlendi] [gizlendi] [gizlendi] [gizlendi] [gizlendi] bulunamadı');
});

test('ileti ayrıştırma: tanınmayan hata adı tür sayılmaz', () => {
  assert.deepEqual(iletiParcala('OrnHatasi: x'), { vtKodu: null, kisit: null, tur: null, metin: 'OrnHatasi: x' });
  assert.deepEqual(iletiParcala('RangeError: x'), { vtKodu: null, kisit: null, tur: 'RangeError', metin: 'x' });
  assert.deepEqual(iletiParcala('Hata1: x').vtKodu, null);
});

test('Firefox yığını da okunur, eklenti ve tarayıcı satırı girmez', () => {
  assert.deepEqual(konumSatirlari('toplamOku@assets/a.js:1:95\n@assets/a.js:1:1\nf@moz-extension://x/a.js:1:1\nat <anonymous>'), ['at toplamOku (assets/a.js:1:95)', 'at (adsız) (assets/a.js:1:1)']);
});

describe('stok uyuşmazlığının paketi (T11)', () => {
  const SAYI: SorunAyrintisi = { ...TEMEL, tur: 'sayi', neden: 'stok-defter', sayfa: null, ornekler: TEMEL.ornekler.map((o) => ({ ...o, ileti: '3 stok satırı hareketlerin toplamını tutmuyor.', yigin: null, adimlar: null })) };
  const FARK = {
    kalem: 1, lotlu: true, statulu: false, kaliteDurumu: 'karar_bekliyor', bakiye: '1120.000', defter: '1118.500', hareketSayisi: 7,
    hareketler: [{ tur: 'cikis', miktar: '-1.500', an: '2026-06-14T08:00:00.000Z' }, { tur: 'sayim_fazla', miktar: '3.000', an: '2026-06-13T08:00:00.000Z' }],
  };
  const stok: StokUyusmazligi = { an: AN, toplam: 3, farklar: [FARK, { ...FARK, kalem: 2, lotlu: false, statulu: true, kaliteDurumu: 'serbest', bakiye: '0.000', defter: '4.000', hareketSayisi: 0, hareketler: [] }] };

  test('her satırın farkı ve son hareketleri yazılır; sığmayan satır ve hareket sayısıyla söylenir', () => {
    const { metin } = gelistirmePaketi(SAYI, YOK, { ...BILGI, stok });
    assert.ok(metin.includes([
      '## Stok farkları', 'Son denetim: 2026-06-15T09:00:00Z, tutmayan satır: 3',
      '- KALEM-1 (lotlu, statü yok, kalite karar bekliyor): stokta 1.120, hareket toplamı 1.118,5, fark +1,5',
      '  - 2026-06-14T08:00:00Z çıkış -1,5', '  - 2026-06-13T08:00:00Z sayım fazlası +3', '  - daha eski 5 hareket var',
      '- KALEM-2 (lotsuz, statü var, kalite serbest): stokta 0, hareket toplamı 4, fark -4', '  - bu satırda hareket yok',
      '1 satır daha var; yalnız en büyük farklar yazıldı.',
    ].join('\n')), metin);
    assert.match(gelistirmePaketi(SAYI, YOK, { ...BILGI, stok: null }).metin, /Son denetim okunamadı/);
    assert.ok(!gelistirmePaketi(TEMEL, YOK, BILGI).metin.includes('Stok farkları'));
  });

  test('hangi alana konursa konsun ad, kod ve numara pakete girmez', () => {
    const D = 'ORN-4711 Metal';
    const bozuk = {
      ...FARK, kaliteDurumu: D, bakiye: D, defter: D, malzemeAd: D, lotNo: D, konumKod: D,
      hareketler: [{ tur: D, miktar: D, an: AN, kisiAd: D, belgeNo: D, uretimEmriNo: D }],
    };
    const { metin } = gelistirmePaketi(SAYI, YOK, { ...BILGI, stok: { ...stok, farklar: [bozuk] } });
    assert.ok(!/ORN|4711|Metal/.test(metin), metin);
    assert.match(metin, /kalite bilinmiyor\): stokta bilinmiyor/);
  });
});
