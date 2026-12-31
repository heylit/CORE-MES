import { describe, expect, it } from 'vitest';
import type { TeklifFormuIcerigi } from '#paylasilan/sozlesme/siparisler.ts';
import { satinAlmaFormPdf, type CizimKaydi, type FormKagidi, type Kutu } from '#paylasilan/satin-alma-form-pdf.ts';
import type { FormVerisi } from './teklif-formu.ts';
import { kagitMetinleri, logoVerisi, teklifDosyaAdi, teklifKagidi, type TeklifPdfGirdisi } from './teklif-pdf.ts';
import { testFormYaziTipleri } from './test-yazi-tipi.ts';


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

const kagit = (g: Partial<TeklifPdfGirdisi> = {}): FormKagidi => teklifKagidi({ dil: 'tr', icerik: ICERIK, kurum: KURUM, veri: VERI, logo: null, ...g });
const kutuBasliklari = (f: FormKagidi, yer: 'giris' | 'alt'): string[] =>
  f[yer].flatMap((x) => (x.tur === 'kutular' ? x.kutular.map((k: Kutu) => k.baslik) : []));
const hucreMetni = (h: FormKagidi['satirlar'][number]['hucreler'][number]) => (typeof h === 'string' ? h : [h.ad, h.kod ?? ''].join('|'));

// 4457: teklif formu referans form düzeninde (EkoTiger Satış Teklifi; satın alma formlarıyla aynı çizici).
describe('Teklif formu kâğıdı ve PDF (4457)', () => {
  it('4935: onayı bekleyen sürümün kâğıdı ilk kutuda müşteriye verilmeyeceğini yazar; onaylı sürümde kutu yok', () => {
    expect(kutuBasliklari(kagit(), 'giris')).not.toContain('ONAY BEKLİYOR');
    const tr = kagit({ veri: { ...VERI, onayBekler: true } });
    expect(kutuBasliklari(tr, 'giris')[0]).toBe('ONAY BEKLİYOR');
    expect(JSON.stringify(tr.giris[0])).toContain('müşteriye verilmez');
    expect(kutuBasliklari(kagit({ dil: 'en', veri: { ...VERI, onayBekler: true } }), 'giris')[0]).toBe('PENDING APPROVAL');
  });

  it('referans sırası: bant, künye, müşteri / teklifi veren, ödeme / teslimat, giriş, kalemler, toplamlar, açıklama / şartlar, üç imza', () => {
    const f = kagit();
    expect(f.baslik).toBe('SATIŞ TEKLİFİ');
    expect(f.bant).toMatchObject({ dokNo: 'ORN-FR-01', revTarihi: '', revNo: '2', gizlilik: 'TASNİF DIŞI' });
    // 4575: satın alma formlarıyla aynı uzun alt uyarı, kurum ünvanıyla.
    expect(f.bant.uyari.startsWith('Bu doküman, ORN Kurum A.Ş. tarafından oluşturulmuştur. Bu dokümanın tamamı veya bir kısmı ORN Kurum A.Ş.’nin izni')).toBe(true);
    expect(f.bant.uyari).toContain('KONTROLSÜZ KOPYA');
    // 4575 b: künye referans form etiketleriyle; sürüm teklif no yanında kalır.
    expect(f.kunye).toEqual([['Teklif no', 'TK-2026-0012 · Sürüm 3'], ['Teklif tarihi', '30.11.2026'], ['Geçerlilik tarihi', '15.12.2026']]);
    expect(kutuBasliklari(f, 'giris')).toEqual(['Müşteri', 'Teklifi veren', 'Ödeme ve fiyat', 'Teslimat ve referans']);
    expect(f.giris.at(-1)).toEqual({ tur: 'paragraf', parcalar: [{ metin: 'Sayın ORN Musteri B yetkilisi, TK-2026-0012 teklifimiz 15.12.2026 tarihine kadar geçerlidir.' }] });
    expect(f.sutunlar.map((s) => s.baslik)).toEqual(['No', 'Malzeme / hizmet tanımı ve kodu', 'Miktar', 'Birim', 'Birim fiyat', 'KDV %', 'Tutar', 'Teslim tarihi']);
    expect(f.sutunlar.reduce((t, s) => t + s.genislik, 0)).toBe(100);
    expect(f.satirlar[0]?.hucreler.map(hucreMetni)).toEqual(['1', 'Deneme mil|ORN-001', '1.200', 'ADET', '12,50', '20', '14.250,00', '21 gün']);
    // 4575: iskonto birim fiyatın altında küçük satırdır; fiyatsız (iskontosuz) kalemde yoktur.
    expect(f.satirlar[0]?.altlar).toEqual([null, null, null, null, 'isk. %5', null, null, null]);
    expect(f.satirlar[1]?.altlar).toBeUndefined();
    expect(f.satirlar[1]?.hucreler.map(hucreMetni).slice(4)).toEqual(['—', '20', '—', '21 gün']);
    // Toplamlar tutar sütununda, para birimi teslim sütununda; ara toplam iskontoludur (KDV hariç).
    expect(f.toplamEtiketSutunu).toBe(6);
    expect(f.toplamlar).toEqual([
      { etiket: 'Ara toplam', degerler: ['14.250,00', 'EUR'] }, { etiket: 'KDV (%20)', degerler: ['2.850,00', 'EUR'] },
      { etiket: 'Genel toplam', degerler: ['17.100,00', 'EUR'], vurgu: true },
    ]);
    expect(kutuBasliklari(f, 'alt')).toEqual(['Açıklama', 'Teklif şartları', 'Hazırlayan', 'Onaylayan', 'Müşteri onayı']);
    const imzalar = f.alt.at(-1);
    if (imzalar?.tur !== 'kutular') throw new Error('imza yok');
    // 4575: hazırlayan kişi adı, altında birim (şablonun imza 1 metni); müşteri onayında ad boş; onay yoksa "—".
    expect(imzalar.kutular.map((k) => (k.ogeler[0]?.tur === 'ad' ? k.ogeler[0].metin : ''))).toEqual(['—', '—', ' ']);
    const hazir = kagit({ veri: { ...VERI, hazirlayan: 'ORN Kisi H' } });
    const hi = hazir.alt.at(-1);
    expect(hi?.tur === 'kutular' && hi.kutular[0]?.ogeler.slice(0, 2)).toEqual([{ tur: 'ad', metin: 'ORN Kisi H' }, { tur: 'satir', metin: 'Satış', soluk: true }]);
    expect(kagitMetinleri(hazir)).toContain('Satış · ORN Kisi H');
    const onayli = kagit({ veri: { ...VERI, onaylayan: 'ORN Kisi A' } }).alt.at(-1);
    expect(onayli?.tur === 'kutular' && onayli.kutular[1]?.ogeler[0]).toEqual({ tur: 'ad', metin: 'ORN Kisi A' });
    expect(f.devamAlt).toBe('Açıklama, şartlar ve onay sonraki sayfada');
    expect(teklifDosyaAdi(VERI)).toBe('Teklif TK-2026-0012 S3');
  });

  it('5820: geçerlilik tarihi boşsa onu anan cümle müşteriye giden forma girmez, kalan metin kalır; tarih varsa cümle durur', () => {
    const giris = 'Sayın {YETKILI},\n{TEKLIF_NO} numaralı teklifimiz aşağıdadır. Teklifimiz {GECERLILIK} tarihine kadar geçerlidir.';
    const paragraf = (f: FormKagidi) => f.giris.flatMap((b) => (b.tur === 'paragraf' ? b.parcalar.map((p) => p.metin) : []));
    const bos = { ...VERI, gecerlilik: null };
    expect(paragraf(kagit({ icerik: { ...ICERIK, giris }, veri: bos }))).toEqual(['Sayın ORN Musteri B yetkilisi,\nTK-2026-0012 numaralı teklifimiz aşağıdadır.']);
    expect(paragraf(kagit({ icerik: { ...ICERIK, giris } }))[0]).toContain('Teklifimiz 15.12.2026 tarihine kadar geçerlidir.');
    const en = kagit({ dil: 'en', icerik: { ...ICERIK, giris: 'Dear {YETKILI},\nPlease find our quotation {TEKLIF_NO} below. It is valid until {GECERLILIK}.', alt: 'Valid until {GECERLILIK}' }, veri: bos });
    expect(paragraf(en)).toEqual(['Dear ORN Musteri B,\nPlease find our quotation TK-2026-0012 below.']);
    expect(kagitMetinleri(en).join(' ')).not.toContain('{GECERLILIK}');
    expect(JSON.stringify(en.alt)).not.toMatch(/valid until/i);
  });

  it('5044: kalemde yazılan müşteri kodu ve açıklama tanımın altında, şablonun dilinde; kart kodu yerinde kalır, yazılmayan kalemde ek yok', () => {
    const [x, y] = VERI.satirlar;
    const veri = { ...VERI, satirlar: [{ ...x!, aciklama: 'Sert eloksal', musteriKodu: 'ORN-MK-1' }, { ...y!, aciklama: null, musteriKodu: 'ORN-MK-2' }, y!] };
    const tanimlar = (dil: 'tr' | 'en') => kagit({ dil, veri }).satirlar.map((r) => r.hucreler[1]);
    expect(tanimlar('tr')).toEqual([
      { ad: 'Deneme mil', kod: 'ORN-001', ek: ['Müşteri kodu: ORN-MK-1', 'Sert eloksal'] }, { ad: 'Deneme burç', ek: ['Müşteri kodu: ORN-MK-2'] }, { ad: 'Deneme burç' },
    ]);
    expect(tanimlar('en')[1]).toEqual({ ad: 'Deneme burç', ek: ['Customer part no: ORN-MK-2'] });
  });

  it('gizlenen alan ve sütun basılmaz; genişlik tanım sütununa geçer', () => {
    const icerik: TeklifFormuIcerigi = { ...ICERIK, alanlar: { sutunKod: { durum: 'gizli' }, musteriVergiNo: { durum: 'gizli' }, sutunIskontolu: { durum: 'gizli' } } };
    const f = kagit({ icerik });
    expect(f.sutunlar.map((s) => s.baslik)).toEqual(['No', 'Açıklama', 'Miktar', 'Birim', 'Birim fiyat', 'KDV %', 'Tutar', 'Teslim tarihi']);
    expect(f.satirlar[0]?.altlar).toBeUndefined();
    expect(f.sutunlar[1]?.genislik).toBe(43);
    expect(f.sutunlar.reduce((t, x) => t + x.genislik, 0)).toBe(100);
    expect(JSON.stringify(f)).not.toContain('1111111111');
    expect(f.satirlar[0]?.hucreler[1]).toEqual({ ad: 'Deneme mil' });
  });

  it('gizli açıklama ve miktar sütunu basılmaz; iskontosuz teklifte iskonto yazısı yok', () => {
    const icerik: TeklifFormuIcerigi = { ...ICERIK, alanlar: { sutunAciklama: { durum: 'gizli' }, sutunMiktar: { durum: 'gizli' } } };
    const f = kagit({ icerik, veri: { ...VERI, iskontoOrani: null } });
    expect(f.sutunlar.map((s) => s.baslik)).toEqual(['No', 'Kod', 'Birim', 'Birim fiyat', 'KDV %', 'Tutar', 'Teslim tarihi']);
    expect(f.satirlar[0]?.hucreler.map(hucreMetni)).toEqual(['1', 'ORN-001|', 'ADET', '12,50', '20', '14.250,00', '21 gün']);
    expect(f.satirlar[0]?.altlar).toBeUndefined();
    expect(f.toplamlar.map((t) => t.etiket)).toEqual(['Ara toplam', 'KDV (%20)', 'Genel toplam']);
  });

  it('4575: teslimat kutusu: satırda teslim varken "kalem bazında", yokken tire; müşteri referansı RFQ numarası, yoksa tire', () => {
    const bilgi = (f: FormKagidi) => {
      const kutu = f.giris.flatMap((b) => (b.tur === 'kutular' ? b.kutular : [])).find((k) => k.baslik === 'Teslimat ve referans');
      return kutu?.ogeler.flatMap((o) => (o.tur === 'bilgi' ? o.satirlar.map(([e, d]) => `${e}: ${d}`) : [])) ?? [];
    };
    expect(bilgi(kagit({ veri: { ...VERI, musteriReferansi: 'ORN-MRFQ-1' } })))
      .toEqual(['Teslim tarihi: Kalem bazında, tabloda belirtilmiştir', 'Müşteri referansı: ORN-MRFQ-1']);
    expect(bilgi(kagit({ veri: { ...VERI, teslimGun: null, terminTarihi: null, musteriReferansi: null } })))
      .toEqual(['Teslim tarihi: —', 'Müşteri referansı: —']);
  });

  it('teslim sütunu yokken toplam tutar sütununda para birimiyle tek hücre; varken para birimi yandaki sütunda', () => {
    const f = kagit({ veri: { ...VERI, teslimGun: null, terminTarihi: null } });
    expect(f.sutunlar.at(-1)?.baslik).toBe('Tutar');
    expect(f.toplamlar.at(-1)).toEqual({ etiket: 'Genel toplam', degerler: ['17.100,00 EUR'], vurgu: true });
    expect(f.toplamlar.every((t) => t.degerler.length === 1)).toBe(true);
    expect(kagit().toplamlar.at(-1)?.degerler).toEqual(['17.100,00', 'EUR']);
  });

  it('forma ayrıca yazılmış tür künyede teklif no altında; boş ya da yazılmamışsa satır yok', () => {
    expect(kagit({ icerik: { ...ICERIK, alanlar: { teklifTur: { deger: 'ORN Tur' } } } }).kunye)
      .toEqual([['Teklif no', 'TK-2026-0012 · Sürüm 3'], ['Tür', 'ORN Tur'], ['Teklif tarihi', '30.11.2026'], ['Geçerlilik tarihi', '15.12.2026']]);
    expect(kagit({ icerik: { ...ICERIK, alanlar: { teklifTur: { deger: '  ' } } } }).kunye.map(([k]) => k)).toEqual(['Teklif no', 'Teklif tarihi', 'Geçerlilik tarihi']);
  });

  it('İngilizce şablon kendi sözcükleri, sayı ve tarih biçimiyle; gizlilik ve alt uyarı şablondan, boşsa dilin varsayılanı', () => {
    const f = kagit({ dil: 'en', icerik: { ...ICERIK, giris: '', gizlilik: ' ', uyari: '' } });
    expect(f.satirlar[0]?.hucreler[2]).toBe('1,200');
    expect(f.kunye[1]).toEqual(['Quotation date', '30/11/2026']);
    expect(f.bant.gizlilik).toBe('UNCLASSIFIED');
    expect(f.bant.uyari.startsWith('This document was issued by ORN Kurum A.Ş.')).toBe(true);
    expect(kutuBasliklari(f, 'giris')).toEqual(['Customer', 'Offered by', 'Payment and price', 'Delivery and reference']);
    expect(f.giris.some((x) => x.tur === 'paragraf')).toBe(false);
    const ozel = kagit({ icerik: { ...ICERIK, gizlilik: 'ORN HİZMETE ÖZEL', uyari: 'ORN BASILI KOPYA' } });
    expect(ozel.bant.gizlilik).toBe('ORN HİZMETE ÖZEL');
    expect(ozel.bant.uyari).toBe('ORN BASILI KOPYA');
  });

  it('kurum logosu PNG ve JPEG veri adresinden gömülür; WebP ve bozuk değer boş kalır', () => {
    expect(logoVerisi('data:image/png;base64,iVBORw0KGgo=')).toEqual({ tur: 'png', veri: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) });
    expect(logoVerisi('data:image/jpeg;base64,/9g=')?.tur).toBe('jpg');
    expect(logoVerisi('data:image/webp;base64,UklGRg==')).toBeNull();
    expect(logoVerisi('data:image/png;base64,%%%')).toBeNull();
    expect(logoVerisi(null)).toBeNull();
  });

  // 30 kalem üç sayfaya geçer: her sayfada üst bant, künye ve "Sayfa n / N"; tablo başlığı tablolu her sayfada; imzalar yalnız son sayfada.
  it('30 kalemli teklif sayfalara bölünür; bant ve sayfa numarası her sayfada, imzalar son sayfada', async () => {
    const satirlar = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1, kod: `ORN-${String(i + 1).padStart(3, '0')}`, ad: `Deneme kalem ${String(i + 1)}`, miktar: '10', birim: 'adet',
      yerlilik: null, birimFiyat: '12.5000', iskontoluFiyat: '11.8750', tutar: '118.75',
    }));
    const kayit: CizimKaydi[] = [];
    const pdf = await satinAlmaFormPdf(kagit({ veri: { ...VERI, satirlar, onaylayan: 'ORN Kisi A' } }), testFormYaziTipleri(), kayit);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    const metinler = kayit.flatMap((k) => (k.tur === 'metin' ? [k] : []));
    const sayfalar = [...new Set(metinler.map((m) => m.sayfa))];
    expect(sayfalar.length).toBe(3);
    for (const n of sayfalar) {
      const m = metinler.filter((x) => x.sayfa === n).map((x) => x.metin);
      expect(m, `${String(n)}. sayfa`).toContain('SATIŞ TEKLİFİ');
      expect(m, `${String(n)}. sayfa`).toContain(`${String(n)} / 3`);
      expect(m, `${String(n)}. sayfa`).toContain('TK-2026-0012 · Sürüm 3');
    }
    const kalemSayfalari = sayfalar.filter((n) => metinler.some((x) => x.sayfa === n && /^ORN-0\d\d$/.test(x.metin)));
    for (const n of kalemSayfalari) expect(metinler.some((x) => x.sayfa === n && x.metin === 'Miktar'), `${String(n)}. sayfa tablo başlığı`).toBe(true);
    const onay = metinler.filter((x) => x.metin === 'ORN Kisi A').map((x) => x.sayfa);
    expect(onay).toEqual([3]);
  });
});
