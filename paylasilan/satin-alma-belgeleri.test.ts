import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  belgeMasrafi, GENEL_TEKLIF_FORMU_BASLIGI, ILK_ISTEK_FORMU_SABLONU, istekFormunuReferansaUyarla, istekMetniDoldur, TEKLIF_TALEBI_REFERANSI, satinAlmaBelgeDosyaAdi, siparisEmriKagidi, siparisEmriToplami, siparisSatirTutari, teklifTalebiKagidi, type SiparisEmriAyari, type SiparisEmriGirdisi, type TeklifTalebiGirdisi,
} from './satin-alma-belgeleri.ts';
import { belgeToplami } from './finans-motor/kdv.ts';

// 4425 E5, 4441: e-postaya eklenen belgenin kâğıdı; basılan formla aynı hesap (satırda yuvarlanan tutar, ara toplamdan KDV) ve fiyatsız teklif formu.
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
  nakliye: null, digerMasraf: null, kdvOrani: 20, onaylayan: { ad: 'Örnek Müdür', tarih: '20.11.2026', saat: '10:15' },
};

// Kâğıdın toplam satırlarının etiketleri, sırayla.
const satirEtiketleri = (kagit: ReturnType<typeof siparisEmriKagidi>): string[] =>
  [...JSON.stringify(kagit).matchAll(/"etiket":"(Nakliye|Diğer masraf|Ara toplam|KDV|Genel toplam)"/g)].map((m) => m[1]!);

describe('satın alma belge modeli (4425 E5)', () => {
  test('5257: tutar satırda kuruşa yuvarlanır, KDV ara toplamdan bir kez hesaplanır (finansla aynı)', () => {
    // 3 x 0,335 = 1,005 -> 1,01; 1 x 0,335 -> 0,34; ara 1,35, KDV 0,27.
    const t = siparisEmriToplami(SIPARIS);
    assert.deepEqual(t.satirlar, [{ tutar: 1.01 }, { tutar: 0.34 }]);
    assert.deepEqual([t.ara, t.kdv, t.genel], [1.35, 0.27, 1.62]);
    assert.deepEqual([siparisEmriToplami({ ...SIPARIS, nakliye: 40 }).ara, siparisEmriToplami({ ...SIPARIS, nakliye: 40 }).kdv], [41.35, 8.27]);
  });

  test('5257: KDV her ara toplamda finansın KDV kuralıyla aynı; kalem kalem yuvarlansa ayrışırdı', () => {
    const kalem = (miktar: number, net: number) => ({ ad: 'ORN', kod: '', ek: [], miktar, birim: 'adet', net, teslim: '' });
    // Üç kalem 0,04, %18: kalem kalem 0,03; ara toplamdan 0,12 x %18 = 0,0216 -> 0,02.
    assert.deepEqual(siparisEmriToplami({ kalemler: [kalem(1, 0.04), kalem(1, 0.04), kalem(1, 0.04)], nakliye: null, digerMasraf: null, kdvOrani: 18 }), { satirlar: [{ tutar: 0.04 }, { tutar: 0.04 }, { tutar: 0.04 }], ara: 0.12, kdv: 0.02, genel: 0.14 });
    let tohum = 5257;
    const rast = (n: number) => { tohum = (tohum * 48271) % 2147483647; return tohum % n; };
    for (let i = 0; i < 2000; i += 1) {
      const kalemler = Array.from({ length: 1 + rast(12) }, () => kalem((1 + rast(50_000)) / 1000, (1 + rast(9_999_999)) / 10_000));
      const oran = [1, 10, 18, 20][rast(4)]!;
      const t = siparisEmriToplami({ kalemler, nakliye: rast(2) === 0 ? null : rast(100_000) / 100, digerMasraf: rast(2) === 0 ? null : rast(100_000) / 100, kdvOrani: oran });
      const b = belgeToplami(t.ara!, oran);
      assert.deepEqual([t.kdv, t.genel], [Number(b.kdv), Number(b.toplam)]);
    }
  });

  test('5257: satır tutarı numeric ile aynı kuruş: kayan nokta gürültüsü yarımı düşürmez', () => {
    assert.equal(siparisSatirTutari(1.005, 1), 1.01);
    assert.equal(siparisSatirTutari(8.575, 1), 8.58);
    assert.equal(siparisSatirTutari(100.35 * (1 - 0.1), 1), 90.32);
    assert.equal(siparisSatirTutari(0.333, 3), 1);
    assert.equal(siparisSatirTutari(4.6 * (1 - 0.125), 7), 28.18);
    // Milyonun üstünde yarım kuruşa çok yakın gerçek kesir yukarı atılmaz: 12.743.025,364999...
    assert.equal(siparisSatirTutari(5713.613, 2230.292), 12743025.36);
    assert.equal(siparisSatirTutari(1000000.005, 1), 1000000.01);
  });

  test('5259: tedarikçiye ödenen masraf ara toplama girer, KDV ondan hesaplanır; kâğıtta nakliyenin altında yazar, yoksa satırı yoktur', () => {
    const g = { ...SIPARIS, nakliye: 40, digerMasraf: 50 };
    assert.deepEqual([siparisEmriToplami(g).ara, siparisEmriToplami(g).kdv, siparisEmriToplami(g).genel], [91.35, 18.27, 109.62]);
    const etiketler = (x: SiparisEmriGirdisi) => satirEtiketleri(siparisEmriKagidi(x, AYAR, null));
    assert.deepEqual(etiketler(g), ['Nakliye', 'Diğer masraf', 'Ara toplam', 'KDV', 'Genel toplam']);
    assert.deepEqual(etiketler(SIPARIS), ['Ara toplam', 'KDV', 'Genel toplam']);
    // Başkasına ödenen boşsa kayıt eskidir: tutarın kime ödendiği bilinmez, belgeye yazılmaz.
    assert.deepEqual([belgeMasrafi(50, '120'), belgeMasrafi(50, '0'), belgeMasrafi(50, 0), belgeMasrafi(50, null), belgeMasrafi(50, undefined), belgeMasrafi(0, '120'), belgeMasrafi(null, '0')], [50, 50, 50, null, null, null, null]);
  });

  test('fiyatı ya da miktarı olmayan kalem varsa toplam boş; KDV oranı yoksa KDV ve genel toplam boş', () => {
    const eksik = siparisEmriToplami({ ...SIPARIS, kalemler: [...SIPARIS.kalemler, { ad: 'X', kod: '', ek: [], miktar: 1, birim: 'adet', net: null, teslim: '' }] });
    assert.deepEqual([eksik.ara, eksik.kdv, eksik.genel], [null, null, null]);
    const kdvsiz = siparisEmriToplami({ ...SIPARIS, kdvOrani: null });
    assert.deepEqual([kdvsiz.ara, kdvsiz.kdv, kdvsiz.genel], [1.35, null, null]);
  });

  test('Sipariş Emri kâğıdı (4441): bant, künye, cari kodu, tablo, toplamda para birimi, onaylayan; sipariş no yoksa "verilince yazılır"', () => {
    const k = siparisEmriKagidi({ ...SIPARIS, tedarikci: { ...SIPARIS.tedarikci, kod: 'ORN-CARI-7' } }, AYAR, null);
    assert.equal(k.belgeAdi, 'Satınalma Sipariş Emri SA-ORN-7');
    assert.equal(k.baslik, 'SATINALMA SİPARİŞ EMRİ');
    assert.deepEqual([k.bant.gizlilik, k.bant.dokNo, k.bant.revTarihi, k.bant.revNo], ['Hizmete özel', 'ORN-F-01', '01.01.2026', '02']);
    assert.deepEqual(k.kunye, [['Sipariş no', 'SA-ORN-7'], ['Sipariş tarihi', '22.11.2026'], ['Teklif talep no', 'RFQ-ORN-3']]);
    const metinler = JSON.stringify(k.giris);
    assert.ok(metinler.includes('Cari kodu: ORN-CARI-7'));
    assert.deepEqual(k.satirlar[0]?.hucreler, ['1', { ad: 'ORN-MIL-20', kod: 'Ø20', ek: [] }, '3', 'ADET', '0,335', '20', '1,01', '05.12.2026']);
    assert.deepEqual(k.satirlar[1]?.hucreler[1], { ad: 'ORN-PUL-8', ek: ['Parça: ORN-P1 rev. B'] });
    assert.deepEqual(k.toplamlar.map((t) => [t.etiket, ...t.degerler]), [['Ara toplam', '1,35', 'TL'], ['KDV', '0,27', 'TL'], ['Genel toplam', '1,62', 'TL']]);
    assert.ok(JSON.stringify(k.alt).includes('"Örnek Müdür"') && JSON.stringify(k.alt).includes('"10:15"'));
    assert.equal(siparisEmriKagidi({ ...SIPARIS, siparisNo: null }, AYAR, null).kunye[0]?.[1], 'verilince yazılır');
    // Kodu olmayan firmada "Cari kodu" satırı basılmaz (uydurulmaz).
    assert.ok(!JSON.stringify(siparisEmriKagidi(SIPARIS, AYAR, null).giris).includes('Cari kodu'));
  });

  const TEKLIF: TeklifTalebiGirdisi = {
    baslik: 'Teklif Talep Formu', rfqNo: null, talepNo: 'T-ORN-1', konu: 'ORN mil', tarih: '2026-11-01', sonTarih: '2026-11-10', ihtiyac: '',
    tedarikci: { ad: 'ORN Tedarik A', yetkili: '', eposta: 'teklif@orn-a.example' }, kurum: { unvan: 'ORN Kurum', antet: ['ORN adres'] },
    giris: 'Sayın {YETKILI},\n{TALEP_NO} için teklifinizi {SON_TARIH} tarihine kadar bekleriz.\nİhtiyaç: {IHTIYAC}', kapanis: '{FIRMA}', alt: '{BILINMEYEN}',
    istenenler: ['Menşe {TEDARIKCI}'], imzalar: ['Satın alma', ''],
    kalemler: [{ ad: 'ORN-MIL-20', kod: 'Ø20', ek: [], miktar: 10, birim: 'adet' }],
  };
  test('Teklif Talep Formu kâğıdı (4441): dolacak 4 sütun ve toplamlar boş, yer tutucu kuralı, isteyen kişi, Yetkili satırı yok', () => {
    const k = teklifTalebiKagidi({ ...TEKLIF, tedarikci: { ...TEKLIF.tedarikci, kod: 'ORN-CARI-1' }, isteyen: { ad: 'Örnek Satınalma', eposta: 'satinalma@ornek.local' } }, { ...BANT, genelSartlar: ['ORN şart'] }, null);
    assert.equal(k.belgeAdi, 'Teklif Talep Formu T-ORN-1');
    assert.equal(k.baslik, 'TEKLİF TALEP FORMU');
    assert.deepEqual(k.kunye, [['Teklif talep no', 'T-ORN-1'], ['Tarih', '01.11.2026'], ['Son teklif tarihi', '10.11.2026']]);
    const giris = JSON.stringify(k.giris);
    assert.ok(giris.includes('Cari kodu: ORN-CARI-1') && giris.includes('"Örnek Satınalma"') && giris.includes('"Satın Alma"') && !giris.includes('Yetkili'));
    // Girişte son teklif tarihi kalın parça; değeri olmayan yer tutucunun satırı düşer.
    assert.ok(giris.includes('{"metin":"10.11.2026","kalin":true}') && !giris.includes('İhtiyaç'));
    assert.deepEqual(k.sutunlar.filter((s) => s.dolacak).map((s) => s.baslik), ['Birim fiyat', 'KDV %', 'Teklif edilen termin', 'Tutar']);
    assert.deepEqual(k.satirlar[0]?.hucreler.slice(5), ['', '', '', '']);
    // 4550: tablo en az 2 satır (tek kalemli form tek sayfada kalır); kalemden sonrası tamamen boş. Fazla kalemde doldurma satırı eklenmez.
    assert.equal(k.satirlar.length, 2);
    assert.ok(k.satirlar.slice(1).every((s) => s.hucreler.length === 9 && s.hucreler.every((h) => h === '')));
    const yedi = teklifTalebiKagidi({ ...TEKLIF, kalemler: Array.from({ length: 7 }, () => TEKLIF.kalemler[0]!) }, { ...BANT, genelSartlar: [] }, null);
    assert.ok(yedi.satirlar.length === 7 && yedi.satirlar.every((s) => s.hucreler[0] !== ''));
    assert.ok(k.toplamlar.every((t) => t.degerler.every((d) => d === '')));
    const alt = JSON.stringify(k.alt);
    assert.ok(alt.includes('Menşe ORN Tedarik A') && alt.includes('{BILINMEYEN}') && alt.includes('"Satın alma"') && alt.includes('ORN Kurum'));
    // İsteyen kişi verilmezse kutu kurum unvanını basar (eski kayıtlar).
    assert.ok(JSON.stringify(teklifTalebiKagidi(TEKLIF, { ...BANT, genelSartlar: [] }, null).giris).includes('"ORN Kurum"'));
  });

  test('istekMetniDoldur basılan formdakiyle aynı kural: boş değerli satır düşer', () => {
    assert.equal(istekMetniDoldur('A {TALEP_NO}\nB {IHTIYAC}\nC', { TALEP_NO: 'T-1', IHTIYAC: ' ' }), 'A T-1\nC');
  });

  test('ek ve PDF dosya adı (4441 madde 9): Teklif-Talep-Formu-<RFQ no>.pdf, RFQ yoksa talep no; güvensiz karakter tireye döner', () => {
    assert.equal(satinAlmaBelgeDosyaAdi('teklif-talebi', 'RFQ-2026-0005'), 'Teklif-Talep-Formu-RFQ-2026-0005.pdf');
    assert.equal(satinAlmaBelgeDosyaAdi('teklif-talebi', 'ST-ORN-0190'), 'Teklif-Talep-Formu-ST-ORN-0190.pdf');
    assert.equal(satinAlmaBelgeDosyaAdi('teklif-talebi', 'RFQ/2026 05:"x"'), 'Teklif-Talep-Formu-RFQ-2026-05-x.pdf');
    assert.equal(satinAlmaBelgeDosyaAdi('teklif-talebi', '../ÇĞ\r\nx'), 'Teklif-Talep-Formu-ÇĞ-x.pdf');
    assert.equal(satinAlmaBelgeDosyaAdi('teklif-talebi', '///'), 'Teklif-Talep-Formu.pdf');
    assert.equal(satinAlmaBelgeDosyaAdi('siparis-emri', 'SP/ORN:1'), 'Satınalma Sipariş Emri SP-ORN-1.pdf');
    assert.equal(satinAlmaBelgeDosyaAdi('teklif-talebi', 'RFQ/ORN 1', true), 'Genel-Teklif-Talep-Formu-RFQ-ORN-1.pdf');
  });

  test('4532 genel form: Tedarikçi kutusu elle doldurulan satırlar (firma adı, yetkili, telefon, e-posta); öteki kutular ve tablo aynı', () => {
    const g = { ...TEKLIF, tedarikci: { ad: '', yetkili: '', eposta: '' }, sonTarih: '', genel: true };
    const k = teklifTalebiKagidi(g, { ...BANT, genelSartlar: [] }, null);
    // 4537: kâğıt başlığı firmalı formla aynı (referans form); "Genel" yalnız belge adında.
    assert.equal(k.baslik, TEKLIF.baslik.toLocaleUpperCase('tr-TR'));
    assert.equal(k.belgeAdi, `${GENEL_TEKLIF_FORMU_BASLIGI} ${TEKLIF.rfqNo ?? TEKLIF.talepNo}`);
    const ilk = k.giris[0];
    assert.ok(ilk?.tur === 'kutular');
    assert.deepEqual(ilk.kutular[0], { baslik: 'Tedarikçi', baslikEk: '(tedarikçi doldurur)', ogeler: [{ tur: 'form', satirlar: [
      { etiket: 'Firma adı' }, { etiket: 'Yetkili' }, { etiket: 'Telefon' }, { etiket: 'E-posta' }] }] });
    assert.equal(ilk.kutular[1]?.baslik, 'Teklifi isteyen');
    // Firmasız girişte "Sayın {YETKILI}" ve son tarih satırları düşer (boş yer tutucu kuralı).
    assert.ok(!JSON.stringify(k.giris).includes('Sayın'));
    const firmali = teklifTalebiKagidi(TEKLIF, { ...BANT, genelSartlar: [] }, null);
    assert.deepEqual([k.sutunlar, k.satirlar.length], [firmali.sutunlar, firmali.satirlar.length]);
  });

  // 4537: kullanıcının referans Teklif Talep Formu.
  const ilkSablon = () => ({ ...ILK_ISTEK_FORMU_SABLONU, istenenler: [...ILK_ISTEK_FORMU_SABLONU.istenenler], imza2: '', alt: '' });
  test('4537 ilk şablonun değişmemiş metinleri referansın karşılığıyla okunur; boş gizlilik, uyarı, şartlar referanstan; dok no ve revizyon boş kalır', () => {
    const r = istekFormunuReferansaUyarla(ilkSablon());
    assert.deepEqual([r.baslik, r.giris, r.istenenler, r.kapanis, r.imza1, r.imza2],
      ['TEKLİF TALEP FORMU', TEKLIF_TALEBI_REFERANSI.giris, [], '', '', '']);
    assert.deepEqual(r.teklifTalebi, { dokNo: '', revTarihi: '', revNo: '', gizlilik: 'TASNİF DIŞI', uyari: TEKLIF_TALEBI_REFERANSI.uyari, genelSartlar: [...TEKLIF_TALEBI_REFERANSI.genelSartlar] });
  });
  test('4537 kullanıcının yazdığı metin ve ayar olduğu gibi kalır', () => {
    const kendi = { ...ilkSablon(), baslik: 'ORN FORM', giris: 'ORN giriş', istenenler: ['ORN soru'], kapanis: 'ORN kapanış', imza1: 'Satın alma', imza2: 'Kalite',
      teklifTalebi: { dokNo: 'ORN-01', revTarihi: '01.01.2027', revNo: '03', gizlilik: 'ORN gizli', uyari: 'ORN uyarı', genelSartlar: ['ORN şart'] } };
    assert.deepEqual(istekFormunuReferansaUyarla(kendi), kendi);
    // Bir maddesi değişmiş ilk liste de kullanıcınındır.
    const liste = { ...ilkSablon(), istenenler: [...ILK_ISTEK_FORMU_SABLONU.istenenler.slice(0, 5), 'ORN muadil'] };
    assert.equal(istekFormunuReferansaUyarla(liste).istenenler.length, 6);
  });
  test('4537 alt bilgi uyarısındaki {FIRMA} kurumun unvanıyla dolar; referans girdi tek imza, kapanış ve ek soru taşımaz', () => {
    const r = istekFormunuReferansaUyarla(ilkSablon());
    const tt = r.teklifTalebi!;
    const k = teklifTalebiKagidi({ ...TEKLIF, giris: r.giris, kapanis: r.kapanis, istenenler: r.istenenler, imzalar: [r.imza1, r.imza2] }, tt, null);
    assert.match(k.bant.uyari, /^Bu doküman, ORN Kurum tarafından oluşturulmuştur\. Bu dokümanın tamamı veya bir kısmı ORN Kurum’nin izni/);
    assert.equal(k.bant.gizlilik, 'TASNİF DIŞI');
    // Unvan girilmemişse uyarı düşmez: "kurum" sözüyle basılır.
    const unvansiz = teklifTalebiKagidi({ ...TEKLIF, kurum: { unvan: '', antet: [] } }, tt, null);
    assert.match(unvansiz.bant.uyari, /^Bu doküman, kurum tarafından oluşturulmuştur\. Bu dokümanın tamamı veya bir kısmı kurumun izni/);
    const metin = JSON.stringify(k.alt);
    assert.ok(!metin.includes('İmza / tarih') && !metin.includes('Saygılarımızla'));
    const kosullar = k.alt.find((b) => b.tur === 'kutular');
    assert.ok(kosullar?.tur === 'kutular');
    const form = kosullar.kutular[0]?.ogeler[0];
    assert.ok(form?.tur === 'form');
    assert.deepEqual(form.satirlar.map((x) => x.etiket), ['Para birimi', 'Ödeme planı / vade', 'Teslim şekli ve yeri', 'Teklif geçerlilik tarihi', 'Garanti / menşe']);
  });

  test('5314: fason kaleminin şartnamesi kalemde adıyla, ayrıntısı tablonun altında kendi kalem numarasıyla; şartnamesiz kâğıt değişmez', () => {
    const a = { ad: 'KPL-ORN ORN kaplama, sürüm 2', ayrinti: ['Tip: II', 'Standart: ORN-STD (yöntem)'] };
    const b = { ad: 'ISL-ORN ORN ısıl işlem, sürüm 1', ayrinti: ['Sertlik: 58–60 HRC'] };
    const ayrintisiz = { ad: 'BOS-ORN ORN boş, sürüm 1', ayrinti: [] };
    const [k1, k2] = SIPARIS.kalemler as [SiparisEmriGirdisi['kalemler'][number], SiparisEmriGirdisi['kalemler'][number]];
    const blok = (metin: string, baslik?: string) => ({ tur: 'paragraf', parcalar: [{ metin }], ...(baslik ? { baslik } : { devamBasligi: 'Kalem 3 şartnamesi: KPL-ORN ORN kaplama, sürüm 2 (devamı)', aralik: 0.6 }) });
    const beklenen = [
      blok('Sertlik: 58–60 HRC', 'Kalem 2 şartnamesi: ISL-ORN ORN ısıl işlem, sürüm 1'),
      blok('Tip: II', 'Kalem 3 şartnamesi: KPL-ORN ORN kaplama, sürüm 2'), blok('Standart: ORN-STD (yöntem)'),
    ];
    const kalemler = [k1, { ...k2, sartnameler: [b] }, { ...k2, sartnameler: [a, ayrintisiz] }];
    const [yalin, kagit] = [siparisEmriKagidi({ ...SIPARIS, kalemler: [k1, k2, k2] }, AYAR, null), siparisEmriKagidi({ ...SIPARIS, kalemler }, AYAR, null)];
    assert.deepEqual(kagit.alt, [...beklenen, ...yalin.alt]);
    assert.deepEqual(kagit.satirlar.map((x) => (x.hucreler[1] as { ek: readonly string[] }).ek), [[], ['Parça: ORN-P1 rev. B', `Şartname: ${b.ad} (tablonun altında)`],
      ['Parça: ORN-P1 rev. B', `Şartname: ${a.ad} (tablonun altında)`, `Şartname: ${ayrintisiz.ad}`]]);
    const { alt: _a, satirlar: _s, ...geri } = kagit;
    const { alt: _b, satirlar: _t, ...yalinGeri } = yalin;
    assert.deepEqual(geri, yalinGeri);

    const tk = TEKLIF.kalemler[0]!;
    const form = (l: TeklifTalebiGirdisi['kalemler']) => teklifTalebiKagidi({ ...TEKLIF, kalemler: l }, { ...BANT, genelSartlar: [] }, null);
    assert.deepEqual(form([tk, { ...tk, sartnameler: [b] }, { ...tk, sartnameler: [a] }]).alt, [...beklenen, ...form([tk, tk, tk]).alt]);
    // Boş liste alanı hiç gelmemiş gibidir.
    assert.deepEqual(form([{ ...tk, sartnameler: [] }]), form([tk]));
  });
});
