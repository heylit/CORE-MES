import type { KmEtkilenenSorusu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { KAPALI, MRB_KARAR_BEKLIYOR } from '../sabitler.ts';
import type { Ncr } from '../tipler.ts';

// Uygunsuzluk (NCR) ekranının saf kuralları; uygulamadaki karşılığı adıyla yazılı.

type NcrAlanlari = Partial<Ncr>;

// Kapanmış NCR ve DÖF sunucuda kilitlidir (258 a): düzeltme yeni kayıtla yapılır.
export const KILIT_ILETISI = 'Kapanmış uygunsuzluk, DÖF ve VIR, sonuçlanmış muayene ve lot kabul kaydı değiştirilemez; düzeltme yeni kayıtla yapılır.';

export interface KayitSorunu {
  metin: string;
  // 3: kaydı durdurur; kontrol adımında da gösterilir.
  agirlik: number;
}

const MIKTAR = /^\d{1,11}(\.\d{1,3})?$/;

// Etkilenen miktar stok miktarıdır. Eski kayıtta duran okunamayan miktar yalnız kendisi ya da stoğun arandığı bir alan değişince sorulur;
// kapanışı ve not düzeltmesini durdurmaz (sunucu da aynı kuralı koşar).
export function etkilenenMiktarHatasi(d: NcrAlanlari, onceki: NcrAlanlari | null): string | undefined {
  const metin = (v: unknown): string => String(v ?? '').trim();
  const miktar = metin(d.miktar).replace(',', '.');
  if (miktar === '' || MIKTAR.test(miktar)) return undefined;
  const degisen = (k: 'miktar' | 'lot' | 'emir' | 'parcaNo'): boolean => onceki === null || metin(d[k]) !== metin(onceki[k]);
  const aranir = d.durum !== KAPALI && (metin(d.lot) !== '' || metin(d.emir) !== '') && (degisen('lot') || degisen('emir') || degisen('parcaNo'));
  return degisen('miktar') || aranir ? 'Miktar 0 ya da daha büyük olmalı, en çok üç ondalıkla yazılır.' : undefined;
}

// Kontrol adımındaki uyarılar ve kaydı durduran kurallar (uygulamadaki iki ileti).
export function ncrSorunlari(d: NcrAlanlari): KayitSorunu[] {
  const sorun: KayitSorunu[] = [];
  if (d.durum === KAPALI && (d.mrb ?? MRB_KARAR_BEKLIYOR) === MRB_KARAR_BEKLIYOR) sorun.push({ metin: 'MRB kararı verilmeden NCR kapatılamaz', agirlik: 3 });
  if ((d.mrb ?? '').includes('müşteri onaylı') && !d.mrbGerekce) sorun.push({ metin: 'Müşteri onaylı kararda onay referansı gerekli', agirlik: 3 });
  return sorun;
}

// Kapama ve MRB kararı kalite mühendisinindir (sunucu da `onayla` ister). Yetkisi olmayan kişi bu iki değeri değiştiremez;
// ekran seçenekleri gizler, bu denetim gizlenmiş seçeneğin elle gelmesine karşıdır.
export function yetkiGereken(d: NcrAlanlari, onceki: NcrAlanlari | null): boolean {
  const kapaniyor = d.durum === KAPALI && onceki?.durum !== KAPALI;
  const kararDegisti = !!d.mrb && d.mrb !== MRB_KARAR_BEKLIYOR && onceki?.mrb !== d.mrb;
  return kapaniyor || kararDegisti;
}

export interface NcrSuzgeci {
  q: string;
  // 'açık': kapalı olmayanlar; '': hepsi; öteki: o durum.
  d: string;
  s: string;
}

export const ILK_SUZGEC: NcrSuzgeci = { q: '', d: 'açık', s: '' };

export function ncrSuz<T extends NcrAlanlari>(liste: readonly T[], f: NcrSuzgeci, arsivliGoster: boolean): T[] {
  let l = liste.filter((x) => arsivliGoster || !x.arsiv).sort((a, b) => (b.tarih ?? '').localeCompare(a.tarih ?? ''));
  if (f.d === 'açık') l = l.filter((x) => x.durum !== KAPALI);
  else if (f.d) l = l.filter((x) => x.durum === f.d);
  if (f.s) l = l.filter((x) => x.ciddiyet === f.s);
  if (f.q) {
    const q = f.q.toLocaleLowerCase('tr');
    l = l.filter((x) => [x.no, x.parcaNo, x.parcaAdi, x.lot, x.proje, x.tanim, x.hataTipi].join(' ').toLocaleLowerCase('tr').includes(q));
  }
  return l;
}

// navCounts.ncr: kapalı olmayanlar; kritik açık varsa kötü.
export function ncrSayisi(liste: readonly NcrAlanlari[]): { n: number; kotu: boolean } {
  const acik = liste.filter((x) => x.durum !== KAPALI);
  return { n: acik.length, kotu: acik.some((x) => x.ciddiyet === 'Kritik') };
}

export interface ParetoSatiri { etiket: string; deger: number; kumulatif: number }

// paretoChart: hata tipine göre adet ve kümülatif yüzde; parantezli açıklama etikette kısalır.
export function hataParetosu(liste: readonly NcrAlanlari[]): ParetoSatiri[] {
  const sayi = new Map<string, number>();
  for (const n of liste) { const k = n.hataTipi || 'Diğer'; sayi.set(k, (sayi.get(k) ?? 0) + 1); }
  const sirali = [...sayi.entries()].sort((a, b) => b[1] - a[1]);
  const toplam = sirali.reduce((t, a) => t + a[1], 0) || 1;
  let birikim = 0;
  return sirali.map(([k, v]) => { birikim += v; return { etiket: k.split(' (')[0] ?? k, deger: v, kumulatif: Math.round((100 * birikim) / toplam) }; });
}

// Tespit yerine göre adet; müşteride ya da sahada bulunan kötü tonla.
export function tespitYerleri(liste: readonly NcrAlanlari[]): { etiket: string; deger: number; ton?: 'hata' }[] {
  const sayi = new Map<string, number>();
  for (const n of liste) { const k = n.kaynak || '—'; sayi.set(k, (sayi.get(k) ?? 0) + 1); }
  return [...sayi.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => (/Müşteri/.test(k) ? { etiket: k, deger: v, ton: 'hata' as const } : { etiket: k, deger: v }));
}

// DÖF açarken öndeğerler (capaFromNcr).
export const dofOnDegerleri = (n: Ncr) => ({ ncrRef: n._id, baslik: `${n.parcaNo ?? ''}: ${n.hataTipi ?? ''}`, sorumlu: n.sorumlu ?? '' });

// Serbest bırakılan miktar red miktarını geçmez, en çok üç ondalıktır. Sıfır da adettir: kayıt kapanır, lot kırmızı kalır (5383).
export function serbestMiktarHatasi(girilen: string, red: number | string): string | null {
  const v = girilen.trim().replace(',', '.');
  if (!MIKTAR.test(v) || Number(v) > Number(red)) return `Miktarı 0 ile ${String(red)} arasında, en çok üç ondalıkla yazın.`;
  return null;
}

// ---- 5385: etkilenen parçaların adetleri ----------------------------------------------------------------------------------------
// Satır anahtarı → kutuda yazan. Boş kutu sıfırdır.
export type EtkilenenDegerleri = Readonly<Record<string, string>>;
type EtkilenenSorusu = KmEtkilenenSorusu['etkilenenParcalar'];

const duz = (v: string | undefined): string => (v ?? '').trim().replace(',', '.');
// Ondalıklı adetler binde tam sayıyla toplanır.
const bindesi = (v: string | undefined): number => (MIKTAR.test(duz(v)) ? Math.round(Number(duz(v)) * 1000) : 0);
const bindeYaz = (n: number): string => String(n / 1000).replace('.', ',');
const SECILMEYEN: readonly string[] = ['yolda', 'hatali', 'kendi'];
const secilir = (s: EtkilenenSorusu['satirlar'][number]): boolean => !SECILMEYEN.includes(s.hal);

export function etkilenenAlanHatasi(girilen: string, enCok: string): string | null {
  if (duz(girilen) === '') return null;
  if (!MIKTAR.test(duz(girilen))) return 'Sayı yazın, en çok üç ondalık.';
  return bindesi(girilen) > bindesi(enCok) ? `En çok ${enCok.replace('.', ',')}.` : null;
}
// eksik: miktardan az yazıldıysa ayrılmayacak olan; hiç yazılmamışken söylenmez.
export function etkilenenToplami(soru: EtkilenenSorusu, degerler: EtkilenenDegerleri): { ayrilacak: string; zaten: string; yazilan: string; eksik: string | null; fazla: boolean } {
  const topla = (kirmizi: boolean) => soru.satirlar.filter((s) => secilir(s) && (s.hal === 'kirmizi') === kirmizi).reduce((t, s) => t + bindesi(degerler[s.anahtar]), 0);
  const ayrilacak = topla(false), zaten = topla(true), kalan = bindesi(soru.miktar) - ayrilacak - zaten;
  const yazildi = soru.satirlar.some((s) => duz(degerler[s.anahtar]) !== '');
  return { ayrilacak: bindeYaz(ayrilacak), zaten: bindeYaz(zaten), yazilan: bindeYaz(ayrilacak + zaten), eksik: kalan > 0 && yazildi ? bindeYaz(kalan) : null, fazla: kalan < 0 };
}
export const etkilenenCevabi = (soru: EtkilenenSorusu, degerler: EtkilenenDegerleri): { anahtar: string; miktar: string }[] =>
  soru.satirlar.filter((s) => secilir(s) && duz(degerler[s.anahtar]) !== '').map((s) => ({ anahtar: s.anahtar, miktar: duz(degerler[s.anahtar]) }));
// Stok değişince yeniden sorulur; satırı duran ve hâlâ sığan cevap kutuda kalır.
export const siganCevap = (soru: EtkilenenSorusu, onceki: readonly { anahtar: string; miktar: string }[]): EtkilenenDegerleri =>
  Object.fromEntries(onceki.filter((o) => soru.satirlar.some((s) => s.anahtar === o.anahtar && secilir(s) && bindesi(o.miktar) <= bindesi(s.enCok))).map((o) => [o.anahtar, o.miktar.replace('.', ',')]));
