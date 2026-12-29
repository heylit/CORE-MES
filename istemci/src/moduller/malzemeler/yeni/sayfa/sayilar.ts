import type { GelecekSatiri } from '#paylasilan/sozlesme/malzeme-izi.ts';
import type { BakiyeSatiri, MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { AdimliEmirOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ilerlemeyeGirer } from '#paylasilan/sozlesme/ust-kayit-listesi.ts';
import { yalnizMusteriMalzemesiMi } from '../kurallar/tedarik-tipi.ts';
import type { KartKaydi } from '../tipler.ts';

// Kart sayfasındaki sayıların tek tanımı: üstteki sayı, Genel ve sekme aynı işlevden okur.

// Miktarlar numeric metindir; ondalık toplamın son basamağı kaymasın diye yuvarlanır.
const yuvarla = (n: number): number => Math.round(n * 1e6) / 1e6;
const topla = (l: readonly { miktar: string }[]): number => yuvarla(l.reduce((t, x) => t + Number(x.miktar), 0));

export const sayi = (m: string | number): string => Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 3 });
export const birimli = (m: string | number, birim: string | null | undefined): string => (birim ? `${sayi(m)} ${birim}` : sayi(m));

type Rezerve = MalzemeAyrintiCevabi['rezerveler'][number];

// Yalnız statüsüz ayrılan serbest miktarın parçasıdır: statülü ayrılan ara durumdaki parçadandır, karışırsa üç sayı tutmaz.
export const iseAyrilanlar = (rezerveler: readonly Rezerve[]): Rezerve[] =>
  rezerveler.filter((r) => r.statuId === null).sort((a, b) => Number(b.miktar) - Number(a.miktar));

// aradan: ara durumdaki parçadan ayrılan. Sunucunun `rezerve` toplamı ikisini birlikte sayar.
export interface AyrilanOzeti { ayrilan: number; isSayisi: number; ayrilmamis: number; aradan: number }
export function ayrilanOzeti(stok: Pick<MalzemeAyrintiCevabi, 'satir' | 'rezerveler'>): AyrilanOzeti {
  const l = iseAyrilanlar(stok.rezerveler);
  const ayrilan = topla(l);
  return { ayrilan, isSayisi: l.length, ayrilmamis: yuvarla(Number(stok.satir.serbest) - ayrilan), aradan: topla(stok.rezerveler.filter((r) => r.statuId !== null)) };
}
// Ayrılan malzeme fasondayken serbest sayılmaz; eksi yazmak yerine fark söylenir.
export const ayrilmamisMetni = (o: AyrilanOzeti): string =>
  (o.ayrilmamis < 0 ? `ayrılan serbestten ${sayi(-o.ayrilmamis)} fazla` : `ayrılmamış ${sayi(o.ayrilmamis)}`);

const birimAnahtari = (b: string | null | undefined): string => (b ?? '').replace(/\s+/gu, '').toLocaleLowerCase('tr-TR');

// toplam null: hiçbir satırın birimi kartınkiyle aynı değil. digerBirim: toplama katılmayan satır sayısı.
export interface GelecekOzeti { toplam: number | null; siparis: number; digerBirim: number; ilk: string | null; gecikti: boolean }
export function gelecekOzeti(gelecek: readonly GelecekSatiri[], kartBirimi: string | null | undefined, bugun: string): GelecekOzeti {
  const k = birimAnahtari(kartBirimi);
  const uyan = gelecek.filter((g) => k !== '' && birimAnahtari(g.birim) === k);
  const ilk = gelecek.map((g) => g.tarih).filter((t): t is string => t !== null).sort()[0] ?? null;
  return {
    toplam: gelecek.length > 0 && uyan.length === 0 ? null : topla(uyan),
    siparis: gelecek.length, digerBirim: gelecek.length - uyan.length, ilk, gecikti: ilk !== null && ilk < bugun,
  };
}

// Gelen miktar her birim için ayrı toplanır, kartın birimi önce: satır alış birimiyle gelir, katsayısı burada bilinmez.
export function gelecekToplamlari(gelecek: readonly GelecekSatiri[], kartBirimi: string | null | undefined): string[] {
  const birimler = new Map<string, { birim: string; satirlar: GelecekSatiri[] }>();
  for (const g of gelecek) {
    const k = birimAnahtari(g.birim);
    const v = birimler.get(k) ?? { birim: g.birim.trim(), satirlar: [] };
    v.satirlar.push(g);
    birimler.set(k, v);
  }
  const once = birimAnahtari(kartBirimi);
  return [...birimler].sort(([a], [b]) => Number(b === once) - Number(a === once)).map(([k, v]) => birimli(topla(v.satirlar), k === once ? kartBirimi : v.birim));
}

// Üretimde: planlı ve başlamış işler. Partilere dağıtılmış ana iş üretmez, adedi partilerindedir.
export function uretimdekiler<E extends Pick<AdimliEmirOzeti, 'durum' | 'ustKayit' | 'adet'>>(emirler: readonly E[]): { isler: E[]; adet: number; taslak: number } {
  const isler = emirler.filter((e) => (e.durum === 'planli' || e.durum === 'basladi') && ilerlemeyeGirer(e));
  return { isler, adet: yuvarla(isler.reduce((t, e) => t + e.adet, 0)), taslak: emirler.filter((e) => e.durum === 'taslak').length };
}

// Nerede: alınabilecek yerler çoktan aza. Karantina, hurda, fason ve eksi bakiye burada sayılmaz, yalnız miktarı söylenir.
export interface NeredeOzeti { yerler: BakiyeSatiri[]; serbestDisi: number; eksi: number }
export function neredeOzeti(bakiyeler: readonly BakiyeSatiri[]): NeredeOzeti {
  const arti = bakiyeler.filter((b) => Number(b.miktar) > 0);
  return {
    yerler: arti.filter((b) => b.serbestte === true).sort((a, b) => Number(b.miktar) - Number(a.miktar)),
    serbestDisi: topla(arti.filter((b) => b.serbestte !== true)),
    eksi: bakiyeler.filter((b) => Number(b.miktar) < 0).length,
  };
}

// Türünde işe yarayan ve boş kalan alanlar; bolum: alanın düzenlendiği föy bölümü.
export interface EksikAlan { ad: string; bolum: string }
// Ayarda zorunlu işaretli boş alan (adım numarasıyla) başta gelir: "Tamamla" onu açar. Aynı alan iki kez yazılmaz.
export interface EksikOzeti { zorunlu: string[]; onerilen: string[]; ilk: { adim: number } | { bolum: string } | null }
export function eksikOzeti(alanlar: readonly EksikAlan[], onayEksikleri: readonly { no: number; ad: string }[]): EksikOzeti {
  const zorunlu = onayEksikleri.map((e) => e.ad.charAt(0).toLocaleLowerCase('tr') + e.ad.slice(1));
  const kalan = alanlar.filter((a) => !zorunlu.includes(a.ad));
  const [z, o] = [onayEksikleri[0], kalan[0]];
  return { zorunlu, onerilen: kalan.map((a) => a.ad), ilk: z ? { adim: z.no } : o ? { bolum: o.bolum } : null };
}
export function eksikAlanlar(x: Pick<KartKaydi, 'tur' | 'com' | 'g'>): EksikAlan[] {
  const g = x.g as Readonly<Record<string, unknown>> | undefined;
  // Yalnız müşterinin gönderdiği malzemenin tedarikçisi olmaz.
  const tedarikci: [unknown, EksikAlan][] = yalnizMusteriMalzemesiMi(g?.['tedarik']) ? [] : [[x.com.ted, { ad: 'tedarikçi', bolum: 'Ticari' }]];
  const uretilen = (agirlikBolumu: string): [unknown, EksikAlan][] => [
    [g?.['resim'], { ad: 'teknik resim no', bolum: 'Tanım' }], [g?.['net'], { ad: 'net ağırlık', bolum: agirlikBolumu }],
  ];
  const alanlar: Partial<Record<string, [unknown, EksikAlan][]>> = {
    hammadde: tedarikci, ticari_mal: tedarikci, sarf: [...tedarikci, [g?.['marka'], { ad: 'marka', bolum: 'Ticari' }]],
    mamul: uretilen('Ambalaj ve uygunluk'), yarimamul: uretilen('Ölçü ve kalite'),
  };
  return (alanlar[x.tur ?? ''] ?? []).filter(([d]) => d === undefined || d === null || String(d).trim() === '').map(([, a]) => a);
}
