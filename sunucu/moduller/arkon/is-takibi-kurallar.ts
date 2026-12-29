import type { TakipAdimDurumu, TakipEylemi, TakipMalzemesi, TakipSutunu } from '#paylasilan/sozlesme/is-takibi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

// 4705: operatörün iş panosunun kuralları (saf). Sayılar terminalin tüpleriyle aynı tanımdadır; servis girdileri sahibi modüllerden toplar.

// İşin yeri: saha ataması plandan, plan rotadan önce gelir; bölünmüş işte birden çok kaynak olur.
export interface IsYeri { makineler: readonly number[]; kisiler: readonly number[] }
// Benim işim: atandığım makinedeki, bana verilen ya da şu an çalıştığım iş.
export const benimMi = (is: IsYeri & { isEmriId: number }, ben: { kisiId: number; makineler: ReadonlySet<number>; calistigi: ReadonlySet<number> }): boolean =>
  is.makineler.some((m) => ben.makineler.has(m)) || is.kisiler.includes(ben.kisiId) || ben.calistigi.has(is.isEmriId);

export const adimDurumu = (durum: 'bekliyor' | 'calisiyor' | 'tamam', calisma: 'calisiyor' | 'durakli' | 'durdu' | null): TakipAdimDurumu =>
  (durum === 'calisiyor' ? calisma ?? 'calisiyor' : durum);

// tuketim: adımda işlenmiş ve hedeften düşecek adet (biten, hurda, emirde kalan hatalı). Kola ayrılan hatalı hedeften zaten düşmüştür.
export const kalanAdet = (hedef: number, tuketim: number): number => Math.max(0, hedef - tuketim);

// Miktarın kaç parçaya yettiği; ondalık bölmenin yuvarlaması tam sayıyı bir eksik göstermez.
// İşlenmiş parça stokta üç ondalıktır, payı bölünürken aşağı da yuvarlanır (25 parça 0,437 çubuk): binde bire kadar eksiği tam parçadır.
const yeterAdet = (miktar: number, birAdet: number, tasinan: boolean): number => Math.max(0, Math.floor(miktar / birAdet + (tasinan ? Math.min(0.49, Math.max(1e-9, 0.0011 / birAdet)) : 1e-9)));
const miktarMetni = (n: number): string => n.toFixed(3);
export interface TakipGirdisi {
  malzemeId: number; kod: string | null; ad: string | null; birim: string | null; birAdet: string; gereken: string; istasyonda: string; emreVerilen?: string | undefined; tasinan: boolean;
  istek: { id: number; no: string; durum: string } | null;
  yerler: readonly { konum: string; miktar: string; istasyonId: number | null; buEmrin: boolean }[];
}
const acikIstekMi = (x: TakipGirdisi['istek']): x is NonNullable<TakipGirdisi['istek']> => x !== null && x.durum !== 'teslim' && x.durum !== 'iptal';
const YETMEYEN: Pick<TakipMalzemesi, 'elde' | 'gelecek' | 'eksik' | 'gelenSayisi' | 'istenecek' | 'acikIstek'> = { elde: null, gelecek: null, eksik: null, gelenSayisi: 0, istenecek: null, acikIstek: null };

// girdiler null: istasyonun stok yeri okunamadı. yolda: istasyona gelmekte olan teslimler, malzeme başına.
// cekilebilir: önceki adım bu işe yol veriyor; önceki istasyonda bekleyen parça da gelecek sayılır.
export function malzemeOzeti(g: {
  kalan: number; istasyonId: number; cekilebilir: boolean; girdiler: readonly TakipGirdisi[] | null; yolda: ReadonlyMap<number, { miktar: number; sayi: number }>;
}): TakipMalzemesi {
  if (g.girdiler === null) return { durum: 'okunamadi', ...YETMEYEN, satirlar: [] };
  if (g.girdiler.length === 0) return { durum: 'girdi-yok', ...YETMEYEN, satirlar: [] };
  let gelenSayisi = 0;
  const l = g.girdiler.map((x) => {
    const bekleyen = x.tasinan && g.cekilebilir ? x.yerler.filter((y) => y.istasyonId !== null && y.istasyonId !== g.istasyonId && y.buEmrin && Number(y.miktar) > 0) : [];
    const yolda = g.yolda.get(x.malzemeId);
    gelenSayisi += bekleyen.length + (yolda?.sayi ?? 0);
    const elde = Number(x.istasyonda) + Number(x.emreVerilen ?? '0');
    const gelecek = (yolda?.miktar ?? 0) + bekleyen.reduce((t, y) => t + Number(y.miktar), 0);
    const bir = Number(x.birAdet);
    // Kalan işin miktarı toplamdan bir kez yuvarlanır; hepsi varsa bir adetliğe bölmek birkaç parça eksik gösterirdi.
    const yeter = (miktar: number): number | null => (bir > 0 ? Math.max(miktar + 1e-9 >= Number(x.gereken) ? g.kalan : 0, yeterAdet(miktar, bir, x.tasinan)) : null);
    return { x, elde, gelecek, eldeAdet: yeter(elde), toplamAdet: yeter(elde + gelecek) };
  });
  const enAz = (s: (number | null)[]): number | null => { const v = s.filter((n): n is number => n !== null); return v.length === 0 ? null : Math.min(...v); };
  const elde = enAz(l.map((x) => x.eldeAdet));
  const toplam = enAz(l.map((x) => x.toplamAdet));
  const yetmeyen = l.filter((x) => x.toplamAdet !== null && x.toplamAdet < g.kalan).sort((a, b) => a.toplamAdet! - b.toplamAdet!);
  const istenecek = yetmeyen.find((x) => !x.x.tasinan && !acikIstekMi(x.x.istek));
  return {
    durum: 'okundu', elde, gelecek: elde === null || toplam === null ? null : toplam - elde, eksik: toplam === null ? null : Math.max(0, g.kalan - toplam), gelenSayisi,
    istenecek: istenecek === undefined ? null : {
      malzemeId: istenecek.x.malzemeId, kod: istenecek.x.kod, ad: istenecek.x.ad, birim: istenecek.x.birim, birAdet: istenecek.x.birAdet, adet: g.kalan - istenecek.toplamAdet!,
    },
    acikIstek: yetmeyen.map((x) => x.x.istek).find(acikIstekMi) ?? null,
    satirlar: l.map(({ x, elde: e, gelecek }) => ({
      malzemeId: x.malzemeId, kod: x.kod, ad: x.ad, birim: x.birim, birAdet: x.birAdet, elde: miktarMetni(e), gelecek: miktarMetni(gelecek), tasinan: x.tasinan, istek: x.istek,
      yerler: x.yerler.map((y) => ({ konum: y.konum, miktar: y.miktar, buEmrin: y.buEmrin })),
    })),
  };
}

// Malzemesi bilinmeyen (yetki yok, girdi yok, okunamadı) iş malzeme bekliyor sayılmaz: bilinmeyen eksik diye gösterilmez.
export const takipSutunu = (g: { calisiyor: boolean; baslatilabilir: boolean; malzeme: Pick<TakipMalzemesi, 'elde'> | null; kalan: number; gonderilmedi?: boolean }): TakipSutunu => {
  if (g.calisiyor) return 'simdi';
  if (!g.baslatilabilir) return 'onceki';
  if (g.malzeme !== null && g.malzeme.elde === 0 && g.kalan > 0) return 'malzeme';
  return g.gonderilmedi === true ? 'gonderilmedi' : 'baslayabilir';
};

// Kartın düğmeleri; ilki ana düğmedir. İşi açma yalnız kendi işimde ve terminali açabilene, malzeme düğmeleri kendi istasyonumda ve malzeme
// yetkisi olana. Önceki adımı süren işte yalnız istasyona gelmiş olan teslim alınır. Hazırlık eksiği düğmeyi kapatmaz (engel terminalindir).
export function takipEylemleri(g: {
  sutun: TakipSutunu; benim: boolean; istasyonum: boolean; terminal: boolean;
  malzeme: Pick<TakipMalzemesi, 'gelenSayisi' | 'istenecek'> | null; verilecek: number | null;
}): TakipEylemi[] {
  const l: TakipEylemi[] = [];
  if (g.benim && g.terminal && g.sutun === 'simdi') l.push('gec');
  if (g.benim && g.terminal && g.sutun === 'baslayabilir') l.push('ac');
  if (g.malzeme === null || !(g.benim || g.istasyonum)) return l;
  if (g.malzeme.gelenSayisi > 0) l.push('teslim-al');
  if (g.sutun !== 'onceki' && g.malzeme.istenecek !== null) l.push('iste');
  if ((g.verilecek ?? 0) > 0) l.push('teslim-et');
  return l;
}

export const adetleMi = (birim: string | null): boolean => birim?.trim().toLocaleLowerCase('tr') === 'adet';
// İstasyondan çıkan teslimin kaç parça olduğu: emrin ürünü ya da rota statülü (işlenmiş) ve adetle izlenen malzeme. Adetle izlenen çubuktan
// çok parça çıkar, 1,75 çubuk 100 parçadır; birAdet bir parçanın stoktaki miktarıdır. Statüsüz başka malzeme işlenmeden geri verilen girdi
// olabilir, adetle izlenmeyenin ve bir parçalığı bilinmeyenin adedi bilinmez: null.
export function cikanParca(t: { malzemeId: number; statuId: number | null; miktar: string; birim: string | null; birAdet: number | undefined }, urunMalzemeId: number | undefined): number | null {
  if (t.malzemeId === urunMalzemeId) return Math.round(Number(t.miktar));
  return t.statuId === null || !adetleMi(t.birim) || t.birAdet === undefined ? null : Math.round(Number(t.miktar) / t.birAdet);
}

// Adımların çıkanı (sonraki yere verilen). Teslim istasyon düzeyinde yazılır: aynı istasyonda birden çok adım varsa rota sırasıyla, bitenini
// aşmadan paylaşılır. Parçası istasyondan ayrılmayan adımda (sonraki adımı aynı istasyonda) ve fason adımda null. Sonraki adım fasonsa oraya
// gönderilen de çıkandır. teslim: istasyondan çıkan üretilmiş parça; baskaMalzeme: adedi bilinmeyen teslim de var (üretilmiş parça hiç yoksa çıkan bilinmez).
export interface CikanAdimi { isEmriId: number; istasyonId: number | null; fason: boolean; biten: number; gonderilen: number | null; oncekiler: readonly number[] }
export function adimCikanlari(adimlar: readonly CikanAdimi[], teslim: ReadonlyMap<number, { adet: number; baskaMalzeme: boolean }>): Map<number, number | null> {
  const kalan = new Map([...teslim].map(([ist, t]) => [ist, t.adet]));
  return new Map(adimlar.map((a) => {
    const sonrakiler = adimlar.filter((x) => x.oncekiler.includes(a.isEmriId));
    if (a.fason || a.istasyonId === null || (sonrakiler.length > 0 && sonrakiler.every((x) => !x.fason && x.istasyonId === a.istasyonId))) return [a.isEmriId, null];
    const pay = Math.min(a.biten, kalan.get(a.istasyonId) ?? 0);
    kalan.set(a.istasyonId, (kalan.get(a.istasyonId) ?? 0) - pay);
    const fasona = Math.max(0, ...sonrakiler.map((x) => (x.fason ? x.gonderilen ?? 0 : 0)));
    const cikan = Math.max(pay, Math.min(a.biten, fasona));
    return [a.isEmriId, cikan === 0 && a.biten > 0 && teslim.get(a.istasyonId)?.baskaMalzeme === true ? null : cikan];
  }));
}

// Girene sayılan eldeki parça (4704 kart ekranıyla aynı): önceki adımdan gelen; ilk adımda işin ana malzemesi (ilk girdi). Yan malzemenin
// eksiği gireni düşürmez. Okunamayan ya da girdisi olmayan işte null. Bütün girdiler kalan işe yetiyorsa o da yetiyordur.
export function girenElde(m: Pick<TakipMalzemesi, 'satirlar' | 'elde'> | null, kalan = 0): number | null {
  const tasinan = m?.satirlar.filter((x) => x.tasinan) ?? [];
  const adetler = (tasinan.length > 0 ? tasinan : m?.satirlar.slice(0, 1) ?? []).filter((x) => Number(x.birAdet) > 0).map((x) => yeterAdet(Number(x.elde), Number(x.birAdet), x.tasinan));
  return adetler.length === 0 ? null : Math.max(m !== null && m.elde !== null && m.elde >= kalan ? kalan : 0, Math.min(...adetler));
}

// Giren = Biten + Hatalı + en az(Elde, kalan). Kalanı olmayan ya da biten adımda eldekine bakılmaz; elde bilinmiyorsa null.
export const girenAdet = (g: { durum: 'bekliyor' | 'calisiyor' | 'tamam'; biten: number; hatali: number; kalan: number; elde: number | null }): number | null => {
  if (g.durum === 'tamam' || g.kalan === 0) return g.biten + g.hatali;
  return g.elde === null ? null : g.biten + g.hatali + Math.min(g.elde, g.kalan);
};

export const gecikecekMi = (biter: string | null, termin: string | null): boolean | null => (biter === null || termin === null ? null : tesisGunu(Date.parse(biter)) > termin);

// Sütun içi sıra: planlanan başlangıç (plansız sonda), sonra emir ve OP; tazelemede işler yer değiştirmez.
export const takipSirasi = (a: { baslar: string | null; emirId: number; opNo: number }, b: { baslar: string | null; emirId: number; opNo: number }): number => {
  const an = (x: string | null) => (x === null ? Number.MAX_SAFE_INTEGER : Date.parse(x));
  return an(a.baslar) - an(b.baslar) || a.emirId - b.emirId || a.opNo - b.opNo;
};
