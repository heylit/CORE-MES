import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { dosyaOku, sablonYaz } from '../../../../ortak/excel/kitap.ts';
import type { RrDurumu } from '../veri.ts';
import type { Adim } from './kurallar.ts';
import { ADIM_SAYFASI, MALZEME_SAYFASI, dolusuIner, dosyadaOlmayanlar, rotaDosyasiniCoz, rotaDosyasiTanimi } from './rotaDosyasi.ts';
import { sablonaYazilacak } from './sablonSecimi.ts';
import { adimOrnegi } from './test-veri.ts';

// Sentetik veri: gerçek ürün, istasyon, makine ya da firma yok. Dosyalar exceljs ile gerçekten yazılıp okunur.
const madde = (id: string, code: string, ek: object = {}) => ({ id, code, name: `Ad ${code}`, type: 'ham', unit: 'kg', aktif: true, girdiOlabilir: true, ...ek });
const op = (id: string, code: string, ek: object = {}) => ({ id, code, abbr: code, name: `İş ${code}`, group: 'talasli', stationId: '5', setup: 25, cycle: 4, aktif: true, ...ek });
const D = {
  items: [madde('11', 'MM-1', { type: 'mamul' }), madde('12', 'HM-1'), madde('13', 'HM-2'), madde('14', 'HM-KAPALI', { aktif: false })],
  opdefs: [op('1', 'TOR'), op('2', 'FRZ', { stationId: null, setup: null, cycle: null }), op('3', 'FSN'), op('4', 'KPL', { aktif: false }), op('5', 'ESK', { stationId: '7' })],
  stations: [{ id: '5', code: 'IST-1', name: 'Bir', aktif: true }, { id: '6', code: 'IST-2', name: 'İki', aktif: true }, { id: '7', code: 'IST-KAPALI', name: 'Kapalı', aktif: false }],
  machines: [{ id: '8', code: 'MK-1', name: 'Makine', stationId: '6', aktif: true }],
  fasonFirms: [{ id: '9', code: 'FF-1', name: 'Örnek fason' }],
} as unknown as RrDurumu;

type Hucreler = Record<string, ExcelJS.CellValue>;
const adimla = async (adimlar: Hucreler[], malzemeler: Hucreler[] = [], boz: (wb: ExcelJS.Workbook) => void = () => undefined, urunId: string | null = '11') => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await sablonYaz(rotaDosyasiTanimi(D, [], urunId)));
  const yaz = (sayfa: string, l: Hucreler[]) => {
    const ws = wb.getWorksheet(sayfa)!;
    const basliklar = (ws.getRow(1).values as unknown[]).map((x) => (typeof x === 'string' ? x.replace(' *', '') : ''));
    l.forEach((r, i) => { for (const [k, v] of Object.entries(r)) { const c = basliklar.indexOf(k); if (c < 1) throw new Error(`sütun yok: ${k}`); ws.getCell(i + 2, c).value = v; } });
  };
  yaz(ADIM_SAYFASI, adimlar); yaz(MALZEME_SAYFASI, malzemeler); boz(wb);
  return oku(new File([await wb.xlsx.writeBuffer() as ArrayBuffer], 'rota.xlsx'), urunId);
};
const oku = async (f: File, urunId: string | null = '11', d = D) => {
  let n = 0;
  return rotaDosyasiniCoz(d, await dosyaOku(rotaDosyasiTanimi(d, [], urunId), f), { urunId, malzeme: urunId !== null }, () => `y${String(++n)}`);
};
const dosyasi = async (adimlar: Adim[], d = D) => new File([await sablonYaz(rotaDosyasiTanimi(d, adimlar, '11'), { dolu: true })], 'rota.xlsx');
const TOR = { Operasyon: 'TOR' };

describe('5089 rota dosyası: gidiş dönüş', () => {
  it('dolu inen rota değişmeden yüklenince dosyanın taşıdığı bütün alanlar aynı gelir', async () => {
    const l: Adim[] = [
      adimOrnegi({ opId: '1', name: '=Kaba "torna"', stationId: '5', hazirlik: 10, ayarli: true, ayarDk: 20, setup: 30, proc: 4.5, chg: 0.5, cycle: 5, rejectPct: 2, cevrimdeParca: 4, beklemeDk: 30, ins: [{ itemId: '12', qty: 1.02, scrap: 3 }] }),
      adimOrnegi({ id: 'b', seq: 20, opNo: 20, opId: '2', stationId: '6', machineId: '8', hazirlik: 0, ayarli: false, ayarDk: null, setup: 0, proc: 0.125, cycle: 0.125, dep: 'ortulu', depQty: 20, ins: [{ itemId: '12', qty: 1, scrap: 0 }, { itemId: '13', qty: 2, scrap: 0 }] }),
      adimOrnegi({ id: 'c', seq: 30, opNo: 30, opId: '3', stationId: null, fasonId: '9', fason: true, terminGun: 5, setup: null, proc: null, cycle: null, dep: 'bagimsiz', ins: [] }),
      adimOrnegi({ id: 'e', seq: 40, opNo: 40, opId: '3', stationId: null, fason: true, setup: null, proc: null, cycle: null, ins: [] }),
    ];
    const s = await oku(await dosyasi(l));
    expect(s.hatalar).toEqual([]);
    const ozet = (a: Adim) => ({
      sira: a.seq, op: a.opId, ad: a.name, ist: a.stationId, mak: a.machineId, firma: a.fasonId, fason: a.fason ?? false, termin: a.terminGun, setup: a.fason ? null : a.setup,
      hazirlik: a.fason ? null : a.hazirlik, ayar: a.fason ? null : a.ayarDk, proc: a.fason ? null : a.proc, chg: a.chg, cycle: a.fason ? null : a.cycle, dep: a.dep, adet: a.dep === 'ortulu' ? a.depQty : null,
      fire: a.rejectPct, parca: a.cevrimdeParca ?? 1, bekleme: a.beklemeDk ?? null, ins: a.ins,
    });
    expect(s.adimlar.map(ozet)).toEqual(l.map(ozet));
    expect(s.malzemeSayisi).toBe(3);
    // Yüklenen adım yeni adımdır: OP numarası taşınmaz; dosyada yazılı değer katalogdan sayılmaz.
    expect(s.adimlar.map((a) => a.opNo)).toEqual([null, null, null, null]);
    expect(s.katalogdan.size).toBe(0);
  });

  it('dallı rota dolu inmez; dosyanın taşımadığı bilgiler adıyla sayılır', () => {
    expect(dolusuIner([adimOrnegi()])).toBe(true);
    expect(dolusuIner([])).toBe(false);
    expect(dolusuIner([adimOrnegi({ dal: 'A' }), adimOrnegi({ id: 'b', seq: 20, birlesen: ['A'] })])).toBe(false);
    expect(dosyadaOlmayanlar([adimOrnegi()])).toEqual([]);
    const ek: [Parameters<typeof adimOrnegi>[0], string][] = [
      [{ dal: 'A' }, 'dallar'], [{ alts: ['6'] }, 'alternatif makine ve istasyon'], [{ kisiId: '1' }, 'adımı yapan kişi'], [{ outs: [{ itemId: '12', qty: 1, kind: 'yan' }] }, 'yan ürün'],
      [{ ciktiId: '12' }, 'ara çıktı'], [{ kontrolDisi: true }, 'dış kontrol'], [{ ilkParca: 'kalite' as never }, 'kontrol seçimleri'], [{ girisYeriId: '3' }, 'giriş ve çıkış yeri'],
      [{ split: 'bol' }, 'makine kullanımı'], [{ resetup: false }, 'makine kullanımı'], [{ ayarli: true, ayarDk: null }, 'süresi yazılmamış ayar'],
    ];
    for (const [a, ad] of ek) expect(dosyadaOlmayanlar([adimOrnegi(a)])).toEqual([ad]);
  });
});

describe('5089 rota dosyası: okuma', () => {
  it('boş istasyon ve süre katalogdan gelir ve işaretlenir; katalogda yoksa boş kalır, kapalı istasyon gelmez', async () => {
    const s = await adimla([TOR, { Operasyon: 'FRZ' }, { Operasyon: 'ESK' }, { ...TOR, Makine: 'MK-1', 'Hazırlık (dk)': 0, 'İşlem (dk)': 2 }, { ...TOR, 'Ayar (dk)': 15 }]);
    expect(s.hatalar).toEqual([]);
    expect(s.adimlar.map((a) => [a.stationId, a.machineId, a.setup, a.proc])).toEqual([['5', null, 25, 4], [null, null, null, null], [null, null, 25, 4], ['6', '8', 0, 2], ['5', null, 15, 4]]);
    expect(s.adimlar.map((a) => [...(s.katalogdan.get(a.id) ?? [])])).toEqual([['istasyon', 'hazirlik', 'islem'], [], ['hazirlik', 'islem'], [], ['istasyon', 'islem']]);
    // Yalnız ayar yazılınca hazırlığa sıfır uydurulmaz.
    expect([s.adimlar[4]!.hazirlik, s.adimlar[4]!.ayarDk]).toEqual([null, 15]);
    expect(s.adimlar[0]!.name).toBe('İş TOR');
    expect(s.adimlar[0]!.dep).toBe('bagimli');
  });

  it.each<[string, Hucreler, string]>([
    ['bilinmeyen operasyon', { Operasyon: 'YOK' }, 'Operasyon: "YOK" listede yok; listeden seçin.'],
    ['kapalı operasyon', { Operasyon: 'KPL' }, 'Operasyon: "KPL" listede yok; listeden seçin.'],
    ['kapalı istasyon', { ...TOR, 'İstasyon': 'IST-KAPALI' }, 'İstasyon: "IST-KAPALI" listede yok; listeden seçin.'],
    ['başka istasyonun makinesi', { ...TOR, 'İstasyon': 'IST-1', Makine: 'MK-1' }, 'Makine bu istasyonda değil.'],
    ['operasyonsuz satır', { 'İşlem (dk)': 3 }, 'Operasyon zorunlu.'],
    ['eksi süre', { ...TOR, 'Hazırlık (dk)': -1 }, 'Hazırlık -1 dk olamaz; 0 ya da büyük, en çok 99.999 yazılır. Bilinmiyorsa boş bırakın.'],
    ['sıfır işlem', { ...TOR, 'İşlem (dk)': 0 }, "İşlem 0 dk olamaz; 0'dan büyük, en çok 99.999 yazılır. Bilinmiyorsa boş bırakın."],
    ['sıfır bekleme', { ...TOR, 'Bekleme (dk)': 0 }, "Bekleme 0 dk olamaz; 0'dan büyük, en çok 99.999 yazılır. Bilinmiyorsa boş bırakın."],
    ['çok uzun süre', { ...TOR, 'İşlem (dk)': 100000 }, "İşlem 100.000 dk olamaz; 0'dan büyük, en çok 99.999 yazılır. Bilinmiyorsa boş bırakın."],
    ['işlemsiz değişim', { ...TOR, 'Değişim (dk)': 1 }, 'Değişim süresi yazılınca işlem süresi de yazılır.'],
    ['fire sınırı', { ...TOR, 'Fire (%)': 95.1 }, 'Fire 0 ile 95 arasında olmalı.'],
    ['çevrimde parça sınırı', { ...TOR, 'Çevrimde parça': 1001 }, 'Çevrimde parça 1 ile 1000 arasında tam sayı olmalı.'],
    ['uzun ad', { ...TOR, 'Adım adı': 'x'.repeat(81) }, 'Adım adı: en çok 80 karakter.'],
    ['adetsiz örtülü', { ...TOR, 'Bağımlılık': 'Örtülü' }, 'Örtülü adımda "Kaç adet çıkınca" tam sayı yazılmalı.'],
    ['örtülü olmayan adımda adet', { ...TOR, 'Kaç adet çıkınca': 5 }, '"Kaç adet çıkınca" yalnız örtülü adımda yazılır.'],
    ['fasonda süre', { Operasyon: 'FSN', Fason: 'Evet', 'İşlem (dk)': 5 }, 'Fason adımda istasyon, makine ve süre yazılmaz; yalnız firma ve termin yazılır.'],
    ['fasonda istasyon', { Operasyon: 'FSN', 'Fason firma': 'FF-1', 'İstasyon': 'IST-1' }, 'Fason adımda istasyon, makine ve süre yazılmaz; yalnız firma ve termin yazılır.'],
    ['fason hayır iken termin', { ...TOR, Fason: 'Hayır', 'Fason termin (gün)': 3 }, 'Fason "Hayır" iken firma ve termin yazılmaz.'],
    ['termin sınırı', { Operasyon: 'FSN', 'Fason termin (gün)': 366 }, 'Termin 1 ile 365 arasında tam gün olmalı.'],
    ['tarihe dönmüş süre', { ...TOR, 'İşlem (dk)': new Date(Date.UTC(2026, 4, 1)) }, 'İşlem (dk): sayı olmalı.'],
  ])('%s satır hatasıdır ve hiçbir adım alınmaz', async (_ad, satir, ileti) => {
    const s = await adimla([TOR, satir]);
    expect(s.hatalar).toEqual([{ yer: 'Rota adımları, 3. satır', metin: ileti }]);
    expect(s.adimlar).toEqual([]);
  });

  it('sınırın içi geçer; ondalık virgül, nokta ve formül sonucu okunur; firmasız fason geçerlidir', async () => {
    const s = await adimla([
      { ...TOR, 'Adım adı': 'x'.repeat(80), 'Hazırlık (dk)': 0, 'İşlem (dk)': '1,5', 'Değişim (dk)': 0, 'Fire (%)': 95, 'Çevrimde parça': 1000 },
      { ...TOR, 'İşlem (dk)': '1.5', 'Bağımlılık': 'Bağımsız' }, { ...TOR, 'İşlem (dk)': { formula: '1+1', result: 2 } }, { Operasyon: 'FSN', 'Fason termin (gün)': 365 },
    ]);
    expect(s.hatalar).toEqual([]);
    expect(s.adimlar.map((a) => a.proc)).toEqual([1.5, 1.5, 2, s.adimlar[3]!.proc]);
    expect(s.adimlar[0]).toMatchObject({ hazirlik: 0, setup: 0, chg: 0, cycle: 1.5, rejectPct: 95, cevrimdeParca: 1000 });
    expect(s.adimlar[3]).toMatchObject({ fason: true, fasonId: null, terminGun: 365, stationId: null });
  });

  it('adımsız dosya ve 60 adımı aşan dosya alınmaz', async () => {
    expect((await adimla([])).hatalar[0]?.metin).toMatch(/okunacak satır bulunamadı/);
    expect((await adimla([], [{ 'Kaçıncı adım': 1, Malzeme: 'HM-1', 'Miktar (1 ürün için)': 1 }])).hatalar[0]?.metin).toBe('Adım yok.');
    expect((await adimla(Array.from({ length: 60 }, () => TOR))).adimlar).toHaveLength(60);
    expect((await adimla(Array.from({ length: 61 }, () => TOR))).hatalar[0]?.metin).toBe('En çok 60 adım yüklenir.');
  });
});

describe('5089 rota dosyası: giren malzemeler', () => {
  const giren = (adim: number, malzeme = 'HM-1', miktar: ExcelJS.CellValue = 2) => ({ 'Kaçıncı adım': adim, Malzeme: malzeme, 'Miktar (1 ürün için)': miktar });
  it('malzeme adımın sırasına bağlanır; aradaki boş satır sırayı kaydırmaz, gizli satır da okunur', async () => {
    const s = await adimla([TOR, {}, { Operasyon: 'FRZ', 'Adım adı': 'ikinci' }], [giren(2), {}, giren(1, 'HM-2')], (wb) => { wb.getWorksheet(ADIM_SAYFASI)!.getRow(4).hidden = true; });
    expect(s.hatalar).toEqual([]);
    expect(s.adimlar.map((a) => [a.seq, a.ins.map((x) => x.itemId)])).toEqual([[10, ['13']], [20, ['12']]]);
  });

  it.each<[string, Hucreler[], string]>([
    ['olmayan adım', [giren(2)], '2. satır|2. adım yok; dosyada 1 adım var.'],
    ['ürünün kendisi', [giren(1, 'MM-1')], '2. satır|Malzeme: "MM-1" listede yok; listeden seçin.'],
    ['kapalı malzeme', [giren(1, 'HM-KAPALI')], '2. satır|Malzeme: "HM-KAPALI" listede yok; listeden seçin.'],
    ['aynı malzeme iki kez', [giren(1), giren(1)], '3. satır|Bu malzeme aynı adımda ikinci kez yazılmış.'],
    ['sıfır miktar', [giren(1, 'HM-1', 0)], '2. satır|Miktar sıfırdan büyük olmalı.'],
    ['miktarsız', [giren(1, 'HM-1', null)], '2. satır|Miktar (1 ürün için) zorunlu.'],
    ['kesirli adım', [giren(1.5)], '2. satır|Kaçıncı adım 1, 2, 3 gibi yazılmalı.'],
  ])('%s hatadır', async (_ad, malzemeler, beklenen) => {
    const s = await adimla([TOR], malzemeler);
    expect(s.hatalar.map((h) => `${h.yer}|${h.metin}`)).toEqual([`Giren malzemeler, ${beklenen}`]);
    expect(s.adimlar).toEqual([]);
  });

  it('şablona yüklenirken malzeme sayfası okunmaz, hatası da durdurmaz', async () => {
    const s = await adimla([TOR], [giren(9)], undefined, null);
    expect(s.hatalar).toEqual([]);
    expect([s.adimlar[0]!.ins, s.malzemeSayisi]).toEqual([[], 0]);
  });
});

const girenle = (itemId: string) => ({ itemId, qty: 2, scrap: 0 });
describe('5089 rota dosyası: şablonla alışveriş', () => {
  it('rotadan inen dosya şablona, şablondan inen dosya ürüne yüklenince değerler aynıdır', async () => {
    const l: Adim[] = [
      adimOrnegi({ opId: '1', stationId: '5', hazirlik: 10, ayarli: true, ayarDk: 20, setup: 30, proc: 4.5, chg: 0.5, cycle: 5, ins: [{ itemId: '12', qty: 1, scrap: 0 }] }),
      adimOrnegi({ id: 'b', seq: 20, opNo: 20, opId: '2', stationId: '6', machineId: '8', hazirlik: 5, ayarli: false, ayarDk: null, setup: 5, proc: 2, cycle: 2, dep: 'ortulu', depQty: 3, ins: [] }),
    ];
    const sablona = await oku(await dosyasi(l), null);
    const deger = sablona.adimlar.map((a) => sablonaYazilacak(a, sablona.katalogdan.get(a.id) ?? new Set()));
    expect(deger.map((d) => [d.istasyonId, d.makineId, d.hazirlikDk, d.ayarDk, d.islemSuresiDk, d.degisimSuresiDk, d.bagimlilik, d.devirAdedi]))
      .toEqual([[5, null, 10, 20, 4.5, 0.5, null, null], [null, 8, 5, null, 2, null, 'akisli', 3]]);
    const geri = await oku(await dosyasi(sablona.adimlar));
    expect(geri.adimlar.map((a) => sablonaYazilacak(a, geri.katalogdan.get(a.id) ?? new Set()))).toEqual(deger);
  });
  it('kullanımda olmayan makine ve firma dolu dosyada boş kalır; indirmeden önce yazar', () => {
    expect(dosyadaOlmayanlar([adimOrnegi({ machineId: '99' }), adimOrnegi({ id: 'b', fason: true, fasonId: '98' })], D)).toEqual(['kullanımda olmayan makine', 'kullanımda olmayan fason firma']);
    expect(dosyadaOlmayanlar([adimOrnegi({ machineId: '8' })], D)).toEqual([]);
  });
  it('kullanımda ya da listede olmayan giren malzeme indirmeden önce yazar; dosya kalan malzemeyle geri yüklenir', async () => {
    for (const yok of ['14', '97']) {
      const l = [adimOrnegi({ opId: '1', stationId: '5', ins: [girenle('12'), girenle(yok)] })];
      expect(dosyadaOlmayanlar(l, D)).toEqual(['kullanımda ya da listede olmayan giren malzeme']);
      const s = await oku(await dosyasi(l));
      expect(s.hatalar).toEqual([]);
      expect(s.adimlar[0]!.ins.map((x) => x.itemId)).toEqual(['12']);
    }
    expect(dosyadaOlmayanlar([adimOrnegi({ ins: [girenle('12')] })], D)).toEqual([]);
  });
  it('fasonda çevrimde parça ve bir adımda 30 malzemeden fazlası reddedilir', async () => {
    expect((await adimla([{ Operasyon: 'FSN', Fason: 'Evet', 'Çevrimde parça': 2 }])).hatalar[0]?.metin).toMatch(/^Fason adımda/);
    const cok = Array.from({ length: 31 }, (_, i) => madde(String(100 + i), `HM-C${String(i)}`));
    const genis = { ...D, items: cok } as unknown as RrDurumu;
    const yaz = async (n: number) => oku(await dosyasi([adimOrnegi({ opId: '1', stationId: '5', ins: cok.slice(0, n).map((m) => girenle(m.id)) })], genis), '11', genis);
    expect((await yaz(30)).adimlar[0]?.ins).toHaveLength(30);
    expect((await yaz(31)).hatalar).toEqual([{ yer: 'Giren malzemeler, 32. satır', metin: 'Bir adıma en çok 30 malzeme girer.' }]);
  });
});

describe('5089 rota dosyası: sütunlar ve eski dosya', () => {
  const sutun = (wb: ExcelJS.Workbook, sayfa: string, ad: string) => (wb.getWorksheet(sayfa)!.getRow(1).values as unknown[]).findIndex((x) => typeof x === 'string' && x.replace(' *', '') === ad);
  it('silinen ya da adı değişen sütunla dosya bütünüyle reddedilir', async () => {
    const s = await adimla([{ ...TOR, 'Bekleme (dk)': 5 }], [], (wb) => { wb.getWorksheet(ADIM_SAYFASI)!.getCell(1, sutun(wb, ADIM_SAYFASI, 'Bekleme (dk)')).value = 'Bekleme'; });
    expect(s).toMatchObject({ adimlar: [], hatalar: [{ yer: 'Dosya', metin: '"Rota adımları" sayfasında "Bekleme (dk)" başlığı yok. Dosyayı yeniden indirin.' }] });
    const m = await adimla([TOR], [], (wb) => { wb.removeWorksheet(wb.getWorksheet(MALZEME_SAYFASI)!.id); });
    expect(m.hatalar[0]?.metin).toMatch(/^"Giren malzemeler" sayfasında/);
  });

  it('sütunun yeri değişebilir', async () => {
    const s = await adimla([{ Operasyon: 'FRZ', 'Adım adı': 'Kanal' }], [], (wb) => {
      const ws = wb.getWorksheet(ADIM_SAYFASI)!;
      for (const r of [1, 2]) { const a = ws.getCell(r, 1).value; ws.getCell(r, 1).value = ws.getCell(r, 2).value; ws.getCell(r, 2).value = a; }
    });
    expect(s.adimlar.map((a) => [a.opId, a.name])).toEqual([['2', 'Kanal']]);
  });

  it('indirildikten sonra kapanan istasyon hata verir', async () => {
    const f = await dosyasi([adimOrnegi({ opId: '1', stationId: '6', ins: [] })]);
    const kapali = { ...D, stations: D.stations!.map((x) => (x.id === '6' ? { ...x, aktif: false } : x)) };
    expect((await oku(f, '11', kapali)).hatalar[0]?.metin).toMatch(/^İstasyon: "IST-2.*" listede yok/);
  });

  it('kılavuz sayfası kayıt güncellemeden söz etmez', async () => {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await sablonYaz(rotaDosyasiTanimi(D)));
    const metin = wb.worksheets[0]!.getColumn(1).values.join('\n');
    expect(metin).toContain('Tek hatalı satır varsa hiçbir adım alınmaz');
    expect(metin).not.toContain('güncellemedir');
  });
});
