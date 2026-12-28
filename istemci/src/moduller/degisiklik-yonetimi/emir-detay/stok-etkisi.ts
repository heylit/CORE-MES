import type { KararSatiri, StokEtkisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { KararKodu } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import { sayiYaz } from '../../../ortak/arayuz/durum.ts';

// 5411: stok kararının stoğa etkisi, ekran metinleri (saf). Sayılar sunucudan bugünkü hâliyle gelir; alan yoksa hiçbir şey söylenmez.

type Karar = Pick<KararSatiri, 'hedef' | 'verilenKod' | 'stokEtkisi'>;
const LOTSUZ = 'Lotu olmayan parça ayrılamadı, depoda elle ayırın.';
const IS_EMRI = 'İş emri kendiliğinden açılmaz.';
const PARCA_YOK = 'Bu lotta parça yok. Parça üretilmiş ya da lot numarası değişmiş olabilir, stoktan bakın.';
const varMi = (m: string): boolean => Number(m) > 0;
// Stok binde birle tutulur; miktar yuvarlanmadan yazılır.
const adet = (e: StokEtkisi, m: string | number): string => `${sayiYaz(Number(m))} ${e.birim?.trim() || 'adet'}`;
// Binde birlik miktarlar kayan noktada kaymasın.
const topla = (l: readonly { miktar: string }[]): number => Math.round(l.reduce((t, x) => t + Number(x.miktar), 0) * 1000) / 1000;

const baskaKayitMetni = (e: StokEtkisi, kod: KararKodu | null): string[] =>
  e.baskaKayitlar.map((b) => `${adet(e, b.miktar)} ${b.no} kaydında; ${kod === 'rework' ? 'ne olacağı o kayıt kapanırken sorulur' : 'o kayıt da Hurda ile kapanmazsa serbest kalır'}.`);

// Lotta kapanmış kayıtlardan kırmızı duran parça var mı. Depodan hurdaya çıkmış olabilir: adedi söylenmez.
function kapanmistanKirmizi(e: StokEtkisi): boolean {
  const acikta = e.uygunsuzluklar.filter((u) => u.acik).map((u) => ({ miktar: String(Number(u.ayrilan) - Number(u.birakilan)) }));
  const sahipsiz = topla([{ miktar: e.toplam }]) - topla([...e.ayrilmayan, { miktar: e.yolda }, ...e.baskaKayitlar, ...acikta]);
  return sahipsiz > 0 && !e.iadeBekliyor;
}

// O parça, bırakan bir kararla kapanmış kayıttan kaldıysa o kayıt.
const kirmiziKalan = (e: StokEtkisi): StokEtkisi['uygunsuzluklar'][number] | undefined =>
  kapanmistanKirmizi(e) ? e.uygunsuzluklar.find((u) => !u.tutuyor && Number(u.ayrilan) > Number(u.birakilan)) : undefined;

// Kalite kararının ayraç içindeki koşulu (müşteri onaylı) hücreye sığmaz; tamamı uygunsuzluğun kendisindedir.
const kisaSonuc = (s: string): string => s.replace(/ \([^)]*\)$/, '');
const nasilKapandi = (sonuc: string | null): string => sonuc === null ? 'kapandı' : `${kisaSonuc(sonuc)} ile kapandı`;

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
  const lotlu = k.hedef === 'stok', hurda = k.verilenKod === 'hurda', yeniden = k.verilenKod === 'rework', kalan = topla(e.ayrilmayan);
  const uygunsuzluklar = e.uygunsuzluklar.map((u) => ({
    kimlik: u.kimlik, no: u.no, acik: u.acik, durum: u.acik ? 'Açık' : u.sonuc === null ? 'Kapalı' : `Kapalı: ${kisaSonuc(u.sonuc)}`, ayrinti: kayitAyrintisi(e, u, lotlu),
  }));
  const bagli = uygunsuzluklar.length > 0;
  if (!bagli && !e.silinen && !hurda && !yeniden) return null;
  const satirlar: string[] = [];
  if (!bagli && e.silinen) satirlar.push('Uygunsuzluk silinmiş.');
  if (!bagli && !e.silinen) satirlar.push(varMi(e.toplam) || !lotlu ? 'Bu karar stoğa işlenmedi.' : PARCA_YOK);
  if (bagli && !lotlu) satirlar.push(LOTSUZ);
  if (lotlu) {
    // Bırakan kararla kapanmış lotta serbest parça olağandır; hurda denmişse yine söylenir.
    const acik = e.uygunsuzluklar.some((u) => u.acik), tutuluyor = acik || hurda || (yeniden && !bagli);
    if (tutuluyor && kalan > 0 && !e.iadeBekliyor) satirlar.push(bagli ? `Lotta ${adet(e, kalan)} daha var, ayrılmadı.` : `Lotta ayrılmamış ${adet(e, kalan)} var.`);
    if (tutuluyor && varMi(e.yolda)) satirlar.push(`${adet(e, e.yolda)} yolda, ayrılmadı.`);
    if (e.iadeBekliyor) satirlar.push('Lot müşteri iadesi kararını karantinada bekliyor.');
    if (tutuluyor) satirlar.push(...baskaKayitMetni(e, k.verilenKod));
    const onceki = kirmiziKalan(e);
    if (acik && onceki) satirlar.push(`${onceki.no} kaydından kırmızı kalan parçaya ne olacağı sonraki uygunsuzluk kapanırken sorulur.`);
    const tutan = acik ? undefined : e.uygunsuzluklar.find((u) => u.tutuyor);
    if (yeniden && tutan && kalan === 0 && kapanmistanKirmizi(e)) satirlar.push(`Lot ${nasilKapandi(tutan.sonuc)}, kırmızı kalır.`);
    if (k.verilenKod !== null && !hurda && acik) satirlar.push(yeniden ? 'Parça işlenip kontrolü geçince uygunsuzluğu kapatın.' : 'Lotu bırakmak için uygunsuzluğu kapatın.');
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
  if (k.hedef === 'partisiz_stok') return kod !== 'hurda' && kod !== 'rework' ? [] : [varMi(e.toplam) ? `Uygunsuzluk açılır. ${LOTSUZ.replace('ayrılamadı', 'ayrılamaz')}${kod === 'rework' ? ` ${IS_EMRI}` : ''}` : 'Stokta lotsuz parça kalmamış, uygunsuzluk açılmaz.'];
  if (k.hedef !== 'stok') return [];
  if (kod !== 'hurda' && kod !== 'rework' && kod !== 'beklet') return acik ? [`Karar ${acik.no} kaydına yazılır, lot ayrılmış kalır. Lotu bırakmak için uygunsuzluğu kapatın.`] : [];
  if (!varMi(e.toplam)) return [PARCA_YOK, ...(acik ? [`Karar ${acik.no} kaydına yazılır.`] : [])];
  const kalan = topla(e.ayrilmayan), onceki = kirmiziKalan(e);
  const tutan = acik ? undefined : e.uygunsuzluklar.find((u) => u.tutuyor), acilmaz = tutan !== undefined && kalan === 0;
  const satirlar = acilmaz ? [`Lot ${tutan.no} kaydında ${nasilKapandi(tutan.sonuc)}, kırmızı kalır; yeni kayıt açılmaz.`]
    : e.iadeBekliyor && !acik ? ['Uygunsuzluk açılır. Lot müşteri iadesi kararını zaten karantinada bekliyor.']
      : acik && kalan === 0 ? [`Karar ${acik.no} kaydına yazılır, lot ayrılmış kalır.`]
        : acik ? [`Karar ${acik.no} kaydına yazılır. Lotta ayrılmamış ${adet(e, kalan)} için yeni uygunsuzluk açılır.`]
          : [`${kod === 'beklet' ? 'Lot' : 'İmzalayınca lot'} ayrılır ve uygunsuzluk açılır. ${lottakiMetni(e)}`];
  if (varMi(e.yolda)) satirlar.push(`${adet(e, e.yolda)} yolda; teslim alınınca serbest girer.`);
  satirlar.push(...baskaKayitMetni(e, kod));
  if (onceki) satirlar.push(kod === 'hurda' ? `${onceki.no} kaydından kırmızı kalan parça sonradan "Yeniden işle" ile bırakılabilir.` : `${onceki.no} kaydından kırmızı kalan parçaya ne olacağı sonraki uygunsuzluk kapanırken sorulur.`);
  if (acilmaz) return satirlar;
  satirlar.push('Kalite kapatana kadar sevk edilmez, yeni emre verilmez; süren emrin sayımı durmaz.');
  if (kod === 'rework' && !e.iadeBekliyor) satirlar.push('İşlenip kontrolü geçen adet uygunsuzluk kapanırken yazılır ve serbest kalır.');
  if (kod === 'rework') satirlar.push(IS_EMRI);
  return satirlar;
}

export const acikUygunsuzluklar = (kararlar: readonly Karar[]): number =>
  kararlar.reduce((n, k) => n + (k.stokEtkisi?.uygunsuzluklar.filter((u) => u.acik).length ?? 0), 0);
