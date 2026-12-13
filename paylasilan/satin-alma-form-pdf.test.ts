import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { formYaziTipleri, sunucuYaziTipleri } from './pdf/yazi-tipleri-oku.ts';
import { siparisEmriKagidi, teklifTalebiKagidi, type SiparisEmriAyari, type SiparisEmriGirdisi } from './satin-alma-belgeleri.ts';
import { satinAlmaFormPdf, type CizimKaydi } from './satin-alma-form-pdf.ts';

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
  nakliye: null, kdvOrani: 20, onaylayan: { ad: 'ORN Onaycı', tarih: '12.12.2026', saat: '14:30' },
});
async function ciz(n: number, ayar: SiparisEmriAyari = AYAR): Promise<{ sayfa: number; kayit: CizimKaydi[]; pdf: Uint8Array }> {
  const kayit: CizimKaydi[] = [];
  const pdf = await satinAlmaFormPdf(siparisEmriKagidi(siparis(n), ayar, null), await formYaziTipleri(), kayit);
  return { sayfa: (await PDFDocument.load(pdf)).getPageCount(), kayit, pdf };
}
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

  test('yazı tipi: Carlito Türkçe harfleri taşır; okunamazsa Liberation Sans ile belge yine üretilir', async () => {
    const kayit: CizimKaydi[] = [];
    await satinAlmaFormPdf(siparisEmriKagidi({ ...siparis(1), not: 'ÇçĞğİıÖöŞşÜü' }, AYAR, null), await formYaziTipleri(), kayit);
    assert.ok(metinler(kayit).some((x) => x.metin === 'ÇçĞğİıÖöŞşÜü'));
    const yedek = await formYaziTipleri(() => Promise.reject(new Error('ORN dosya yok')));
    assert.deepEqual(new Uint8Array(yedek.normal), new Uint8Array((await sunucuYaziTipleri()).normal));
    const pdf = await satinAlmaFormPdf(siparisEmriKagidi(siparis(2), AYAR, null), yedek);
    assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);
  });
});
