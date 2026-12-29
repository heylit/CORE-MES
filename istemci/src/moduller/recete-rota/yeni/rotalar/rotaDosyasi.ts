// Tek rotalık Excel dosyası (5089): rota adımları ve giren malzemeler. Aynı dosya ürün rotasına ya da şablona yüklenir; çok ürünlü
// güncelleme excel.ts'tedir. Satır sırası adım sırasıdır; boş istasyon ve süre operasyon kataloğundan gelir, sıfır uydurulmaz.
import { basligiSadele, planKur, sayfaTanimi, type Deger, type ExcelTanimi, type SayfaSatirlari } from '../../../../ortak/excel/kurallar.ts';
import { dalliMi } from '#paylasilan/sozlesme/rota-dal-kurali.ts';
import type { RrDurumu } from '../veri.ts';
import type { KatalogAlani, KatalogAlanlari } from './AdimOzeti.tsx';
import {
  BAGIMLILIK_SIRASI, cevrimToplami, fasonaCevir, fasonMu, hazirlikBolumu, hazirlikYaz, sirali, yeniAdim, yenidenNumarala, type Adim, type Bagimlilik,
} from './kurallar.ts';

export const ADIM_SAYFASI = 'Rota adımları';
export const MALZEME_SAYFASI = 'Giren malzemeler';
// Sahibinin sınırları (sozlesme/rota.ts); aşanı sunucu da reddeder.
const AZAMI_ADIM = 60;
const AZAMI_BILESEN = 30;
const AZAMI_TERMIN_GUN = 365;
const SURE_SINIRI = 99_999;
const BAG_SECENEGI: Readonly<Record<Bagimlilik, { kod: string; ad: string }>> = {
  bagimli: { kod: 'Bağımlı', ad: 'önceki adım bitince başlar' },
  ortulu: { kod: 'Örtülü', ad: 'önceki adımdan belli adet çıkınca başlar' },
  bagimsiz: { kod: 'Bağımsız', ad: 'önceki adımı beklemez' },
};

type Satir = Record<string, Deger | null>;
const bagKodu = (k: Deger | undefined): Bagimlilik => BAGIMLILIK_SIRASI.find((x) => BAG_SECENEGI[x].kod === k) ?? 'bagimli';
const sayi = (v: Deger | undefined): number | null => (typeof v === 'number' ? v : null);
const doluMu = (d: Readonly<Record<string, Deger>>, ...alanlar: string[]): boolean => alanlar.some((a) => d[a] !== undefined);

// Firma ya da termin yazılı satır da fasondur; firmasız fason "Fason" sütunuyla seçilir.
const fasonSatiri = (d: Readonly<Record<string, Deger>>): boolean => d['dis'] === true || doluMu(d, 'fason', 'termin');

function adimHatasi(d: Readonly<Record<string, Deger>>, istasyonu: (makine: string) => string | null): string | null {
  const sureler: [string, string][] = [['hazirlik', 'Hazırlık'], ['ayar', 'Ayar'], ['islem', 'İşlem'], ['degisim', 'Değişim'], ['bekleme', 'Bekleme']];
  for (const [a, ad] of sureler) {
    const n = sayi(d[a]);
    const sifirOlmaz = a === 'islem' || a === 'bekleme';
    if (n !== null && (n < 0 || n > SURE_SINIRI || (n === 0 && sifirOlmaz))) {
      return `${ad} ${n.toLocaleString('tr-TR')} dk olamaz; ${sifirOlmaz ? '0\'dan büyük' : '0 ya da büyük'}, en çok 99.999 yazılır. Bilinmiyorsa boş bırakın.`;
    }
  }
  if (sayi(d['degisim']) !== null && sayi(d['islem']) === null) return 'Değişim süresi yazılınca işlem süresi de yazılır.';
  const fire = sayi(d['fire']);
  if (fire !== null && (fire < 0 || fire > 95)) return 'Fire 0 ile 95 arasında olmalı.';
  const parca = sayi(d['cevrimdeParca']);
  if (parca !== null && (!Number.isInteger(parca) || parca < 1 || parca > 1000)) return 'Çevrimde parça 1 ile 1000 arasında tam sayı olmalı.';
  const adet = sayi(d['devir']);
  const ortulu = bagKodu(d['bagimlilik']) === 'ortulu';
  if (ortulu && (adet === null || !Number.isInteger(adet) || adet < 1)) return 'Örtülü adımda "Kaç adet çıkınca" tam sayı yazılmalı.';
  if (!ortulu && adet !== null) return '"Kaç adet çıkınca" yalnız örtülü adımda yazılır.';
  const termin = sayi(d['termin']);
  if (termin !== null && (!Number.isInteger(termin) || termin < 1 || termin > AZAMI_TERMIN_GUN)) return `Termin 1 ile ${String(AZAMI_TERMIN_GUN)} arasında tam gün olmalı.`;
  if (d['dis'] === false && doluMu(d, 'fason', 'termin')) return 'Fason "Hayır" iken firma ve termin yazılmaz.';
  if (fasonSatiri(d)) {
    if (doluMu(d, 'istasyon', 'makine', 'hazirlik', 'ayar', 'islem', 'degisim', 'cevrimdeParca')) return 'Fason adımda istasyon, makine ve süre yazılmaz; yalnız firma ve termin yazılır.';
  } else if (typeof d['makine'] === 'string' && typeof d['istasyon'] === 'string' && istasyonu(d['makine']) !== d['istasyon']) return 'Makine bu istasyonda değil.';
  return null;
}

const adimSatiri = (a: Adim, kod: { op: (id: string) => string | null; ist: (id: string) => string | null; mak: (id: string) => string | null; firma: (id: string) => string | null }): Satir => {
  const h = hazirlikBolumu(a);
  const fason = fasonMu(a);
  return {
    operasyon: kod.op(a.opId), ad: a.name, istasyon: fason || a.stationId === null ? null : kod.ist(a.stationId), makine: fason || a.machineId === null ? null : kod.mak(a.machineId),
    dis: fason ? true : null, fason: a.fasonId === null ? null : kod.firma(a.fasonId), termin: fason ? a.terminGun : null,
    hazirlik: fason ? null : h.hazirlik, ayar: fason ? null : h.ayarDk, islem: fason ? null : a.proc, degisim: fason ? null : a.chg, bekleme: a.beklemeDk ?? null,
    bagimlilik: BAG_SECENEGI[a.dep].kod, devir: a.dep === 'ortulu' ? a.depQty ?? 1 : null, fire: a.rejectPct > 0 ? a.rejectPct : null,
    cevrimdeParca: fason || (a.cevrimdeParca ?? 1) === 1 ? null : a.cevrimdeParca ?? null,
  };
};

// Dosyada seçilebilen giren malzemeler. Rotada olup burada bulunmayan malzeme dolu dosyaya yazılmaz; indirmeden önce söylenir.
const girebilenler = (items: RrDurumu['items'] | undefined) => (items ?? []).filter((m) => m.aktif && m.girdiOlabilir && m.code !== null);

// Listeler yalnız kullanımdaki kayıtlardandır. `adimlar` dolu indirmenin satırlarıdır.
export function rotaDosyasiTanimi(d: RrDurumu, adimlar: readonly Adim[] = [], urunId: string | null = null): ExcelTanimi {
  const kodu = (l: readonly { id: string; code: string | null }[] | null | undefined) => { const m = new Map((l ?? []).map((x) => [x.id, x.code])); return (id: string) => m.get(id) ?? null; };
  const secenekler = (l: readonly { code: string | null; name: string }[] | null | undefined) => (l ?? []).flatMap((x) => (x.code === null ? [] : [{ kod: x.code, ad: x.name }]));
  const istKodu = kodu(d.stations);
  const makineler = new Map((d.machines ?? []).map((m) => [m.code, m.stationId]));
  const malKodu = kodu(d.items);
  const giren = new Set(girebilenler(d.items).map((m) => m.id));
  const l = sirali(adimlar);
  return {
    ad: 'rota', baslik: 'Rota',
    genelKilavuz: [
      'Başlığında * olan sütun zorunludur. Seçim sütunlarında hücredeki açılır listeden seçin; ondalık virgülle yazılır.',
      'Yükleyince önce önizleme görünür. Tek hatalı satır varsa hiçbir adım alınmaz; hatalar satır numarasıyla yazar.',
      'Sayfa adlarını ve başlıkları değiştirmeyin, sütun silmeyin.',
    ],
    kilavuz: [
      '"Rota adımları" sayfasında her satır bir adımdır; satır sırası adım sırasıdır. Yalnız operasyon zorunludur.',
      'İstasyon, hazırlık ve işlem boşsa operasyon kataloğundaki değer gelir. Süreler dakikadır; işlem ve değişim bir çevrim içindir.',
      'Bağımlılık boşsa adım bağımlıdır (önceki bitince başlar). Örtülü adımda "Kaç adet çıkınca" da yazılır.',
      'Fason adımda yalnız firma ve termin (gün) yazılır.',
      '"Giren malzemeler" sayfasında malzemenin girdiği adım, adımın sırasıyla yazılır (1, 2, 3; başlık ve boş satır sayılmaz). Miktar bir ürün içindir. Şablona yüklenince bu sayfa alınmaz.',
      'Dal, alternatif makine, talimat ve ekipman dosyada yoktur; yükledikten sonra ekranda girilir.',
    ],
    sayfalar: [sayfaTanimi<Adim>({
      ad: ADIM_SAYFASI, kayitTuru: 'rota adımı', anahtarSutun: '', kayitlar: l, anahtar: (a) => a.id,
      satir: (a) => adimSatiri(a, { op: kodu(d.opdefs), ist: istKodu, mak: kodu(d.machines), firma: kodu(d.fasonFirms) }),
      denetle: (v) => adimHatasi(v, (m) => { const s = makineler.get(m) ?? null; return s === null ? null : istKodu(s); }),
      sutunlar: [
        { anahtar: 'operasyon', baslik: 'Operasyon', tur: 'liste', zorunlu: true, liste: secenekler(d.opdefs?.filter((o) => o.aktif)), genislik: 28 },
        { anahtar: 'ad', baslik: 'Adım adı', tur: 'metin', enUzun: 80, not: 'Boşsa operasyonun adı.', genislik: 28 },
        { anahtar: 'istasyon', baslik: 'İstasyon', tur: 'liste', liste: secenekler(d.stations?.filter((s) => s.aktif)), not: 'Boşsa katalogdan ya da makineden.', genislik: 26 },
        { anahtar: 'makine', baslik: 'Makine', tur: 'liste', liste: secenekler(d.machines?.filter((m) => m.aktif)), genislik: 26 },
        { anahtar: 'hazirlik', baslik: 'Hazırlık (dk)', tur: 'sayi', not: 'Hazırlık ve ayar boşsa katalogdan.' },
        { anahtar: 'ayar', baslik: 'Ayar (dk)', tur: 'sayi' },
        { anahtar: 'islem', baslik: 'İşlem (dk)', tur: 'sayi', not: 'Boşsa katalogdan.' },
        { anahtar: 'degisim', baslik: 'Değişim (dk)', tur: 'sayi' },
        { anahtar: 'bekleme', baslik: 'Bekleme (dk)', tur: 'sayi' },
        { anahtar: 'bagimlilik', baslik: 'Bağımlılık', tur: 'liste', liste: BAGIMLILIK_SIRASI.map((x) => BAG_SECENEGI[x]), not: 'Boşsa bağımlı.', genislik: 34 },
        { anahtar: 'devir', baslik: 'Kaç adet çıkınca', tur: 'sayi', not: 'Yalnız örtülü adımda.' },
        { anahtar: 'fire', baslik: 'Fire (%)', tur: 'sayi' },
        { anahtar: 'cevrimdeParca', baslik: 'Çevrimde parça', tur: 'sayi', not: 'Boşsa 1.' },
        { anahtar: 'dis', baslik: 'Fason', tur: 'evet-hayir', not: 'Firma belli değilse yalnız bunu seçin.' },
        { anahtar: 'fason', baslik: 'Fason firma', tur: 'liste', liste: secenekler(d.fasonFirms), genislik: 28 },
        { anahtar: 'termin', baslik: 'Fason termin (gün)', tur: 'sayi' },
      ],
    }), sayfaTanimi<{ sira: number; id: string; qty: number; scrap: number }>({
      ad: MALZEME_SAYFASI, kayitTuru: 'giren malzeme', anahtarSutun: '', anahtar: (k) => `${String(k.sira)}-${k.id}`,
      kayitlar: l.flatMap((a, i) => a.ins.filter((x) => giren.has(x.itemId)).map((x) => ({ sira: i + 1, id: x.itemId, qty: x.qty, scrap: x.scrap }))),
      satir: (k) => ({ adim: k.sira, malzeme: malKodu(k.id), miktar: k.qty, fire: k.scrap > 0 ? k.scrap : null }),
      denetle: (v) => {
        const [n, m, f] = [sayi(v['adim']), sayi(v['miktar']), sayi(v['fire'])];
        if (n === null || !Number.isInteger(n) || n < 1) return 'Kaçıncı adım 1, 2, 3 gibi yazılmalı.';
        if (m === null || m <= 0) return 'Miktar sıfırdan büyük olmalı.';
        return f !== null && (f < 0 || f > 95) ? 'Fire 0 ile 95 arasında olmalı.' : null;
      },
      sutunlar: [
        { anahtar: 'adim', baslik: 'Kaçıncı adım', tur: 'sayi', zorunlu: true },
        { anahtar: 'malzeme', baslik: 'Malzeme', tur: 'liste', zorunlu: true, liste: secenekler(girebilenler(d.items).filter((m) => m.id !== urunId)), genislik: 40 },
        { anahtar: 'miktar', baslik: 'Miktar (1 ürün için)', tur: 'sayi', zorunlu: true },
        { anahtar: 'fire', baslik: 'Fire (%)', tur: 'sayi' },
      ],
    })],
  };
}

// Dallı rota dosyaya düz iner ve geri yüklenince adet ile malzeme ihtiyacı değişirdi: dolu indirilmez (Risk R7).
export const dolusuIner = (l: readonly Adim[]): boolean => l.length > 0 && !dalliMi(l.map((a) => ({ dal: a.dal ?? null, birlesen: a.birlesen ?? [] })));

// Dosyanın taşımadığı ve bu rotada dolu olan bilgiler; dolu indirmeden önce yazılır.
export function dosyadaOlmayanlar(l: readonly Adim[], d: Pick<RrDurumu, 'machines' | 'fasonFirms' | 'items'> | null = null): string[] {
  const kapali = (liste: readonly { id: string }[] | null | undefined, id: string | null): boolean => id !== null && liste !== null && liste !== undefined && !liste.some((x) => x.id === id);
  const biri = (f: (a: Adim) => boolean) => l.some(f);
  return [
    ...(biri((a) => (a.dal ?? null) !== null || (a.birlesen ?? []).length > 0) ? ['dallar'] : []),
    ...(biri((a) => a.alts.length + a.digerAdaylar.length > 0) ? ['alternatif makine ve istasyon'] : []),
    ...(biri((a) => a.ayarli === true && (a.ayarDk ?? null) === null) ? ['süresi yazılmamış ayar'] : []),
    ...(biri((a) => (a.girisYeriId ?? null) !== null || (a.cikisYeriId ?? null) !== null) ? ['giriş ve çıkış yeri'] : []),
    ...(d !== null && biri((a) => !fasonMu(a) && kapali(d.machines, a.machineId)) ? ['kullanımda olmayan makine'] : []),
    ...(d !== null && biri((a) => kapali(d.fasonFirms, a.fasonId)) ? ['kullanımda olmayan fason firma'] : []),
    ...(d !== null && biri((a) => a.ins.some((x) => !girebilenler(d.items).some((m) => m.id === x.itemId))) ? ['kullanımda ya da listede olmayan giren malzeme'] : []),
    ...(biri((a) => a.kisiId !== null) ? ['adımı yapan kişi'] : []),
    ...(biri((a) => a.outs.length > 0) ? ['yan ürün'] : []),
    ...(biri((a) => (a.ciktiId ?? null) !== null) ? ['ara çıktı'] : []),
    ...(biri((a) => a.kontrolDisi === true && a.muayene == null) ? ['dış kontrol'] : []),
    ...(biri((a) => a.muayene != null) ? ['kaynağında muayene seçimleri'] : []),
    ...(biri((a) => (a.ilkParca ?? 'yok') !== 'yok' || (fasonMu(a) && ((a.donusKontrolu ?? null) !== null || (a.kontrolBeklemeGun ?? null) !== null || (a.kontrolTuru ?? 'gkk') !== 'gkk'))) ? ['kontrol seçimleri'] : []),
    ...(biri((a) => a.split === 'bol' || !a.resetup) ? ['makine kullanımı'] : []),
  ];
}

export interface DosyaHatasi { yer: string; metin: string }
// `katalogdan`: adım kimliğine göre dosyada boş olup katalogdan dolan alanlar.
export interface RotaDosyasiSonucu { adimlar: Adim[]; hatalar: DosyaHatasi[]; malzemeSayisi: number; katalogdan: ReadonlyMap<string, KatalogAlanlari> }

// Silinen ya da adı değişen sütun boş hücre gibi okunup sessizce kaybolmasın: dosya bütünüyle reddedilir. Sütunun yeri değişebilir.
function eksikBaslik(s: ExcelTanimi['sayfalar'][number], satirlar: SayfaSatirlari[string] | undefined): string[] {
  const var_ = new Set((satirlar?.[0]?.hucreler ?? []).map((h) => (typeof h === 'string' ? basligiSadele(h) : '')));
  const c = s.sutunlar.find((x) => !var_.has(x.baslik));
  return c === undefined ? [] : [`"${s.ad}" sayfasında "${c.baslik}" başlığı yok. Dosyayı yeniden indirin.`];
}

// Okunan dosya adımlara çevrilir; tek hata varsa adım dönmez. `malzeme` false: şablon, giren malzemeler alınmaz ve denetlenmez.
export function rotaDosyasiniCoz(d: RrDurumu, sayfalar: SayfaSatirlari, { urunId, malzeme }: { urunId: string | null; malzeme: boolean }, kimlik: () => string): RotaDosyasiSonucu {
  const tanim = rotaDosyasiTanimi(d, [], urunId);
  const okunacak = malzeme ? tanim.sayfalar : tanim.sayfalar.slice(0, 1);
  const eksik = okunacak.flatMap((s) => eksikBaslik(s, sayfalar[s.ad]))[0];
  const { plan, uyari } = eksik === undefined ? planKur(tanim, Object.fromEntries(okunacak.map((s) => [s.ad, sayfalar[s.ad] ?? []]))) : { plan: [], uyari: eksik };
  if (uyari !== null) return { adimlar: [], hatalar: [{ yer: 'Dosya', metin: uyari }], malzemeSayisi: 0, katalogdan: new Map() };
  const hatalar = plan.flatMap((p) => p.hatalar.map((metin) => ({ yer: `${p.sayfa}, ${String(p.satir)}. satır`, metin })));
  const satirlar = plan.filter((p) => p.sayfa === ADIM_SAYFASI);
  const girenler = plan.filter((p) => p.sayfa === MALZEME_SAYFASI);
  if (satirlar.length === 0) hatalar.push({ yer: ADIM_SAYFASI, metin: 'Adım yok.' });
  if (satirlar.length > AZAMI_ADIM) hatalar.push({ yer: ADIM_SAYFASI, metin: `En çok ${String(AZAMI_ADIM)} adım yüklenir.` });
  const bul = <T extends { code: string | null }>(l: readonly T[] | null | undefined, k: Deger | undefined): T | undefined => (k === undefined ? undefined : (l ?? []).find((x) => x.code === k));
  const katalogdan = new Map<string, KatalogAlanlari>();
  const acikIstasyon = new Set((d.stations ?? []).filter((x) => x.aktif).map((x) => x.id));
  const adimlar = satirlar.map(({ degerler: v }): Adim => {
    const op = bul(d.opdefs?.filter((o) => o.aktif), v['operasyon']);
    const makine = bul(d.machines, v['makine']);
    const istasyon = bul(d.stations, v['istasyon'])?.id ?? makine?.stationId ?? null;
    let a: Adim = yeniAdim(op, kimlik());
    // Sunucu yeni adımda kapalı istasyonu reddeder: katalogun kapalı istasyonu gelmez.
    if (a.stationId !== null && !acikIstasyon.has(a.stationId)) a = { ...a, stationId: null };
    a = {
      ...a, ...(typeof v['ad'] === 'string' ? { name: v['ad'] } : {}), ...(istasyon === null ? {} : { stationId: istasyon }), machineId: makine?.id ?? null,
      dep: bagKodu(v['bagimlilik']), depQty: sayi(v['devir']) ?? 1, rejectPct: sayi(v['fire']) ?? 0, beklemeDk: sayi(v['bekleme']), cevrimdeParca: sayi(v['cevrimdeParca']) ?? 1,
    };
    if (fasonSatiri(v)) return { ...fasonaCevir(a, bul(d.fasonFirms, v['fason'])?.id ?? null, op, true), terminGun: sayi(v['termin']) };
    const bos: KatalogAlani[] = [
      ...(istasyon === null && a.stationId !== null ? ['istasyon' as const] : []),
      ...(!doluMu(v, 'hazirlik', 'ayar') && a.setup !== null ? ['hazirlik' as const] : []),
      ...(!doluMu(v, 'islem') && a.proc !== null ? ['islem' as const] : []),
    ];
    if (bos.length > 0) katalogdan.set(a.id, new Set(bos));
    if (doluMu(v, 'hazirlik', 'ayar')) a = hazirlikYaz(a, { hazirlik: sayi(v['hazirlik']), ayarli: v['ayar'] !== undefined, ayarDk: sayi(v['ayar']) });
    const islem = sayi(v['islem']);
    return islem === null ? a : { ...a, proc: islem, chg: sayi(v['degisim']), cycle: cevrimToplami(islem, sayi(v['degisim'])) };
  });
  const gorulen = new Set<string>();
  for (const { satir, degerler: v, hatalar: h } of girenler) {
    if (h.length > 0) continue;
    const yer = `${MALZEME_SAYFASI}, ${String(satir)}. satır`;
    const no = sayi(v['adim']) ?? 0;
    const a = adimlar[no - 1];
    const m = bul(d.items, v['malzeme']);
    const anahtar = `${String(no)}-${m?.id ?? ''}`;
    if (!a || !m) hatalar.push({ yer, metin: `${String(no)}. adım yok; dosyada ${String(adimlar.length)} adım var.` });
    else if (gorulen.has(anahtar)) hatalar.push({ yer, metin: 'Bu malzeme aynı adımda ikinci kez yazılmış.' });
    else if (a.ins.length >= AZAMI_BILESEN) hatalar.push({ yer, metin: `Bir adıma en çok ${String(AZAMI_BILESEN)} malzeme girer.` });
    else a.ins = [...a.ins, { itemId: m.id, qty: sayi(v['miktar']) ?? 0, scrap: sayi(v['fire']) ?? 0 }];
    gorulen.add(anahtar);
  }
  return hatalar.length > 0 ? { adimlar: [], hatalar, malzemeSayisi: 0, katalogdan: new Map() } : { adimlar: yenidenNumarala(adimlar), hatalar, malzemeSayisi: girenler.length, katalogdan };
}
