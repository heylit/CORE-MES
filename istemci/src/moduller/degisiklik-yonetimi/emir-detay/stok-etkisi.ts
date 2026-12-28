import type { KararSatiri, StokEtkisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { KararKodu } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import { sayiYaz } from '../../../ortak/arayuz/durum.ts';

// 5411: stok kararının stoğa etkisi, ekran metinleri (saf). Sayılar sunucudan bugünkü hâliyle gelir; alan yoksa hiçbir şey söylenmez.

type Karar = Pick<KararSatiri, 'hedef' | 'verilenKod' | 'stokEtkisi'>;
const LOTSUZ = 'Lotu olmayan parça ayrılamadı, depoda elle ayırın.';
const PARCA_YOK = 'Bu lotta parça yok. Parça üretilmiş ya da lot numarası değişmiş olabilir, stoktan bakın.';
const varMi = (m: string): boolean => Number(m) > 0;
// Stok binde birle tutulur; miktar yuvarlanmadan yazılır.
const adet = (e: StokEtkisi, m: string | number): string => `${sayiYaz(Number(m))} ${e.birim?.trim() || 'adet'}`;
// Binde birlik miktarlar kayan noktada kaymasın.
const topla = (l: readonly { miktar: string }[]): number => Math.round(l.reduce((t, x) => t + Number(x.miktar), 0) * 1000) / 1000;

const baskaKayitMetni = (e: StokEtkisi): string[] =>
  e.baskaKayitlar.map((b) => `${adet(e, b.miktar)} ${b.no} kaydında; o kayıt da Hurda ile kapanmazsa serbest kalır.`);

// Kalite kararının ayraç içindeki koşulu (müşteri onaylı) hücreye sığmaz; tamamı uygunsuzluğun kendisindedir.
const kisaSonuc = (s: string): string => s.replace(/ \([^)]*\)$/, '');

export interface EtkiUygunsuzlugu { kimlik: string; no: string; acik: boolean; durum: string; ayrinti: string | null }
export interface EtkiGorunumu { uygunsuzluklar: EtkiUygunsuzlugu[]; satirlar: string[] }

function kayitAyrintisi(e: StokEtkisi, u: StokEtkisi['uygunsuzluklar'][number], lotlu: boolean): string | null {
  if (!lotlu) return null;
  const parcalar = [`${adet(e, u.ayrilan)} ayrıldı`, ...(varMi(u.birakilan) ? [`${adet(e, u.birakilan)} bırakıldı`] : [])];
  const lot = u.baskaLot === null ? '' : u.baskaLot === '' ? '. Kayıtta lot yazmıyor' : `. Kayıtta ${u.baskaLot} lotu yazıyor`;
  return `${parcalar.join(', ')}${lot}`;
}

// Karar hücresinde görünenler; söylenecek bir şey yoksa null.
export function etkiGorunumu(k: Karar): EtkiGorunumu | null {
  const e = k.stokEtkisi;
  if (!e) return null;
  const lotlu = k.hedef === 'stok', hurda = k.verilenKod === 'hurda', kalan = topla(e.ayrilmayan);
  const uygunsuzluklar = e.uygunsuzluklar.map((u) => ({
    kimlik: u.kimlik, no: u.no, acik: u.acik, durum: u.acik ? 'Açık' : u.sonuc === null ? 'Kapalı' : `Kapalı: ${kisaSonuc(u.sonuc)}`, ayrinti: kayitAyrintisi(e, u, lotlu),
  }));
  const bagli = uygunsuzluklar.length > 0;
  if (!bagli && !e.silinen && !hurda) return null;
  const satirlar: string[] = [];
  if (!bagli && e.silinen) satirlar.push('Uygunsuzluk silinmiş.');
  if (!bagli && !e.silinen) satirlar.push(varMi(e.toplam) || !lotlu ? 'Bu karar stoğa işlenmedi.' : PARCA_YOK);
  if (bagli && !lotlu) satirlar.push(LOTSUZ);
  if (lotlu) {
    // Bırakan kararla kapanmış lotta serbest parça olağandır; hurda denmişse yine söylenir.
    const tutuluyor = e.uygunsuzluklar.some((u) => u.acik) || hurda;
    if (tutuluyor && kalan > 0 && !e.iadeBekliyor) satirlar.push(bagli ? `Lotta ${adet(e, kalan)} daha var, ayrılmadı.` : `Lotta ayrılmamış ${adet(e, kalan)} var.`);
    if (tutuluyor && varMi(e.yolda)) satirlar.push(`${adet(e, e.yolda)} yolda, ayrılmadı.`);
    if (e.iadeBekliyor) satirlar.push('Lot müşteri iadesi kararını karantinada bekliyor.');
    if (tutuluyor) satirlar.push(...baskaKayitMetni(e));
    if (k.verilenKod !== null && !hurda && e.uygunsuzluklar.some((u) => u.acik)) satirlar.push('Lotu bırakmak için uygunsuzluğu kapatın.');
  }
  return { uygunsuzluklar, satirlar };
}

function lottakiMetni(e: StokEtkisi): string {
  const kalan = topla(e.ayrilmayan);
  if (kalan === 0) return 'Lotta ayrılacak parça yok.';
  const hepsiHam = e.ayrilmayan.every((p) => p.parca === null);
  const dokum = hepsiHam ? '' : `: ${e.ayrilmayan.map((p) => `${adet(e, p.miktar)} ${p.parca ?? 'işlenmemiş'}`).join(', ')}`;
  // Lotun bir kısmı yolda ya da başka kayıttaysa bu sayı lotun tamamı değildir.
  const birKismi = varMi(e.yolda) || e.baskaKayitlar.length > 0;
  return birKismi ? `Ayrılacak ${adet(e, kalan)}${dokum}.` : `Lotta ${adet(e, kalan)} var${dokum}.`;
}

// Karar verilmeden önce pencerede söylenenler. Bağlı uygunsuzluk açıkken yeni kayıt yalnız ayrılmamış parça için açılır.
export function kararOncesi(k: Karar, kod: KararKodu): string[] {
  const e = k.stokEtkisi;
  if (!e) return [];
  const acik = e.uygunsuzluklar.find((u) => u.acik);
  if (k.hedef === 'partisiz_stok') return kod !== 'hurda' ? [] : [varMi(e.toplam) ? `Uygunsuzluk açılır. ${LOTSUZ.replace('ayrılamadı', 'ayrılamaz')}` : 'Stokta lotsuz parça kalmamış, uygunsuzluk açılmaz.'];
  if (k.hedef !== 'stok') return [];
  if (kod !== 'hurda' && kod !== 'beklet') {
    if (acik) return [`Karar ${acik.no} kaydına yazılır, lot ayrılmış kalır. Lotu bırakmak için uygunsuzluğu kapatın.`];
    return kod === 'rework' ? ["Lot ayrılmaz; ayırmak için önce Karantinada beklet'i seçin."] : [];
  }
  if (!varMi(e.toplam)) return [PARCA_YOK, ...(acik ? [`Karar ${acik.no} kaydına yazılır.`] : [])];
  const kalan = topla(e.ayrilmayan);
  const satirlar = e.iadeBekliyor && !acik ? ['Uygunsuzluk açılır. Lot müşteri iadesi kararını zaten karantinada bekliyor.']
    : acik && kalan === 0 ? [`Karar ${acik.no} kaydına yazılır, lot ayrılmış kalır.`]
      : acik ? [`Karar ${acik.no} kaydına yazılır. Lotta ayrılmamış ${adet(e, kalan)} için yeni uygunsuzluk açılır.`]
        : [`${kod === 'hurda' ? 'İmzalayınca lot' : 'Lot'} ayrılır ve uygunsuzluk açılır. ${lottakiMetni(e)}`];
  if (varMi(e.yolda)) satirlar.push(`${adet(e, e.yolda)} yolda; teslim alınınca serbest girer.`);
  satirlar.push(...baskaKayitMetni(e), 'Kalite kapatana kadar sevk edilmez, yeni emre verilmez; süren emrin sayımı durmaz.');
  return satirlar;
}

export const acikUygunsuzluklar = (kararlar: readonly Karar[]): number =>
  kararlar.reduce((n, k) => n + (k.stokEtkisi?.uygunsuzluklar.filter((u) => u.acik).length ?? 0), 0);
