import { olcekle, olcekliMetin } from './ondalik.ts';

// 4324 a: satır bazlı OTD, In-Full ve OTIF (kullanıcının tarifi, 09.12). Müşteri siparişi ve satın alma aynı işlevi kullanır; rapor günü
// girdidir (saat okunmaz). Oranlar her okumada bu işlevle hesaplanır, saklanmaz.
export type OtifSonucu = 'evet' | 'hayir' | 'beklemede';

export interface OtifTeslimi {
  gun: string; // YYYY-MM-DD: müşteride depo çıkış günü, tedarikçide mal kabul günü
  adet: string; // ondalık metin; iade ya da geri alınan teslim eksi adetle gelir (net teslim)
}

export interface OtifSatiri {
  miktar: string;
  termin: string | null;
  teslimler: readonly OtifTeslimi[];
}

export interface OtifAyari {
  rapor: string; // YYYY-MM-DD
  // Kural 2: terminden bu kadar günden daha erken teslim zamanında sayılmaz. null = sınır yok (varsayılan).
  erkenSinirGun: number | null;
}

export interface OtifSatirSonucu {
  fiiliGun: string | null;
  teslimEdilen: string;
  otd: OtifSonucu;
  inFull: OtifSonucu;
  otif: OtifSonucu;
  sapmaGun: number | null;
  terminYok: boolean;
  // Bir kısmı teslim edildi, termini gelmedi: sonuç üç ölçüde de 'beklemede'dir, ekran "Sürüyor" yazar.
  suruyor: boolean;
}

const BASAMAK = 4;
const GUN_MS = 86_400_000;
const gunFarki = (a: string, b: string): number => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / GUN_MS);

export function otifSatiri(s: OtifSatiri, ayar: OtifAyari): OtifSatirSonucu {
  const net = s.teslimler.reduce((t, x) => t + olcekle(x.adet, BASAMAK), 0n);
  // Kural 3: fiili gün miktarı tamamlayan son sevktir; kısmi kalmışsa son kısmi sevk. Net teslim yoksa (hepsi geri alındı) teslim yok sayılır.
  const fiiliGun = net > 0n ? s.teslimler.filter((x) => olcekle(x.adet, BASAMAK) > 0n).reduce<string | null>((g, x) => (g === null || x.gun > g ? x.gun : g), null) : null;
  const teslimEdilen = yaz(net);
  if (s.termin === null) return { fiiliGun, teslimEdilen, otd: 'beklemede', inFull: 'beklemede', otif: 'beklemede', sapmaGun: null, terminYok: true, suruyor: false };
  const termin = s.termin;
  const erkenDisi = (g: string) => ayar.erkenSinirGun !== null && gunFarki(termin, g) > ayar.erkenSinirGun;
  const tamam = net >= olcekle(s.miktar, BASAMAK);
  // 4935 (SIP-9 a): kalan için süre varken kısmi teslim ölçülmez. Termin günü de süredir (teslimsiz satırdaki gibi).
  if (fiiliGun !== null && !tamam && ayar.rapor <= termin) {
    return { fiiliGun, teslimEdilen, otd: 'beklemede', inFull: 'beklemede', otif: 'beklemede', sapmaGun: null, terminYok: false, suruyor: true };
  }
  // Kullanıcının formülü: fiili gün varsa fiili <= termin; yoksa rapor günü termini geçtiyse Hayır (kural 1), geçmediyse Beklemede.
  const otd: OtifSonucu = fiiliGun !== null
    ? (fiiliGun <= termin && !erkenDisi(fiiliGun) ? 'evet' : 'hayir')
    : (ayar.rapor > termin ? 'hayir' : 'beklemede');
  const inFull: OtifSonucu = otd === 'beklemede' ? 'beklemede' : tamam ? 'evet' : 'hayir';
  const otif: OtifSonucu = otd === 'beklemede' ? 'beklemede' : otd === 'evet' && inFull === 'evet' ? 'evet' : 'hayir';
  const sapmaGun = fiiliGun !== null ? gunFarki(fiiliGun, termin) : ayar.rapor > termin ? gunFarki(ayar.rapor, termin) : null;
  return { fiiliGun, teslimEdilen, otd, inFull, otif, sapmaGun, terminYok: false, suruyor: false };
}

// Sondaki sıfırlar atılır: '200.0000' değil '200' (sözleşmedeki ondalık metin biçimi).
const yaz = (n: bigint): string => olcekliMetin(n, BASAMAK).replace(/\.?0+$/, '');

export interface OtifOrani { evet: number; payda: number; oran: number | null }
export interface OtifOzeti { otd: OtifOrani; inFull: OtifOrani; otif: OtifOrani; degerlendirilen: number; beklemede: number }

// Oran = Evet / (Beklemede olmayan); OTD x In-Full çarpılmaz. Değerlendirilen satır yoksa oran null (sıfır uydurulmaz).
export function otifOzeti(sonuclar: readonly OtifSatirSonucu[]): OtifOzeti {
  const orani = (k: 'otd' | 'inFull' | 'otif'): OtifOrani => {
    const d = sonuclar.filter((x) => x[k] !== 'beklemede');
    const evet = d.filter((x) => x[k] === 'evet').length;
    return { evet, payda: d.length, oran: d.length === 0 ? null : evet / d.length };
  };
  const degerlendirilen = sonuclar.filter((x) => x.otd !== 'beklemede').length;
  return { otd: orani('otd'), inFull: orani('inFull'), otif: orani('otif'), degerlendirilen, beklemede: sonuclar.length - degerlendirilen };
}

// 4324 kural 4: Pareto yalnız OTIF "Hayır" satırlardan sayılır (Beklemede ve Evet satırın kök nedeni sayılmaz); kod başına satır, çoktan aza,
// eşitlikte listedeki sıra. Kök nedeni yazılmamış Hayır satırları ayrı sayıdır.
export function kokNedenParetosu<K extends string>(
  satirlar: readonly { otif: OtifSonucu; kokNeden: { kod: K } | null }[], sira: readonly K[],
): { nedenler: { kod: K; sayi: number }[]; secilmedi: number } {
  const hayir = satirlar.filter((s) => s.otif === 'hayir');
  const sayac = new Map<K, number>();
  for (const s of hayir) if (s.kokNeden !== null) sayac.set(s.kokNeden.kod, (sayac.get(s.kokNeden.kod) ?? 0) + 1);
  const nedenler = [...sayac].map(([kod, sayi]) => ({ kod, sayi })).sort((a, b) => b.sayi - a.sayi || sira.indexOf(a.kod) - sira.indexOf(b.kod));
  return { nedenler, secilmedi: hayir.filter((s) => s.kokNeden === null).length };
}
