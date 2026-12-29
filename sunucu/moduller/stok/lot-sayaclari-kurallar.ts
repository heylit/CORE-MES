import { LOT_SAYACI_IS_SINIRI, type LotSayaci, type LotsuzHareketNedeni, type UrunHesabiEngeli } from '#paylasilan/sozlesme/stok.ts';
import type { AileAdimi, AileEmri, AileHatalisi, AileKarari } from '../uretim-emirleri/disari.ts';
import { adimAsillari, adimToplamlari, aileEngeli, aileRotasi } from './gece-karsilastirma-kurallar.ts';
import { binde } from './kurallar.ts';
import type { KararsizLot, LotsuzIs, SayacSatiri } from './sorgular.ts';
import { karantinaLotuMu } from './uretim-lotu-kurallar.ts';

// 5522: üretim lotunun kaç kez kaybolduğu ve stok kuralının kaç kez bozulduğu. Sayaçlar hatayı değil kuralın bozulduğu yeri sayar.
type Nolar = ReadonlyMap<number, string>;
// Aynı iş bir kez sayılır; sayi verilmezse iş sayısıdır.
export function sayac(kokler: readonly number[], nolar: Nolar, sayi?: number): LotSayaci {
  const isler = [...new Set(kokler)].sort((a, b) => a - b);
  return { sayi: sayi ?? isler.length, is: isler.length, isler: isler.slice(0, LOT_SAYACI_IS_SINIRI).map((emirId) => ({ emirId, emirNo: nolar.get(emirId) ?? String(emirId) })) };
}

const SAYIM_BASLIKLARI = ['Üretim sayımı', 'Hurda sayımı'];
// Elle yazılan açıklamada kişi ya da firma adı olabilir: yalnız programın kendi yazdığı başlık gösterilir.
const PROGRAM_BASLIKLARI = [
  'Fason gönderimi', 'Fason dönüşü', 'Elle verilen stoğa alındı', 'Kalite kararından sonra', 'Kalite kararı', 'Lot reddi kalktı', 'Lota bağlama', 'Numune dönüşü', 'Numune reddi', 'Numune', 'Hatalı parça kaliteye',
  'SmartES açılış devri', 'SmartES bağı koptu', 'Toplama', 'Teslim', 'İtiraz iadesi', 'İş malzemesi alındı', 'İş malzemesi', 'Bırakan geri aldı', 'Açılış sayımı', 'Önceki istasyonun sepetinden çekildi', 'Düzeltme',
  'Fason aktarımı', 'Fason parçası ham maddeye çevrildi', 'Malzemesi yazılmamış fason işinin parçası', 'Akıştan düzeltildi', 'Devreye alma', 'Uygunsuzluk', 'İstek', 'Depo hazırladı', 'Okutarak alındı', 'Kartla alındı',
];
const basliyor = (aciklama: string, baslik: string): boolean => aciklama.startsWith(baslik) && !/^\p{L}/u.test(aciklama.slice(baslik.length));
export function aciklamaBasligi(aciklama: string | null): string {
  if (aciklama === null) return 'Açıklaması yok';
  return PROGRAM_BASLIKLARI.find((b) => basliyor(aciklama, b)) ?? 'Başka açıklama';
}
// İşin nedeni ilk lotsuz hareketindendir; sonrakiler onun sonucudur.
export function lotsuzNedeni(h: LotsuzIs): LotsuzHareketNedeni {
  if (h.eksiOnayli) return 'eksiden';
  if (SAYIM_BASLIKLARI.some((b) => h.aciklama !== null && basliyor(h.aciklama, b))) return 'kartsiz-sayim';
  if (h.elle) return 'elle';
  if (h.tur !== 'transfer' || h.kaynakStatuId !== h.hedefStatuId) return 'oteki';
  return h.kaynakStatuId !== null ? 'islenmis' : h.istasyondan ? 'oteki' : 'hammadde';
}
// Tanınmayan neden bu payı geçerse lotsuz sayacına bakıp karar verilmez.
const OTEKI_PAYI = 10;
const EN_SIK_BASLIK = 5;
export function lotsuzOzeti(isler: readonly LotsuzIs[], nolar: Nolar) {
  const nedenler = new Map<LotsuzHareketNedeni, { is: number; hareket: number }>(), basliklar = new Map<string, number>();
  for (const h of isler) {
    const neden = lotsuzNedeni(h), x = nedenler.get(neden) ?? { is: 0, hareket: 0 };
    nedenler.set(neden, { is: x.is + 1, hareket: x.hareket + h.adet });
    if (neden === 'oteki') { const b = aciklamaBasligi(h.aciklama); basliklar.set(b, (basliklar.get(b) ?? 0) + 1); }
  }
  return {
    ...sayac(isler.map((h) => h.kokId), nolar, isler.reduce((n, h) => n + h.adet, 0)),
    nedenler: [...nedenler].map(([neden, x]) => ({ neden, ...x })).sort((a, b) => b.is - a.is || a.neden.localeCompare(b.neden)),
    otekiler: [...basliklar].map(([baslik, is]) => ({ baslik, is })).sort((a, b) => b.is - a.is || a.baslik.localeCompare(b.baslik, 'tr')).slice(0, EN_SIK_BASLIK),
    otekiCok: (nedenler.get('oteki')?.is ?? 0) * OTEKI_PAYI > isler.length,
  };
}

// kolluEmirler: partiye bölünmüş ya da kolu ayrılmış işler; hatalı parçanın kendi kolu bölünme değildir.
export const kolluEmirler = (emirler: readonly Pick<AileEmri, 'id' | 'ustId' | 'durum'>[], kararlar: readonly Pick<AileKarari, 'hedefEmirId'>[]): Set<number> => {
  const hatali = new Set(kararlar.map((k) => k.hedefEmirId));
  return new Set(emirler.flatMap((e) => (e.ustId === null || e.durum === 'iptal' || hatali.has(e.id) ? [] : [e.ustId])));
};
const tekSayi = (satirlar: readonly SayacSatiri[]): number => new Set(satirlar.map((s) => s.id)).size;
export function satirOzetleri(satirlar: readonly SayacSatiri[], kollu: ReadonlySet<number>, urunler: ReadonlyMap<number, number | null>, nolar: Nolar) {
  const say = (l: readonly SayacSatiri[]): LotSayaci => sayac(l.map((s) => s.kokId), nolar, tekSayi(l));
  const eksi = satirlar.filter((s) => s.lotlu && s.eksi);
  const yerler = new Map<string, SayacSatiri[]>();
  for (const s of satirlar) { const y = [s.kokId, s.konumId, s.malzemeId, s.statuId].join('|'); yerler.set(y, [...(yerler.get(y) ?? []), s]); }
  const yanYana = [...yerler.values()].filter((l) => l.some((s) => s.lotlu) && l.some((s) => s.eksi) && l.some((s) => !s.eksi));
  // Biten ürün üst işin lotuyla depoda durur; bölünmemiş lot sayılmaz.
  const ustLot = satirlar.filter((s) => s.lotlu && !s.eksi && s.lotEmriId !== null && kollu.has(s.lotEmriId) && !(s.statuId === null && s.malzemeId === urunler.get(s.kokId)));
  const tutansiz = satirlar.filter((s) => (s.kalite === 'karar_bekliyor' || s.kalite === 'red') && !s.kayitli);
  return {
    eksi: { ...say(eksi), enEski: eksi.map((s) => s.ilkGiris).sort()[0] ?? null },
    yanYana: sayac(yanYana.map((l) => l[0]!.kokId), nolar, yanYana.length),
    ustLot: { ...say(ustLot), hammadde: tekSayi(ustLot.filter((s) => s.statuId === null)), islenmis: tekSayi(ustLot.filter((s) => s.statuId !== null)) },
    tutansiz: { ...say(tutansiz), lotsuz: tekSayi(tutansiz.filter((s) => !s.lotlu)), lotlu: tekSayi(tutansiz.filter((s) => s.lotlu)) },
  };
}

export function lotsuzKararOzeti(lotlar: readonly KararsizLot[], kararlar: readonly Pick<AileKarari, 'id' | 'karar'>[], nolar: Nolar) {
  const verilmis = new Set(kararlar.flatMap((k) => (k.karar === null ? [] : [k.id])));
  const kararsiz = lotlar.filter((l) => l.kayitId !== null && verilmis.has(l.kayitId)), kayitsiz = lotlar.filter((l) => l.kayitId === null && karantinaLotuMu(l.lotNo));
  return { ...sayac([...kararsiz, ...kayitsiz].map((l) => l.kokId), nolar, kararsiz.length + kayitsiz.length), kararsizLot: kararsiz.length, kayitsizLot: kayitsiz.length };
}

// Kartsız sayımda programın seçtiği lotun denetim izi; gövdeyi sayimLotuSec yazar.
export function lotSecilenOzeti(izler: readonly { govde: unknown; sonGun: boolean }[], kokler: ReadonlyMap<number, number>, nolar: Nolar) {
  const l = izler.flatMap(({ govde, sonGun }) => {
    const g = govde as { uretimEmriId?: unknown; adaylar?: unknown } | null, kok = typeof g?.uretimEmriId === 'number' ? kokler.get(g.uretimEmriId) : undefined;
    return kok === undefined ? [] : [{ kok, sonGun, aday: Array.isArray(g?.adaylar) ? g.adaylar.length : 0 }];
  });
  return { ...sayac(l.map((x) => x.kok), nolar, l.length), sonGun: l.filter((x) => x.sonGun).length, enCokAday: l.reduce((n, x) => Math.max(n, x.aday), 0) };
}
export function yazilamayanOzeti(sayimlar: readonly { isEmriId: number; neden: string }[], adimKokleri: ReadonlyMap<number, number>, nolar: Nolar) {
  const l = sayimlar.flatMap((s) => { const kok = adimKokleri.get(s.isEmriId); return kok === undefined ? [] : [{ kok, neden: s.neden }]; });
  const nedenler = new Map<string, number>();
  for (const { neden } of l) nedenler.set(neden, (nedenler.get(neden) ?? 0) + 1);
  return { ...sayac(l.map((x) => x.kok), nolar, l.length), nedenler: [...nedenler].map(([neden, sayi]) => ({ neden, sayi })).sort((a, b) => b.sayi - a.sayi || a.neden.localeCompare(b.neden)) };
}

export interface BitenAile {
  kokId: number; emirler: readonly AileEmri[]; adimlar: readonly AileAdimi[]; hatalilar: readonly AileHatalisi[]; hareketler: readonly { fasonRed: boolean }[]; kararlar: readonly AileKarari[];
  malzemeli: ReadonlySet<number>; stoklanir: boolean; giren: string; sartli: string;
}
// Miktarlar binde. urunFarki: ürün kartına giren ile son operasyonda sayılan sağlam. kalan: hiçbir yerde sayılmamış parça.
export interface UrunHesabi { kokId: number; engel: UrunHesabiEngeli | null; urunFarki: bigint; kalan: bigint; sartli: 'eksik' | 'fazla' | 'dusmus' | 'malzemesiz' | null }
export function urunHesabi(d: BitenAile): UrunHesabi {
  const sonuc = (engel: UrunHesabiEngeli | null, x: Partial<UrunHesabi> = {}): UrunHesabi => ({ kokId: d.kokId, engel, urunFarki: 0n, kalan: 0n, sartli: null, ...x });
  const engel = aileEngeli(d);
  if (engel !== null) return sonuc(engel);
  if (!d.stoklanir) return sonuc('stoklanmaz');
  const asillar = adimAsillari(d), toplamlar = adimToplamlari(d.adimlar, asillar);
  const { rota, onculler } = aileRotasi(d.kokId, d.adimlar, asillar);
  if (toplamlar === null || rota.length === 0) return sonuc('adim-yok');
  // Dalsız rotada öncül yazılı değildir: bir önceki adımdır.
  const oncul = new Map(rota.map((a, i) => [a.opNo, onculler.get(a.opNo) ?? (i === 0 ? [] : [rota[i - 1]!.opNo])]));
  const kullanilan = new Set([...oncul.values()].flat()), sonlar = rota.filter((a) => !kullanilan.has(a.opNo)), ilkler = rota.filter((a) => oncul.get(a.opNo)!.length === 0);
  if (sonlar.length !== 1) return sonuc('son-adim-belirsiz');
  const topla = (l: readonly AileKarari[]): bigint => l.reduce((n, k) => n + BigInt(k.adet) * 1000n, 0n);
  const opu = (k: AileKarari): number | undefined => asillar.get(k.isEmriId)?.opNo;
  const saglam = toplamlar.get(sonlar[0]!.opNo)?.saglam ?? 0n, hurda = [...toplamlar.values()].reduce((n, t) => n + t.hurda, 0n), bekleyen = d.kararlar.filter((k) => k.karar === null);
  // Birden çok başlangıcı olan rotada giren parça tek sayı değildir; kalan hesaplanmaz.
  let kalan = 0n;
  if (ilkler.length === 1) {
    const ilk = ilkler[0]!.opNo, t = toplamlar.get(ilk) ?? { saglam: 0n, hurda: 0n };
    kalan = t.saglam + t.hurda + topla(bekleyen.filter((k) => opu(k) === ilk)) - saglam - hurda - topla(bekleyen);
    if (kalan < 0n) kalan = 0n;
  }
  return sonuc(null, { urunFarki: binde(d.giren) - saglam, kalan, sartli: sartliHali(d, { rota, asillar, oncul, hurda, kalan }) });
}
// Aynı parça birkaç operasyonda şartlı kabul edilebilir: en azı bir operasyonun, en çoğu hepsinin toplamıdır.
function sartliHali(d: BitenAile, h: { rota: readonly AileAdimi[]; asillar: ReadonlyMap<number, { opNo: number }>; oncul: ReadonlyMap<number, readonly number[]>; hurda: bigint; kalan: bigint }): UrunHesabi['sartli'] {
  const malzemeliOplar = new Set(d.adimlar.flatMap((a) => (d.malzemeli.has(a.id) ? [h.asillar.get(a.id)?.opNo ?? a.opNo] : [])));
  // Malzemesi henüz girmemiş operasyonda stokta işaretlenecek parça yoktur.
  const stoktaVar = (op: number, gorulen = new Set<number>()): boolean => malzemeliOplar.has(op) || (h.oncul.get(op) ?? []).some((o) => !gorulen.has(o) && stoktaVar(o, gorulen.add(o)));
  const oplar = new Map<number, bigint>();
  let malzemesiz = 0n;
  for (const k of d.kararlar) {
    const op = k.karar === 'sartli_kabul' ? h.asillar.get(k.isEmriId)?.opNo : undefined;
    if (op === undefined) continue;
    if (stoktaVar(op)) oplar.set(op, (oplar.get(op) ?? 0n) + BigInt(k.adet) * 1000n); else malzemesiz += BigInt(k.adet) * 1000n;
  }
  const giren = binde(d.sartli), enAz = [...oplar.values()].reduce((a, b) => (b > a ? b : a), 0n), enCok = [...oplar.values()].reduce((a, b) => a + b, malzemesiz);
  // Şartlı parça sonra hurdaya ayrılmış ya da sayılmadan kalmış olabilir; hangisi olduğu yazılı değildir.
  if (giren < enAz) return enAz - giren > h.hurda + h.kalan ? 'eksik' : 'dusmus';
  if (giren > enCok) return 'fazla';
  return malzemesiz > 0n && giren < malzemesiz ? 'malzemesiz' : null;
}
export function urunOzetleri(hesaplar: readonly UrunHesabi[], nolar: Nolar) {
  const sec = (uyar: (h: UrunHesabi) => boolean): number[] => hesaplar.filter((h) => h.engel === null && uyar(h)).map((h) => h.kokId);
  const eksik = sec((h) => h.urunFarki < 0n), fazla = sec((h) => h.urunFarki > 0n), sartliEksik = sec((h) => h.sartli === 'eksik'), kalan = hesaplar.filter((h) => h.engel === null && h.kalan > 0n);
  const [sartliFazla, sartliDusmus, malzemesiz] = (['fazla', 'dusmus', 'malzemesiz'] as const).map((s) => sec((h) => h.sartli === s)) as [number[], number[], number[]];
  const engeller = new Map<UrunHesabiEngeli, number>();
  for (const { engel } of hesaplar) if (engel !== null) engeller.set(engel, (engeller.get(engel) ?? 0) + 1);
  return {
    biten: hesaplar.length,
    tutmayan: { ...sayac([...eksik, ...fazla, ...sartliEksik], nolar), eksik: eksik.length, fazla: fazla.length, sartliEksik: sartliEksik.length },
    kalan: sayac(kalan.map((h) => h.kokId), nolar, kalan.reduce((n, h) => n + Number(h.kalan / 1000n), 0)),
    belirsiz: { ...sayac([...sartliFazla, ...sartliDusmus, ...malzemesiz], nolar), sartliFazla: sartliFazla.length, sartliDusmus: sartliDusmus.length, malzemesiz: malzemesiz.length },
    hesaplanamayan: { ...sayac(hesaplar.flatMap((h) => (h.engel === null ? [] : [h.kokId])), nolar), nedenler: [...engeller].map(([neden, is]) => ({ neden, is })).sort((a, b) => b.is - a.is || a.neden.localeCompare(b.neden)) },
  };
}
