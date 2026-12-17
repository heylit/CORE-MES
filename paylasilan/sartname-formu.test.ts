import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { formYaziTipleri } from './pdf/yazi-tipleri-oku.ts';
import { BOS_SARTNAME_FORMU, SARTNAME_VARSAYILAN_BASLIK, sartnameBloklari, sartnameKagidi, sartnameMetniDoldur, type SartnameFormuAyari } from './satin-alma-belgeleri.ts';
import { satinAlmaFormPdf, type CizimKaydi } from './satin-alma-form-pdf.ts';

// 4581: Genel Satınalma Şartnamesi, Sipariş Emri'nin form düzeninde (bant, künye, alt bilgi) metin sayfaları olarak.
const BANT = { gizlilik: 'ORN GİZLİLİK', uyari: 'ORN uyarı. KONTROLSÜZ KOPYA niteliği taşır.' };
const paragraf = (n: number) => `ORN madde ${String(n)} paragrafı: tedarikçi bu maddeye uyar ve yazılı bildirimde bulunur. `.repeat(6).trim();
const uzunMetin = ['** ORN giriş cümlesi kalın basılır.', ...Array.from({ length: 16 }, (_, i) => `${String(i + 1)}- ORN MADDE ${String(i + 1)}\n${paragraf(i + 1)}\n${paragraf(i + 101)}`)].join('\n');
const ayar = (metin: string, ek: Partial<SartnameFormuAyari> = {}): SartnameFormuAyari => ({ ...BOS_SARTNAME_FORMU, dokNo: 'ORN-SRT-001', revTarihi: '01.12.2026', revNo: '01', bolum: 'ORN Bölüm', metin, ...ek });

async function ciz(metin: string) {
  const k = sartnameKagidi(ayar(metin), BANT, null, 'ORN Kurum');
  assert.ok(k);
  const kayit: CizimKaydi[] = [];
  const pdf = await satinAlmaFormPdf(k, await formYaziTipleri(), kayit);
  return { sayfa: (await PDFDocument.load(pdf)).getPageCount(), kayit };
}

describe('şartname formu (4581)', () => {
  test('metin satırları: numarayla başlayan kısa satır madde başlığı ve ardındaki paragrafla tek blok; "**" kalın; boş satır atlanır; CRLF', () => {
    const b = sartnameBloklari('** ORN giriş\r\n\r\n1- SİPARİŞ\r\nORN birinci paragraf.\r\nORN ikinci paragraf.\r\n5-ÖDEME\r\n12. FESİH\r\nORN fesih metni.\r\n19) SON');
    assert.deepEqual(b, [
      { tur: 'paragraf', parcalar: [{ metin: 'ORN giriş', kalin: true }] },
      { tur: 'paragraf', parcalar: [{ metin: 'ORN birinci paragraf.' }], baslik: '1- SİPARİŞ' },
      { tur: 'paragraf', parcalar: [{ metin: 'ORN ikinci paragraf.' }], aralik: 0.6 },
      { tur: 'paragraf', parcalar: [], baslik: '5-ÖDEME' },
      { tur: 'paragraf', parcalar: [{ metin: 'ORN fesih metni.' }], baslik: '12. FESİH' },
      { tur: 'paragraf', parcalar: [], baslik: '19) SON' },
    ]);
  });

  test('sayıyla başlayan uzun cümle başlık değildir (paragraftır)', () => {
    const uzun = `30 (otuz) günlük cezalı süre sonunda ${'ORN '.repeat(30)}`.trim();
    assert.deepEqual(sartnameBloklari(uzun), [{ tur: 'paragraf', parcalar: [{ metin: uzun }] }]);
  });

  test('kâğıt: metin boşsa null; başlık boşsa varsayılan; bant şartnamenin no ve revizyonu, gizlilik ve uyarı Sipariş Emri\'nin; künyede bölüm; tablo yok', () => {
    assert.equal(sartnameKagidi(ayar('  \n '), BANT, null), null);
    assert.equal(sartnameKagidi(undefined, BANT, null), null);
    const k = sartnameKagidi(ayar('ORN metin'), BANT, null);
    assert.ok(k);
    assert.equal(k.baslik, SARTNAME_VARSAYILAN_BASLIK);
    assert.deepEqual(k.bant, { dokNo: 'ORN-SRT-001', revTarihi: '01.12.2026', revNo: '01', ...BANT });
    assert.deepEqual(k.kunye, [['Bölüm', 'ORN Bölüm']]);
    assert.deepEqual([k.sutunlar.length, k.satirlar.length, k.toplamlar.length], [0, 0, 0]);
    // Son blok imza alanı: alıcı ve satıcı / tedarikçi kutuları; kurum adı yoksa ad uydurulmaz.
    const imza = k.alt.at(-1);
    assert.equal(imza?.tur, 'kutular');
    assert.deepEqual(imza?.tur === 'kutular' ? imza.kutular.map((x) => x.baslik) : [], ['Alıcı', 'Satıcı / Tedarikçi']);
    assert.deepEqual(imza?.tur === 'kutular' ? imza.kutular[0]?.ogeler[0] : null, { tur: 'ad', metin: ' ' });
    assert.equal(sartnameKagidi(ayar('ORN metin', { baslik: 'ORN ŞARTNAME', bolum: '' }), BANT, null)?.baslik, 'ORN ŞARTNAME');
    assert.deepEqual(sartnameKagidi(ayar('ORN metin', { bolum: ' ' }), BANT, null)?.kunye, []);
  });

  test('firma adı metinde sabit değil: {FIRMA} kurum unvanı, {FIRMA_KISA} kısa ad (boşsa unvanın ilk sözcüğü); unvan yoksa "kurum"; alt bilgi uyarısı da kurumla dolar', () => {
    const metin = '1- SİPARİŞ\nSATICI {FIRMA_KISA}’ye bildirir; sözleşme {FIRMA} ile yapılır.';
    const paragraflar = (k: ReturnType<typeof sartnameKagidi>) => (k?.alt ?? []).flatMap((b) => (b.tur === 'paragraf' ? b.parcalar.map((x) => x.metin) : []));
    const uyarili = { ...BANT, uyari: 'Bu doküman {FIRMA} tarafından oluşturulmuştur.' };
    const k = sartnameKagidi(ayar(metin), uyarili, null, 'ORN Örnek Makina A.Ş.');
    assert.deepEqual(paragraflar(k), ['SATICI ORN’ye bildirir; sözleşme ORN Örnek Makina A.Ş. ile yapılır.']);
    assert.equal(k?.bant?.uyari, 'Bu doküman ORN Örnek Makina A.Ş. tarafından oluşturulmuştur.');
    assert.deepEqual(paragraflar(sartnameKagidi(ayar(metin, { kisaAd: ' ORN-K ' }), BANT, null, 'ORN Örnek Makina A.Ş.')), ['SATICI ORN-K’ye bildirir; sözleşme ORN Örnek Makina A.Ş. ile yapılır.']);
    assert.equal(sartnameMetniDoldur(metin, ' ', ''), '1- SİPARİŞ\nSATICI kurum’ye bildirir; sözleşme kurum ile yapılır.');
    // Eski kayıt (kısa ad alanı yok) da okunur.
    const { kisaAd: _k, ...eski } = ayar(metin);
    assert.deepEqual(paragraflar(sartnameKagidi(eski, BANT, null, 'ORN Atölye')), ['SATICI ORN’ye bildirir; sözleşme ORN Atölye ile yapılır.']);
  });

  test('uzun şartname birden çok sayfa: her sayfada bant (başlık, Dok. No, "Sayfa n / N"), künye ve alt bilgi; tablo başlığı yok; madde başlığı paragrafıyla aynı sayfada', async () => {
    const { sayfa, kayit } = await ciz(uzunMetin);
    assert.ok(sayfa >= 2, `sayfa ${String(sayfa)}`);
    for (let p = 1; p <= sayfa; p++) {
      // Başlık bantta iki satıra sarılır (14 pt, orta hücre).
      const m = kayit.filter((x): x is Extract<CizimKaydi, { tur: 'metin' }> => x.tur === 'metin' && x.sayfa === p).map((x) => x.metin);
      for (const beklenen of ['ŞARTNAMESİ', 'ORN-SRT-001', '01.12.2026', `${String(p)} / ${String(sayfa)}`, 'Bölüm', 'ORN Bölüm', 'ORN GİZLİLİK']) assert.ok(m.includes(beklenen), `sayfa ${String(p)}: ${beklenen}`);
      for (const yok of ['No', 'Miktar', 'Genel toplam']) assert.ok(!m.includes(yok), `sayfa ${String(p)}: ${yok}`);
      assert.equal(m.includes('Devamı sonraki sayfada'), p < sayfa, `sayfa ${String(p)} devam notu`);
    }
    const metinler = kayit.filter((x): x is Extract<CizimKaydi, { tur: 'metin' }> => x.tur === 'metin');
    for (let i = 1; i <= 16; i++) {
      const bas = metinler.find((x) => x.metin === `${String(i)}- ORN MADDE ${String(i)}`);
      assert.ok(bas?.kalin, `madde ${String(i)} kalın`);
      const ilk = metinler.find((x) => x.metin.startsWith(`ORN madde ${String(i)} paragrafı`));
      assert.equal(ilk?.sayfa, bas.sayfa, `madde ${String(i)} başlığı ve paragrafı aynı sayfada`);
      assert.ok(ilk.ust > bas.ust);
    }
    assert.ok(metinler.find((x) => x.metin.startsWith('ORN giriş'))?.kalin);
  });

  test('kısa şartname tek sayfa, "1 / 1", devam notu yok; sonunda kurum adına imza alanı ve iki kaşe / imza çerçevesi', async () => {
    const { sayfa, kayit } = await ciz('1- ORN MADDE\nORN kısa metin.');
    assert.equal(sayfa, 1);
    const m = kayit.filter((x) => x.tur === 'metin').map((x) => x.tur === 'metin' ? x.metin : '');
    assert.ok(m.includes('1 / 1'));
    assert.ok(m.includes('ORN Kurum adına'));
    assert.equal(m.filter((x) => x === 'Kaşe / İmza').length, 2);
    // Bandın dış çerçevesi de kayıttadır; imza çerçeveleri 14 mm yüksekliğindedir.
    const cerceveler = kayit.filter((x) => x.tur === 'cerceve' && Math.abs(x.h - 14) < 0.01);
    assert.equal(cerceveler.length, 2);
    assert.equal(cerceveler[0]?.ust, cerceveler[1]?.ust);
    assert.ok(!m.includes('Devamı sonraki sayfada'));
  });
});
