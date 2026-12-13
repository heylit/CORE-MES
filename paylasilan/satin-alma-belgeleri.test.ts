import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  istekMetniDoldur, siparisEmriModeli, siparisEmriToplami, teklifTalebiModeli, type SiparisEmriAyari, type SiparisEmriGirdisi, type TeklifTalebiGirdisi,
} from './satin-alma-belgeleri.ts';

// 4425 E5: e-postaya eklenen belgenin modeli; basılan formla aynı hesap (kalem başına yuvarlanan tutar ve KDV) ve fiyatsız teklif formu.
const BANT = { dokNo: 'ORN-F-01', revTarihi: '01.01.2026', revNo: '02', gizlilik: 'Hizmete özel', uyari: 'ORN uyarı' };
const AYAR: SiparisEmriAyari = { ...BANT, teslimYeri: 'ORN Depo', kdvOrani: '20', sartname: '', genelSartlar: ['ORN şart 1'] };
const SIPARIS: SiparisEmriGirdisi = {
  siparisNo: 'SA-ORN-7', siparisTarihi: '2026-11-22', rfqNo: 'RFQ-ORN-3', talepNo: 'T-ORN-1',
  tedarikci: { ad: 'ORN Tedarik A', kod: '', eposta: 'teklif@orn-a.example' },
  veren: { kurum: 'ORN Kurum', birim: 'Satın Alma', hazirlayan: 'Örnek Satınalma', eposta: 'satinalma@ornek.local' },
  odeme: '30 gün vade', paraBirimi: 'TRY', teslimYeri: 'ORN Depo 1', not: 'ORN teyit',
  kalemler: [
    { ad: 'ORN-MIL-20', kod: 'Ø20', ek: [], miktar: 3, birim: 'adet', net: 0.335, teslim: '2026-12-05' },
    { ad: 'ORN-PUL-8', kod: '', ek: ['Parça: ORN-P1 rev. B'], miktar: 1, birim: 'kg', net: 0.335, teslim: '' },
  ],
  nakliye: null, kdvOrani: 20, onaylayan: { ad: 'Örnek Müdür', tarih: '20.11.2026', saat: '10:15' },
};

describe('satın alma belge modeli (4425 E5)', () => {
  test('toplam kalem başına yuvarlanır: satır KDV toplamı ile toplamın KDV\'si ayrışan veride satırlar toplanır', () => {
    // 3 x 0,335 = 1,005 -> 1,01 (KDV 0,20); 1 x 0,335 -> 0,34 (KDV 0,07); toplamın KDV'si 1,35 x %20 = 0,27 olurdu.
    const t = siparisEmriToplami(SIPARIS);
    assert.deepEqual(t.satirlar, [{ tutar: 1.01, kdv: 0.2 }, { tutar: 0.34, kdv: 0.07 }]);
    assert.deepEqual([t.ara, t.kdv, t.genel], [1.35, 0.27, 1.62]);
    assert.deepEqual([siparisEmriToplami({ ...SIPARIS, nakliye: 40 }).ara, siparisEmriToplami({ ...SIPARIS, nakliye: 40 }).kdv], [41.35, 8.27]);
  });

  test('fiyatı ya da miktarı olmayan kalem varsa toplam boş; KDV oranı yoksa KDV ve genel toplam boş', () => {
    const eksik = siparisEmriToplami({ ...SIPARIS, kalemler: [...SIPARIS.kalemler, { ad: 'X', kod: '', ek: [], miktar: 1, birim: 'adet', net: null, teslim: '' }] });
    assert.deepEqual([eksik.ara, eksik.kdv, eksik.genel], [null, null, null]);
    const kdvsiz = siparisEmriToplami({ ...SIPARIS, kdvOrani: null });
    assert.deepEqual([kdvsiz.ara, kdvsiz.kdv, kdvsiz.genel], [1.35, null, null]);
  });

  test('Sipariş Emri modeli: başlıkta bant, tabloda tutar, toplamda para birimi, imzada onaylayan; sipariş no yoksa "verilince yazılır"', () => {
    const m = siparisEmriModeli(SIPARIS, AYAR, null);
    assert.equal(m.baslik, 'Satınalma Sipariş Emri SA-ORN-7');
    assert.deepEqual(m.kagitBasligi?.kimlik.map((k) => k.deger), ['Hizmete özel', 'ORN-F-01', '01.01.2026', '02']);
    const tablo = m.bolumler.find((b) => b.tur === 'tablo');
    assert.ok(tablo?.tur === 'tablo');
    assert.deepEqual(tablo.satirlar[0], ['1', 'ORN-MIL-20\nØ20', '3', 'ADET', '0,335', '20', '1,01', '05.12.2026']);
    assert.deepEqual(tablo.satirlar[1]?.[1], 'ORN-PUL-8\nParça: ORN-P1 rev. B');
    assert.deepEqual(tablo.toplamlar, [{ etiket: 'Ara toplam', deger: '1,35 TL' }, { etiket: 'KDV', deger: '0,27 TL' }, { etiket: 'Genel toplam', deger: '1,62 TL' }]);
    assert.equal(m.imzalar?.[1], 'Onaylayan\nÖrnek Müdür\n20.11.2026 10:15');
    assert.equal(m.altBilgi, 'Hizmete özel · ORN uyarı');
    assert.equal(siparisEmriModeli({ ...SIPARIS, siparisNo: null }, AYAR, null).bilgiler?.[0]?.deger, 'verilince yazılır');
  });

  const TEKLIF: TeklifTalebiGirdisi = {
    baslik: 'Teklif Talep Formu', rfqNo: null, talepNo: 'T-ORN-1', konu: 'ORN mil', tarih: '2026-11-01', sonTarih: '2026-11-10', ihtiyac: '',
    tedarikci: { ad: 'ORN Tedarik A', yetkili: '', eposta: 'teklif@orn-a.example' }, kurum: { unvan: 'ORN Kurum', antet: ['ORN adres'] },
    giris: 'Sayın {YETKILI},\n{TALEP_NO} için teklifinizi {SON_TARIH} tarihine kadar bekleriz.\nİhtiyaç: {IHTIYAC}', kapanis: '{FIRMA}', alt: '{BILINMEYEN}',
    istenenler: ['Menşe {TEDARIKCI}'], imzalar: ['Satın alma', ''],
    kalemler: [{ ad: 'ORN-MIL-20', kod: 'Ø20', ek: [], miktar: 10, birim: 'adet' }],
  };
  test('Teklif Talep Formu modeli: fiyat sütunları boş, değeri olmayan yer tutucunun satırı düşer, bilinmeyen yer tutucu kalır', () => {
    const m = teklifTalebiModeli(TEKLIF, { ...BANT, genelSartlar: [] }, null);
    assert.equal(m.baslik, 'Teklif Talep Formu T-ORN-1');
    const metinler = m.bolumler.filter((b) => b.tur === 'paragraf').map((b) => b.metin);
    assert.equal(metinler[0], 'Sayın ORN Tedarik A yetkilisi,\nT-ORN-1 için teklifinizi 10.11.2026 tarihine kadar bekleriz.');
    assert.ok(metinler.includes('ORN Kurum'));
    assert.ok(metinler.includes('{BILINMEYEN}'));
    const tablo = m.bolumler.find((b) => b.tur === 'tablo');
    assert.ok(tablo?.tur === 'tablo');
    assert.deepEqual(tablo.satirlar, [['1', 'ORN-MIL-20\nØ20', '10', 'ADET', '', '', '', '']]);
    assert.ok(tablo.toplamlar?.every((t) => t.deger === ''));
    const liste = m.bolumler.find((b) => b.tur === 'liste');
    assert.ok(liste?.tur === 'liste' && liste.satirlar.some((s) => s.etiket === 'Menşe ORN Tedarik A'));
    assert.deepEqual(m.imzalar?.map((x) => x.split('\n')[0]), ['Tedarikçi onayı', 'Satın alma']);
  });

  test('istekMetniDoldur basılan formdakiyle aynı kural: boş değerli satır düşer', () => {
    assert.equal(istekMetniDoldur('A {TALEP_NO}\nB {IHTIYAC}\nC', { TALEP_NO: 'T-1', IHTIYAC: ' ' }), 'A T-1\nC');
  });
});
