import { describe, expect, it } from 'vitest';
import { satinAlmaFormPdf } from '#paylasilan/satin-alma-form-pdf.ts';
import { siparisOzeti } from './siparis-ozeti.ts';
import { siparisDosyaAdi, siparisKagidi, varsayilanSiparisMetni, type KagitVerisi } from './siparis-pdf.ts';
import { kagitMetinleri } from './teklif-pdf.ts';
import { testFormYaziTipleri } from './test-yazi-tipi.ts';

const VERI: KagitVerisi = {
  no: 'SS-2026-0007', firma: 'ORN Musteri A', musteriSiparisNo: 'ORN-PO-1', siparisTarihi: '2026-11-30', termin: '2026-12-20',
  paraBirimi: 'try', kdvOrani: '20', odemeKosulu: 'Havale', odemeVadesiGun: '30', aciklama: '',
  kalemler: [
    { kod: 'ORN-001', ad: 'Deneme mil', miktar: '1200', birim: 'adet', birimFiyat: '1234,5', termin: null, aciklama: 'Rev B' },
    { kod: null, ad: 'Deneme burç', miktar: '4', birim: null, birimFiyat: '', termin: '2026-12-10', aciklama: '' },
  ],
  ozet: { kalemSayisi: 2, fiyatsiz: 1, araToplam: '12345.00', kdvTutari: '2469.00', genelToplam: '14814.00' },
  fiyatGorur: true,
};
const KURUM = { unvan: 'ORN Kurum A.Ş.', adres: 'ORN adres', telefon: '0000', eposta: 'satis@ornek.invalid', vergi: 'ORN VD 1' };
const kutuBasliklari = (b: ReturnType<typeof siparisKagidi>['giris']) => b.flatMap((x) => (x.tur === 'kutular' ? x.kutular.map((k) => k.baslik) : []));

describe('Sipariş onayı kâğıdı (4457)', () => {
  it('referans form düzeni: başlık, künye, müşteri / siparişi alan, ödeme / teslimat, kalemler, toplamlar, üç imza', () => {
    const k = siparisKagidi(VERI, KURUM);
    expect(k.baslik).toBe('SİPARİŞ ONAYI');
    expect(k.kunye).toEqual([['Sipariş no', 'SS-2026-0007'], ['Sipariş tarihi', '30.11.2026'], ['Müşteri sipariş no', 'ORN-PO-1']]);
    expect(kutuBasliklari(k.giris)).toEqual(['Müşteri', 'Siparişi alan', 'Ödeme ve fiyat', 'Teslimat ve referans']);
    expect(kagitMetinleri(k)).toEqual(expect.arrayContaining(['ORN Musteri A', 'ORN Kurum A.Ş.', 'Havale', '30 gün', 'TRY', '20.12.2026']));
    expect(k.sutunlar.map((s) => s.baslik)).toEqual(['No', 'Açıklama / Kod', 'Miktar', 'Birim', 'Birim fiyat', 'KDV %', 'Tutar', 'Termin']);
    expect(k.sutunlar.reduce((t, s) => t + s.genislik, 0)).toBe(100);
    // Kalem termini yoksa sipariş termini; açıklama tanımın altına.
    expect(k.satirlar[0]?.hucreler).toEqual(['1', { ad: 'Deneme mil', kod: 'ORN-001', ek: ['Rev B'] }, '1.200', 'ADET', '1.234,50', '20', '1.481.400,00', '20.12.2026']);
    expect(k.satirlar[1]?.hucreler[7]).toBe('10.12.2026');
    expect(k.satirlar[1]?.hucreler[4]).toBe('—');
    expect(k.toplamEtiketSutunu).toBe(6);
    expect(k.toplamlar.map((t) => [t.etiket, ...t.degerler])).toEqual([
      ['Toplam (KDV hariç)', '12.345,00', 'TRY'], ['KDV (%20)', '2.469,00', 'TRY'], ['Genel toplam', '14.814,00', 'TRY']]);
    expect(k.tabloAlti).toBe('1 kalem fiyatsız; toplama girmedi.');
    const imzalar = k.alt.flatMap((x) => (x.tur === 'kutular' ? x.kutular.map((y) => y.baslik) : []));
    expect(imzalar).toEqual(['Hazırlayan', 'Onaylayan', 'Müşteri onayı']);
    expect(k.bant).toMatchObject({ dokNo: '', gizlilik: 'TASNİF DIŞI', uyari: 'Bu doküman ORN Kurum A.Ş. tarafından oluşturulmuştur. SS-2026-0007 · KONTROLSÜZ KOPYA' });
    expect(siparisDosyaAdi(VERI)).toBe('Satış siparişi SS-2026-0007');
  });

  it('5820: "Onaylayan" kutusunda siparişi onaylayanın adı yazar; onaysız siparişte tire', () => {
    const ad = (onaylayan?: string | null) => siparisKagidi({ ...VERI, ...(onaylayan === undefined ? {} : { onaylayan }) }, KURUM).alt
      .flatMap((x) => (x.tur === 'kutular' ? x.kutular : [])).find((x) => x.baslik === 'Onaylayan')?.ogeler[0];
    expect(ad('ORN Kisi A')).toEqual({ tur: 'ad', metin: 'ORN Kisi A' });
    for (const x of [undefined, null, ' ']) expect(ad(x)).toEqual({ tur: 'ad', metin: '—' });
  });

  it('4763: eksik belgenin kâğıdı başlıkta, girişte ve dosya adında "EKSİK" der; tam siparişte ibare yoktur', () => {
    const eksik = { ...VERI, eksik: '2 malzeme, firma' };
    const k = siparisKagidi(eksik, KURUM);
    expect(k.baslik).toBe('EKSİK BELGE · SİPARİŞ ONAYI');
    expect(kagitMetinleri(k)).toEqual(expect.arrayContaining(['EKSİK BELGE: Logo\'dan eksik geldi, müşteriye gönderilmez. Eksik: 2 malzeme, firma.']));
    expect(siparisDosyaAdi(eksik)).toBe('EKSİK Satış siparişi SS-2026-0007');
    expect(kagitMetinleri(siparisKagidi(VERI, KURUM)).join(' ')).not.toContain('EKSİK');
  });

  it('sipariş açıklaması altta "Açıklama" kutusunda; boş müşteri sipariş no künyeye girmez; firmasız taslakta "Müşteri seçilmedi"', () => {
    const k = siparisKagidi({ ...VERI, aciklama: '  ORN teslim yeri depo  ', musteriSiparisNo: ' ', firma: null }, KURUM);
    const aciklama = k.alt.flatMap((x) => (x.tur === 'kutular' ? x.kutular : [])).find((x) => x.baslik === 'Açıklama');
    expect(aciklama?.ogeler).toEqual([{ tur: 'satir', metin: 'ORN teslim yeri depo' }]);
    expect(k.kunye).toEqual([['Sipariş no', 'SS-2026-0007'], ['Sipariş tarihi', '30.11.2026']]);
    const musteri = k.giris.flatMap((x) => (x.tur === 'kutular' ? x.kutular : [])).find((x) => x.baslik === 'Müşteri');
    expect(musteri?.ogeler[0]).toEqual({ tur: 'ad', metin: 'Müşteri seçilmedi' });
    // Açıklama boşsa kutu basılmaz.
    expect(siparisKagidi(VERI, KURUM).alt.flatMap((x) => (x.tur === 'kutular' ? x.kutular.map((y) => y.baslik) : []))).not.toContain('Açıklama');
  });

  it('birim fiyat tutarlarla aynı biçimde: binlik ayraçlı, kuruş altı kesilmez; okunamayan metin olduğu gibi', () => {
    const fiyat = (birimFiyat: string) => siparisKagidi({ ...VERI, kalemler: [{ ...VERI.kalemler[0]!, birimFiyat }] }).satirlar[0]?.hucreler[4];
    expect(fiyat('18.40')).toBe('18,40');
    expect(fiyat('0,1255')).toBe('0,1255');
    expect(fiyat('1.250')).toBe('1.250');
    expect(fiyat('abc')).toBe('abc');
  });

  it('5254: basılan satır tutarlarının toplamı "Toplam (KDV hariç)" ile aynıdır', () => {
    const kalemler = [1, 2].map((n) => ({ kod: null, ad: `Deneme saç ${String(n)}`, miktar: '1,5', birim: 'kg', birimFiyat: '3,33', termin: null, aciklama: '' }));
    const k = siparisKagidi({ ...VERI, kalemler, ozet: siparisOzeti(kalemler, '20') }, KURUM);
    expect(k.satirlar.map((s) => s.hucreler[6])).toEqual(['5,00', '5,00']);
    expect(k.toplamlar.map((t) => t.degerler[0])).toEqual(['10,00', '2,00', '12,00']);
  });

  it('fiyat yetkisi olmayanda fiyat, KDV, tutar, toplam ve vade yok; kayıtsız taslakta numara "Taslak"; firma bilgisi yoksa kutusu ve cümlesi yok', () => {
    const k = siparisKagidi({ ...VERI, no: null, fiyatGorur: false });
    expect(k.kunye[0]).toEqual(['Sipariş no', 'Taslak']);
    expect(k.sutunlar.map((s) => s.baslik)).toEqual(['No', 'Açıklama / Kod', 'Miktar', 'Birim', 'Termin']);
    expect(k.toplamlar).toEqual([]);
    expect(k.tabloAlti).toBeUndefined();
    const metin = kagitMetinleri(k);
    expect(metin).not.toContain('Vade');
    expect(kutuBasliklari(k.giris)).not.toContain('Siparişi alan');
    expect(k.bant.uyari).toBe('Taslak · KONTROLSÜZ KOPYA');
    expect(siparisDosyaAdi({ ...VERI, no: null })).toBe('Satış siparişi taslak');
  });

  it('4516 M2: şablon metni başlığı, girişi, şartları, imza adlarını, alt bilgiyi ve doküman kutusunu basar; yer tutucular dolar', () => {
    const metin = {
      dil: 'tr' as const,
      icerik: {
        baslik: 'Sipariş onay formu', giris: 'Sayın {YETKILI}, {SIPARIS_NO} numaralı {MUSTERI} siparişi kabul edilmiştir.', sartlar: ['ORN şart 1', 'ORN şart 2'],
        imza1: 'ORN Hazırlayan Kişi', imza2: 'Müşteri onayı', alt: 'ORN alt bilgi {SIPARIS_NO}', belge: { no: 'ORN-FR-01', yayin: '', revTarihi: '01.01.2026', revNo: '2' },
        gizlilik: 'ORN GİZLİ', uyari: 'ORN UYARI',
      },
    };
    const k = siparisKagidi({ ...VERI, aciklama: 'ORN açıklama' }, KURUM, null, metin, 'ORN İlgili');
    expect(k.baslik).toBe('SİPARİŞ ONAY FORMU');
    expect(k.giris.at(-1)).toEqual({ tur: 'paragraf', parcalar: [{ metin: 'Sayın ORN İlgili, SS-2026-0007 numaralı ORN Musteri A siparişi kabul edilmiştir.' }] });
    const altKutular = k.alt.flatMap((x) => (x.tur === 'kutular' ? x.kutular : []));
    expect(altKutular.map((x) => x.baslik)).toEqual(['Açıklama', 'Sipariş şartları', 'Hazırlayan', 'Onaylayan', 'Müşteri onayı']);
    expect(kagitMetinleri(k)).toEqual(expect.arrayContaining(['ORN açıklama', 'ORN alt bilgi SS-2026-0007', 'ORN şart 1', 'ORN Hazırlayan Kişi', 'ORN Musteri A']));
    expect(k.bant).toMatchObject({ dokNo: 'ORN-FR-01', revTarihi: '01.01.2026', revNo: '2', gizlilik: 'ORN GİZLİ' });
    expect(k.bant.uyari.endsWith('SS-2026-0007 · ORN UYARI')).toBe(true);
    // İlgili kişi yoksa hitap firmaya; giriş boşsa paragraf basılmaz.
    const hitapli = siparisKagidi(VERI, KURUM, null, metin);
    expect(hitapli.giris.at(-1)).toEqual({ tur: 'paragraf', parcalar: [{ metin: 'Sayın ORN Musteri A yetkilisi, SS-2026-0007 numaralı ORN Musteri A siparişi kabul edilmiştir.' }] });
    const girissiz = siparisKagidi(VERI, KURUM, null, { dil: 'tr', icerik: { ...metin.icerik, giris: ' ' } });
    expect(girissiz.giris.some((x) => x.tur === 'paragraf')).toBe(false);
  });

  it('4516 M2: varsayılan şablon seçilir, şablon yoksa metinsiz (sabit düzen)', () => {
    const icerik = { baslik: 'B', giris: '', sartlar: [], imza1: '', imza2: '', alt: '' };
    const sablon = (id: number, varsayilan: boolean) => ({ id, ad: `S${String(id)}`, dil: 'tr' as const, tur: 'siparis' as const, varsayilan, icerik: { ...icerik, baslik: `B${String(id)}` }, surum: 1 });
    expect(varsayilanSiparisMetni({ kurum: KURUM, kurumSurum: 1, sablonlar: [sablon(1, false), sablon(2, true)] })?.icerik.baslik).toBe('B2');
    expect(varsayilanSiparisMetni({ kurum: KURUM, kurumSurum: 1, sablonlar: [] })).toBeNull();
    expect(varsayilanSiparisMetni(null)).toBeNull();
  });

  it('A4 PDF olarak Carlito ile basılır', async () => {
    const pdf = await satinAlmaFormPdf(siparisKagidi(VERI, KURUM), testFormYaziTipleri());
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
  });
});
