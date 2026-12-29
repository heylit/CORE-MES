import type { EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { EmirIlerlemesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { saglamToplami, sayilir } from './uretim-akisi-grup.ts';

// 5425: emrin kayıtlarının refakat görünümü: Kayıtlar tablosunun satırları baştan sona, operasyon operasyon. Saf; ekran KayitRefakati.tsx'te.
// Burada süre hesaplanmaz: operasyonun ve emrin süreleri Akış Süresi'nin cevabından okunur (sureler, kutular). Sağlam adet emrin kendi
// ilerlemesidir; hurda, tablodaki "Emre göre" toplamıyla aynı kuraldır.

type RotaAdimi = EmirIlerlemesi['adimlar'][number];
export interface KayitAsamasi {
  anahtar: string;
  // uretim: iş emri olmayan emrin tek üretim bölümü.
  tur: 'bas' | 'op' | 'uretim' | 'son';
  kod: string;
  baslik: string;
  isEmriId: number | null;
  yer: string | null;
  bas: string | null;
  bit: string | null;
  // Başlamış ama bitmemiş operasyon.
  suruyor: boolean;
  // Aynı koldaki önceki operasyon bitmeden başladı.
  birlikte: boolean;
  saglam: number | null;
  // Operasyon bittikten sonra kabul edilip kendi emrinde bitirilen parça; bu emrin sağlamına katılmaz. Yoksa null.
  sonradan: number | null;
  hurda: number | null;
  // Kararı verilmemiş adet; sağlama ve hurdaya girmez. Yoksa null.
  bekleyen: number | null;
  satirlar: readonly UretimAkisiSatiri[];
}

// 5526: firmadaki kaynağında muayenede sayım yoktur; adedi karar yazar.
const muayeneKarari = (s: UretimAkisiSatiri): boolean => /^mk\d/.test(s.id);
const an = (z: string): number => Date.parse(z);

// Aynı anda yazılan satırlarda sebep önce gelir: sayım, kararı, stok sarfı, bitiş. Sunucunun aynı andaki sırası kaynağa göredir, sebebi bilmez.
function anSirasi(s: UretimAkisiSatiri): number {
  switch (s.asama) {
    case 'emir': return 0;
    case 'hazirlik': case 'gonderim': return 1;
    case 'malzeme': return 2;
    case 'uretim': return s.bitis !== null ? 7 : s.saglam === null && s.hurda === null && s.sonuc !== 'bekliyor' ? 3 : 4;
    case 'fason': return 4;
    case 'kalite': return 5;
    case 'stok': return 6;
    case 'kapanis': return 8;
  }
}
export const eskidenYeniye = (satirlar: readonly UretimAkisiSatiri[]): UretimAkisiSatiri[] =>
  [...satirlar].sort((a, b) => an(a.zaman) - an(b.zaman) || anSirasi(a) - anSirasi(b) || a.id.localeCompare(b.id, 'tr', { numeric: true }));

// Fason satırlarından yalnız firmaya gidiş ve firmadan dönüş üretimdir; gönderilecek parçanın çıkış alanına bırakılması ve deponun teslim
// alması henüz atölyenin içindedir.
const firmada = (s: UretimAkisiSatiri): boolean => s.nereden?.tur === 'fason' || s.nereye?.tur === 'fason';
// Üretimin kendisi: yazılmış üretim ve fason satırı. Reddedilen, bekleyen, geri alınan kayıt ve eksi adetli düzeltme operasyonu başlatmaz, bitirmez.
const uretimSatiri = (s: UretimAkisiSatiri): boolean =>
  s.sonuc === 'yazildi' && (s.asama === 'uretim' || (s.asama === 'fason' && firmada(s))) && (s.saglam ?? 0) >= 0 && (s.hurda ?? 0) >= 0;
const satirYeri = (s: UretimAkisiSatiri): string | null => {
  if (s.asama === 'fason') return s.nereye?.ad ?? s.nereden?.ad ?? null;
  return s.makine?.ad ?? s.istasyon?.ad ?? null;
};
const enErken = (l: readonly string[]): string | null => l.reduce<string | null>((e, z) => (e === null || an(z) < an(e) ? z : e), null);
const enGec = (l: readonly string[]): string | null => l.reduce<string | null>((e, z) => (e === null || an(z) > an(e) ? z : e), null);

type Bolum = Pick<KayitAsamasi, 'anahtar' | 'tur' | 'kod' | 'baslik' | 'isEmriId'> & { dal: string | null; durum: RotaAdimi['durum'] | null; saglam: number | null; sonradan?: number | undefined };
function bolumKur(b: Bolum, satirlar: readonly UretimAkisiSatiri[]) {
  const uretim = satirlar.filter(uretimSatiri);
  const bas = enErken(uretim.map((s) => s.baslangic ?? s.zaman));
  const bitisler = uretim.flatMap((s) => (s.bitis !== null ? [s.bitis] : s.asama === 'fason' && s.nereden !== null ? [s.zaman] : []));
  // Bitirme satırı olmayan biten operasyonda (geçmiş giriş) son üretim kaydı bitiştir. Süren operasyonda bitiş yoktur: kısmi dönüş bitiş değildir.
  const bitti = b.durum === null ? bitisler.length > 0 : b.durum === 'tamam';
  return { bas, bit: bitti ? enGec(bitisler) ?? enGec(uretim.map((s) => s.zaman)) : null, yerler: [...new Set(uretim.map(satirYeri).filter((y) => y !== null))] };
}

// Operasyonu yazmayan satır (taşıma, malzeme, bekletme) o anda en son üretim gören operasyonun altındadır; üretim başlamadıysa açılışta, son
// operasyon bittiyse sondadır. Kapanış satırı her zaman, son bitişle aynı anda yazılan sevk ve depo satırı da sondadır.
export function kayitAsamalari(gelen: readonly UretimAkisiSatiri[], rota: readonly RotaAdimi[]): KayitAsamasi[] {
  const satirlar = eskidenYeniye(gelen);
  const bolumler = new Map<string, Bolum>();
  const icinde = new Map<string, UretimAkisiSatiri[]>();
  const ac = (b: Bolum) => { bolumler.set(b.anahtar, b); icinde.set(b.anahtar, []); };
  for (const [i, r] of rota.entries()) {
    ac({
      anahtar: r.id === undefined ? `r${String(i)}` : `op${String(r.id)}`, tur: 'op', kod: `${r.dal === null ? '' : `${r.dal} `}OP${String(r.opNo)}`, baslik: r.ad,
      isEmriId: r.id ?? null, dal: r.dal, durum: r.durum, saglam: r.yapilan, sonradan: r.sonradan,
    });
  }
  // İlerlemede olmayan operasyonun kayıtları kaybolmaz: kendi bölümünü açar.
  const disarida = new Map(satirlar.flatMap((s) => (s.adim === null || bolumler.has(`op${String(s.adim.id)}`) ? [] : [[s.adim.id, s.adim] as const])));
  for (const a of [...disarida.values()].sort((x, y) => x.opNo - y.opNo)) {
    ac({ anahtar: `op${String(a.id)}`, tur: 'op', kod: `OP${String(a.opNo)}`, baslik: a.ad, isEmriId: a.id, dal: null, durum: null, saglam: null });
  }
  if (bolumler.size === 0 && satirlar.some((s) => s.asama === 'uretim')) {
    ac({ anahtar: 'uretim', tur: 'uretim', kod: 'ÜRT', baslik: 'Üretim', isEmriId: null, dal: null, durum: null, saglam: null });
  }
  const kendi = (s: UretimAkisiSatiri): string | null => (s.adim !== null ? `op${String(s.adim.id)}` : s.asama === 'uretim' && bolumler.has('uretim') ? 'uretim' : null);
  for (const s of satirlar) { const k = kendi(s); if (k !== null) icinde.get(k)!.push(s); }
  const anlar = new Map([...bolumler].map(([k, b]) => [k, bolumKur(b, icinde.get(k)!)]));
  const sonBolum = [...bolumler.values()].filter((b) => b.dal === null && b.durum !== 'iptal').at(-1);
  const uretimSonu = sonBolum === undefined ? null : anlar.get(sonBolum.anahtar)!.bit;

  const bas: UretimAkisiSatiri[] = [];
  const son: UretimAkisiSatiri[] = [];
  const ek = new Map<string, UretimAkisiSatiri[]>();
  let simdiki: string | null = null;
  for (const s of satirlar) {
    const k = kendi(s);
    if (k !== null) { if (uretimSatiri(s)) simdiki = k; continue; }
    if (s.asama === 'kapanis' || (uretimSonu !== null && (an(s.zaman) > an(uretimSonu) || (s.asama === 'stok' && an(s.zaman) === an(uretimSonu))))) son.push(s);
    else if (simdiki === null) bas.push(s);
    else ek.set(simdiki, [...(ek.get(simdiki) ?? []), s]);
  }

  const uclar = (l: readonly UretimAkisiSatiri[]) => ({ bas: l[0]!.zaman, bit: l.length === 1 ? null : l.at(-1)!.zaman });
  const kenar = (tur: 'bas' | 'son', kod: string, baslik: string, l: readonly UretimAkisiSatiri[]): KayitAsamasi[] => (l.length === 0 ? [] : [{
    anahtar: tur, tur, kod, baslik, isEmriId: null, yer: null, ...uclar(l), suruyor: false, birlikte: false, saglam: null, sonradan: null, hurda: null, bekleyen: null, satirlar: l,
  }]);
  const oncekiler = new Map<string | null, { bas: string | null; bit: string | null }>();
  const orta = [...bolumler.values()].map((b): KayitAsamasi => {
    const a = anlar.get(b.anahtar)!;
    const satirlari = icinde.get(b.anahtar)!;
    const onceki = oncekiler.get(b.dal);
    if (a.bas !== null) oncekiler.set(b.dal, a);
    const sayilan = satirlari.filter(sayilir);
    return {
      anahtar: b.anahtar, tur: b.tur, kod: b.kod, baslik: b.baslik, isEmriId: b.isEmriId, yer: a.yerler.length === 0 ? null : a.yerler.join(', '),
      bas: a.bas, bit: a.bit, suruyor: a.bas !== null && a.bit === null && b.durum !== 'iptal',
      birlikte: a.bas !== null && onceki !== undefined && (onceki.bit === null || an(a.bas) < an(onceki.bit)),
      // Hiç üretim görmemiş operasyonda adet yoktur; sıfır uydurulmaz.
      saglam: a.bas === null && !satirlari.some(muayeneKarari) ? null : b.saglam ?? saglamToplami(sayilan),
      sonradan: b.sonradan ?? null,
      hurda: a.bas === null ? null : sayilan.reduce((t, s) => t + (s.hurda ?? 0), 0),
      bekleyen: satirlari.reduce((t, s) => t + (s.bekleyenAdet ?? 0), 0) || null,
      satirlar: eskidenYeniye([...satirlari, ...(ek.get(b.anahtar) ?? [])]),
    };
  });
  return [...kenar('bas', 'BAŞ', 'Açılış ve malzeme', bas), ...orta, ...kenar('son', 'SON', 'Depo, sevk ve kapanış', son)];
}

// Operasyonun süreleri, Akış Süresi'nin adım ölçüsü. Duruş, duraklama ile duruşun toplamıdır.
export interface OperasyonSuresi { beklemeDk: number | null; ayarDk: number | null; uretimDk: number | null; durusDk: number | null; fasonDk: number | null }
export const topla = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : a + b);
export const operasyonSureleri = (akis: EmirAkisiCevabi): ReadonlyMap<number, OperasyonSuresi> => new Map(akis.adimlar.map((a) => [a.isEmriId, {
  beklemeDk: a.beklemeDk, ayarDk: a.hazirlikDk, uretimDk: a.islemeDk, durusDk: topla(a.duraklamaDk, a.durusDk), fasonDk: a.fasonDk,
}]));

// Bir günü aşan süre günle yazılır; refakat kartının yazdığı metinle aynıdır.
export function gunluSure(dk: number | null): string | null {
  if (dk === null) return null;
  const t = Math.round(dk);
  if (t < 60) return `${String(t)} dk`;
  if (t < 1440) return `${String(Math.floor(t / 60))} sa ${String(t % 60).padStart(2, '0')} dk`;
  return `${String(Math.floor(t / 1440))} g ${String(Math.floor((t % 1440) / 60))} sa`;
}
