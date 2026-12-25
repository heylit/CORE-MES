import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, StandardFonts, decodePDFRawStream, degrees } from 'pdf-lib';
import { EklenemeyenPdf, belgePdf, bolumluBelgePdf, pdfDosyaAdi, satirlaraBol, type BelgeModeli } from './index.ts';

// Testte yerleşik Helvetica ölçülür (test dosya okumaz); Türkçe harfli gömülü TTF basımı DEVIR'de pdftoppm ile doğrulandı.
async function yaziTipi() {
  const d = await PDFDocument.create();
  return d.embedFont(StandardFonts.Helvetica);
}

const MODEL: BelgeModeli = {
  baslik: 'Ön teknik kontrol listesi',
  altBaslik: 'RFQ-2026-001 · Deneme Müşteri A',
  bilgiler: [{ etiket: 'Müşteri RFQ no', deger: 'ORN-MRFQ-1' }, { etiket: 'Yazan', deger: 'Deneme Kişi' }, { etiket: 'Tarih', deger: '29.11.2026' }],
  bolumler: [
    { tur: 'baslik', metin: 'Geometri ve tolerans' },
    { tur: 'liste', satirlar: [{ etiket: 'En dar tolerans tezgah kabiliyetinde mi?', deger: 'Risk', not: 'Deneme: ±0,005 sınırda; ölçüm ŞĞÜİÖÇ şğüıöç' }] },
    { tur: 'paragraf', metin: 'Deneme açıklama satırı.\nİkinci satır.' },
    {
      tur: 'tablo',
      sutunlar: [{ baslik: 'Kod', oran: 1 }, { baslik: 'Tanım', oran: 3 }, { baslik: 'Miktar', oran: 1, hiza: 'sag' }],
      satirlar: Array.from({ length: 80 }, (_, i) => [`ORN-${String(i)}`, `Deneme kalem ${String(i)} uzun tanım metni alt satıra kaymalı ve kesilmemeli`, '1.250,000']),
      toplamlar: [{ etiket: 'Toplam', deger: '100.000,00 TL' }],
    },
  ],
  imzalar: ['Hazırlayan', 'Onaylayan'],
  altBilgi: 'CORE MES · Deneme',
};

describe('ortak PDF parçası (3902-3)', () => {
  it('uzun metin sözcük sözcük kayar, tek uzun sözcük bölünür, satır sonu korunur, yazı tipinde olmayan harf ? olur', async () => {
    const y = await yaziTipi();
    const satirlar = satirlaraBol('Deneme kalem uzun tanim metni alt satira kaymali', y, 10, 80);
    expect(satirlar.length).toBeGreaterThan(1);
    expect(satirlar.join(' ')).toBe('Deneme kalem uzun tanim metni alt satira kaymali');
    expect(satirlar.every((s) => y.widthOfTextAtSize(s, 10) <= 80)).toBe(true);
    const bolunmus = satirlaraBol('ÇokUzunBirSözcükKimseninSöküldüğü', y, 10, 50);
    expect(bolunmus.join('')).toBe('ÇokUzunBirSözcükKimseninSöküldü?ü');
    expect(bolunmus.every((s) => y.widthOfTextAtSize(s, 10) <= 50)).toBe(true);
    expect(satirlaraBol('bir\niki', y, 10, 500)).toEqual(['bir', 'iki']);
    expect(satirlaraBol('100 ₺ ş', y, 10, 500)).toEqual(['100 ? ?']);
  });

  it('belge modeli A4 PDF olur: başlık meta veride, uzun tablo yeni sayfaya geçer, dış adres yok', async () => {
    const veri = await belgePdf(MODEL, 'yerlesik');
    expect(new TextDecoder().decode(veri.slice(0, 5))).toBe('%PDF-');
    const pdf = await PDFDocument.load(veri);
    expect(pdf.getTitle()).toBe('Ön teknik kontrol listesi');
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    const [g, y] = [pdf.getPage(0).getWidth(), pdf.getPage(0).getHeight()];
    expect([Math.round(g), Math.round(y)]).toEqual([595, 842]);
    const metin = new TextDecoder('latin1').decode(veri);
    expect(metin).not.toMatch(/https?:\/\//);
  });

  // 4886 D2b: forma eklenen fotoğraflar. Sayfa içeriğindeki `Do` sayısı çizilen resimdir.
  it('on resim sayfalara bölünür, satır ortadan kesilmez; okunamayan resmin yerinde yazı durur', async () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (h) => h.charCodeAt(0));
    const resimler = [
      ...Array.from({ length: 10 }, (_, i) => ({ ad: `R${String(i)}z`, resim: { tur: 'png' as const, veri: png } })),
      { ad: 'BozukAd', resim: { tur: 'jpg' as const, veri: new Uint8Array([1, 2, 3]) } }, { ad: 'YokAd', resim: null },
    ];
    const pdf = await PDFDocument.load(await belgePdf({ baslik: 'ORN', bolumler: [{ tur: 'paragraf', metin: Array.from({ length: 25 }, () => 'satir').join('\n') }, { tur: 'resimler', resimler }], imzalar: ['A'] }, 'yerlesik'));
    const sayfalar = pdf.getPages().map((s) => {
      const c = s.node.Contents();
      const akislar = c instanceof PDFArray ? c.asArray().map((r) => pdf.context.lookup(r)) : [c];
      return akislar.map((a) => (a instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(a).decode()) : '')).join('\n');
    });
    const cizilen = sayfalar.map((x) => x.match(/ Do\b/g)?.length ?? 0);
    expect(cizilen.reduce((t, n) => t + n, 0)).toBe(10);
    expect(cizilen.length).toBe(2);
    expect((cizilen[0] ?? 0) % 3).toBe(0);
    const onaltilik = (m: string) => [...m].map((h) => h.charCodeAt(0).toString(16).toUpperCase()).join('');
    const butun = sayfalar.join('').toUpperCase();
    for (const ad of ['R0z', 'R9z', 'BozukAd', 'YokAd']) expect(butun).toContain(onaltilik(ad));
    expect(butun.split(onaltilik('Resim okunamad')).length - 1).toBe(2);
  });

  // 4886: birleşik hücreli kâğıt tablosu. Çizilen dikdörtgenlerin yüksekliği toplamı hücrenin boyudur; yazı sayfa sonunda kaybolmaz.
  it('ızgara sayfaya bölünür, birleşik hücrenin yazısı sonraki sayfada sürer; A3 yatay kâğıt', async () => {
    const satir = (s: number) => [
      ...(s === 0 ? [{ s, k: 0, ss: 90, ks: 1, metin: Array.from({ length: 80 }, (_, i) => `A${String(i)}z`).join('\n'), kalin: true }] : []),
      { s, k: 1, ss: 1, ks: 1, metin: `H${String(s)}z`, kalin: false },
    ];
    const pdf = await PDFDocument.load(await belgePdf({
      baslik: 'ORN', yon: 'yatay', kagit: 'A3', bolumler: [{ tur: 'izgara', paylar: [1, 3], satirlar: Array.from({ length: 90 }, (_, s) => satir(s)) }],
    }, 'yerlesik'));
    expect([Math.round(pdf.getPage(0).getWidth()), Math.round(pdf.getPage(0).getHeight())]).toEqual([1191, 842]);
    expect(pdf.getPageCount()).toBe(2);
    const yazi = pdf.getPages().map((s) => {
      const c = s.node.Contents();
      const akislar = c instanceof PDFArray ? c.asArray().map((r) => pdf.context.lookup(r)) : [c];
      return akislar.map((a) => new TextDecoder('latin1').decode(decodePDFRawStream(a as PDFRawStream).decode())).join('');
    });
    const onaltilik = (m: string) => `<${[...m].map((h) => h.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join('')}>`;
    for (let i = 0; i < 80; i += 1) expect(yazi.join('').split(onaltilik(`A${String(i)}z`)).length, `A${String(i)}`).toBe(2);
    for (let i = 0; i < 90; i += 1) expect(yazi.join('').includes(onaltilik(`H${String(i)}z`)), `H${String(i)}`).toBe(true);
  });

  // Arayüz 3902-3 bulgu 2: imza kutuları son satırla aynı sayfada kalır; son sayfada yalnız imza ve sayfa numarası olmaz.
  it('imza kutuları sayfaya tek başına düşmez', async () => {
    const sonSayfaYazisi = async (n: number): Promise<number> => {
      const pdf = await PDFDocument.load(await belgePdf({
        baslik: 'Deneme', imzalar: ['A', 'B'],
        bolumler: [{ tur: 'liste', satirlar: Array.from({ length: n }, (_, i) => ({ etiket: `Deneme soru ${String(i)}`, deger: 'Uygun', not: 'Deneme not' })) }],
      }, 'yerlesik'));
      const sayfa = pdf.getPage(pdf.getPageCount() - 1);
      const akis = sayfa.node.Contents();
      const akislar = akis instanceof PDFArray ? akis.asArray().map((r) => pdf.context.lookup(r)) : [akis];
      const metin = akislar.map((a) => (a instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(a).decode()) : '')).join('');
      return (metin.match(/Tj/g) ?? []).length;
    };
    // İmza adları (2) ve sayfa numarası (1) dışında en az bir satırın etiketi ve değeri son sayfadadır.
    for (let n = 20; n <= 40; n += 1) expect(await sonSayfaYazisi(n), `${String(n)} satır`).toBeGreaterThan(3);
  });

  // 4016-4: şirket formunun kâğıt başlığı (logo, ad, kimlik tablosu ve sayfa) her sayfada; yatay kâğıt; bozuk logo belgeyi düşürmez.
  it('kâğıt başlığı her sayfada logo ve sayfa satırıyla çizilir; yatay kâğıt yan döner; bozuk logo boş kutuya düşer', async () => {
    // 1x1 saydam PNG.
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const model: BelgeModeli = {
      ...MODEL, yon: 'yatay',
      kagitBasligi: { logo: { tur: 'png', veri: png }, ad: 'ORN-Giriş Kontrol Formu', kimlik: [{ etiket: 'Doküman no', deger: 'ORN-FR-021' }, { etiket: 'Rev no', deger: '01' }] },
    };
    const pdf = await PDFDocument.load(await belgePdf(model, 'yerlesik'));
    expect(pdf.getTitle()).toBe('Ön teknik kontrol listesi');
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    expect([Math.round(pdf.getPage(0).getWidth()), Math.round(pdf.getPage(0).getHeight())]).toEqual([842, 595]);
    const sayfaMetni = (n: number) => {
      const akis = pdf.getPage(n).node.Contents();
      const akislar = akis instanceof PDFArray ? akis.asArray().map((r) => pdf.context.lookup(r)) : [akis];
      return akislar.map((a) => (a instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(a).decode()) : '')).join('');
    };
    for (let i = 0; i < pdf.getPageCount(); i += 1) expect((sayfaMetni(i).match(/ Do\b/g) ?? []).length, `${String(i + 1)}. sayfa logo`).toBe(1);
    // Başlık tablosunun son satırı sayfa numarasıdır (Test1 4016-4 N3): "n / N" altta ve başlıkta, iki kez.
    const y = await yaziTipi();
    const toplam = pdf.getPageCount();
    for (let i = 0; i < toplam; i += 1) {
      const hex = y.encodeText(`${String(i + 1)} / ${String(toplam)}`).toString();
      const sayi = sayfaMetni(i).split(hex).length - 1;
      expect(sayi, `${String(i + 1)}. sayfa numarası başlıkta`).toBe(1);
    }

    const bozuk = await PDFDocument.load(await belgePdf({ ...model, kagitBasligi: { ...model.kagitBasligi!, logo: { tur: 'jpg', veri: new Uint8Array([1, 2, 3]) } } }, 'yerlesik'));
    expect(bozuk.getPageCount()).toBe(pdf.getPageCount());
  });

  it('dosya adı Windows için temizlenir', () => {
    expect(pdfDosyaAdi('RFQ-2026-001 / Ön teknik: liste?')).toBe('RFQ-2026-001 - Ön teknik- liste-.pdf');
  });

  // 4206 D3b: bölümlü belge (PPAP paketi): parça başına yeni sayfa ve kendi yönü, bütün belgede "n / N", parça başına yer imi,
  // dış PDF sayfaları aynen, resim kâğıda oturur, filigran her sayfada; şifreli ya da bozuk dış PDF adıyla reddedilir.
  describe('bölümlü belge', () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const kagitBasligi = { logo: null, ad: 'ORN PPAP Paketi', kimlik: [{ etiket: 'Dosya', deger: 'PPAP-7/P1' }] };
    const disPdf = async (sayfa: number): Promise<Uint8Array> => {
      const d = await PDFDocument.create();
      for (let i = 0; i < sayfa; i += 1) d.addPage([300, 400]);
      return d.save();
    };
    const metinler = (pdf: PDFDocument, n: number): string => {
      const akis = pdf.getPage(n).node.Contents();
      const akislar = akis instanceof PDFArray ? akis.asArray().map((r) => pdf.context.lookup(r)) : [akis];
      return akislar.map((a) => (a instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(a).decode()) : '')).join('');
    };
    const yerImleri = (pdf: PDFDocument): { ad: string; sayfa: number }[] => {
      const kok = pdf.catalog.lookup(PDFName.of('Outlines'), PDFDict);
      const sayfaRefleri = pdf.getPages().map((p) => p.ref.toString());
      const sonuc: { ad: string; sayfa: number }[] = [];
      let ref = kok.get(PDFName.of('First'));
      while (ref instanceof PDFRef) {
        const d = pdf.context.lookup(ref, PDFDict);
        const hedef = d.lookup(PDFName.of('Dest'), PDFArray).get(0);
        sonuc.push({ ad: d.lookup(PDFName.of('Title'), PDFHexString).decodeText(), sayfa: sayfaRefleri.indexOf(hedef.toString()) });
        ref = d.get(PDFName.of('Next'));
      }
      return sonuc;
    };

    it('parçalar sırayla, kendi yönüyle; yer imi parçanın ilk sayfasına; numara bütün belgede; filigran her sayfada', async () => {
      const uzun = MODEL.bolumler[3]!;
      const veri = await bolumluBelgePdf({
        baslik: 'ORN PPAP-7 P1', kagitBasligi, filigran: 'IC KOPYA',
        parcalar: [
          { tur: 'belge', yerImi: 'Kapak', model: { baslik: 'Kapak', bolumler: [{ tur: 'paragraf', metin: 'ORN parça' }] } },
          { tur: 'belge', yerImi: '7 Kontrol planı', model: { baslik: 'Kontrol planı', yon: 'yatay', bolumler: [uzun] } },
          { tur: 'pdf', yerImi: '15 Ek: ORN rapor', veri: await disPdf(2) },
          { tur: 'resim', yerImi: '1 Balonlu resim', baslik: 'Balonlu resim', resim: { tur: 'png', veri: png } },
        ],
      }, 'yerlesik');
      const pdf = await PDFDocument.load(veri);
      expect(pdf.getTitle()).toBe('ORN PPAP-7 P1');
      const boyutlar = pdf.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())].join('x'));
      const yatay = boyutlar.filter((b) => b === '842x595').length;
      expect(yatay, 'uzun tablo birden çok yatay sayfa').toBeGreaterThan(1);
      expect(boyutlar).toEqual(['595x842', ...Array<string>(yatay).fill('842x595'), '300x400', '300x400', '595x842']);
      expect(yerImleri(pdf)).toEqual([
        { ad: 'Kapak', sayfa: 0 }, { ad: '7 Kontrol planı', sayfa: 1 }, { ad: '15 Ek: ORN rapor', sayfa: 1 + yatay }, { ad: '1 Balonlu resim', sayfa: 3 + yatay },
      ]);
      const y = await yaziTipi();
      // encodeText "<...>" verir; sayfa metni kâğıt başlığında ayrı hücrede değil altta tek dizgidir, köşeli ayraçsız aranır.
      const hex = (t: string): string => y.encodeText(t).toString().slice(1, -1);
      const toplam = pdf.getPageCount();
      for (let i = 0; i < toplam; i += 1) {
        const m = metinler(pdf, i);
        expect(m.includes(hex(`Sayfa ${String(i + 1)} / ${String(toplam)}`)), `${String(i + 1)}. sayfa numarası`).toBe(true);
        expect(m.includes(hex('IC KOPYA')), `${String(i + 1)}. sayfa filigran`).toBe(true);
      }
      // Kâğıt başlığı kendi sayfalarımızda var, dış PDF sayfasında yok (içeriğin üstüne çizilmez).
      const baslik = hex('PPAP-7/P1');
      expect(metinler(pdf, 0).includes(baslik)).toBe(true);
      expect(metinler(pdf, 1 + yatay).includes(baslik)).toBe(false);
      expect((metinler(pdf, 3 + yatay).match(/ Do\b/g) ?? []).length, 'resim sayfaya çizilir').toBe(1);
    });

    it('filigransız belgede filigran yok; tek belgeli eski çağrı değişmez', async () => {
      const pdf = await PDFDocument.load(await bolumluBelgePdf({ baslik: 'ORN', parcalar: [{ tur: 'belge', yerImi: 'A', model: { baslik: 'A', bolumler: [] } }] }, 'yerlesik'));
      const y = await yaziTipi();
      expect(metinler(pdf, 0).includes(y.encodeText('IC KOPYA').toString().slice(1, -1))).toBe(false);
      expect(yerImleri(pdf)).toEqual([{ ad: 'A', sayfa: 0 }]);
    });

    it('şifreli dış PDF "şifreli", bozuk dış PDF "okunamadı" diye parça adıyla reddedilir', async () => {
      const d = await PDFDocument.load(await disPdf(1));
      d.context.trailerInfo.Encrypt = d.context.obj({ Filter: 'Standard' });
      const sifreli = await d.save();
      const dene = (veri: Uint8Array) => bolumluBelgePdf({ baslik: 'ORN', parcalar: [{ tur: 'pdf', yerImi: '15 Ek: ORN', veri }] }, 'yerlesik');
      await expect(dene(sifreli)).rejects.toThrow(new EklenemeyenPdf('15 Ek: ORN', 'sifreli'));
      await expect(dene(new Uint8Array([1, 2, 3]))).rejects.toThrow('15 Ek: ORN: PDF okunamadı.');
    });

    // Test 4206-D3b bulguları: kâğıt başlıklı tek belgede gövde başlığı yok; bölümlü belgede parça başlığı ve devam sayfasında
    // "(devam)"; dış PDF sayfasında alt bilgi yok; okunamayan resimde not.
    it('başlık, devam, alt bilgi ve okunamayan resim', async () => {
      const y = await yaziTipi();
      const hex = (t: string): string => y.encodeText(t).toString().slice(1, -1);
      const tek = await PDFDocument.load(await belgePdf({ baslik: 'ORN Govde Basligi', kagitBasligi, bolumler: [{ tur: 'paragraf', metin: 'x' }] }, 'yerlesik'));
      expect(metinler(tek, 0).includes(hex('ORN Govde Basligi')), 'kâğıt başlığı varken gövde başlığı çizilmez').toBe(false);
      const uzun = MODEL.bolumler[3]!;
      const pdf = await PDFDocument.load(await bolumluBelgePdf({
        baslik: 'ORN', kagitBasligi, altBilgi: 'ORN Alt Bilgi',
        parcalar: [
          { tur: 'belge', yerImi: '7', model: { baslik: 'ORN Kontrol Plani', bolumler: [uzun] } },
          { tur: 'pdf', yerImi: 'Ek', veri: await disPdf(1) },
          { tur: 'resim', yerImi: 'R', baslik: 'ORN Resim', resim: { tur: 'jpg', veri: new Uint8Array([1, 2, 3]) } },
        ],
      }, 'yerlesik'));
      const n = pdf.getPageCount();
      const devamSayisi = n - 3;
      expect(devamSayisi, 'uzun tablo devam sayfası açar').toBeGreaterThan(0);
      expect(metinler(pdf, 0).includes(hex('ORN Kontrol Plani'))).toBe(true);
      expect(metinler(pdf, 0).includes(hex('ORN Kontrol Plani (devam)'))).toBe(false);
      for (let i = 1; i <= devamSayisi; i += 1) expect(metinler(pdf, i).includes(hex('ORN Kontrol Plani (devam)')), `${String(i + 1)}. sayfa devam`).toBe(true);
      expect(metinler(pdf, 0).includes(hex('ORN Alt Bilgi'))).toBe(true);
      expect(metinler(pdf, n - 2).includes(hex('ORN Alt Bilgi')), 'dış PDF sayfasında alt bilgi yok').toBe(false);
      expect(metinler(pdf, n - 1).includes(hex('Resim okunamad')), 'okunamayan resim notu').toBe(true);
    });

    // Arayüz 4206-D3b bulgu 1: döndürülmüş (/Rotate 90) ve MediaBox'ı sıfırdan başlamayan dış sayfada numara okurun gördüğü sağ altta ve
    // sayfa yönünde; filigran sayfanın içinde. Yazı matrisi (Tm) okunur: döndürme açısı ve kullanıcı uzayındaki konum.
    it('döndürülmüş ve kaydırılmış dış sayfada numara görünen sağ altta, sayfa yönünde', async () => {
      const d = await PDFDocument.create();
      d.addPage([300, 400]).setRotation(degrees(90));
      const k = d.addPage([300, 400]);
      k.setMediaBox(100, 200, 300, 400);
      const pdf = await PDFDocument.load(await bolumluBelgePdf({ baslik: 'ORN', filigran: 'IC KOPYA', parcalar: [{ tur: 'pdf', yerImi: 'Ek', veri: await d.save() }] }, 'yerlesik'));
      const y = await yaziTipi();
      const tm = (sayfa: number, metin: string): number[] => {
        const m = metinler(pdf, sayfa);
        const i = m.indexOf(y.encodeText(metin).toString());
        const once = m.slice(0, i).match(/([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) Tm\s*$/);
        expect(once, `${metin} Tm`).not.toBeNull();
        return once!.slice(1).map(Number);
      };
      // /Rotate 90 (saat yönü): görünen sağ alt kullanıcı uzayında sağ üsttür; yazı 90° döner.
      const [a, b, , , e, f] = tm(0, 'Sayfa 1 / 2');
      expect([Math.round(a!), Math.round(b!)]).toEqual([0, 1]);
      expect(e!).toBeGreaterThan(300 - 40);
      expect(f!).toBeGreaterThan(400 - 80);
      // Kaydırılmış MediaBox (100, 200): numara kutunun içinde, sağ altta; filigran kutunun ortasından geçer.
      const [, , , , e2, f2] = tm(1, 'Sayfa 2 / 2');
      expect(e2!).toBeGreaterThan(100 + 300 - 80);
      expect(e2!).toBeLessThan(100 + 300);
      expect(f2!).toBeGreaterThan(200);
      expect(f2!).toBeLessThan(200 + 40);
      const [, , , , e3, f3] = tm(1, 'IC KOPYA');
      expect(e3!).toBeGreaterThan(100);
      expect(f3!).toBeGreaterThan(200);
    });

    // Test 4206-D3b tur 2: 180 ve -90 (= 270) döndürmede de numara görünen sağ altta ve okur yönünde.
    it('180 ve -90 döndürülmüş dış sayfada numara görünen sağ altta', async () => {
      const d = await PDFDocument.create();
      d.addPage([300, 400]).setRotation(degrees(180));
      d.addPage([300, 400]).setRotation(degrees(-90));
      const pdf = await PDFDocument.load(await bolumluBelgePdf({ baslik: 'ORN', parcalar: [{ tur: 'pdf', yerImi: 'Ek', veri: await d.save() }] }, 'yerlesik'));
      const y = await yaziTipi();
      const tm = (sayfa: number, metin: string): number[] => {
        const m = metinler(pdf, sayfa);
        const once = m.slice(0, m.indexOf(y.encodeText(metin).toString())).match(/([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) Tm\s*$/);
        return once!.slice(1).map(Number);
      };
      // 180: görünen sağ alt kullanıcı uzayında sol üst; yazı ters (a = -1).
      const [a1, b1, , , e1, f1] = tm(0, 'Sayfa 1 / 2');
      expect([Math.round(a1!) + 0, Math.round(b1!) + 0]).toEqual([-1, 0]);
      expect(e1!).toBeLessThan(80);
      expect(f1!).toBeGreaterThan(400 - 40);
      // -90 (270): görünen sağ alt kullanıcı uzayında sol alt; yazı -90° (b = -1).
      const [a2, b2, , , e2, f2] = tm(1, 'Sayfa 2 / 2');
      expect([Math.round(a2!) + 0, Math.round(b2!) + 0]).toEqual([0, -1]);
      expect(e2!).toBeLessThan(40);
      expect(f2!).toBeLessThan(80);
    });

    it('yatay resim yatay kâğıda konur', async () => {
      // 2x1 PNG (yatay).
      const yatayPng = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR42mNkYPj/n4GBgYEBAA4AAf9Kx4TQAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0));
      const pdf = await PDFDocument.load(await bolumluBelgePdf({ baslik: 'ORN', parcalar: [
        { tur: 'resim', yerImi: 'Y', baslik: 'Y', resim: { tur: 'png', veri: yatayPng } },
        { tur: 'resim', yerImi: 'D', baslik: 'D', resim: { tur: 'png', veri: png } },
      ] }, 'yerlesik'));
      expect(pdf.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())].join('x'))).toEqual(['842x595', '595x842']);
    });
  });
});
