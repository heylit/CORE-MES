import { describe, expect, it } from 'vitest';
import { istekMetniDoldur as sunucudaDoldur, siparisEmriKagidi, teklifTalebiKagidi } from '#paylasilan/satin-alma-belgeleri.ts';
import type { FormKagidi } from '#paylasilan/satin-alma-form-pdf.ts';
import { istekFormuHTML, istekMetniDoldur } from './istek-formu.ts';
import { BOS_SIPARIS_EMRI_AYARI, siparisEmriHTML } from './siparis-emri.ts';
import type { PurchaseRequest, RequestItem } from './tipler.ts';

const KPL = { ad: 'KPL-ORN ORN <kaplama>, sürüm 2', ayrinti: ['Tip: II · Kalınlık: 10–15 µm', 'Standart: ORN-STD (yöntem)'] };
const ISL = { ad: 'ISL-ORN ORN ısıl işlem, sürüm 1', ayrinti: ['Sertlik: 58–60 HRC · Pürüzlülük: Ra <b>0,8 µm'] };
const KALEMLER = [{ ad: 'ORN çubuk' }, { ad: 'ORN taşlama', sartnameler: [ISL] }, { ad: 'ORN kaplama', sartnameler: [KPL, { ad: 'BOS-ORN boş, sürüm 1', ayrinti: [] }] }];
// Kâğıttaki şartname yazıları okunduğu sırayla: kalem satırları, sonra tablonun altındaki başlık ve ayrıntı.
const pdfYazilari = (k: FormKagidi): string[] => [
  ...k.satirlar.flatMap((s) => (s.hucreler[1] as { ek?: readonly string[] }).ek ?? []).filter((x) => x.startsWith('Şartname')),
  ...k.alt.flatMap((b) => (b.tur === 'paragraf' ? [...(b.baslik ? [b.baslik] : []), ...b.parcalar.map((p) => p.metin)] : [])),
];
const ekranYazilari = (html: string): string[] => {
  const d = document.createElement('div');
  d.innerHTML = html;
  const tablo = d.querySelector('.ekf-kalem')!;
  const alt = [...d.querySelectorAll<HTMLElement>('div.ekf-giris > div')].filter((x) => tablo.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
  return [...[...tablo.querySelectorAll('.ekf-ek')].map((x) => x.textContent ?? '').filter((x) => x.startsWith('Şartname')), ...alt.map((x) => x.textContent ?? '')];
};
const BEKLENEN = [
  `Şartname: ${ISL.ad} (tablonun altında)`, `Şartname: ${KPL.ad} (tablonun altında)`, 'Şartname: BOS-ORN boş, sürüm 1',
  `Kalem 2 şartnamesi: ${ISL.ad}`, ...ISL.ayrinti, `Kalem 3 şartnamesi: ${KPL.ad}`, ...KPL.ayrinti,
];

// 4425 E5: e-postaya eklenen belgeyi sunucu `paylasilan/satin-alma-belgeleri.ts` ile üretir; basılan formdaki yer tutucu kuralıyla aynı
// kalmalı (biri değişirse bu test düşer). Sipariş Emri'nin hesabı zaten tek işlevdir (siparisEmriToplami).
describe('basılan form ile e-posta belgesi eşliği (4425)', () => {
  it('teklif formu yer tutucu kuralı aynı', () => {
    const metin = 'Sayın {YETKILI}\n{TALEP_NO} / {KONU}\nİhtiyaç {IHTIYAC}\n{BILINMEYEN} {FIRMA}';
    const d = { YETKILI: 'ORN Y', TALEP_NO: 'T-1', KONU: 'ORN konu', IHTIYAC: '', FIRMA: 'ORN Kurum' };
    expect(sunucudaDoldur(metin, d)).toBe(istekMetniDoldur(metin, d));
  });
  it('5314: Sipariş Emri ekrandaki kâğıtta ve PDF\'te aynı şartname metnini basar; şartnamesiz kâğıtta iz kalmaz', () => {
    const g = {
      siparisNo: 'ORN-SP-1', siparisTarihi: '2026-12-12', rfqNo: null, talepNo: 'ORN-ST-1', tedarikci: { ad: 'ORN Tedarikçi', kod: '', eposta: '' },
      veren: { kurum: 'ORN Firma', birim: 'Satın Alma', hazirlayan: '', eposta: '' }, odeme: 'Peşin', paraBirimi: 'TRY', teslimYeri: '', not: '',
      kalemler: KALEMLER.map((k) => ({ kod: '', ek: [], miktar: 1, birim: 'adet', net: 10, teslim: '', ...k })),
      nakliye: null, digerMasraf: null, kdvOrani: 20, onaylayan: null,
    };
    expect(ekranYazilari(siparisEmriHTML(g, BOS_SIPARIS_EMRI_AYARI, null))).toEqual(BEKLENEN);
    expect(pdfYazilari(siparisEmriKagidi(g, BOS_SIPARIS_EMRI_AYARI, null))).toEqual(BEKLENEN);
    const yalin = siparisEmriHTML({ ...g, kalemler: g.kalemler.slice(0, 1) }, BOS_SIPARIS_EMRI_AYARI, null);
    expect(ekranYazilari(yalin)).toEqual([]);
    expect(yalin).not.toContain('artname');
  });

  it('5580: seçilen tedarikçi adresi ekrandaki kâğıtta da PDF\'te de Tedarikçi kutusundadır; seçilmeyende satır yok', () => {
    const g = (adres: string) => ({
      siparisNo: 'ORN-SP-1', siparisTarihi: '2026-12-12', rfqNo: null, talepNo: 'ORN-ST-1', tedarikci: { ad: 'ORN Tedarikçi', kod: 'T-1', adres, eposta: '' },
      veren: { kurum: 'ORN Firma', birim: '', hazirlayan: '', eposta: '' }, odeme: 'Peşin', paraBirimi: 'TRY', teslimYeri: '', not: '', kalemler: [],
      nakliye: null, digerMasraf: null, kdvOrani: 20, onaylayan: null,
    });
    const kutu = (adres: string) => siparisEmriKagidi(g(adres), BOS_SIPARIS_EMRI_AYARI, null).giris.flatMap((b) => (b.tur === 'kutular' ? b.kutular : [])).find((k) => k.baslik === 'Tedarikçi')!.ogeler;
    expect(kutu('ORN Cad. 5')).toEqual([{ tur: 'ad', metin: 'ORN Tedarikçi' }, { tur: 'satir', metin: 'Cari kodu: T-1' }, { tur: 'satir', metin: 'ORN Cad. 5' }]);
    expect(kutu('')).toHaveLength(2);
    expect(siparisEmriHTML(g('ORN Cad. 5'), BOS_SIPARIS_EMRI_AYARI, null)).toContain('ORN Cad. 5');
  });

  it('5314: Teklif Talep Formu ekrandaki kâğıtta ve PDF\'te aynı şartname metnini basar', () => {
    const icerik = { baslik: 'ORN FORM', giris: 'ORN giriş', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' };
    const kurum = { unvan: 'ORN Kurum', adres: '', telefon: '', eposta: '', vergi: '' };
    const items = KALEMLER.map((k, i): RequestItem => ({ id: `k${String(i)}`, name: k.ad, spec: '', qty: 1, unit: 'adet', ...(k.sartnameler ? { sartnameler: k.sartnameler } : {}) }) as RequestItem);
    const r = { no: 'ORN-ST-1', title: 'ORN', needDate: '', items } as unknown as PurchaseRequest;
    expect(ekranYazilari(istekFormuHTML(r, undefined, '', icerik, kurum, '', '2026-12-12'))).toEqual(BEKLENEN);
    const kagit = teklifTalebiKagidi({
      baslik: 'ORN FORM', rfqNo: null, talepNo: 'ORN-ST-1', konu: 'ORN', tarih: '2026-12-12', sonTarih: '', ihtiyac: '', tedarikci: { ad: '', yetkili: '', eposta: '', kod: '' },
      kurum: { unvan: 'ORN Kurum', antet: [] }, giris: 'ORN giriş', kapanis: '', alt: '', istenenler: [], imzalar: [],
      kalemler: KALEMLER.map((k) => ({ kod: '', ek: [], miktar: 1, birim: 'adet', ...k })),
    }, { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '', genelSartlar: [] }, null);
    expect(pdfYazilari(kagit)).toEqual(BEKLENEN);
  });
});
