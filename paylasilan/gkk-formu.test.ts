import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GKK_BOS_NOTU, GKK_FORMU_BASLIGI, GKK_NO_BOS, gkkBosFormKagidi, gkkFormuKagidi } from './gkk-formu.ts';
import { gkkBosKunyesi, gkkKunyesi } from './gkk-kunyesi.ts';
import { gkkSablonlari, type GkkSablonu } from './gkk-sablonlari.ts';
import { formYaziTipleri } from './pdf/yazi-tipleri-oku.ts';
import { satinAlmaFormPdf, type CizimKaydi, type IzgaraliKagit } from './satin-alma-form-pdf.ts';
import type { KmGirisCevabi, KmGkkKontrolu } from './sozlesme/kalite-merkezi.ts';

const BANT = { dokNo: 'ORN-FR-01', revTarihi: '01.01.2026', revNo: '02', gizlilik: 'ORN iç', uyari: '' };
const SABLONLAR = gkkSablonlari([]);
const sablon = (kod: string): GkkSablonu => SABLONLAR.find((s) => s.kod === kod)!;
const yazi = await formYaziTipleri();
type Yazi = Extract<CizimKaydi, { tur: 'metin' }>;
async function cizim(k: IzgaraliKagit): Promise<{ metin: string; sayfa: (n: number) => string; sayfaSayisi: number; kayit: Yazi[] }> {
  const hepsi: CizimKaydi[] = [];
  await satinAlmaFormPdf(k, yazi, hepsi);
  const kayit = hepsi.filter((x) => x.tur === 'metin');
  const sayfa = (n: number) => kayit.filter((x) => x.sayfa === n).map((x) => x.metin).join('\n');
  return { kayit, metin: kayit.map((x) => x.metin).join('\n'), sayfa, sayfaSayisi: Math.max(...kayit.map((x) => x.sayfa)) };
}

const KONTROL: KmGkkKontrolu = {
  sablon: { kod: 'GKK-01', rev: '00', ad: 'Hammadde giriş kontrolü' }, bolumler: [{ baslik: 'Belgeler', maddeler: [{ metin: 'İrsaliye uyumlu', sonuc: 'uygun' }], alanlar: [] }], olcumler: [], islemler: [], seriler: [],
};
function kayit(k: Partial<KmGirisCevabi['kayit']> = {}, a: Partial<KmGirisCevabi['ayrinti']> = {}): KmGirisCevabi {
  return {
    kayit: {
      malKabulSatirId: 1, gkkNo: 'GKK-2026-0001', gkkTuru: 'hammadde', malKabulNo: 'MK-0001', zaman: '2026-10-30T08:00:00.000Z', malzemeId: 7, malzemeKod: 'ORN-HM-1', malzemeAd: 'ORN çubuk', birim: 'kg', partiId: 3, partiEtiketi: 'LT-1',
      sertifikaVar: true, tedarikciAdi: 'ORN-Tedarikçi', siparisNo: 'SA-1', miktar: '10.000', durum: 'kapandi', kabulMiktar: '7.000', hataliMiktar: '3.000', gkkKisiAd: 'ORN-Kaliteci', gkkZaman: '2026-10-30T09:00:00.000Z', karar: 'red', ncrNo: 'NCR-1',
      kararKisiAd: 'ORN-Şef', kararZaman: '2026-10-31T09:00:00.000Z', not: 'ORN gerekçe', ...k,
    },
    ayrinti: {
      kartTuru: 'Hammadde', kartTuruKodu: 'hammadde', gkkNoBicimi: 'GKK-2026-0001', cinsi: 'Alüminyum', kalite: '6082', form: 'Çubuk', durum: 'T6', yuzey: null, standartlar: ['EN 1'], tolerans: 'h9', istenenSertifikalar: ['EN 10204 3.1'], mensei: null,
      olculer: [{ ad: 'Çap', deger: '40 mm' }], resimNo: null, revizyon: null, islemler: [], dokumNo: 'D-1', tedarikciPartiNo: 'TP-1', sertifikaNo: 'SRT-1', kontrol: KONTROL,
      talep: {
        talepId: 't', talepNo: 'ST-1', baslik: null, talepEden: 'ORN-Kişi', birim: null, oncelik: null, ihtiyacTarihi: null, projeEmir: null, talepNotu: null, kalemAd: 'ORN kalem', kalemOzellik: 'ORN özellik', kalemKategori: null, kalemAciklama: 'Çatlaksız',
        talepMiktari: null, talepBirimi: null, siparisNo: null, siparisTarihi: null, beklenenTeslim: null, siparisMiktari: null, siparisNotu: null, parcaRevizyonu: null, kabulSiniri: null,
      } as NonNullable<KmGirisCevabi['ayrinti']['talep']>,
      kart: [{ ad: 'Kod', deger: 'ORN-HM-1' }, { ad: 'Tür', deger: 'Hammadde' }, { ad: 'Cinsi', deger: 'Alüminyum' }, { ad: 'Kalite', deger: '6082-özel' }, { ad: 'Tolerans', deger: 'h9' }, { ad: 'Açıklama', deger: 'Yüzeyi taşlanmış, boyu kesilmiş gelir' }],
      ...a,
    },
  };
}
const dolu = (k: Partial<KmGirisCevabi['kayit']> = {}, a: Partial<KmGirisCevabi['ayrinti']> = {}) => cizim(gkkFormuKagidi(kayit(k, a), undefined, false, BANT, null));
const icerir = (metin: string, parcalar: readonly string[]) => { for (const p of parcalar) assert.ok(metin.includes(p), p); };
const basliklar = (m: string) => ['Gelen malzeme', 'Belge ve gözle kontrol', 'Ölçümler', 'Sahte parça kontrolü', 'Sonuç'].map((b) => m.split('\n').lastIndexOf(b));

test('dolu form: künye, talep, kart, kontrol, karar ve kişiler kayıttan; kartın künyede aynen yazan alanı yinelenmez, farklısı durur', async () => {
  const { metin } = await dolu();
  icerir(metin, [GKK_FORMU_BASLIGI, 'ORN-FR-01', 'GKK-2026-0001', 'MK-0001 · 30.10.2026', 'GKK-01 rev 00', 'Hammadde giriş kontrolü', 'ORN-HM-1 · ORN çubuk', '10 kg', 'Uygun miktar', '7 kg', 'Uygunsuz miktar', '3 kg', 'LT-1', 'D-1', 'TP-1', 'SRT-1',
    'EN 10204 3.1', 'ORN-Tedarikçi', 'SA-1', 'Kartın sınırı', 'ST-1', 'ORN-Kişi', 'ORN kalem', 'ORN özellik', 'Çatlaksız', 'h9', '6082-özel', 'Yüzeyi taşlanmış, boyu kesilmiş gelir', 'İrsaliye uyumlu', 'NCR-1', 'Hatalının kararı', 'Ret', 'ORN gerekçe',
    'ORN-Kaliteci · 30.10.2026', 'ORN-Şef · 31.10.2026', 'Onaylayan']);
  assert.equal(metin.split('\n').filter((x) => x === 'Alüminyum').length, 1);
  assert.doesNotMatch(metin, /fiyat|tutar|KDV/i);
  assert.ok(!metin.includes('Kullanılacağı iş') && !metin.includes('Sahte parça'), 'olmayan bölüm çizilmez');
});

test('karar kutusu: kısmi, şartlı, ret ve kabul kayıttan; karar beklerken hiçbiri seçili değildir', async () => {
  const secili = (k: Partial<KmGirisCevabi['kayit']>) => {
    const s = gkkFormuKagidi(kayit(k), undefined, false, BANT, null).alt.flatMap((b) => (b.tur === 'izgara' ? b.satirlar.flat() : [])).flatMap((h) => (typeof h === 'string' ? [] : h.kutular ?? []));
    return s.filter((x) => x.secili).map((x) => x.ad);
  };
  assert.deepEqual(secili({}), ['Kısmi kabul']);
  assert.deepEqual(secili({ kabulMiktar: '0', hataliMiktar: '10' }), ['Ret']);
  assert.deepEqual(secili({ karar: 'sartli_kabul' }), ['Şartlı kabul']);
  assert.deepEqual(secili({ hataliMiktar: '0', karar: null }), ['Kabul']);
  assert.deepEqual(secili({ karar: null, durum: 'karar_bekliyor' }), []);
  icerir((await dolu({ karar: null, durum: 'karar_bekliyor' })).metin, ['Karar bekliyor']);
});

test('dolu form: alet, numune planı ve sahte parça kontrolü; bölüm sırası ekranla aynı, sınır dışı değer ve yazılan sonuç kâğıtta', async () => {
  const { metin, kayit: c } = await dolu({}, { kontrol: {
    ...KONTROL,
    olcumler: [
      { ad: 'Çap', istenen: '40 mm', alt: '39,95', ust: '40,05', olculen: '40,12', sonuc: 'uygun_degil', alet: { id: 'a', kod: 'KMP-01', ad: 'Kumpas', kalibrasyon: 'gecmis' } },
      { ad: 'Boy', istenen: '100', olculen: '100,1' }, { ad: 'Pah', istenen: '1x45', olculen: 'göz', sonuc: 'bakilmadi' },
    ],
    numunePlani: { seviye: 'II', aql: '1.0', sikilik: 'Normal', planAdet: 13, olculenAdet: 5 },
    dogrulama: {
      kimya: { standart: 'EN 573-3', sekil: 'Sertifika ile standardın karşılaştırılması', sonuc: 'uygun', elementler: [{ ad: 'Zr+Ti', alt: null, ust: '0,2', sertifika: '<0,01', olculen: null }, { ad: 'Fe', alt: null, ust: '0,5', sertifika: '0,61', olculen: null }] },
      sertlik: { birim: 'HB', alt: '90', ust: null, olculen: '96', sekil: 'Sertlik cihazı', sonuc: 'uygun' }, iletkenlik: null,
    },
  } });
  icerir(metin, ['KMP-01 Kumpas', '(kalibrasyonu geçmiş)', 'Muayene seviyesi II · AQL 1,0 · plan 13 adet · 5 adet ölçüldü', '39,95', '40,05', '40,12', 'EN 573-3 · sertifika SRT-1', 'Zr+Ti', '<0,01', '0,61', 'Sertlik (HB)', '96', 'İstenmiyor', 'Bakılmadı']);
  const sira = basliklar(metin);
  assert.ok(sira.every((x, i) => x >= 0 && (i === 0 || x > sira[i - 1]!)), String(sira));
  const boy = c.findIndex((x) => x.metin === 'Boy');
  assert.equal(c.slice(boy + 1, boy + 4).at(-1)?.metin, '—', 'sonucu saklanmamış eski ölçüm bakılmadı diye basılmaz');
});

test('kimya boş, yalnız sertlik girilmiş kayıtta bölüm çizilir; kimya tablosu çizilmez', async () => {
  const { metin } = await dolu({}, { kontrol: { ...KONTROL, dogrulama: { kimya: null, sertlik: null, iletkenlik: { birim: '% IACS', alt: '40', ust: '50', olculen: '44', sekil: null, sonuc: 'uygun' } } } });
  icerir(metin, ['Sahte parça kontrolü', 'İletkenlik (% IACS)', '44']);
  assert.ok(!metin.includes('Kimyasal bileşim'));
});

test('eski kayıtlar: işlem, hatalı seri, şablonun kendi alanı ve bakılmadı yazısı basılır; kontrolü saklanmamış kayıt boş madde uydurmaz', async () => {
  const eski = await dolu({ gkkTuru: 'yari_mamul' }, { kontrol: {
    sablon: { kod: 'GKK-02', rev: '03', ad: 'Yarı mamul' }, bolumler: [{ baslik: '', maddeler: [{ metin: 'Pas yok', sonuc: 'bakilmadi' }], alanlar: [{ etiket: 'Ölçüm aleti', deger: 'ORN kumpas' }, { etiket: 'Son kullanma tarihi', deger: '' }] }],
    olcumler: [], islemler: [{ ad: 'OP10 Tornalama', sonuc: 'uygun_degil' }], seriler: [{ no: 'SN-1', hatali: false }, { no: 'SN-2', hatali: true }],
  } });
  icerir(eski.metin, ['GKK-02 rev 03', 'Yarı mamul', 'Pas yok', 'Bakılmadı', 'Ölçüm aleti', 'ORN kumpas', 'Son kullanma tarihi', 'OP10 Tornalama', 'Uygun değil', 'SN-1', 'SN-2 (hatalı)', '3\nÖlçümler']);
  const yok = await dolu({}, { kontrol: null });
  icerir(yok.metin, ['Bu kayıtta kontrol maddeleri saklanmamış.', 'NCR-1']);
  assert.ok(!yok.metin.includes('Belge ve gözle kontrol') && !yok.metin.includes('GKK-01'));
});

test('siparişsiz giriş ve iade: talep satırı nedenini yazar; iadede tedarikçi sorulmaz ve adetler ilk kontrolündür', async () => {
  icerir((await dolu({ siparisNo: null, tedarikciAdi: null }, { talep: null })).metin, ['Siparişsiz giriş: talep ve sipariş bağı yok']);
  const iade = await dolu({ iade: true, birim: 'adet', siparisNo: null, iadeKarari: { bekleyen: '0', yenidenIslenen: '0', ozet: '2 hurda, 1 kabul', satirlar: [] } }, { talep: null });
  icerir(iade.metin, ['Müşteri iadesi: talep ve satın alma siparişi yok', 'İlk kontrolde sağlam', 'İlk kontrolde hatalı', '2 hurda, 1 kabul']);
  assert.ok(!iade.metin.includes('Tedarikçi firma'));
});

test('uzun kayıt: 40 ölçüde satır bölünmez, bölüm ve sütun başlığı yeni sayfada yinelenir, imza yeri sonuçtan ayrılmaz', async () => {
  const { kayit: c, sayfaSayisi, sayfa } = await dolu({}, { kontrol: { ...KONTROL, olcumler: Array.from({ length: 40 }, (_, i) => ({ ad: `Olcu-${String(i + 1)}`, istenen: 'x', olculen: '1', sonuc: 'uygun' as const })) } });
  assert.ok(sayfaSayisi > 1);
  for (let n = 1; n <= sayfaSayisi; n++) if (/Olcu-/.test(sayfa(n))) icerir(sayfa(n), ['Ölçümler', 'Ölçü aleti']);
  for (let i = 1; i <= 40; i++) assert.equal(c.filter((x) => x.metin === `Olcu-${String(i)}`).length, 1);
  const imzaSayfasi = c.find((x) => x.metin === 'Onaylayan')!.sayfa;
  icerir(sayfa(imzaSayfasi), ['Karar', 'Uygunsuzluk no', 'GKK yapan']);
});

test('kayıtsız boş form: dört şablon en çok iki sayfa, kayıt verisi yok, not iki yüzde; alan adları dolu formdakiyle aynı', async () => {
  for (const [kod, sayfaSayisi, sahte, olcu] of [['GKK-01', 2, true, 12], ['GKK-02', 2, false, 8], ['GKK-03', 2, false, 8], ['GKK-04', 1, false, 0]] as const) {
    const k = gkkBosFormKagidi(sablon(kod), BANT, null);
    const c = await cizim(k);
    assert.equal(c.sayfaSayisi, sayfaSayisi, kod);
    icerir(c.metin, [`${kod} rev 00`, 'Gerekçe / şart', 'GKK yapan', 'Onaylayan']);
    assert.ok(c.sayfa(1).includes(GKK_BOS_NOTU), kod);
    assert.ok(c.sayfa(sayfaSayisi).includes(GKK_BOS_NOTU), kod);
    assert.equal(c.metin.includes('Sahte parça kontrolü'), sahte, kod);
    const olcumler = k.alt.find((b) => b.tur === 'izgara' && b.baslik === 'Ölçümler');
    assert.equal(olcumler?.tur === 'izgara' ? olcumler.satirlar.length : 0, olcu, kod);
    assert.doesNotMatch(c.metin, /ORN-(?!FR)|—|fiyat|tutar/i, kod);
  }
  const adlar = (g: ReturnType<typeof gkkKunyesi>) => g.flatMap((x) => x.alanlar.map((a) => a.ad));
  const tam = gkkKunyesi(kayit({ emirNo: 'E-1', birim: 'adet' }));
  assert.deepEqual(adlar(gkkBosKunyesi()).slice(0, adlar(tam).length), adlar(tam));
});

test('bekleyen kaydın boş formu: künye ve kart ölçüleri hazır, işaretler elle; ölçüler arkaya bölünse de iki sayfada biter', async () => {
  const c = await cizim(gkkFormuKagidi(kayit({ gkkNo: null, durum: 'gkk_bekliyor', kabulMiktar: null, hataliMiktar: null, karar: null, ncrNo: null, not: null, gkkKisiAd: null, gkkZaman: null, emirNo: 'UE-1' }), sablon('GKK-01'), true, BANT, null));
  assert.equal(c.sayfaSayisi, 2);
  icerir(c.metin, [GKK_NO_BOS, 'LT-1', 'UE-1', 'Çap', '40 mm', 'Gelen miktar', '10 kg', 'Standart EN 1', 'Sertifika no SRT-1', 'İrsaliye ve sipariş uyumlu']);
  assert.ok(!c.metin.includes('ORN-Kaliteci') && !c.metin.includes('NCR-1'));
});

test('künyesi uzun kaydın boş formunda ölçü satırları azalır, hepsi ön yüzde kalır', async () => {
  const acik = kayit({ gkkNo: null, durum: 'gkk_bekliyor', kabulMiktar: null, hataliMiktar: null, karar: null, ncrNo: null, not: null, gkkKisiAd: null, gkkZaman: null, emirNo: 'UE-1' });
  const kart = ['Tür', 'Standart', 'Tolerans', 'Durum', 'Yüzey', 'Menşe', 'Kaplama', 'Renk'].map((ad) => ({ ad, deger: `ORN ${ad}` }));
  const c = await cizim(gkkFormuKagidi({ ...acik, ayrinti: { ...acik.ayrinti, kart } }, sablon('GKK-01'), true, BANT, null));
  icerir(c.sayfa(1), ['ORN Renk', 'Ölçülen', 'Ölçü aleti']);
  assert.ok(!c.sayfa(2).includes('Ölçü aleti'));
  icerir(c.sayfa(2), ['Sahte parça kontrolü', 'Karar']);
});

test('Formlar\'da düzenlenen şablon: 5 ve 20 bölümde yan yana en çok iki bölüm, hiçbir madde kaybolmaz; şablon sayfayı uzatabilir', async () => {
  for (const n of [5, 20]) {
    const dsl = Array.from({ length: n }, (_, i) => `# Bolum${String(i)}\n${[1, 2, 3].map((j) => `? Madde ${String(i)}.${String(j)} var`).join('\n')}`).join('\n') + '\nRaf | metin';
    const k = gkkBosFormKagidi({ ...sablon('GKK-01'), dsl }, BANT, null);
    for (const b of k.alt) if (b.tur === 'izgara') assert.ok(b.sutunlar.filter((s) => s.baslik?.startsWith('Bolum')).length <= 2);
    const { metin } = await cizim(k);
    for (let i = 0; i < n; i++) for (const j of [1, 2, 3]) assert.ok(metin.includes(`Madde ${String(i)}.${String(j)} var`), `${String(i)}.${String(j)}`);
    icerir(metin, ['Raf', 'Onaylayan']);
  }
});
