import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { inflateSync } from 'node:zlib';
import fontkit from '@pdf-lib/fontkit';
import { PDFArray, PDFDocument, PDFFont, PDFName, type PDFRawStream } from 'pdf-lib';
import { formYaziTipleri, sunucuYaziTipleri } from './pdf/yazi-tipleri-oku.ts';
import { ILK_ISTEK_FORMU_SABLONU, TEKLIF_FORMU_ENAZ_SATIR, istekFormunuReferansaUyarla, siparisEmriKagidi, teklifTalebiKagidi, type SiparisEmriAyari, type SiparisEmriGirdisi } from './satin-alma-belgeleri.ts';
import { satinAlmaFormGorunumu, satinAlmaFormPdf, type CizimKaydi, type FormKagidi, type GorunumOgesi } from './satin-alma-form-pdf.ts';
import type { TeklifTalebiGirdisi } from './satin-alma-belgeleri.ts';

// 4441: referans form düzenindeki kâğıt. Çizim kaydı sayfa, konum (mm) ve kırmızı/kalın bilgisini verir; PDF'in kendisi pdf-lib ile okunur.
const AYAR: SiparisEmriAyari = {
  dokNo: 'ORN-F-02', revTarihi: '01.01.2026', revNo: '00', gizlilik: 'ORN GİZLİLİK', uyari: 'ORN kurum uyarısı. KONTROLSÜZ KOPYA niteliği taşır.',
  teslimYeri: 'ORN Depo', kdvOrani: '20', sartname: 'ORN şartname', genelSartlar: ['ORN şart 1', 'ORN şart 2'],
};
const kalem = (i: number) => ({ ad: `ORN Malzeme ${String(i)}`, kod: `ORN-MLZ-${String(i)}`, ek: i % 3 === 0 ? ['ORN forma özel açıklama'] : [], miktar: 2, birim: 'adet', net: 10, teslim: '2027-01-15' });
const siparis = (n: number): SiparisEmriGirdisi => ({
  siparisNo: 'ORN-SIP-1', siparisTarihi: '2026-12-12', rfqNo: 'RFQ-ORN-1', talepNo: 'T-ORN-1',
  tedarikci: { ad: 'ORN Tedarikçi', kod: 'ORN-CARI-1', eposta: 'teklif@orn.example' },
  veren: { kurum: 'ORN Kurum', birim: 'Satın Alma', hazirlayan: 'ORN Hazırlayan', eposta: 'satinalma@orn.example' },
  odeme: '60 gün vade', paraBirimi: 'TRY', teslimYeri: 'ORN Depo', not: 'ORN not', kalemler: Array.from({ length: n }, (_, i) => kalem(i + 1)),
  nakliye: null, digerMasraf: null, kdvOrani: 20, onaylayan: { ad: 'ORN Onaycı', tarih: '12.12.2026', saat: '14:30' },
});
async function ciz(n: number, ayar: SiparisEmriAyari = AYAR): Promise<{ sayfa: number; kayit: CizimKaydi[]; pdf: Uint8Array }> {
  const kayit: CizimKaydi[] = [];
  const pdf = await satinAlmaFormPdf(siparisEmriKagidi(siparis(n), ayar, null), await formYaziTipleri(), kayit);
  return { sayfa: (await PDFDocument.load(pdf)).getPageCount(), kayit, pdf };
}
// PDF'in içerik akışındaki çizgi (m, l) ve dikdörtgen (cm, re yolu) işlemleri, mm ve sayfanın üstünden; ekranın çizimiyle karşılaştırılır.
const PT = 72 / 25.4;
const SAG_KENAR = 210 - 19;
const mm = (v: string) => (Number(v) / PT).toFixed(2);
const ustten = (v: string, h: number) => ((h - Number(v)) / PT).toFixed(2);
async function pdfCizimleri(pdf: Uint8Array): Promise<{ cizgi: string[]; kutu: string[] }[]> {
  const d = await PDFDocument.load(pdf);
  return d.getPages().map((p) => {
    const h = p.getHeight();
    const c = p.node.Contents();
    const akislar = c instanceof PDFArray ? c.asArray().map((r) => d.context.lookup(r)) : [c];
    const metin = akislar.map((a) => {
      const s = a as PDFRawStream;
      return Buffer.from(s.dict.get(PDFName.of('Filter')) ? inflateSync(s.getContents()) : s.getContents()).toString('latin1');
    }).join('\n');
    const cizgi = [...metin.matchAll(/([\d.-]+) w\n(?:\[[^\]]*\] [\d.-]+ d\n)?([\d.-]+) ([\d.-]+) m\n\2 \3 m\n([\d.-]+) ([\d.-]+) l\n/g)]
      .map(([, w, x1, y1, x2, y2]) => [mm(x1!), ustten(y1!, h), mm(x2!), ustten(y2!, h), mm(w!)].join(' '));
    const kutu = [...metin.matchAll(/1 0 0 1 ([\d.-]+) ([\d.-]+) cm\n1 0 0 1 0 0 cm\n1 0 0 1 0 0 cm\n0 0 m\n0 ([\d.-]+) l\n([\d.-]+) \3 l\n\4 0 l\n/g)]
      .map(([, x, y, hh, g]) => [mm(x!), ((h - Number(y) - Number(hh)) / PT).toFixed(2), mm(g!), mm(hh!)].join(' '));
    return { cizgi: cizgi.sort(), kutu: kutu.sort() };
  });
}
const ekranCizimleri = (g: { sayfalar: GorunumOgesi[][] }) => g.sayfalar.map((s) => ({
  cizgi: s.flatMap((o) => (o.tur === 'cizgi' ? [[o.x1, o.y1, o.x2, o.y2, o.kalinlik].map((v) => v.toFixed(2)).join(' ')] : [])).sort(),
  kutu: s.flatMap((o) => (o.tur === 'kutu' ? [[o.x, o.ust, o.g, o.h].map((v) => v.toFixed(2)).join(' ')] : [])).sort(),
}));
const metinler = (k: CizimKaydi[], sayfa?: number) => k.flatMap((x) => (x.tur === 'metin' && (sayfa === undefined || x.sayfa === sayfa) ? [x] : []));

describe('satın alma formu PDF çizimi (4441)', () => {
  test('3 kalem tek sayfa: bantta gizlilik (kırmızı), Dok. No, revizyon ve "1 / 1"; A4 ve belge adı', async () => {
    const { sayfa, kayit, pdf } = await ciz(3);
    assert.equal(sayfa, 1);
    const b = await PDFDocument.load(pdf);
    const { width, height } = b.getPage(0).getSize();
    assert.ok(Math.abs(width - 595.28) < 0.01 && Math.abs(height - 841.89) < 0.01);
    assert.equal(b.getTitle(), 'Satınalma Sipariş Emri ORN-SIP-1');
    const m = metinler(kayit);
    for (const beklenen of ['Gizlilik Derecesi', 'SATINALMA SİPARİŞ EMRİ', 'ORN-F-02', '01.01.2026', '00', '1 / 1', 'ORN-SIP-1', 'Cari kodu: ORN-CARI-1']) {
      assert.ok(m.some((x) => x.metin === beklenen), beklenen);
    }
    assert.ok(m.find((x) => x.metin === ': ORN GİZLİLİK')?.kirmizi);
    assert.ok(!m.some((x) => x.metin === 'Devamı sonraki sayfada'));
  });

  for (const n of [12, 30]) test(`${String(n)} kalem: her sayfada bant ve künye, "Sayfa n / N", son sayfa dışında "Devamı sonraki sayfada"; sıra numarası kesintisiz`, async () => {
    const { sayfa, kayit } = await ciz(n);
    if (n === 30) assert.ok(sayfa >= 2, `sayfa ${String(sayfa)}`);
    for (let p = 1; p <= sayfa; p++) {
      const m = metinler(kayit, p);
      assert.ok(m.some((x) => x.metin === `${String(p)} / ${String(sayfa)}`), `sayfa ${String(p)} numarası`);
      assert.ok(m.some((x) => x.metin === 'ORN-F-02') && m.some((x) => x.metin === 'ORN-SIP-1'), `sayfa ${String(p)} bant ve künye`);
      assert.equal(m.some((x) => x.metin === 'Devamı sonraki sayfada' || x.metin === 'Sipariş notu, şartlar ve onay sonraki sayfada'), p < sayfa, `sayfa ${String(p)} devam`);
    }
    const adlar = metinler(kayit).filter((x) => /^ORN Malzeme \d+$/.test(x.metin)).map((x) => Number(x.metin.slice(12)));
    assert.deepEqual(adlar, Array.from({ length: n }, (_, i) => i + 1));
    // Alt bilgi bölgesinde (sayfa dibinden 15 + 8,5 mm) yalnız gizlilik ve uyarı metni durur; gövde oraya taşmaz.
    const tasan = metinler(kayit).filter((x) => x.ust >= 297 - 15 - 8.5 && x.metin !== 'ORN GİZLİLİK' && !AYAR.uyari.includes(x.metin.trim()));
    assert.deepEqual(tasan.map((x) => x.metin), []);
  });

  test('alt bölüm son kalem sayfasına sığmazsa ayrı sayfaya geçer ve önceki sayfada "... sonraki sayfada" yazar', async () => {
    // Kalem sayısını artırarak alt bölümün ayrı sayfaya düştüğü ilk durumu bul.
    for (let n = 4; n <= 40; n++) {
      const { sayfa, kayit } = await ciz(n);
      const sonKalemSayfasi = Math.max(...metinler(kayit).filter((x) => /^ORN Malzeme \d+$/.test(x.metin)).map((x) => x.sayfa));
      const notSayfasi = metinler(kayit).find((x) => x.metin === 'ORN not')?.sayfa ?? 0;
      if (notSayfasi > sonKalemSayfasi) {
        assert.equal(notSayfasi, sayfa);
        assert.ok(metinler(kayit, sonKalemSayfasi).some((x) => x.metin === 'Sipariş notu, şartlar ve onay sonraki sayfada'));
        return;
      }
    }
    assert.fail('alt bölümün ayrı sayfaya geçtiği durum bulunamadı');
  });

  test('boş ayar: bant hücreleri boş kalır, gizlilik ve alt bilgi basılmaz (değer uydurulmaz)', async () => {
    const { kayit } = await ciz(2, { ...AYAR, dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '' });
    const m = metinler(kayit);
    assert.ok(m.some((x) => x.metin === 'Dok. No') && m.some((x) => x.metin === 'Revizyon No'));
    assert.ok(!m.some((x) => x.kirmizi), 'kırmızı metin yok');
    assert.ok(!m.some((x) => x.metin.startsWith(':')));
  });

  test('uyarı metnindeki "KONTROLSÜZ KOPYA" kırmızı ayrı parça; geçmiyorsa uyarıda kırmızı yok', async () => {
    const m = metinler((await ciz(1)).kayit);
    assert.ok(m.find((x) => x.metin === 'KONTROLSÜZ KOPYA')?.kirmizi);
    assert.ok(!m.find((x) => x.metin.startsWith('ORN kurum'))?.kirmizi);
    const duz = metinler((await ciz(1, { ...AYAR, uyari: 'ORN kurum uyarısı.' })).kayit);
    assert.ok(!duz.some((x) => x.kirmizi && x.metin !== ': ORN GİZLİLİK' && x.metin !== 'ORN GİZLİLİK'));
  });

  test('imza kutuları aynı çizgide: Hazırlayan, Onaylayan (tarih ve saatli) ve Tedarikçi teyidi çerçevelerinin üstü eşit', async () => {
    for (const onaylayan of [siparis(3).onaylayan, null]) {
      const kayit: CizimKaydi[] = [];
      await satinAlmaFormPdf(siparisEmriKagidi({ ...siparis(3), onaylayan }, AYAR, null), await formYaziTipleri(), kayit);
      const imza = kayit.filter((x): x is Extract<CizimKaydi, { tur: 'cerceve' }> => x.tur === 'cerceve' && Math.abs(x.h - 9) < 0.01);
      assert.equal(imza.length, 3);
      assert.ok(imza.every((x) => Math.abs(x.ust - imza[0]!.ust) < 0.01), JSON.stringify(imza.map((x) => x.ust)));
    }
  });

  test('Teklif Talep Formu: fiyat basılmaz, dolacak sütun başlıkları çizilir', async () => {
    const kayit: CizimKaydi[] = [];
    await satinAlmaFormPdf(teklifTalebiKagidi({
      baslik: 'Teklif Talep Formu', rfqNo: 'RFQ-ORN-1', talepNo: 'T-ORN-1', konu: 'ORN', tarih: '2026-12-12', sonTarih: '2026-12-19', ihtiyac: '2027-01-15',
      tedarikci: { ad: 'ORN Tedarikçi', yetkili: '', eposta: '' }, kurum: { unvan: 'ORN Kurum', antet: [] }, isteyen: { ad: 'ORN İsteyen', eposta: '' },
      giris: '', kapanis: '', alt: '', istenenler: [], imzalar: [], kalemler: [{ ad: 'ORN Malzeme 1', kod: '', ek: [], miktar: 5, birim: 'adet' }],
    }, { ...AYAR, genelSartlar: [] }, null), await formYaziTipleri(), kayit);
    const m = metinler(kayit);
    for (const b of ['Birim fiyat', 'Teklif edilen', 'Tutar', 'Ara toplam', 'Genel toplam', 'TEKLİF TALEP FORMU', 'ORN İsteyen']) assert.ok(m.some((x) => x.metin === b), b);
    assert.ok(!m.some((x) => /\d+,\d{2}$/.test(x.metin)), 'tutar biçimli metin yok');
    // Referans 1: tek kalemde 4 boş doldurma satırı (No sütununda yalnız "1"); Tedarikçi notu kutusu başlığın altında, "Ad Soyad / Unvan" hizasında
    // başlar, kaşe çerçevesiyle aynı çizgiye inmez.
    assert.deepEqual(m.filter((x) => /^\d$/.test(x.metin) && x.x < 25).map((x) => x.metin), ['1']);
    const cerceveler = kayit.flatMap((x) => (x.tur === 'cerceve' ? [x] : []));
    const not = cerceveler.find((x) => x.h === 17), kase = cerceveler.find((x) => x.h === 9), adSoyad = m.find((x) => x.metin === 'Ad Soyad / Unvan');
    assert.ok(not && kase && adSoyad && not.ust < kase.ust - 5 && Math.abs(not.ust - adSoyad.ust) < 3, JSON.stringify({ not, kase, adSoyad }));
  });

  test('4586: para birimiyle uzun tutar etiketin üstüne binmez; etiketler en uzun tutarın solunda aynı hizada biter', async () => {
    const f: FormKagidi = {
      belgeAdi: 'ORN', baslik: 'ORN', bant: { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '' }, logo: null, kunye: [], giris: [],
      sutunlar: [{ baslik: 'No', genislik: 60 }, { baslik: 'Birim fiyat', genislik: 25, hiza: 'sag' }, { baslik: 'Tutar', genislik: 15, hiza: 'sag' }],
      satirlar: [{ hucreler: ['1', '20.000,00', '120.000,00'] }],
      toplamEtiketSutunu: 2,
      toplamlar: [{ etiket: 'Toplam (KDV hariç)', degerler: ['122.400.000,00 USD'] }, { etiket: 'KDV (%0)', degerler: ['0,00 USD'] }, { etiket: 'Genel toplam', degerler: ['122.400.000,00 USD'], vurgu: true }],
      alt: [], devamAlt: '',
    };
    const metinler = (await satinAlmaFormGorunumu(f, await formYaziTipleri())).sayfalar.flat().flatMap((o) => (o.tur === 'metin' ? [o] : []));
    const saglar = f.toplamlar.map((t) => {
      const etiket = metinler.find((m) => m.metin === t.etiket);
      const deger = metinler.find((m) => m.metin === t.degerler[0] && m.taban === etiket?.taban);
      assert.ok(etiket && deger, t.etiket);
      assert.ok(etiket.x + etiket.genislik < deger.x, `${t.etiket} tutara biniyor`);
      return (etiket.x + etiket.genislik).toFixed(2);
    });
    assert.equal(new Set(saglar).size, 1, 'etiketler aynı hizada bitmeli');
  });

  test('yazı tipi: Carlito Türkçe harfleri taşır; okunamazsa Liberation Sans ile belge yine üretilir', async () => {
    const kayit: CizimKaydi[] = [];
    await satinAlmaFormPdf(siparisEmriKagidi({ ...siparis(1), not: 'ÇçĞğİıÖöŞşÜü' }, AYAR, null), await formYaziTipleri(), kayit);
    assert.ok(metinler(kayit).some((x) => x.metin === 'ÇçĞğİıÖöŞşÜü'));
    const yedek = await formYaziTipleri(() => Promise.reject(new Error('ORN dosya yok')));
    assert.deepEqual(new Uint8Array(yedek.normal), new Uint8Array((await sunucuYaziTipleri()).normal));
    const pdf = await satinAlmaFormPdf(siparisEmriKagidi(siparis(2), AYAR, null), yedek);
    assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);
  });
  // 4441 D8: ekrandaki kâğıt PDF'in aynı yerleşimidir; sayfa sayısı, her metnin sayfası, konumu, boyutu ve kalınlığı birebir.
  test('görünüm PDF çizimiyle aynı: sayfa sayısı ve her metin aynı sayfada, aynı konum ve boyutta; taban çizgisi PDF formülüyle', async () => {
    for (const n of [3, 30]) {
      const model = siparisEmriKagidi(siparis(n), AYAR, null);
      const kayit: CizimKaydi[] = [];
      const pdf = await satinAlmaFormPdf(model, await formYaziTipleri(), kayit);
      const g = await satinAlmaFormGorunumu(model, await formYaziTipleri());
      assert.equal(g.sayfalar.length, (await PDFDocument.load(pdf)).getPageCount());
      const pdfMetin = metinler(kayit).map((x) => [x.sayfa, x.metin, x.x.toFixed(3), (x.ust + (x.boyut * 0.92 * 25.4) / 72).toFixed(3), x.boyut, x.kalin]);
      const ekran = g.sayfalar.flatMap((s, i) => s.flatMap((o) => (o.tur === 'metin' ? [[i + 1, o.metin, o.x.toFixed(3), o.taban.toFixed(3), o.boyut, o.yazi === 'kalin']] : [])));
      assert.deepEqual(ekran, pdfMetin);
      // Test bakışı (4441 D8): çizgiler ve kutular da PDF'teki yerinde ve kalınlığında; sayıları da aynı (kayan ya da eksik çizgi düşer).
      const pdfC = await pdfCizimleri(pdf);
      assert.ok(pdfC[0]!.cizgi.length > 10 && pdfC[0]!.kutu.length > 0, JSON.stringify(pdfC[0]));
      assert.deepEqual(ekranCizimleri(g), pdfC);
      if (n === 3) {
        const tm = teklifTalebiKagidi(teklif(), TEKLIF_AYARI, null);
        const tg = await satinAlmaFormGorunumu(tm, await formYaziTipleri());
        assert.deepEqual(ekranCizimleri(tg), await pdfCizimleri(await satinAlmaFormPdf(tm, await formYaziTipleri())));
      }
      const ilk = g.sayfalar[0]!.find((o): o is Extract<GorunumOgesi, { tur: 'metin' }> => o.tur === 'metin' && o.metin === ': ORN GİZLİLİK');
      assert.ok(ilk && ilk.renk === '#ff0000' && ilk.genislik > 10, JSON.stringify(ilk));
    }
  });

  const teklif = (ek: Partial<TeklifTalebiGirdisi> = {}): TeklifTalebiGirdisi => ({
    baslik: 'Teklif Talep Formu', rfqNo: 'RFQ-ORN-1', talepNo: 'T-ORN-1', konu: 'ORN', tarih: '2026-12-12', sonTarih: '2026-12-19', ihtiyac: '2027-01-15',
    tedarikci: { ad: 'ORN Tedarikçi', yetkili: '', eposta: '' }, kurum: { unvan: 'ORN Kurum', antet: [] }, isteyen: { ad: 'ORN İsteyen', eposta: '' },
    giris: 'Sayın {YETKILI},\nAşağıdaki kalemler için fiyat teklifinizi rica ederiz.', kapanis: 'ORN kapanış satırı bir.\nORN kapanış satırı iki.\nSaygılarımızla,', alt: '',
    istenenler: ['ORN her kalem için birim fiyat ve para birimi (KDV hariç)', 'ORN ödeme şekli: vade (gün), varsa avans oranı; peşin ödemede ek iskonto',
      'ORN termin: siparişten teslime kaç gün', 'ORN teslim şekli ve yeri; nakliyenin fiyata dahil olup olmadığı', 'ORN garanti süresi ve teklif geçerlilik tarihi',
      'ORN teknik şartlardan sapma veya muadil ürün önerisi varsa açıkça'],
    imzalar: ['Satın alma'], kalemler: [{ ad: 'ORN Malzeme 1', kod: '', ek: [], miktar: 5, birim: 'adet' }], ...ek,
  });
  const TEKLIF_AYARI = { ...AYAR, genelSartlar: ['ORN şart 1', 'ORN şart 2'] };

  test('4537 referans form: ilk şablon okunduğunda 3 kalemli firmalı ve genel form tek sayfa; bantta TASNİF DIŞI, altta kurum adıyla uyarı', async () => {
    const r = istekFormunuReferansaUyarla({ ...ILK_ISTEK_FORMU_SABLONU, istenenler: [...ILK_ISTEK_FORMU_SABLONU.istenenler], imza2: '', alt: '' });
    const kalemler = [1, 2, 3].map((i) => ({ ad: `ORN Malzeme ${String(i)}`, kod: `ORN-MLZ-${String(i)}`, ek: [], miktar: 5, birim: 'adet' }));
    const g = teklif({ baslik: r.baslik, giris: r.giris, kapanis: r.kapanis, istenenler: r.istenenler, imzalar: [r.imza1, r.imza2], kalemler });
    for (const girdi of [g, { ...g, tedarikci: { ad: '', yetkili: '', eposta: '' }, genel: true }]) {
      const kayit: CizimKaydi[] = [];
      const pdf = await satinAlmaFormPdf(teklifTalebiKagidi(girdi, r.teklifTalebi!, null), await formYaziTipleri(), kayit);
      assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);
      const m = metinler(kayit);
      for (const b of ['TEKLİF TALEP FORMU', ': TASNİF DIŞI', '1 / 1']) assert.ok(m.some((x) => x.metin === b), b);
      assert.ok(m.some((x) => x.metin.startsWith('Muadil ürün teklif ediliyorsa')), 'genel şart 5');
      assert.ok(m.some((x) => x.metin.startsWith('Bu doküman, ORN Kurum tarafından')), 'uyarı');
      assert.ok(!m.some((x) => x.metin === 'İmza / tarih' || x.metin.startsWith('Sayın')), 'eski şablon basılmaz');
    }
  });

  test('Teklif koşullarında uzun etiket kendi satırında (kutu genişliğinde), doldurma çizgisi altında: hiçbir çizgi etiket metninin üstünden geçmez', async () => {
    const g = await satinAlmaFormGorunumu(teklifTalebiKagidi(teklif(), TEKLIF_AYARI, null), await formYaziTipleri());
    const hepsi = g.sayfalar.flat();
    const kutuG = (210 - 2 * 19 - 6) / 2;
    const etiketler = hepsi.filter((o): o is Extract<GorunumOgesi, { tur: 'metin' }> => o.tur === 'metin' && o.x === 19 && o.boyut === 8.4);
    const cizgiler = hepsi.filter((o): o is Extract<GorunumOgesi, { tur: 'cizgi' }> => o.tur === 'cizgi' && o.renk === '#9aa3b8' && o.kalinlik === 0.2 && o.x2 <= 19 + kutuG + 0.01);
    assert.ok(etiketler.length >= 10, `etiket satırı ${String(etiketler.length)}`);
    for (const e of etiketler) {
      assert.ok(e.x + e.genislik <= 19 + kutuG + 0.01, `${e.metin} kutudan taşıyor`);
      const ust = e.taban - (e.boyut * 0.92 * 25.4) / 72;
      const kesen = cizgiler.filter((c) => c.y1 > ust && c.y1 < e.taban + 0.3 && c.x1 < e.x + e.genislik && c.x2 > e.x);
      assert.deepEqual(kesen, [], `${e.metin} çizgiyle kesişiyor`);
    }
    // Her satıra bir doldurma çizgisi (Para birimi seçenekli, çizgisiz): 4 sabit + 6 istenen; kutu başlık çizgileri de bu renktedir.
    assert.ok(cizgiler.length >= 4 + 6, String(cizgiler.length));
  });

  test('alt bölüm blok blok yerleşir: sığan blok tablonun altında kalır, sığmayan blok sonraki sayfaya geçer', async () => {
    // Koşullar ilk sayfaya sığıp ardındaki onay bloğu sığmadığında yalnız sığmayan geçer (eskiden alt bölüm tümüyle geçerdi).
    let bulundu = false;
    for (let n = 0; n <= 6 && !bulundu; n++) {
      const kayit: CizimKaydi[] = [];
      await satinAlmaFormPdf(teklifTalebiKagidi(teklif({ istenenler: teklif().istenenler.slice(0, n) }), TEKLIF_AYARI, null), await formYaziTipleri(), kayit);
      const m = metinler(kayit);
      const para = m.find((x) => x.metin === 'Para birimi')!, ad = m.find((x) => x.metin === 'Ad Soyad / Unvan')!;
      assert.ok(para.sayfa <= ad.sayfa);
      if (para.sayfa === 1 && ad.sayfa === 2) {
        bulundu = true;
        assert.ok(metinler(kayit, 1).some((x) => x.metin === 'Devamı sonraki sayfada'));
      }
    }
    assert.ok(bulundu, 'koşullar ilk sayfada, onay ikinci sayfada kalan durum yok');
    // Çok kalemde koşullar ilk sayfaya sığmaz: önceki sayfada "Teklif koşulları ve onay sonraki sayfada", koşullar yeni sayfada.
    const cok: CizimKaydi[] = [];
    const kalemler = Array.from({ length: 14 }, (_, i) => ({ ad: `ORN Malzeme ${String(i + 1)}`, kod: '', ek: [], miktar: 5, birim: 'adet' }));
    await satinAlmaFormPdf(teklifTalebiKagidi(teklif({ kalemler }), TEKLIF_AYARI, null), await formYaziTipleri(), cok);
    const mc = metinler(cok);
    const kosul = mc.find((x) => x.metin === 'Para birimi')!.sayfa;
    const sonKalem = Math.max(...mc.filter((x) => x.metin.startsWith('ORN Malzeme')).map((x) => x.sayfa));
    if (kosul > sonKalem) assert.ok(metinler(cok, sonKalem).some((x) => x.metin === 'Teklif koşulları ve onay sonraki sayfada'));
    // Her sayfada gövde alt bilgi bölgesine taşmaz.
    assert.deepEqual(mc.filter((x) => x.ust >= 297 - 15 - 8.5 && !AYAR.uyari.includes(x.metin.trim()) && x.metin !== 'ORN GİZLİLİK').map((x) => x.metin), []);
  });

  test('4550: tek kalem, Açıklama 1-3 ve özellik satırlarıyla firmalı ve genel form tek sayfa; alternatif dipnotu yok; iki boş satır', async () => {
    const kalem = { ad: 'ORN Malzeme 1', kod: 'ORN-HM-0001', ek: ['ORN Ø190x88', 'Açıklama 2: ORN ikinci açıklama satırı uzun bir metin ile', 'Açıklama 3: ORN üçüncü açıklama',
      'Malzeme özellikleri: ORN kalite · ORN durum · Ø190 × 88 mm · Form: ORN yuvarlak çubuk · Standart: ORN STD'], miktar: 6, birim: 'adet' };
    // Kullanıcının referans formu (ilk şablon referansa uyarlanmış): beş genel şart, altı istenen bilgi.
    const r = istekFormunuReferansaUyarla({ ...ILK_ISTEK_FORMU_SABLONU, istenenler: [...ILK_ISTEK_FORMU_SABLONU.istenenler], imza2: '', alt: '' });
    const g = teklif({ baslik: r.baslik, giris: r.giris, kapanis: r.kapanis, istenenler: r.istenenler, imzalar: [r.imza1, r.imza2], kalemler: [kalem] });
    for (const genel of [false, true]) {
      const kayit: CizimKaydi[] = [];
      const pdf = await satinAlmaFormPdf(teklifTalebiKagidi({ ...g, ...(genel ? { genel } : {}) }, r.teklifTalebi!, null), await formYaziTipleri(), kayit);
      assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1, genel ? 'genel' : 'firmali');
      assert.equal(metinler(kayit).some((x) => x.metin.startsWith('Ø: çap') || x.metin.includes('lternatif')), false);
    }
    assert.equal(teklifTalebiKagidi(teklif(), TEKLIF_AYARI, null).satirlar.length, TEKLIF_FORMU_ENAZ_SATIR);
    assert.equal(TEKLIF_FORMU_ENAZ_SATIR, 2);
  });

  // 4928: GKK kaydı formu aynı işlemde üretir; aynı metin yeniden ölçülmez, harf kümesi hücre başına yeniden kurulmaz.
  test('4928: harf kümesi belgenin yazı tipi başına bir, metin genişliği yazı tipi, boyut ve metin başına bir kez okunur', async (t) => {
    const olculen = new Map<PDFFont, string[]>();
    const asil = PDFFont.prototype.widthOfTextAtSize;
    t.mock.method(PDFFont.prototype, 'widthOfTextAtSize', function olc(this: PDFFont, metin: string, boyut: number) {
      olculen.set(this, [...(olculen.get(this) ?? []), `${String(boyut)}|${metin}`]);
      return asil.call(this, metin, boyut);
    });
    const kume = t.mock.method(PDFFont.prototype, 'getCharacterSet');
    await ciz(30);
    // Ölçüm ve asıl belge ayrı yazı tipi nesneleri kurar: iki belge, üç yazı tipi.
    assert.ok(kume.mock.callCount() > 0 && kume.mock.callCount() <= 6, `harf kümesi ${String(kume.mock.callCount())} kez okundu`);
    assert.ok(olculen.size >= 4, 'iki belgenin düz ve kalın yazı tipi ölçülür');
    for (const l of olculen.values()) assert.equal(new Set(l).size, l.length, 'aynı metin aynı boyutta yeniden ölçüldü');
  });

  test('4928: aynı metin kalın, düz ve küçük basılınca her biri kendi genişliğiyle sağa dayanır', async () => {
    const k = siparisEmriKagidi(siparis(1), AYAR, null);
    const METIN = '1.234,50 ORN';
    const kayit: CizimKaydi[] = [];
    const tablo: FormKagidi = {
      ...k, sutunlar: [{ baslik: 'A', genislik: 80 }, { baslik: 'B', genislik: 92, hiza: 'sag' }], toplamlar: [], toplamEtiketSutunu: 1,
      satirlar: [{ hucreler: ['', METIN], altlar: [null, METIN] }, { hucreler: ['', METIN], kalin: [1] }],
    };
    await satinAlmaFormPdf(tablo, await formYaziTipleri(), kayit);
    const m = metinler(kayit).filter((x) => x.metin === METIN);
    assert.deepEqual(m.map((x) => [x.boyut, x.kalin]), [[9.6, false], [7, false], [9.6, true]]);
    const d = await PDFDocument.create();
    d.registerFontkit(fontkit);
    const { normal, kalin } = await formYaziTipleri();
    const ozellik = { subset: false, features: { liga: false, clig: false, dlig: false, calt: false } };
    const yazi = { normal: await d.embedFont(normal, ozellik), kalin: await d.embedFont(kalin, ozellik) };
    const kenarlar = m.map((x) => x.x + (x.kalin ? yazi.kalin : yazi.normal).widthOfTextAtSize(METIN, x.boyut) / PT);
    for (const s of kenarlar) assert.ok(Math.abs(s - (SAG_KENAR - 1.6)) < 0.001, kenarlar.map((x) => x.toFixed(3)).join(' '));
    assert.equal(new Set(m.map((x) => x.x.toFixed(3))).size, 3, 'üç genişlik birbirinden ayrıdır');
  });

  test('5314: en uzun şartnameler (beş şartname, uzun parçalar) sayfalara bölünür; hiçbir metin alt bilginin altına inmez ve düşmez', async () => {
    const parca = (i: number, j: number) => Array.from({ length: 75 }, (_, n) => `ORN${String(i)}${String(j)}x${String(n)}`).join(' · ');
    const sartnameler = Array.from({ length: 5 }, (_, i) => ({ ad: `KPL-ORN-${String(i)} ${'uzun ad '.repeat(14)}, sürüm 3`, ayrinti: Array.from({ length: 12 }, (_x, j) => parca(i, j)) }));
    const g = siparis(3);
    const kagit = siparisEmriKagidi({ ...g, kalemler: g.kalemler.map((k, i) => (i === 1 ? { ...k, sartnameler } : k)) }, AYAR, null);
    const { sayfalar } = await satinAlmaFormGorunumu(kagit, await formYaziTipleri());
    const metin = sayfalar.flatMap((s) => s.flatMap((o) => (o.tur === 'metin' ? [o] : [])));
    const kelimeler = new Set(metin.flatMap((o) => o.metin.split(/\s+/)));
    for (const s of sartnameler) for (const x of s.ayrinti) for (const k of x.split(' · ')) assert.ok(kelimeler.has(k), k);
    // Alt bilgi 297 - 23,5 mm'de başlar; belge metni onun üstünde biter.
    const govde = metin.filter((o) => /ORN\d\d/.test(o.metin));
    assert.ok(Math.max(...govde.map((o) => o.taban)) < 297 - 23.5);
    assert.ok(sayfalar.length > 3);
  });

  test('5314: şartname yeni sayfaya geçince kaleminin başlığı "(devamı)" ile yinelenir; aynı sayfada süren ayrıntı başlıksızdır', async () => {
    const sartname = { ad: 'KPL-ORN Kaplama, sürüm 1', ayrinti: Array.from({ length: 60 }, (_, i) => `ayrinti${String(i)}`) };
    const g = siparis(2);
    const kagit = siparisEmriKagidi({ ...g, kalemler: g.kalemler.map((k, i) => (i === 1 ? { ...k, sartnameler: [sartname] } : k)) }, AYAR, null);
    const { sayfalar } = await satinAlmaFormGorunumu(kagit, await formYaziTipleri());
    const satirlar = sayfalar.map((s) => { const m = new Map<number, string>(); for (const o of s) if (o.tur === 'metin') m.set(o.taban, `${m.get(o.taban) ?? ''}${o.metin}`); return [...m].sort((a, b) => a[0] - b[0]).map(([, x]) => x.trim()); });
    const BASLIK = 'Kalem 2 şartnamesi: KPL-ORN Kaplama, sürüm 1', olan = satirlar.filter((s) => s.some((x) => /^ayrinti\d/.test(x)));
    assert.ok(olan.length >= 2);
    olan.forEach((s, i) => {
      assert.equal(s[s.findIndex((x) => /^ayrinti\d/.test(x)) - 1], i === 0 ? BASLIK : `${BASLIK} (devamı)`);
      assert.equal(s.filter((x) => x.startsWith('Kalem 2 şartnamesi')).length, 1);
    });
  });
});
