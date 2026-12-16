import { describe, expect, it } from 'vitest';
import { antetBosMu, istekFormuHTML, istekMetniDoldur } from './istek-formu.ts';
import type { PurchaseRequest, Supplier } from './tipler.ts';

const R = { no: 'ST-2026-009', title: 'ORN- mil işleme', needDate: '2026-12-10', items: [{ id: 'k1', name: 'ORN- çubuk Ø50', spec: '', qty: 400, unit: 'kg' }] } as unknown as PurchaseRequest;
const T = { id: 't1', name: 'ORN- Tedarikçi A', contact: 'ORN- Yetkili' } as unknown as Supplier;
const ICERIK = { baslik: 'TEKLİF İSTEME FORMU', giris: 'Sayın {YETKILI},\nTalep {TALEP_NO} için teklifinizi rica ederiz.', istenenler: ['Birim fiyat', 'Termin'],
  kapanis: 'İhtiyaç {IHTIYAC}.\nSon tarih {SON_TARIH}.\nSaygılarımızla,', imza1: 'Satın alma', imza2: '', alt: '' };
const KURUM = { unvan: 'ORN- Atölye', adres: 'ORN- adres', telefon: '', eposta: '', vergi: '' };
const kutu = (d: HTMLElement, baslik: string): HTMLElement => [...d.querySelectorAll<HTMLElement>('.ekf-kutu')].find((k) => k.querySelector('h3')?.textContent === baslik)!;
const kutuMetni = (d: HTMLElement, baslik: string) => (kutu(d, baslik).textContent ?? '').slice(baslik.length);

describe('teklif isteme formu (3442-4)', () => {
  it('4441 a madde 4: Tedarikçi kutusunda cari kodu ve e-posta (Yetkili satırı yok); Teklifi isteyen hazırlayan kişi, Satın Alma ve e-postası; kişi yoksa kurum', () => {
    const ted = { ...T, cariKodu: 'ORN-CARI-<1>', email: 'teklif@orn.example' } as Supplier;
    const d = document.createElement('div');
    d.innerHTML = istekFormuHTML(R, ted, '', ICERIK, KURUM, '', '2026-11-19', null, undefined, { ad: 'ORN <Satınalmacı>', eposta: 'sa@orn.example' });
    expect(kutuMetni(d, 'Tedarikçi')).toBe('ORN- Tedarikçi ACari kodu: ORN-CARI-<1>E-posta: teklif@orn.example');
    expect(kutu(d, 'Teklifi isteyen').querySelector('.ekf-b')?.textContent).toBe('ORN <Satınalmacı>');
    expect(kutuMetni(d, 'Teklifi isteyen')).toBe('ORN <Satınalmacı>Satın AlmaE-posta: sa@orn.example');
    d.innerHTML = istekFormuHTML(R, T, '', ICERIK, KURUM, '', '2026-11-19', null, undefined, { ad: 'ORN Kişi', eposta: '' });
    expect(kutuMetni(d, 'Tedarikçi')).toBe('ORN- Tedarikçi A');
    expect(kutuMetni(d, 'Teklifi isteyen')).toBe('ORN KişiSatın Alma');
    d.innerHTML = istekFormuHTML(R, T, '', ICERIK, KURUM, '', '2026-11-19');
    expect(kutuMetni(d, 'Teklifi isteyen')).toBe('ORN- AtölyeORN- adres');
  });

  it('yer tutucular dolar; değeri olmayan alanın satırı basılmaz; tanınmayan yer tutucu kalır', () => {
    expect(istekMetniDoldur('Sayın {YETKILI},\nİhtiyaç {IHTIYAC}.\nNot {BILINMEYEN}', { YETKILI: 'ORN- Yetkili', IHTIYAC: '' })).toBe('Sayın ORN- Yetkili,\nNot {BILINMEYEN}');
  });
  it('kağıtta antet, kalem ve miktar, istenenler, tek imza; fiyat sütunu boş', () => {
    const html = istekFormuHTML({ ...R, needDate: '' } as PurchaseRequest, T, '2026-11-22', ICERIK, KURUM, '', '2026-11-19');
    const d = document.createElement('div'); d.innerHTML = html;
    expect(d.querySelector('.doc-ekf.doc-istek')).not.toBeNull();
    expect(kutuMetni(d, 'Teklifi isteyen')).toBe('ORN- AtölyeORN- adres');
    expect(d.querySelector('.ekf-bant .ekf-baslik')?.textContent).toBe('TEKLİF İSTEME FORMU');
    const satir = [...(d.querySelector('.ekf-kalem tbody tr')?.querySelectorAll('td') ?? [])].map((x) => x.textContent);
    expect(satir.slice(0, 5)).toEqual(['1', 'ORN- çubuk Ø50', '400', 'KG', '']);
    // Tedarikçinin dolduracağı dört sütun boş.
    expect(satir.slice(5)).toEqual(['', '', '', '']);
    // Şablonun istenen bilgileri Teklif koşulları kutusunda eski form maddelerinin altında, değer çizgisi boş.
    expect([...kutu(d, 'Teklif koşulları (tedarikçi doldurur)').querySelectorAll('th')].map((x) => x.textContent))
      .toEqual(['Para birimi', 'Ödeme planı / vade', 'Teslim şekli ve yeri', 'Teklif geçerlilik tarihi', 'Garanti / menşe', 'Birim fiyat', 'Termin']);
    expect(kutu(d, 'Satın alma').textContent).toContain('İmza / tarih');
    expect([...d.querySelectorAll('.ekf-kutu h3')].filter((x) => x.textContent === '')).toHaveLength(0);
    const metin = [...d.querySelectorAll('.ekf-giris')].map((x) => x.textContent);
    expect(metin[0]).toBe('Sayın ORN- Yetkili,Talep ST-2026-009 için teklifinizi rica ederiz.');
    expect(metin[1]).toBe('Son tarih 22.11.2026.Saygılarımızla,');
    expect(html).not.toContain('{');
  });
  // 3712: parçası olan fason kalem kağıtta da aynı çerçeveli blokla gelir; emir no ve firma kağıda hiç girmez.
  it('fason kalemde işlenen malzeme bloğu; iç alan (emir no, firma) kağıtta yok', () => {
    const r = { ...R, items: [{ id: 'k1', name: 'ORN- ısıl işlem', spec: '', qty: 120, unit: 'adet', parca: { no: 7, kod: 'ORN-PRC-7', ad: 'ORN- mil', revizyon: 'B' },
      fason: { emirNo: 'ORN-UE-1', opNo: 30, adim: 'Isıl işlem', firmaAdi: 'ORN- Isıl A.Ş.' } }] } as unknown as PurchaseRequest;
    const html = istekFormuHTML(r, T, '2026-11-22', ICERIK, KURUM, '', '2026-11-19');
    const d = document.createElement('div'); d.innerHTML = html;
    expect(d.querySelector('.ekf-kalem .sa-islenen')?.textContent).toBe('İşlenen malzemeORN- mil ORN-PRC-7Rev B120 adetOp 30 Isıl işlem');
    expect(html).not.toContain('ORN-UE-1');
    expect(html).not.toContain('Isıl A.Ş.');
  });
  it('ilgili ve tedarikçi bilinmiyorsa kutu boş kalır (tire basılmaz); antet boşluğu ayrı söylenir', () => {
    const d = document.createElement('div');
    d.innerHTML = istekFormuHTML(R, undefined, '', ICERIK, { ...KURUM, unvan: '', adres: '' }, '', '2026-11-19');
    expect(kutuMetni(d, 'Tedarikçi')).toBe('');
    expect(kutuMetni(d, 'Teklifi isteyen')).toBe('');
    expect(antetBosMu({ unvan: ' ', adres: '', telefon: '', eposta: '', vergi: '' })).toBe(true);
    expect(antetBosMu(KURUM)).toBe(false);
  });
  it('her değer kaçışlı basılır: etiket ve olay özniteliği metin olarak görünür, öğe olarak çizilmez', () => {
    const kotu = '<b>x</b><img src=x onerror=1>';
    const html = istekFormuHTML(
      { ...R, title: kotu, rfqNo: kotu, items: [{ id: 'k1', name: kotu, spec: kotu, qty: 1, unit: kotu }] } as unknown as PurchaseRequest,
      { ...T, name: kotu, contact: kotu } as unknown as Supplier, '2026-11-22',
      // 4418 D5: Teklif Talep Formu bandı, genel şartlar ve alt bilgi uyarısı da şablondan gelir (Test bakışı D5).
      { ...ICERIK, baslik: kotu, giris: kotu, istenenler: [kotu], kapanis: kotu, imza1: kotu, alt: kotu,
        teklifTalebi: { dokNo: kotu, revTarihi: kotu, revNo: kotu, gizlilik: kotu, uyari: kotu, genelSartlar: [kotu] } } as typeof ICERIK,
      { unvan: kotu, adres: kotu, telefon: kotu, eposta: kotu, vergi: kotu }, kotu, '2026-11-19');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;&lt;img src=x onerror=1&gt;');
    const d = document.createElement('div'); d.innerHTML = html;
    expect(d.querySelectorAll('img, b')).toHaveLength(0);
    expect([...kutu(d, 'Teklif koşulları (tedarikçi doldurur)').querySelectorAll('th')].at(-1)?.textContent).toBe(kotu);
    expect(d.querySelector('.ekf-kalem tbody tr')?.textContent).toContain(kotu);
    expect(d.querySelector('.ekf-kunye td')?.textContent).toBe(kotu);
    expect([...d.querySelectorAll('.ekf-bant td.ekf-dg')].filter((x) => x.textContent === kotu)).toHaveLength(3);
    expect([...d.querySelectorAll('ol.ekf-sart li')].map((x) => x.textContent)).toEqual([kotu]);
    expect(d.textContent.split(kotu).length - 1).toBeGreaterThanOrEqual(20);
  });
  it('3467: kurum logosu antetin solunda basılır; yoksa resim yok, değer öznitelikten taşamaz', () => {
    const d = document.createElement('div');
    d.innerHTML = istekFormuHTML(R, T, '', ICERIK, KURUM, '', '2026-11-19', 'data:image/png;base64,iVBORw0KGgo=');
    expect(d.querySelector('.ekf-bant .ekf-logo > img')?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
    d.innerHTML = istekFormuHTML(R, T, '', ICERIK, KURUM, '', '2026-11-19');
    expect(d.querySelector('img')).toBeNull();
    d.innerHTML = istekFormuHTML(R, T, '', ICERIK, KURUM, '', '2026-11-19', 'x" onerror="1');
    expect(d.querySelectorAll('img')).toHaveLength(1);
    expect(d.querySelector('img')?.getAttribute('onerror')).toBeNull();
  });
});

describe('3593: teklif isteme formunda malzeme özellikleri ve kabul edilen alternatifler (KURGU 3.5, S9)', () => {
  const ITEM = {
    id: 'k1', name: 'ORN- çubuk Ø40', spec: '', qty: 12, unit: 'boy',
    malzeme: { kalite: 'EN AW-6082', durum: 'T6', islem: null, olcu: 'Ø40 × 3000', aciklama: null, ayrinti: [{ ad: 'Standart', deger: 'EN 754-2' }] },
    alternatifler: [
      { setId: 1, ad: 'ORN AK-1', tur: 'tam' as const, ozet: '6082 ya da 6061 · Ø 40–45 (−0/+5) · boy birebir 3000' },
      { setId: 2, ad: 'ORN AK-2', tur: 'sartli' as const, ozet: '7075 · Ø 40–50' },
    ],
  };
  const kagit = (a?: { yaz: boolean; sartli: boolean }, items: unknown[] = [ITEM]) => {
    const d = document.createElement('div');
    d.innerHTML = istekFormuHTML({ ...R, items } as unknown as PurchaseRequest, T, '', ICERIK, KURUM, '', '2026-11-23', null, a);
    return d;
  };
  it('varsayılan: özellikler ve yalnız şartlı olmayan kartlar yazılır, dipnot var; fiyat, firma ve kişi yok', () => {
    const d = kagit();
    const dd = [...d.querySelectorAll('.doc-kalem-oz dd')].map((x) => x.textContent);
    expect(dd[0]).toBe('EN AW-6082 · T6 · Ø40 × 3000 · Standart: EN 754-2');
    expect([...d.querySelectorAll('.doc-ak')].map((x) => x.textContent)).toEqual(['ORN AK-1 · tam · 6082 ya da 6061 · Ø 40–45 (−0/+5) · boy birebir 3000']);
    expect(d.querySelector('.doc-ak-dipnot')?.textContent).toContain('sınır dışı teklif kabul edilmez');
  });
  it('şartlılar açılınca şartlı kart da yazılır; alternatifler kapalıysa "Yazılmıyor", dipnot yok; kartsız kalemde blok yok', () => {
    expect(kagit({ yaz: true, sartli: true }).querySelectorAll('.doc-ak')).toHaveLength(2);
    const kapali = kagit({ yaz: false, sartli: true });
    expect([kapali.querySelectorAll('.doc-ak').length, kapali.querySelector('.doc-ak-dipnot'), [...kapali.querySelectorAll('.doc-kalem-oz dd')].at(-1)?.textContent]).toEqual([0, null, 'Yazılmıyor.']);
    const yok = kagit(undefined, [{ ...ITEM, alternatifler: [] }]);
    expect([...yok.querySelectorAll('.doc-kalem-oz dd')].at(-1)?.textContent).toBe('Yok; yalnız bu malzeme.');
    expect(kagit(undefined, [{ id: 'k2', name: 'ORN- vida', spec: '', qty: 3, unit: 'adet' }]).querySelector('.doc-kalem-oz')).toBeNull();
  });
});

describe('4418 D5: Teklif Talep Formu (eski form düzeni)', () => {
  const kagit = (r: Partial<PurchaseRequest>, icerik: Partial<typeof ICERIK> & { teklifTalebi?: unknown } = {}) => {
    const d = document.createElement('div');
    d.innerHTML = istekFormuHTML({ ...R, ...r } as PurchaseRequest, T, '2026-11-22', { ...ICERIK, ...icerik } as typeof ICERIK, KURUM, '', '2026-11-19');
    return d;
  };
  const bant = (d: HTMLElement) => [...d.querySelectorAll('.ekf-bant td.ekf-dg')].map((x) => x.textContent);
  const kunyeDegerleri = (d: HTMLElement) => [...d.querySelectorAll('.ekf-kunye td')].map((x) => x.textContent);
  it('künyede RFQ no; RFQ no yoksa talep no; tarih ve son teklif tarihi', () => {
    expect(kunyeDegerleri(kagit({ rfqNo: 'RFQ-ORN-0001' }))).toEqual(['RFQ-ORN-0001', '19.11.2026', '22.11.2026']);
    expect(kunyeDegerleri(kagit({ rfqNo: null }))[0]).toBe('ST-2026-009');
  });
  it('şablonda bant boşsa hücreler boş kalır (uydurulmaz); doluysa basılır, genel şartlar ve alt bilgi uyarısı ayardan', () => {
    const bos = kagit({});
    expect(bant(bos)).toEqual(['', '', '', '']);
    expect(bos.querySelector('.ekf-giz2')?.textContent).toBe('');
    expect(kutuMetni(bos, 'Genel şartlar')).toBe('');
    expect(bos.querySelector('.ekf-alt')).toBeNull();
    const dolu = kagit({}, { teklifTalebi: { dokNo: 'ORN-FR-01', revTarihi: '01.01.2026', revNo: '02', gizlilik: 'Hizmete özel', uyari: 'ORN- uyarı', genelSartlar: ['ORN- şart 1', 'ORN- şart 2'] } });
    expect(bant(dolu)).toEqual(['ORN-FR-01', '01.01.2026', '02', '']);
    expect(dolu.querySelector('.ekf-giz2')?.textContent).toBe(': Hizmete özel');
    expect([...kutu(dolu, 'Genel şartlar').querySelectorAll('li')].map((x) => x.textContent)).toEqual(['ORN- şart 1', 'ORN- şart 2']);
    expect(dolu.querySelector('.ekf-alt')?.textContent).toBe('Hizmete özelORN- uyarı');
  });
  it('4537: alt bilgi uyarısındaki {FIRMA} kurumun unvanıyla dolar (sunucu PDF ile aynı kural); unvan yoksa "kurum" sözüyle basılır', () => {
    const tt = { dokNo: '', revTarihi: '', revNo: '', gizlilik: 'TASNİF DIŞI', uyari: 'Bu doküman, {FIRMA} tarafından oluşturulmuştur. {FIRMA}’nin izni olmadan çoğaltılamaz.', genelSartlar: [] };
    expect(kagit({}, { teklifTalebi: tt }).querySelector('.ekf-alt')?.textContent).toBe('TASNİF DIŞIBu doküman, ORN- Atölye tarafından oluşturulmuştur. ORN- Atölye’nin izni olmadan çoğaltılamaz.');
    const d = document.createElement('div');
    d.innerHTML = istekFormuHTML(R, T, '2026-11-22', { ...ICERIK, teklifTalebi: tt }, { ...KURUM, unvan: '' }, '', '2026-11-19');
    expect(d.querySelector('.ekf-alt')?.textContent).toBe('TASNİF DIŞIBu doküman, kurum tarafından oluşturulmuştur. kurumun izni olmadan çoğaltılamaz.');
  });
  it('istenen teslim talebin ihtiyaç tarihi; yoksa boş', () => {
    const tes = (d: HTMLElement) => d.querySelector('.ekf-kalem tbody td.ekf-tes')?.textContent;
    expect(tes(kagit({ needDate: '2026-12-10' }))).toBe('10.12.2026');
    expect(tes(kagit({ needDate: '' }))).toBe('');
  });
  // 4441 a madde 7: kalemin istenen teslimi formdaki gün, yoksa kalemin termini, yoksa talebin ihtiyacı; forma özel açıklama kalem altında (kaçışlı).
  it('istenen teslim kalem başına; form açıklaması kalemin altında', () => {
    const r = { ...R, items: [
      { id: 'k1', name: 'ORN- a', spec: '', qty: 1, unit: 'adet', formTeslim: '2026-12-20', istenenTermin: '2026-12-15', formAciklama: 'ORN <uçlar> pahlı' },
      { id: 'k2', name: 'ORN- b', spec: '', qty: 1, unit: 'adet', istenenTermin: '2026-12-15' },
      { id: 'k3', name: 'ORN- c', spec: '', qty: 1, unit: 'adet' },
    ] } as unknown as PurchaseRequest;
    const d = document.createElement('div'); d.innerHTML = istekFormuHTML(r, T, '', ICERIK, KURUM, '', '2026-11-19');
    const satirlar = [...d.querySelectorAll('.ekf-kalem tbody tr:not(.ekf-bos)')];
    expect(satirlar.map((x) => x.querySelector('.ekf-tes')?.textContent)).toEqual(['20.12.2026', '15.12.2026', '10.12.2026']);
    expect(satirlar[0]?.querySelector('td:nth-child(2)')?.textContent).toContain('ORN <uçlar> pahlı');
    expect(satirlar[1]?.querySelector('td:nth-child(2)')?.textContent).toBe('ORN- b');
  });
  // Referans 1 (PDF'le aynı): kalem tablosu en az 5 satır; eksik satırlar boş, 9 hücreli ve son dördü doldurulacak hücre.
  it('kalem tablosu en az 5 satır: boş doldurma satırları', () => {
    const d = document.createElement('div'); d.innerHTML = istekFormuHTML(R, T, '', ICERIK, KURUM, '', '2026-11-19');
    const bos = [...d.querySelectorAll('.ekf-kalem tbody tr.ekf-bos')];
    expect(d.querySelectorAll('.ekf-kalem tbody tr')).toHaveLength(5);
    expect(bos).toHaveLength(4);
    expect(bos.every((x) => x.querySelectorAll('td').length === 9 && x.querySelectorAll('td.ekf-doldur').length === 4 && x.textContent?.trim() === '')).toBe(true);
    const alti = { ...R, items: Array.from({ length: 6 }, (_, i) => ({ ...R.items![0]!, id: `k${String(i)}` })) } as PurchaseRequest;
    d.innerHTML = istekFormuHTML(alti, T, '', ICERIK, KURUM, '', '2026-11-19');
    expect(d.querySelectorAll('.ekf-kalem tbody tr')).toHaveLength(6);
    expect(d.querySelector('.ekf-bos')).toBeNull();
  });
});
