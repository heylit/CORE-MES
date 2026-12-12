import { describe, expect, it, vi } from 'vitest';
import type { TeklifFormuIcerigi } from '#paylasilan/sozlesme/siparisler.ts';
import { belgePdf } from '../../ortak/pdf/index.ts';
import type { FormVerisi } from './TeklifFormuKagidi.tsx';
import { teklifBelgesi, teklifDosyaAdi } from './teklif-pdf.ts';

vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

const ICERIK: TeklifFormuIcerigi = {
  baslik: 'SATIŞ TEKLİFİ', giris: 'Sayın {YETKILI}, {TEKLIF_NO} teklifimiz {GECERLILIK} tarihine kadar geçerlidir.',
  sartlar: ['Fiyatlara KDV dahil değildir.', 'Nakliye alıcıya aittir.'], imza1: 'Satış', imza2: 'Müşteri onayı', alt: 'ORN Kurum · {TEKLIF_NO}',
  belge: { no: 'ORN-FR-01', yayin: '', revTarihi: '', revNo: '2' },
};
const KURUM = { unvan: 'ORN Kurum A.Ş.', adres: 'ORN Sanayi Sitesi', telefon: '0000', eposta: 'orn@ornek.test', vergi: '' };
const VERI: FormVerisi = {
  no: 'TK-2026-0012', surumNo: 3, tarih: '2026-11-30T09:00:00Z', gecerlilik: '2026-12-15', baslik: 'ORN mil teklifi', paraBirimi: 'EUR',
  teslimGun: 21, terminTarihi: null, odemeKosulu: 'Havale', iskontoOrani: '5',
  satirlar: [
    { id: 1, kod: 'ORN-001', ad: 'Deneme mil', miktar: '1200.000', birim: 'adet', yerlilik: null, birimFiyat: '12.5000', iskontoluFiyat: '11.8750', tutar: '14250.00' },
    { id: 2, kod: null, ad: 'Deneme burç', miktar: '4', birim: null, yerlilik: null, birimFiyat: null, iskontoluFiyat: null, tutar: null },
  ],
  musteri: { ad: 'ORN Musteri B', adres: null, vergiDairesi: null, vergiNo: '1111111111' }, ilgili: '',
  toplam: { araToplam: '15000.00', iskontoTutari: '750.00', kdvHaric: '14250.00', kdvOrani: '20', kdvTutari: '2850.00', genelToplam: '17100.00' },
};

describe('Teklif formu PDF belgesi (4026)', () => {
  it('ekrandaki kâğıtla aynı içerik: başlık, kurum, doküman kontrolü, müşteri, kalemler, toplamlar, şartlar, imzalar', () => {
    const b = teklifBelgesi({ dil: 'tr', icerik: ICERIK, kurum: KURUM, veri: VERI });
    expect(b.baslik).toBe('SATIŞ TEKLİFİ');
    expect(b.altBaslik).toBe('ORN Kurum A.Ş. · ORN Sanayi Sitesi · Tel 0000 · orn@ornek.test');
    expect(b.bilgiler).toEqual([{ etiket: 'Gizlilik derecesi', deger: 'TASNİF DIŞI' }, { etiket: 'Doküman no', deger: 'ORN-FR-01' }, { etiket: 'Rev. no', deger: '2' }]);
    // 4422: EkoTiger sırası: künye, müşteri, teklifi veren, ödeme, teslimat, giriş, kalemler, açıklama, şartlar.
    expect(b.bolumler.filter((x) => x.tur === 'baslik').map((x) => x.metin)).toEqual(
      ['Teklif', 'Müşteri', 'Teklifi veren', 'Ödeme ve fiyat', 'Teslimat ve referans', 'Açıklama', 'Teklif şartları']);
    expect(b.bolumler).toContainEqual({ tur: 'paragraf', metin: 'Sayın ORN Musteri B yetkilisi, TK-2026-0012 teklifimiz 15.12.2026 tarihine kadar geçerlidir.' });
    const tablo = b.bolumler.find((x) => x.tur === 'tablo');
    if (tablo?.tur !== 'tablo') throw new Error('tablo yok');
    expect(tablo.sutunlar.map((s) => s.baslik)).toEqual(['#', 'Kod', 'Açıklama', 'Miktar', 'Birim', 'Birim fiyat', 'İskontolu', 'KDV %', 'Tutar (EUR)', 'Teslim']);
    expect(tablo.satirlar[0]).toEqual(['1', 'ORN-001', 'Deneme mil', '1.200', 'adet', '12,50', '11,875', '%20', '14.250,00', '21 gün']);
    expect(tablo.satirlar[1]?.slice(5)).toEqual(['—', '—', '%20', '—', '21 gün']);
    expect(tablo.toplamlar).toContainEqual({ etiket: 'İskonto (%5)', deger: '−750,00' });
    expect(tablo.toplamlar).toContainEqual({ etiket: 'KDV (%20)', deger: '2.850,00' });
    expect(tablo.toplamlar?.at(-1)).toEqual({ etiket: 'Genel toplam', deger: '17.100,00 EUR' });
    expect(b.bolumler).toContainEqual({ tur: 'paragraf', metin: '2. Nakliye alıcıya aittir.' });
    // Eski şablonlardaki "Müşteri onayı" imza adı başlığı tekrarlamaz.
    expect(b.imzalar).toEqual(['Hazırlayan · Satış', 'Onaylayan', 'Müşteri onayı · ORN Musteri B']);
    expect(b.bolumler).toContainEqual({ tur: 'paragraf', metin: 'ORN Kurum · TK-2026-0012' });
    expect(b.altBilgi).toBe('TASNİF DIŞI · Bu doküman ORN Kurum A.Ş. tarafından oluşturulmuştur. · TK-2026-0012 · Sürüm 3 · KONTROLSÜZ KOPYA');
    // Onaylayan, sürümün iskonto onayını veren kişidir.
    expect(teklifBelgesi({ dil: 'tr', icerik: ICERIK, kurum: KURUM, veri: { ...VERI, onaylayan: 'ORN Kisi A' } }).imzalar?.[1]).toBe('Onaylayan · ORN Kisi A');
    expect(teklifDosyaAdi(VERI)).toBe('Teklif TK-2026-0012 S3');
  });

  it('gizlenen alan ve sütun PDF\'e girmez', () => {
    const icerik: TeklifFormuIcerigi = { ...ICERIK, alanlar: { sutunKod: { durum: 'gizli' }, musteriVergiNo: { durum: 'gizli' } } };
    const b = teklifBelgesi({ dil: 'tr', icerik, kurum: KURUM, veri: VERI });
    const tablo = b.bolumler.find((x) => x.tur === 'tablo');
    if (tablo?.tur !== 'tablo') throw new Error('tablo yok');
    expect(tablo.sutunlar.map((s) => s.baslik)).not.toContain('Kod');
    expect(JSON.stringify(b.bolumler)).not.toContain('1111111111');
  });

  it('gizli açıklama ve miktar sütunu basılmaz; iskontosuz teklifte iskontolu sütun ve iskonto satırı yok (Test2 N2)', () => {
    const icerik: TeklifFormuIcerigi = { ...ICERIK, alanlar: { sutunAciklama: { durum: 'gizli' }, sutunMiktar: { durum: 'gizli' } } };
    const b = teklifBelgesi({ dil: 'tr', icerik, kurum: KURUM, veri: { ...VERI, iskontoOrani: null } });
    const tablo = b.bolumler.find((x) => x.tur === 'tablo');
    if (tablo?.tur !== 'tablo') throw new Error('tablo yok');
    expect(tablo.sutunlar.map((s) => s.baslik)).toEqual(['#', 'Kod', 'Birim', 'Birim fiyat', 'KDV %', 'Tutar (EUR)', 'Teslim']);
    expect(tablo.satirlar[0]).toEqual(['1', 'ORN-001', 'adet', '12,50', '%20', '14.250,00', '21 gün']);
    expect(tablo.toplamlar?.map((t) => t.etiket)).not.toContain('İskonto (%5)');
  });

  it('İngilizce şablon sayı ve tarihi kendi biçimiyle basar; PDF üretilir', async () => {
    const b = teklifBelgesi({ dil: 'en', icerik: { ...ICERIK, giris: '' }, kurum: KURUM, veri: VERI });
    const tablo = b.bolumler.find((x) => x.tur === 'tablo');
    if (tablo?.tur !== 'tablo') throw new Error('tablo yok');
    expect(tablo.satirlar[0]?.[3]).toBe('1,200');
    const pdf = await belgePdf({ ...b, baslik: 'SATIS TEKLIFI' }, 'yerlesik');
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
  });
});
