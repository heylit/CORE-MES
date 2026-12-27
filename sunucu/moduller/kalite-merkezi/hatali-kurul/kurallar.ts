import { HATALI_KURUL_BIRIM_ADLARI, HATALI_KURUL_ISLEMLERI, HATALI_KURUL_YERINE, HATALI_KURULLARI, type HataliKurulBirimi } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import type { AyarAnahtari } from '#paylasilan/ayarlar.ts';
import type { KmKurulSatiri } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';

export const KURUL_AYARLARI = {
  hurda: 'kalite-merkezi.kurul-hurda', red: 'kalite-merkezi.kurul-red', rework: 'kalite-merkezi.kurul-rework', kabul: 'kalite-merkezi.kurul-kabul',
  sartli_kabul: 'kalite-merkezi.kurul-sartli-kabul',
} as const satisfies Record<HataliKarari, AyarAnahtari>;
export type KurulCiddiyeti = 'Majör' | 'Kritik';
export interface HataliKurulImzasi { birim: HataliKurulBirimi; karar: 'onay' | 'ret'; kisiId: number; yerine: boolean }
export interface HataliKurulKisisi { id: number; sistemYoneticisi: boolean; islemler: readonly string[] }
export interface HataliKurulGirdisi {
  ciddiyet: KurulCiddiyeti; acik: boolean; yazanKisiId: number; imzalar: readonly HataliKurulImzasi[];
  // Etkin kişiler; işlemler rolden ve ek işlemden gelir, yönetici bayrağı birim yetkisi sayılmaz.
  kisiler: readonly HataliKurulKisisi[];
}
export interface HataliKurulBirimDurumu { birim: HataliKurulBirimi; onay: boolean; hal: KmKurulSatiri['hal']; yetkililer: readonly number[]; yerineImzalayanlar: readonly number[] }

const kurulTanimi = (c: KurulCiddiyeti) => HATALI_KURULLARI[c]!;
export const kurulBirimleri = (c: KurulCiddiyeti): readonly HataliKurulBirimi[] => [...kurulTanimi(c).degerlendiren, kurulTanimi(c).onaylayan];
const yerineYetkilisiMi = (k: HataliKurulKisisi): boolean => k.sistemYoneticisi && k.islemler.includes(HATALI_KURUL_YERINE);

// Kararı yazan başka imza veremez. Değerlendirmede kişi kendi adına tek birimi imzalar; yerine attığı imza bu hakkı tüketmez.
// Onay imzası bu kurulda yerine dahil hiç imzası olmayan kişiden alınır.
export function hataliKurulDurumu(g: HataliKurulGirdisi): HataliKurulBirimDurumu[] {
  const { onaylayan, degerlendiren } = kurulTanimi(g.ciddiyet);
  const kendiImzasi = new Set(g.imzalar.filter((i) => !i.yerine).map((i) => i.kisiId));
  const herImza = new Set(g.imzalar.map((i) => i.kisiId));
  const degerlendirildi = degerlendiren.every((b) => g.imzalar.some((i) => i.birim === b && i.karar === 'onay'));
  return kurulBirimleri(g.ciddiyet).map((birim) => {
    const onay = birim === onaylayan;
    const satir = (hal: KmKurulSatiri['hal'], yetkililer: number[] = [], yerineImzalayanlar: number[] = []) => ({ birim, onay, hal, yetkililer, yerineImzalayanlar });
    const imza = g.imzalar.find((i) => i.birim === birim);
    if (imza) return satir(imza.karar === 'onay' ? 'uygun' : 'uygun-degil');
    if (!g.acik) return satir('imzalanmadi');
    if (onay && !degerlendirildi) return satir('sirada');
    const uygunlar = g.kisiler.filter((k) => k.id !== g.yazanKisiId && !(onay ? herImza : kendiImzasi).has(k.id));
    const yetkililer = uygunlar.filter((k) => k.islemler.includes(HATALI_KURUL_ISLEMLERI[birim])).map((k) => k.id);
    if (yetkililer.length > 0) return satir('bekliyor', yetkililer);
    const yerine = g.kisiler.filter((k) => yerineYetkilisiMi(k) && k.id !== g.yazanKisiId && !(onay && herImza.has(k.id))).map((k) => k.id);
    return yerine.length > 0 ? satir('yetkilisiz', [], yerine) : satir('imzacisiz');
  });
}

// Kişinin bu kurulda verebileceği ilk imza; ekran, görev ve uç aynı işlevi okur.
export function hataliKurulHakki(satirlar: readonly HataliKurulBirimDurumu[], kisiId: number): { birim: HataliKurulBirimi; yerine: boolean } | null {
  const kendi = satirlar.find((s) => s.yetkililer.includes(kisiId));
  if (kendi) return { birim: kendi.birim, yerine: false };
  const yerine = satirlar.find((s) => s.yerineImzalayanlar.includes(kisiId));
  return yerine ? { birim: yerine.birim, yerine: true } : null;
}

export type ImzaEngeli = { tur: 'yetki' | 'cakisma'; ileti: string };
export function hataliImzaEngeli(g: HataliKurulGirdisi, birim: HataliKurulBirimi, kisi: HataliKurulKisisi): ImzaEngeli | null {
  const satirlar = hataliKurulDurumu(g);
  const s = satirlar.find((x) => x.birim === birim);
  const ad = HATALI_KURUL_BIRIM_ADLARI[birim];
  const cakisma = (ileti: string): ImzaEngeli => ({ tur: 'cakisma', ileti });
  const yerineci = yerineYetkilisiMi(kisi);
  if (!yerineci && !Object.values(HATALI_KURUL_ISLEMLERI).some((i) => kisi.islemler.includes(i))) return { tur: 'yetki', ileti: 'Kurul imzası verme yetkiniz yok.' };
  if (!s) return cakisma(`${ad} bu kurulda imzalamaz.`);
  if (!g.acik) return cakisma('Kurul kapandı; imza eklenemez.');
  if (s.hal === 'uygun' || s.hal === 'uygun-degil') return cakisma(`${ad} imzaladı; birim bir kez imzalar.`);
  if (kisi.id === g.yazanKisiId) return cakisma('Kararı siz yazdınız; aynı karara başka imza veremezsiniz.');
  if (s.hal === 'sirada') return cakisma('Önce değerlendirmeler tamamlanmalı.');
  if (s.yetkililer.includes(kisi.id) || s.yerineImzalayanlar.includes(kisi.id)) return null;
  const birimKisisi = kisi.islemler.includes(HATALI_KURUL_ISLEMLERI[birim]);
  if ((birimKisisi || yerineci) && g.imzalar.some((i) => i.kisiId === kisi.id && (s.onay || !i.yerine))) {
    return cakisma('Bu kurulda başka imzanız var; bu birimi başka biri imzalar.');
  }
  if (yerineci && s.yetkililer.length > 0) return cakisma(`${ad} biriminin yetkilisi var; yerine imzalanamaz.`);
  return { tur: 'yetki', ileti: `${ad} adına imza yetkiniz yok.` };
}

export const hataliImzaGerekceIster = (karar: 'onay' | 'ret', yerine: boolean): boolean => karar === 'ret' || yerine;

// Tek ret kurulu kapatır; onay, bütün birimler imzalayınca olur.
export function hataliKurulSonucu(ciddiyet: KurulCiddiyeti, imzalar: readonly HataliKurulImzasi[]): 'onaylandi' | 'reddedildi' | null {
  if (imzalar.some((i) => i.karar === 'ret')) return 'reddedildi';
  return kurulBirimleri(ciddiyet).every((b) => imzalar.some((i) => i.birim === b)) ? 'onaylandi' : null;
}

// Geç'te reddedilen karar uygulanmıştır. Gerekçeyle kabulü onaylayan birimin yetkilisi yazar, birimde uygun kişi yoksa sistem yöneticisi;
// kararı yazan ve reddeden kendi kararını kapatamaz.
export function redKabulEdenler(g: Pick<HataliKurulGirdisi, 'ciddiyet' | 'yazanKisiId' | 'kisiler'> & { reddedenKisiId: number | null }): number[] {
  const uygunlar = g.kisiler.filter((k) => k.id !== g.yazanKisiId && k.id !== g.reddedenKisiId);
  const yetkililer = uygunlar.filter((k) => k.islemler.includes(HATALI_KURUL_ISLEMLERI[kurulTanimi(g.ciddiyet).onaylayan]));
  return (yetkililer.length > 0 ? yetkililer : uygunlar.filter(yerineYetkilisiMi)).map((k) => k.id);
}

const CIDDIYET_SIRASI: readonly unknown[] = ['Minör', 'Majör', 'Kritik'];
// Kurulu ciddiyet açar: karardan sonra yükselirse karar, imzalaması gereken kişilere sorulmadan geçmiş olur. kararCiddiyeti: imzaya giden, yoksa null.
export function ciddiyetYukselir(onceki: unknown, yeni: unknown, kararCiddiyeti: KurulCiddiyeti | null): boolean {
  return CIDDIYET_SIRASI.indexOf(yeni) > Math.max(CIDDIYET_SIRASI.indexOf(onceki), CIDDIYET_SIRASI.indexOf(kararCiddiyeti));
}

export const KURUL_ILETILERI = {
  yok: 'Kurul bulunamadı.',
  kapandi: 'Kurul kapandı; karar geri çekilemez.',
  gecGeriCekilmez: 'Karar yazıldığında uygulandı; geri çekilemez. Uygun bulmuyorsanız kurulda "Uygun değil" imzalayın.',
  redGerekcesi: 'Uygun değilse gerekçe yazın.',
  yerineGerekcesi: 'Birimin yerine imzalarken gerekçe yazın.',
  redYok: 'Bu kurulda kabul bekleyen ret yok.',
  redKabulYetkisi: 'Reddi onaylayan birimin yetkilisi kabul eder; kararı yazan ve reddeden kabul edemez.',
  ncrKurulda: 'Hatalı parça kararının kurul imzası sürüyor ya da ret çözülmedi; uygunsuzluk kaydı kapatılamaz, silinemez.',
  ciddiyetYukselmez: 'Ciddiyet karardan sonra yükseltilemez.',
  dosyaYok: 'Dosya bulunamadı.',
} as const;
