import { adresAraliktaMi, adresCoz, type AgAraligi } from '#paylasilan/ag-araligi.ts';
import { cm1Coz, KALITE_DURUM_KODLARI, kimlikKodu } from '#paylasilan/etiket-kodu.ts';
import { KOD_ONEKI, kodTuru, okunurKod } from '#paylasilan/kod-sozlugu.ts';
import { tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import type { KatalogTuru } from '#paylasilan/sozlesme/malzemeler.ts';
import type { HataliEtiketHali, KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { Bekleyen, Koli } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import type { HataliKaydiOzeti, RefakatKartiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EN_COK_ADET, KOD_KENAR_MODUL, SATIR_ARALIGI, type KayitTuru, type OnizlemeOgesi, type OzelOlcu, type Sablon, type SablonTuru, type SablonOgesi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { etiketliHataliKarari, REFAKAT_KOPYA_SAYISI } from '#paylasilan/etiket-sabitleri.ts';
import { simgeCoz } from '#paylasilan/etiket-piktogramlari.ts';
import { KALIN_GENIS, NORMAL_GENIS, OLCULEN_HARFLER } from './harf-genislikleri.ts';
import { YAZICI_AGI_DEGISKENI } from './ag.ts';
import { FORM_SABLONLARI } from './form-sablonlari.ts';
import { ORTAK_CIZIMLER, REFAKAT_ADIM_SAYISI } from './tablo-cizimleri.ts';
import { kodMatrisi } from './kod-matrisi.ts';
import { SERIT_KOD_BASLIGI, SERIT_KOD_EN_KUCUK, cm1Sigdir, cm1Yaz, kodUstSiniri, seritKodBasligiVar, seritKodYazisi } from './kod-yaz.ts';

// Saf kurallar: yerleşim (mm -> satır ve QR matrisi), sınır denetimi ve yazıcıya giden metnin arındırılması.
// Kural numaraları KURAL-TEST.md'deki testlere bağlıdır.

export type AlanDegerleri = Readonly<Record<string, string | null>>;

// EM-1: öğe etiketin dışına taşmaz; taşan şablon basılmaz.
export function sablonHatalari(s: Sablon): string[] {
  const hatalar: string[] = [];
  if (s.genislik <= 0 || s.yukseklik <= 0) hatalar.push('Etiket ölçüsü sıfırdan büyük olmalı.');
  s.ogeler.forEach((o, i) => {
    const [gen, yuk] = o.tur === 'kod' || o.tur === 'simge' ? [o.boyut, o.boyut] : [o.genislik, o.yukseklik];
    if (o.x + gen > s.genislik + 1e-9 || o.y + yuk > s.yukseklik + 1e-9) hatalar.push(`${i + 1}. öğe etiketin dışına taşıyor.`);
    if (o.tur === 'metin' && o.yaziMm > o.yukseklik + 1e-9) hatalar.push(`${i + 1}. öğenin yazısı kutusundan büyük.`);
  });
  return hatalar;
}

// EM-37: standart dışı rulo. Tasarım girilen ölçüye en ve boydan küçük kalan oranla (orantılı) ölçeklenir ve ortalanır; QR kare,
// yerleşim aynı kalır, artan kenar boş kalır.
const yuvarla = (v: number) => Math.round(v * 1e4) / 1e4;
export function olcekle(s: Sablon, olcu: OzelOlcu): { sablon: Sablon; olcek: number } {
  const olcek = Math.min(olcu.genislik / s.genislik, olcu.yukseklik / s.yukseklik);
  const dx = (olcu.genislik - s.genislik * olcek) / 2;
  const dy = (olcu.yukseklik - s.yukseklik * olcek) / 2;
  const x = (v: number) => yuvarla(dx + v * olcek);
  const y = (v: number) => yuvarla(dy + v * olcek);
  const o = (v: number) => Math.floor(v * olcek * 1e4) / 1e4;
  const ogeler = s.ogeler.map((g): SablonOgesi => {
    if (g.tur === 'kod' || g.tur === 'simge') return { ...g, x: x(g.x), y: y(g.y), boyut: o(g.boyut) };
    if (g.tur === 'metin') return { ...g, x: x(g.x), y: y(g.y), genislik: o(g.genislik), yukseklik: o(g.yukseklik), yaziMm: o(g.yaziMm) };
    // Kalınlık da aynı oranla küçülür (dolu kutu dolu kalır); yazıcı dili çizgiyi en az bir noktayla basar.
    return { ...g, x: x(g.x), y: y(g.y), genislik: o(g.genislik), yukseklik: o(g.yukseklik), kalinlik: o(g.kalinlik) };
  });
  return { sablon: { ...s, genislik: olcu.genislik, yukseklik: olcu.yukseklik, ogeler }, olcek };
}

// EM-38: okunurluk. QR karesi (modül) ve en küçük yazı ölçekle küçülür. Sınırın altı basılmaz (yazıcı 203 dpi'de bir kareyi iki
// noktadan az basar, tarayıcı okumaz); uyarı aralığında basılır, okutup denemesi söylenir. Eşikler denemeyle değişebilir.
export const KOD_MODUL_EN_AZ_MM = 0.25;
export const KOD_MODUL_UYARI_MM = 0.375;
export const YAZI_EN_AZ_MM = 1;
export const YAZI_UYARI_MM = 1.5;
const sayiYaz = (v: number) => String(Math.floor(v * 100) / 100).replace('.', ',');
export const kodModulu = (o: Extract<OnizlemeOgesi, { tur: 'kod' }>): number => o.boyut / (o.kareler.length + 2 * KOD_KENAR_MODUL);
const enKucukYazi = (s: Sablon): number | null => {
  const yazilar = s.ogeler.flatMap((g) => (g.tur === 'metin' ? [g.yaziMm] : []));
  return yazilar.length === 0 ? null : Math.min(...yazilar);
};
const enKucukKare = (ogeler: readonly OnizlemeOgesi[]): number | null => {
  const kareler = ogeler.flatMap((g) => (g.tur === 'kod' ? [kodModulu(g)] : []));
  return kareler.length === 0 ? null : Math.min(...kareler);
};
// Tasarım ölçüsündeki yerleşimden: QR karesi ve yazı ölçekle doğru orantılıdır; en küçük ölçü yukarı yuvarlanır.
export function enKucukOlcu(tasarim: Sablon, tasarimOgeleri: readonly OnizlemeOgesi[]): { genislik: number; yukseklik: number } {
  const kare = enKucukKare(tasarimOgeleri);
  const yazi = enKucukYazi(tasarim);
  const oran = Math.max(kare === null ? 0 : KOD_MODUL_EN_AZ_MM / kare, yazi === null ? 0 : YAZI_EN_AZ_MM / yazi) * 1.02;
  return { genislik: Math.max(10, Math.ceil(tasarim.genislik * oran)), yukseklik: Math.max(10, Math.ceil(tasarim.yukseklik * oran)) };
}
export function okunurluk(olcekli: Sablon, ogeler: readonly OnizlemeOgesi[], enKucuk: { genislik: number; yukseklik: number }): { engel: string | null; uyarilar: string[] } {
  const kare = enKucukKare(ogeler);
  const yazi = enKucukYazi(olcekli);
  const sinir = `Bu etiket için en küçük ölçü ${enKucuk.genislik}x${enKucuk.yukseklik} mm.`;
  if (kare !== null && kare < KOD_MODUL_EN_AZ_MM - 1e-9) return { engel: `Bu ölçüde kod okunmaz (modül ${sayiYaz(kare)} mm, en az ${sayiYaz(KOD_MODUL_EN_AZ_MM)} mm). ${sinir}`, uyarilar: [] };
  if (yazi !== null && yazi < YAZI_EN_AZ_MM - 1e-9) return { engel: `Bu ölçüde yazı okunmaz (${sayiYaz(yazi)} mm, en az ${sayiYaz(YAZI_EN_AZ_MM)} mm). ${sinir}`, uyarilar: [] };
  const uyarilar: string[] = [];
  if (kare !== null && kare < KOD_MODUL_UYARI_MM - 1e-9) uyarilar.push(`Kod küçük (modül ${sayiYaz(kare)} mm; 203 dpi'de 3 nokta ${sayiYaz(KOD_MODUL_UYARI_MM)} mm): ilk etiketi basıp okutarak deneyin.`);
  if (yazi !== null && yazi < YAZI_UYARI_MM) uyarilar.push(`En küçük yazı ${sayiYaz(yazi)} mm: yakından okunur.`);
  return { engel: null, uyarilar };
}

// EM-2: milimetre yazıcı noktasına en yakın tam noktaya yuvarlanır (203 dpi'de 1 mm = 8 nokta).
export const noktaya = (mm: number, dpi: number): number => Math.round((mm * dpi) / 25.4);

// EM-3: yazıcının yerleşik yazı tipinde Türkçe harf olmayabilir; sadeleştirme harfi en yakın ASCII harfe çevirir.
const SADE: Record<string, string> = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' };
export const sadelestir = (metin: string): string => metin.replace(/[çÇğĞıİöÖşŞüÜ]/g, (h) => SADE[h] ?? h);

// Satır sonu ve denetim karakteri yazıcı komutunu böler; etikete giden her metinden önce atılır.
export const tekSatir = (metin: string): string => metin.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

// Metin satırlara sözcük sınırından bölünür; sığmayan son satır "..." ile kesilir. Satır genişliği harf başına ölçülür
// (harf-genislikleri.ts): tek bir ortalama oran büyük ve kalın harfi dar sayıp yazıyı kutudan ve simgenin altına taşırıyordu.
// SATIR_BASI zorunlu satır başıdır (refakat rotası adım başına satır basar, kart #707). Satır sonu karakteri değildir: tekSatir onu
// atmaz, gelen veride satır sonu eskisi gibi boşluk olur.
export const HARF_ORANI = 0.6;
export const SATIR_BASI = ' ';
const OLCULEN = new Set(OLCULEN_HARFLER);
export function harfGenisligi(harf: string, kalin: boolean): number {
  return (kalin ? KALIN_GENIS : NORMAL_GENIS)[harf] ?? (OLCULEN.has(harf) ? HARF_ORANI : 1);
}
export function metinGenisligi(metin: string, yaziMm: number, kalin = false): number {
  let toplam = 0;
  for (const harf of metin) toplam += harfGenisligi(harf, kalin);
  return toplam * yaziMm;
}
type Sigar = (metin: string) => boolean;
const sigdiran = (genislikMm: number, yaziMm: number, kalin: boolean): Sigar => (metin) => metinGenisligi(metin, yaziMm, kalin) <= genislikMm + 1e-9;
// Satıra sığmayan sözcük, satıra sığan son ayıraçtan (- / . _) sonra bölünür; ayıraç yoksa satır sonundan.
const AYIRACLAR = new Set(['-', '/', '.', '_']);
function kesimYeri(harfler: readonly string[], sigar: Sigar): number {
  let sigan = 1;
  while (sigan < harfler.length && sigar(harfler.slice(0, sigan + 1).join(''))) sigan++;
  for (let i = sigan - 1; i > 0; i--) if (AYIRACLAR.has(harfler[i] ?? '')) return i + 1;
  return sigan;
}
// Satır, sonraki satırla aynı sözcüğün parçasıysa bitisik, aynı paragraftaysa devam taşır; kesilen son satır bunlarla doldurulur.
type Satir = { metin: string; bitisik: boolean; devam: boolean };
// Sayı ile birimi ("12 adet", "6 bölme × 4 kat") satır sonu ayırmaz: bu sözcükler bir öbek olur. Öbek satıra tek başına da
// sığmıyorsa sözcüklerine ayrılır.
const SAYI = /^[\d.,x×/-]*\d[\d.,x×/-]*$/;
function obekler(sozcukler: readonly string[]): string[][] {
  const sonuc: string[][] = [];
  for (const [i, sozcuk] of sozcukler.entries()) {
    const onceki = sozcukler[i - 1];
    const son = sonuc[sonuc.length - 1];
    if (son && onceki !== undefined && (SAYI.test(onceki) || onceki === '×' || sozcuk === '×')) son.push(sozcuk);
    else sonuc.push([sozcuk]);
  }
  return sonuc;
}
function paragrafiBol(paragraf: string, sigar: Sigar): Satir[] {
  const satirlar: Satir[] = [];
  let satir = '';
  const ekle = (sozcuk: string) => {
    let kalan = [...sozcuk];
    while (kalan.length > 0) {
      const aday = satir === '' ? kalan.join('') : `${satir} ${kalan.join('')}`;
      if (sigar(aday)) { satir = aday; kalan = []; continue; }
      if (satir !== '') { satirlar.push({ metin: satir, bitisik: false, devam: true }); satir = ''; continue; }
      const kesim = kesimYeri(kalan, sigar);
      satirlar.push({ metin: kalan.slice(0, kesim).join(''), bitisik: true, devam: true });
      kalan = kalan.slice(kesim);
    }
  };
  for (const obek of obekler(paragraf.split(/\s+/).filter(Boolean))) {
    const metin = obek.join(' ');
    if (obek.length === 1 || sigar(satir === '' ? metin : `${satir} ${metin}`)) { ekle(metin); continue; }
    if (satir !== '' && sigar(metin)) { satirlar.push({ metin: satir, bitisik: false, devam: true }); satir = ''; ekle(metin); continue; }
    for (const sozcuk of obek) ekle(sozcuk);
  }
  if (satir !== '') satirlar.push({ metin: satir, bitisik: false, devam: true });
  const son = satirlar[satirlar.length - 1];
  if (son) son.devam = false;
  return satirlar;
}
const satirSayisi = (yukseklikMm: number, yaziMm: number) => Math.max(1, Math.floor(yukseklikMm / (yaziMm * SATIR_ARALIGI) + 1e-9));
const bol = (metin: string, genislikMm: number, yaziMm: number, kalin: boolean): Satir[] =>
  metin.split(SATIR_BASI).flatMap((p) => paragrafiBol(p, sigdiran(genislikMm, yaziMm, kalin)));
// EM-3: metin kutusunun satırlarına sözcük bölmeden sığmıyorsa yazı 0,1 mm adımlarla küçülür; en çok tasarım boyunun
// EN_KUCUK_YAZI_ORANI'na kadar (okunurluk); kod daha da küçülebilir (aşağıda). O da yetmezse sözcük ayıraçtan bölünür, artan satır kesilir.
export const EN_KUCUK_YAZI_ORANI = 0.6;
export function sigdirilmisYazi(metin: string, genislikMm: number, yukseklikMm: number, yaziMm: number, kalin = false): number {
  const sigar = (y: number) => { const b = bol(metin, genislikMm, y, kalin); return b.every((s) => !s.bitisik) && b.length <= satirSayisi(yukseklikMm, y); };
  if (metin === '' || sigar(yaziMm)) return yaziMm;
  for (let y = Math.floor(yaziMm * 10 - 1e-6) / 10; y >= yaziMm * EN_KUCUK_YAZI_ORANI - 1e-9; y = Math.round((y - 0.1) * 10) / 10) {
    if (sigar(y)) return y;
  }
  // Hiçbir boyda sığmıyorsa ad tasarım boyunda kesilir. Boşluksuz kod kimliktir, kesilmesin: okunurluk uyarı sınırına
  // (YAZI_UYARI_MM) kadar küçülmeye devam eder; o da yetmezse en küçük boyda daha çok harfi görünüyorsa o boyda kalır.
  if (/\s/.test(metin)) return yaziMm;
  const taban = Math.min(yaziMm, YAZI_UYARI_MM);
  for (let y = Math.floor(yaziMm * EN_KUCUK_YAZI_ORANI * 10 - 1e-6) / 10; y >= taban - 1e-9; y = Math.round((y - 0.1) * 10) / 10) {
    if (sigar(y)) return y;
  }
  const enKucuk = Math.ceil(yaziMm * EN_KUCUK_YAZI_ORANI * 10 - 1e-6) / 10;
  const gorunen = (y: number) => satirlaraBol(metin, genislikMm, yukseklikMm, y, kalin).join('').replace(/\.\.\.$/, '').length;
  return gorunen(enKucuk) > gorunen(yaziMm) ? enKucuk : yaziMm;
}
export function satirlaraBol(metin: string, genislikMm: number, yukseklikMm: number, yaziMm: number, kalin = false): string[] {
  const enCokSatir = satirSayisi(yukseklikMm, yaziMm);
  const satirlar = bol(metin, genislikMm, yaziMm, kalin);
  if (satirlar.length <= enCokSatir) return satirlar.map((s) => s.metin);
  // Son satır paragrafın kalanıyla doldurulup "..." sığana kadar kısaltılır; yer varken erken kesilmez.
  let dolu = '';
  for (let i = enCokSatir - 1; i < satirlar.length; i++) {
    const s = satirlar[i];
    if (!s) break;
    dolu += s.metin;
    if (!s.devam) break;
    if (!s.bitisik) dolu += ' ';
  }
  const sigar = sigdiran(genislikMm, yaziMm, kalin);
  let son = [...dolu];
  while (son.length > 0 && !sigar(`${son.join('').trimEnd()}...`)) son = son.slice(0, -1);
  return [...satirlar.slice(0, enCokSatir - 1).map((s) => s.metin), `${son.join('').trimEnd()}...`];
}

// EM-4: değeri olmayan alan basılmaz (null sıfıra ya da "yok"a çevrilmez); sabit metin "=" ile başlar.
export function alanDegeri(alan: string, veri: AlanDegerleri): string | null {
  if (alan.startsWith('=')) return alan.slice(1);
  const deger = veri[alan];
  return deger === undefined || deger === null || deger.trim() === '' ? null : deger;
}

// Kodun içeriği etiket türünden ve TASARIM boyundan çıkar, yerleşimden ve özel ölçüden bağımsızdır (KURGU 3.8): okuyan ekran her yerleşimde aynı
// bilgiyi bulur. Sığmayan son alanlar düşer (kod-yaz.ts); bilgi yazısı kodun neyi taşıdığını ve düşen alanı söyler (KURGU 3.7).
const KOD_TUR_ADI: Record<SablonTuru, string> = {
  konum: 'KONUM', raf: 'RAF', malzeme: 'MALZEME', lot: 'LOT', refakat: 'REFAKAT', istasyon: 'İSTASYON', 'kalite-durum': 'KALİTE', 'hatali-parca': 'HATALI PARÇA', 'sevk-koli': 'SEVK KOLİSİ', teslim: 'TESLİM', deneme: 'DENEME',
};
export function kodHazirla(tur: SablonTuru, tasarim: { genislik: number; yukseklik: number }, veri: AlanDegerleri): AlanDegerleri {
  const ham = veri['qr'];
  if (ham === undefined || ham === null || cm1Coz(ham) === null) return veri;
  const k = cm1Sigdir(ham, kodUstSiniri(tasarim.genislik, tasarim.yukseklik));
  const ozet = cm1Coz(k.metin);
  const bt = ozet?.basim ?? null;
  const satirlar = [
    `${KOD_TUR_ADI[tur]} · CM1`,
    k.alanlar.slice(1).filter((a) => a !== 'BT').join(' '),
    bt === null ? '' : `Basım ${bt.slice(8, 10)}.${bt.slice(5, 7)}.${bt.slice(0, 4)}`,
    k.eksik.length === 0 ? '' : `Eksik: ${k.eksik.join(' ')}`,
  ].filter((x) => x !== '');
  // Başlık: tür adı ve etiketi tanıtan değer (lot no, kod, emir no); yoksa kodun kimliği.
  const tanitan = veri['lotNo'] ?? veri['kod'] ?? veri['emirNo'] ?? (ozet === null ? null : ozet.kimlik.deger);
  return {
    ...veri, qr: k.metin, kodBilgi: satirlar.join(SATIR_BASI), kodBasim: satirlar.find((x) => x.startsWith('Basım')) ?? null, kodEksik: k.eksik.length === 0 ? null : k.eksik.join(' '),
    // 50x25'te yalnız tür ve basım (alan anahtarları satırı önce düşer, KURGU 3.7).
    kodBilgiKisa: [satirlar[0], satirlar.find((x) => x.startsWith('Basım')), satirlar.find((x) => x.startsWith('Eksik'))].filter((x) => x !== undefined).join(SATIR_BASI),
    kodBaslik: tanitan === null || tanitan === '' ? KOD_TUR_ADI[tur] : `${KOD_TUR_ADI[tur]} ${tanitan}`,
  };
}

// Etiketin çizimi ortak ızgarayla mı; seçmeli yerleşimler aynı tabandan türer ama eski çizimdir.
const ortakMi = (s: Sablon): boolean => s.yerlesim === 'serit' && ORTAK_CIZIMLER.has(s.taban ?? s.anahtar);
// Başlıktaki numara ve adı olmayan büyük kod küçülünce ya da bölününce satırının düşey ortasında kalır.
type MetinOgesi = Extract<SablonOgesi, { tur: 'metin' }>;
type MetinYeri = Extract<OnizlemeOgesi, { tur: 'metin' }>;
function satirinaOrtala(o: MetinOgesi, oge: MetinYeri): OnizlemeOgesi {
  if (!(o.ters === true && o.saga === true) && o.alan !== 'kod' && o.alan !== 'kKodYok') return oge;
  return { ...oge, y: yuvarla2(o.y + (o.yaziMm - oge.satirlar.length * oge.yaziMm) * SATIR_ARALIGI / 2) };
}
// Tek satıra okunur sığmayan büyük kod kesilmez: bütün satırları göze sığan en büyük boyda ayıracından bölünür.
function kesilmeyenKod(o: MetinOgesi, oge: MetinYeri, metin: string): MetinYeri {
  if (o.alan !== 'kod' || oge.satirlar.join('').replaceAll(' ', '') === metin.replaceAll(' ', '')) return oge;
  for (let y = oge.yaziMm; y >= ORTAK_EN_KUCUK_YAZI - 1e-9; y = Math.round((y - 0.1) * 10) / 10) {
    const l = bol(metin, o.genislik, y, o.kalin);
    if (l.length > satirSayisi(o.yukseklik, y)) continue;
    const satirlar = l.map((x) => x.metin);
    return { ...oge, yaziMm: y, satirlar, ...metinYeri(o, satirlar, y) };
  }
  return oge;
}
export function yerlesim(s: Sablon, veri0: AlanDegerleri, sade: boolean, tasarim: { genislik: number; yukseklik: number } = s): OnizlemeOgesi[] {
  const ogeler: OnizlemeOgesi[] = [];
  const veri = kodHazirla(s.tur, tasarim, veri0);
  for (const o of s.ogeler) {
    const oge = ogeYerlesimi(o, veri, sade);
    if (oge === null) continue;
    if (oge.tur === 'kod') ogeler.push(...qrVeKodu(s, o, oge)); else ogeler.push(oge.tur === 'metin' && o.tur === 'metin' && ortakMi(s) ? satirinaOrtala(o, kesilmeyenKod(o, oge, tekSatir(sade ? sadelestir(veri[o.alan] ?? '') : veri[o.alan] ?? ''))) : oge);
  }
  return ogeler;
}

// EM-34 (2885, 2885-1 a): kamerayla okutamayan kodu elle yazabilsin diye QR'ın taşıdığı metin QR'ın hemen altına basılır.
// QR'ın altında, QR genişliğinde başka öğeye ve etiket kenarına değmeden yer varsa yazı oraya girer, QR boyutu değişmez; yoksa QR kendi
// kutusunda yazı satırı kadar küçülür ve ortalanır (2885-1 a, 2168-2 b'deki 46 mm bu kartla yaklaşık 43 mm olur). Yer hesabı şablonun
// düzeninden yapılır; koşullu öğeler de varmış sayılır (basılan etiket veriye göre kaymaz).
export const KOD_ALTI_EN_KUCUK_YAZI = 1.6;
export const KOD_ALTI_EN_BUYUK_YAZI = 2.2;
const KOD_ALTI_YAZI_ORANI = 0.07;
const KOD_ALTI_ARALIK = 0.15;
const SERIT_YAN_PAY = 1.4;
const ETIKET_KENAR_PAYI = 0.5;
type Kutu = { x: number; y: number; genislik: number; yukseklik: number };
const kutusu = (o: SablonOgesi): Kutu => (o.tur === 'kod' || o.tur === 'simge' ? { x: o.x, y: o.y, genislik: o.boyut, yukseklik: o.boyut } : o);
export function kodAltiYeri(s: Sablon, qrOgesi: SablonOgesi): number {
  const qr = kutusu(qrOgesi);
  const ust = qr.y + qr.yukseklik;
  const ortusur = (k: Kutu) => k.x < qr.x + qr.genislik - 1e-9 && k.x + k.genislik > qr.x + 1e-9;
  let alt = s.yukseklik - ETIKET_KENAR_PAYI;
  for (const o of s.ogeler) {
    const k = kutusu(o);
    if (o === qrOgesi || !ortusur(k)) continue;
    if (k.y >= ust - 1e-9) alt = Math.min(alt, k.y);
    // QR'ı içine alan çerçevenin alt çizgisi de sınırdır (durum etiketinin red çerçevesi).
    else if (o.tur === 'kutu' && k.y + k.yukseklik > ust && k.x <= qr.x && k.x + k.genislik >= qr.x + qr.genislik) alt = Math.min(alt, k.y + k.yukseklik - o.kalinlik);
  }
  return Math.max(0, alt - ust - KOD_ALTI_ARALIK);
}
// 4602: uzaktan okutulan yer etiketleri (raf, yer, teslim yeri, malzeme kodu) 100x100'de büyük kodludur; kodun altında kimlik
// şerit kimliği gibi değil büyük kodun yazısıyla basılır. Ortak ızgarayla çizilen etiketlerin hepsi şeritsizdir; kod kendi gözündedir.
export const BUYUK_KODLU_TABANLAR: ReadonlySet<string> = new Set([...ORTAK_CIZIMLER.keys(), ...FORM_SABLONLARI.map((s) => s.anahtar)]);
type QrYerlesimi = Extract<OnizlemeOgesi, { tur: 'kod' }>;
// Ortak ızgarada yazı bundan küçük basılmaz; dar etikette kod gözünden bu kadar dardır.
const ORTAK_EN_KUCUK_YAZI = 1.4;
const DAR_GOZ_PAYI = 2.5;
// Tek satıra okunur sığmayan kimlik ayıracından bölünür, yer yetmezse karekod o kadar küçülür: kesik kimlik elle yazılamaz.
function ikiSatirliKod(o: Extract<SablonOgesi, { tur: 'kod' }>, qr: QrYerlesimi, kod: string, yer: number, genislik: number): OnizlemeOgesi[] {
  const y = ORTAK_EN_KUCUK_YAZI, satirlar = satirlaraBol(kod, genislik, 1000, y, false);
  const boyut = yuvarla2(o.boyut - Math.max(0, satirlar.length * y * SATIR_ARALIGI - yer)), orta = o.x + o.boyut / 2;
  return [{ ...qr, x: yuvarla2(orta - boyut / 2), boyut }, ...satirlar.map((m, i): OnizlemeOgesi => {
    const w = Math.min(genislik, metinGenisligi(m, y, false));
    return { tur: 'metin', x: yuvarla2(orta - w / 2), y: yuvarla2(o.y + boyut + KOD_ALTI_ARALIK + i * y * SATIR_ARALIGI), genislik: w, yaziMm: y, kalin: false, satirlar: [m] };
  })];
}
function qrVeKodu(s: Sablon, o: SablonOgesi, qr: QrYerlesimi): OnizlemeOgesi[] {
  if (o.tur !== 'kod' || qr.veri === '') return [qr];
  const yer = kodAltiYeri(s, o);
  // Şerit (kart 3562): kod şeridin ortasındadır; kimlik kalın, en az 1,8 mm ve şerit eninde ortalanır (elle yazılacak yedek satır).
  const serit = (s.yerlesim === 'kod-seridi' || (s.yerlesim === 'serit' && !BUYUK_KODLU_TABANLAR.has(s.taban ?? s.anahtar))) && o.alan === 'qr';
  // Çerçeveli etikette kimlik kodun sol kenarından başlar ve şerit içinde biter; ortalanan uzun kimliğin ilk harfini çerçeve örter.
  const cerceveli = s.ogeler.some((c) => c.tur === 'kutu' && c.x === 0 && c.y === 0 && c.genislik === s.genislik && c.yukseklik === s.yukseklik);
  const ortak = ortakMi(s);
  const seritGenisligi = !serit ? o.boyut + (ortak && s.genislik <= 50 ? DAR_GOZ_PAYI : 0) : 2 * (o.x + o.boyut / 2) - (cerceveli ? o.x + 1 : SERIT_YAN_PAY);
  if (serit) return seritKodu(s, o, qr, yer, seritGenisligi, cerceveli ? o.x : 0);
  const istenen = serit ? (o.boyut >= 20 ? 2 : 1.8) : Math.min(KOD_ALTI_EN_BUYUK_YAZI, Math.max(KOD_ALTI_EN_KUCUK_YAZI, Math.round(o.boyut * KOD_ALTI_YAZI_ORANI * 10) / 10));
  const disari = yer >= KOD_ALTI_EN_KUCUK_YAZI;
  const yazi = disari ? Math.min(istenen, Math.floor(yer * 10) / 10) : istenen;
  const boyut = disari ? o.boyut : Math.round((o.boyut - yazi - KOD_ALTI_ARALIK) * 100) / 100;
  const kare: QrYerlesimi = { ...qr, x: o.x + (o.boyut - boyut) / 2, boyut };
  // Özet kodda (CM1) elle yazılacak metin yalnız kimliktir; kodun tamamı yazıya sığmaz ve elle yazılmaz.
  const ozet = cm1Coz(qr.veri);
  const elYazisi = ozet === null ? qr.veri : kimlikKodu(ozet);
  const yaziMm = sigdirilmisYazi(elYazisi, seritGenisligi, yazi, yazi, serit);
  if (ortak && yaziMm < ORTAK_EN_KUCUK_YAZI) return ikiSatirliKod(o, qr, elYazisi, yer, seritGenisligi);
  // Yazıcının yerleşik yazı tipi ortalama komutu bilmez; ölçülen harf genişliğiyle ortalanır.
  const genislik = Math.min(seritGenisligi, metinGenisligi(elYazisi, yaziMm, serit));
  return [kare, {
    tur: 'metin', x: o.x + (o.boyut - genislik) / 2, y: Math.round((o.y + boyut + KOD_ALTI_ARALIK) * 100) / 100, genislik, yaziMm, kalin: serit,
    satirlar: satirlaraBol(elYazisi, seritGenisligi, yaziMm, yaziMm, serit),
  }];
}

// 3758 b: şeritte karekodun altında "KOD" başlığı (dar etikette yok) ve kalın, eşit aralıklı, gruplu kod (okunurKod). Kod tek satıra
// sığana kadar SERIT_KOD_EN_KUCUK'e iner, yetmezse ayıraçtan ikinci satıra geçer; yer yetmezse karekod o kadar küçülür. Genişlik
// orantılı harf tablosuyla ölçülür: yazıcının yerleşik yazısı eşit aralıklı değildir ve tablo her harfi en az 0,6 sayar.
const yuvarla2 = (v: number): number => Math.round(v * 100) / 100;
function seritKodu(s: Sablon, o: Extract<SablonOgesi, { tur: 'kod' }>, qr: QrYerlesimi, yer: number, genislik: number, enSol: number): OnizlemeOgesi[] {
  const ozet = cm1Coz(qr.veri);
  const kod = okunurKod(ozet === null ? qr.veri : kimlikKodu(ozet));
  const baslikH = seritKodBasligiVar(s.genislik) ? SERIT_KOD_BASLIGI * SATIR_ARALIGI + 0.1 : 0;
  let yazi = seritKodYazisi(s.genislik, s.yukseklik);
  while (yazi > SERIT_KOD_EN_KUCUK + 1e-9 && metinGenisligi(kod, yazi, true) > genislik + 1e-9) yazi = Math.round((yazi - 0.1) * 10) / 10;
  const satirlar = metinGenisligi(kod, yazi, true) <= genislik + 1e-9 ? [kod] : satirlaraBol(kod, genislik, 1000, yazi, true);
  const gereken = baslikH + satirlar.length * yazi * SATIR_ARALIGI;
  const boyut = yuvarla2(o.boyut - Math.max(0, gereken - yer));
  const kare: QrYerlesimi = { ...qr, x: o.x + (o.boyut - boyut) / 2, boyut };
  const orta = o.x + o.boyut / 2;
  const satir = (metni: string, y: number, boy: number, mono: boolean): OnizlemeOgesi => {
    const w = Math.ceil(Math.min(genislik, metinGenisligi(metni, boy, true)) * 100) / 100;
    return { tur: 'metin', x: Math.max(enSol, yuvarla2(orta - w / 2)), y: yuvarla2(y), genislik: w, yaziMm: boy, kalin: true, satirlar: [metni], ...(mono ? { mono: true } : {}) };
  };
  let y = o.y + boyut + KOD_ALTI_ARALIK;
  const ogeler: OnizlemeOgesi[] = [kare];
  if (baslikH > 0) { ogeler.push(satir('KOD', y, SERIT_KOD_BASLIGI, false)); y += baslikH; }
  for (const m of satirlar) { ogeler.push(satir(m, y, yazi, true)); y += yazi * SATIR_ARALIGI; }
  return ogeler;
}

// Yazıcının yerleşik yazı tipi ortalama komutu bilmez; ortalanan ve sağa yaslanan yazı en geniş satırın ölçülen genişliğiyle kaydırılır.
function metinYeri(o: MetinOgesi, satirlar: readonly string[], yaziMm: number): { x: number; genislik: number } {
  const kaydir = o.ortala ? 0.5 : o.saga ? 1 : 0;
  if (kaydir === 0) return { x: o.x, genislik: o.genislik };
  const genislik = Math.min(o.genislik, Math.ceil(Math.max(...satirlar.map((m) => metinGenisligi(m, yaziMm, o.kalin))) * 100) / 100);
  return { x: yuvarla2(o.x + (o.genislik - genislik) * kaydir), genislik };
}

// EM-26 (kart 2168): koşullu öğe yalnız koşul alanının değeri varken basılır; tanınmayan simge değeri basılmaz.
function ogeYerlesimi(o: SablonOgesi, veri: AlanDegerleri, sade: boolean): OnizlemeOgesi | null {
  if (o.tur !== 'kod' && o.kosul !== undefined && alanDegeri(o.kosul, veri) === null) return null;
  if (o.tur === 'kutu') return { tur: 'kutu', x: o.x, y: o.y, genislik: o.genislik, yukseklik: o.yukseklik, kalinlik: o.kalinlik };
  const ham = alanDegeri(o.alan, veri);
  if (ham === null) return null;
  // QR içeriği kimliktir ve ASCII'dir; sadeleştirme yalnız okunan yazıya uygulanır.
  if (o.tur === 'kod') { const v = tekSatir(ham); return { tur: 'kod', x: o.x, y: o.y, boyut: o.boyut, veri: v, simge: o.simge ?? 'dm', kareler: kodMatrisi(v, o.simge ?? 'dm') }; }
  if (o.tur === 'simge') { const c = simgeCoz(tekSatir(ham)); return c === null ? null : { tur: 'simge', x: o.x, y: o.y, boyut: o.boyut, ...c }; }
  const metin = tekSatir(sade ? sadelestir(ham) : ham);
  const yaziMm = sigdirilmisYazi(metin, o.genislik, o.yukseklik, o.yaziMm, o.kalin);
  const satirlar = satirlaraBol(metin, o.genislik, o.yukseklik, yaziMm, o.kalin);
  return {
    tur: 'metin', y: o.y, ...metinYeri(o, satirlar, yaziMm), yaziMm, kalin: o.kalin, satirlar, ...(o.ters ? { ters: true } : {}), ...(o.mono ? { mono: true } : {}),
  };
}

// Koyu modüller satır satır birleşik dikdörtgenlere çevrilir; iki dil de QR'ı yazıcının QR komutuyla değil, kutu komutuyla basar.
// Böylece basılan QR önizlemeyle aynı matristir ve yazıcı modeline göre değişen QR komutuna bağlı kalınmaz.
export interface Dikdortgen { x: number; y: number; genislik: number; yukseklik: number }
export function kodDikdortgenleri(kareler: boolean[][], x: number, y: number, modul: number): Dikdortgen[] {
  const sonuc: Dikdortgen[] = [];
  kareler.forEach((satir, sy) => {
    let bas = -1;
    for (let sx = 0; sx <= satir.length; sx++) {
      const koyu = satir[sx] === true;
      if (koyu && bas < 0) bas = sx;
      if (!koyu && bas >= 0) {
        sonuc.push({ x: x + (bas + KOD_KENAR_MODUL) * modul, y: y + (sy + KOD_KENAR_MODUL) * modul, genislik: (sx - bas) * modul, yukseklik: modul });
        bas = -1;
      }
    }
  });
  return sonuc;
}

// Modül genişliği tam noktadır; QR kutusuna (kenar boşluğu dahil) sığan en büyük değer, en az 1.
export const kodModulNoktasi = (boyutNokta: number, modulSayisi: number): number =>
  Math.max(1, Math.floor(boyutNokta / (modulSayisi + 2 * KOD_KENAR_MODUL)));

// EM-8: ağ yazıcısının adresi tek IP'dir (ad çözülmez) ve doğrudan baskı aralığının içindedir; aralık tanımlı değilse ağ yazıcısı kaydedilmez.
// Dosya ile basan yazıcı adres taşımaz.
export function yaziciAdresHatasi(baglanti: 'ag' | 'dosya', adres: string | null, araliklar: readonly AgAraligi[] | null): string | null {
  if (baglanti === 'dosya') return adres === null || adres === '' ? null : 'Dosya ile basan yazıcıya adres yazılmaz.';
  if (adres === null || adres === '') return 'Ağ yazıcısının IP adresi zorunlu.';
  if (adresCoz(adres) === null) return 'Adres tek bir IP adresi olmalı (örnek 10.0.5.20).';
  if (araliklar === null) return `Doğrudan baskı aralığı tanımlı değil (${YAZICI_AGI_DEGISKENI}); ağ yazıcısı kaydedilemez.`;
  if (!adresAraliktaMi(adres, araliklar)) return 'Adres doğrudan baskı aralığının dışında.';
  return null;
}

// EM-9: doğrudan baskı ancak ayar açık ve aralık tanımlıyken açıktır; neden metni adres ya da değer taşımaz.
export function dogrudanBaskiDurumu(ayarAcik: boolean, araliklar: readonly AgAraligi[] | null): { acik: boolean; neden: string | null } {
  if (!ayarAcik) return { acik: false, neden: 'Sistem Ayarları\'nda "Etiket yazıcısına doğrudan baskı" kapalı.' };
  if (araliklar === null) return { acik: false, neden: `Sunucuda ${YAZICI_AGI_DEGISKENI} tanımlı değil.` };
  return { acik: true, neden: null };
}

// EM-10: gönderimden hemen önce her koşul yeniden sınanır (aralık ya da ayar sonradan değişmiş olabilir).
// Doğrudan basılan etiket ya deneme etiketidir ya da şablon türüyle aynı türden gerçek kayıttır (EM-11).
export function baskiEngeli(
  y: { baglanti: 'ag' | 'dosya'; adres: string | null; aktif: boolean },
  durum: { acik: boolean; neden: string | null },
  araliklar: readonly AgAraligi[] | null,
  sablonTuru: string,
  kayitTuru: KayitTuru | null = null,
): string | null {
  if (!y.aktif) return 'Yazıcı pasif.';
  if (y.baglanti !== 'ag' || y.adres === null) return 'Bu yazıcı dosya ile basar; komut dosyasını indirin.';
  if (!durum.acik) return durum.neden;
  if (araliklar === null || !adresAraliktaMi(y.adres, araliklar)) return 'Adres doğrudan baskı aralığının dışında.';
  return kayitUyumHatasi(sablonTuru, kayitTuru);
}

// EM-14: komut dosyası yalnız kullanımdaki dosya yazıcısı için iner; ağ yazıcısı sunucudan basar.
export function indirmeEngeli(y: { baglanti: 'ag' | 'dosya'; aktif: boolean }, sablonTuru: string, kayitTuru: KayitTuru | null = null): string | null {
  if (!y.aktif) return 'Yazıcı pasif.';
  if (y.baglanti !== 'dosya') return 'Bu yazıcı ağdan basar; Yazıcıya gönder ile basın.';
  return kayitUyumHatasi(sablonTuru, kayitTuru);
}

// EM-11: örnek değerli etiket yalnız deneme şablonundan basılır; gerçek kayıt yalnız kendi türündeki şablonla.
export function kayitUyumHatasi(sablonTuru: string, kayitTuru: KayitTuru | null): string | null {
  if (kayitTuru === null) return sablonTuru === 'deneme' ? null : 'Örnek değerli etiket yalnız yazıcı denemesinde basılır; kayıt seçin.';
  return sablonTuru === kayitSablonTuru(kayitTuru) ? null : 'Şablon seçilen kayıtların türünde değil.';
}

// EM-19: mal kabul seçimi o kabulden açılan lotların etiketidir: lot şablonuyla basılır, deftere lot olarak yazılır (270 a).
// Refakat partisi refakat şablonuyla basılır, deftere emrin refakat kartı olarak yazılır (kart #127).
export function kayitSablonTuru(kayitTuru: KayitTuru): SablonTuru {
  if (kayitTuru === 'mal-kabul') return 'lot';
  if (kayitTuru === 'uretim-etiketi' || kayitTuru === 'malzeme-karti') return 'teslim';
  if (kayitTuru === 'acilis-satiri') return 'lot';
  return kayitTuru === 'refakat-partisi' ? 'refakat' : kayitTuru;
}

// 3598 (D4): defter türü şablon türünden ayrıdır. Refakat kartı yeni basımlarda parti kimliğiyle 'refakat-partisi' yazılır (bir partinin
// basımı aynı emrin ötekilerini düşürmesin); eski satırlar emir kimliğiyle 'refakat' kalır.
// 4570: üretim etiketi teslim şablonuyla basılır ama kimliği teslim değildir; deftere kendi türüyle yazılır.
// 4596: açılış sayımı satırı lot şablonuyla basılır; kimliği satırdır (bekleyen satırın partisi yoktur), deftere kendi türüyle yazılır.
// 4706: malzeme kartı da teslim şablonuyla basılır; kimliği üretim lotunun kart kaydıdır.
const KENDI_TURUYLE_YAZILAN: ReadonlySet<KayitTuru> = new Set(['refakat-partisi', 'uretim-etiketi', 'acilis-satiri', 'malzeme-karti']);
export const defterTuru = (kayitTuru: KayitTuru): string => (KENDI_TURUYLE_YAZILAN.has(kayitTuru) ? kayitTuru : kayitSablonTuru(kayitTuru));

// Defterdeki tür, baskı geçmişinden yeniden basmanın kayıt türüdür; eski emir düzeyli refakat satırında kimlik parti değil emirdir (null).
const DEFTER_KAYIT_TURLERI: ReadonlySet<string> = new Set(['konum', 'raf', 'lot', 'istasyon', 'refakat-partisi', 'malzeme', 'kalite-durum', 'hatali-parca', 'sevk-koli', 'teslim', 'uretim-etiketi', 'acilis-satiri', 'malzeme-karti']);
export const defterKayitTuru = (defter: string | null): KayitTuru | null => (defter !== null && DEFTER_KAYIT_TURLERI.has(defter) ? defter as KayitTuru : null);

// 4871: etiketin kod hücresindeki basım izi. Bir kaydın tek kâğıdı olan türlerde tekrar basım "2. basım" diye yazar ki eski kâğıt
// ayırt edilsin; sayı baskı defterindendir (hatalı ve "Çıkmadı" işaretli baskı sayılmaz). Bir kayıttan çok kâğıt çıkan türlerde
// (bakiye, koli, palet) sayı yanıltır, yalnız basım zamanı yazılır. `esik`: kaydın değiştiği an; önceki basımlar başka etiketindir.
const TEK_KAGIT_TURLERI: ReadonlySet<KayitTuru> = new Set(['teslim', 'malzeme-karti', 'uretim-etiketi', 'hatali-parca']);
const ZAMANLI_TURLER: ReadonlySet<KayitTuru> = new Set(['lot', 'mal-kabul', 'kalite-durum', 'acilis-satiri', 'sevk-koli']);
export const basimSayilirMi = (tur: KayitTuru): boolean => TEK_KAGIT_TURLERI.has(tur);
export const basimGunu = (basim: Date): string => `Basım ${gunAyYil(tesisGunu(basim))}`;
export function basimIzi(tur: KayitTuru, oncekiler: readonly string[], esik: string | null, basim: Date): string | null {
  const [gun = '', saat = ''] = tesisSaati(basim).split(' ');
  const an = `${gunAyYil(gun).slice(0, 5)} ${saat}`;
  if (ZAMANLI_TURLER.has(tur)) return `Basım ${an}`;
  if (!TEK_KAGIT_TURLERI.has(tur)) return null;
  const sayi = oncekiler.filter((z) => esik === null || Date.parse(z) >= Date.parse(esik)).length + 1;
  return sayi === 1 ? null : `${sayi}. basım ${an}`;
}

// "Çıkmadı" yalnız başarılı sayılan, kayıtlı ve Basılacaklar penceresindeki baskıda ve henüz işaretlenmemişse anlamlıdır (3598).
export const cikmadiIsaretlenebilir = (b: { sonuc: string; kayitSayisi: number; pencerede: boolean; dusum: string | null }): boolean =>
  b.dusum === null && b.pencerede && b.kayitSayisi > 0 && (b.sonuc === 'gonderildi' || b.sonuc === 'indirildi' || b.sonuc === 'yazdirildi');

// EM-12: bir baskıda kayıt sayısı x adet en çok EN_COK_ADET etikettir (yanlışlıkla rulo bitirilmesin).
// EM-24: koli sayısı ve koli içi adet yalnız sevk kolisinde girilir.
export const koliHatasi = (kayitTuru: KayitTuru, koli: Koli | undefined): string | null =>
  koli !== undefined && kayitTuru !== 'sevk-koli' ? 'Koli sayısı yalnız sevk kolisi etiketinde girilir.' : null;

export function toplamEtiketHatasi(kayitSayisi: number, adet: number): string | null {
  return kayitSayisi * adet > EN_COK_ADET ? `Bir baskıda en çok ${EN_COK_ADET} etiket basılır (${kayitSayisi} kayıt x ${adet} adet).` : null;
}

// EM-13: konum etiketi stoktaki konum kodunu basar ve QR'ı kod sözlüğündeki konum önekiyle kurar (94 a).
// Ad ve yer stoktan gelmez; boş alan basılmaz (EM-4).
// Basılan kod özet koddur (CM1, KURGU 3.4): ilk alan eskiden basılan önekli kimliktir, ardından etiket türünün alanları ve basım tarihi.
// Değeri olmayan alan kodda yoktur (sıfır uydurulmaz). Sığmayan alan şablon boyuna göre sondan düşer (kod-yaz.ts, yerlesim).
const ozetKod = (kimlik: string, alanlar: Readonly<Record<string, string | null | undefined>>, sira: readonly string[] | null, basim: Date): string => {
  const i = kimlik.indexOf(':');
  return cm1Yaz({ anahtar: kimlik.slice(0, i), deger: kimlik.slice(i + 1) }, alanlar, basim, sira ?? undefined);
};
const yyaagg = (iso: string): string => iso.replace(/-/g, '').slice(2);
export function konumDegerleri(kod: string, basim: Date): AlanDegerleri {
  return { qr: ozetKod(`${KOD_ONEKI.konum}:${kod}`, {}, null, basim), kod, ad: null, yer: null };
}

export const birlestir = (parcalar: readonly (string | null | false)[]): string | null => {
  const dolu = parcalar.filter((p): p is string => typeof p === 'string' && p !== '');
  return dolu.length === 0 ? null : dolu.join(' · ');
};
// Sunucunun ondalık metni ("12.5000") etikette Türkçe yazılır ("12,5"); sondaki sıfırlar atılır.
export const miktarYazisi = (m: string): string => m.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');

// Stok ekranındaki adlarla aynı (stok/gorunum.ts MALZEME_TURU); ortak sözlük çekirdek isteği.
const MALZEME_TURU_ADLARI: Record<KatalogTuru, string> = {
  hammadde: 'Hammadde', yarimamul: 'Yarı mamul', mamul: 'Mamul', sarf: 'Sarf', demirbas: 'Demirbaş', hizmet: 'Hizmet', ticari_mal: 'Ticari mal',
};

// EM-15: lot etiketi stokun lot etiketiyle aynı satırları basar (stok/LotEtiketi.tsx), malzeme türü adı dahil (271 a).
export function lotDegerleri(e: {
  lotNo: string; malzemeId: number; malzemeAd: string | null; malzemeKod: string | null; malzemeTuru: KatalogTuru | null; tedarikciPartiNo: string | null; dokumNo: string | null;
  sertifikaNo: string | null; giris: string; miktar: string | null; birim: string | null; belgeNo: string | null; musteriMali?: string | null;
}, basim: Date, durumKodu: string | null = null): AlanDegerleri {
  const [yil, ay, gun] = tesisGunu(new Date(e.giris)).split('-');
  return {
    qr: ozetKod(`${KOD_ONEKI.lot}:${e.lotNo}`, {
      TPN: e.tedarikciPartiNo, DKM: e.dokumNo, SRT: e.sertifikaNo, MK: e.belgeNo, GT: yyaagg(tesisGunu(new Date(e.giris))), DRM: durumKodu,
    }, null, basim),
    lotNo: e.lotNo,
    malzeme: birlestir([e.malzemeAd, e.malzemeKod]),
    kart: birlestir([`Kart ${e.malzemeId}`, e.malzemeTuru && MALZEME_TURU_ADLARI[e.malzemeTuru]]),
    parti: birlestir([e.tedarikciPartiNo && `Parti ${e.tedarikciPartiNo}`, e.dokumNo && `Döküm ${e.dokumNo}`, e.sertifikaNo && `Sertifika ${e.sertifikaNo}`]),
    giris: birlestir([`${gun}.${ay}.${yil}`, e.miktar === null ? null : [miktarYazisi(e.miktar), e.birim].filter(Boolean).join(' '), e.belgeNo, e.musteriMali ?? null]),
  };
}

// EM-18: malzeme etiketi stoktaki malzeme etiketiyle aynı içeriği basar (stok/Etiketler.tsx): QR kart no, ad, stok kodu (269 a).
export function malzemeDegerleri(o: { id: number; kod: string; ad: string | null }, basim: Date): AlanDegerleri {
  return { qr: ozetKod(`${KOD_ONEKI.malzeme}:${o.id}`, { SK: o.kod }, null, basim), ad: o.ad, kod: o.kod, kart: `Kart ${o.id}` };
}

// EM-20 (#116): raf etiketi rafın kodunu, adını ve yerini basar; QR raf önekiyle kurulur. Raf stok konumu değildir
// (stok gözdedir), okutan taraf rafın gözlerini gösterir.
export function rafDegerleri(r: { kod: string; ad: string; depo?: string | null; salonKodu: string | null; bolmeSayisi: number; katSayisi: number }, basim: Date): AlanDegerleri {
  return {
    qr: ozetKod(`${KOD_ONEKI.raf}:${r.kod}`, { AD: r.ad === r.kod ? null : r.ad, YER: [r.salonKodu, r.bolmeSayisi > 0 && `${r.bolmeSayisi}x${r.katSayisi}`].filter(Boolean).join(' ') }, null, basim), kod: r.kod, ad: r.ad === r.kod ? null : r.ad,
    yer: birlestir([r.salonKodu, r.bolmeSayisi > 0 && `${r.bolmeSayisi} bölme × ${r.katSayisi} kat`]),
    salon: r.salonKodu, depo: r.depo ?? null, bolmeKatKisa: r.bolmeSayisi > 0 ? `${r.bolmeSayisi}×${r.katSayisi}` : null,
  };
}

// EM-16: istasyon etiketi istasyonun stok konum kodunu basar; teslim bu kodla okutulur.
export function istasyonDegerleri(kod: string, ad: string | null, basim: Date): AlanDegerleri {
  return { qr: ozetKod(`${KOD_ONEKI.konum}:${kod}`, { AD: ad }, null, basim), kod, ad };
}

export const gunAyYil = (gun: string): string => gun.split('-').reverse().join('.');

// EM-17: refakat kartı etiketi stoktaki refakat kartıyla aynı satırları basar (stok/RefakatKarti.tsx); işlem tablosu tek metinde sıralanır.
// 2907 (2912 a): "Parti" yalnız tedarikçi partisidir; bölünmüş emrin satırı "Alt parti N · üst UE-…" diye, yalnız alt partide basılır.
// KPY (kopya sırası) kodda yok: kopya kâğıtları aynı koddur, sırayı yazı taşır (kopyaDegerleri). RRV ve TRM-dışı alanlar kayıtta yoksa yazılmaz.
const refakatKodAlanlari = (k: RefakatKartiCevabi): Record<string, string | null> => ({
  PRC: k.urun.kod, REV: k.revizyon, ADT: String(k.adet), TRM: k.teslim === null ? null : yyaagg(k.teslim),
  OPS: k.adimlar.length === 0 ? null : k.adimlar.map((a) => a.opNo).join('+'),
});
export function refakatDegerleri(k: RefakatKartiCevabi, basim: Date): AlanDegerleri {
  const { ustEmirNo, bolunmeSira } = k.parti;
  const parti = ustEmirNo === null ? null : `${bolunmeSira === null ? 'Alt parti' : `Alt parti ${bolunmeSira}`} · üst ${ustEmirNo}`;
  const adim = (a: RefakatKartiCevabi['adimlar'][number]): string => {
    const yer = [a.yer, a.fason && 'fason'].filter(Boolean).join(', ');
    return yer === '' ? `${a.opNo} ${a.ad}` : `${a.opNo} ${a.ad} (${yer})`;
  };
  return {
    qr: ozetKod(k.qr, refakatKodAlanlari(k), null, basim),
    emirNo: k.emirNo,
    urunAd: k.urun.ad,
    urunKod: `Parça no: ${k.urun.kod}`,
    // 2907 D4 (2887 a): ekranlardaki gibi "Rev <kod>", parça nodan ayrı kutuda (uzun parça no kısaltılsa da kod kaybolmaz); kodsuz kartta yok.
    revizyon: k.revizyon === null ? null : `Rev ${k.revizyon}`,
    adetTermin: `Adet ${k.adet} · Termin ${k.teslim === null ? 'yok' : gunAyYil(k.teslim)}`,
    parti,
    basim: `Basım ${gunAyYil(tesisGunu(basim))}`,
    adimlar: k.adimlar.length === 0 ? null : k.adimlar.map(adim).join(' · '),
    rota: k.adimlar.length === 0 ? null : k.adimlar.map(adim).join(SATIR_BASI),
    lot: null,
    lotNo: null,
    lotEk: null,
    adet: String(k.adet),
    adetBaslik: 'EMİR ADEDİ',
    adetEmir: null,
    lotMalzeme: null,
    termin: k.teslim === null ? null : gunAyYil(k.teslim),
    ...refakatAdimlari(k.adimlar),
  };
}

// EM-27 (kart 2168, sade düzen 2907 / 2907-1 a): refakat kartında her işlem kendi satırındadır (no, ad, yer, işaret); adım başına imza
// kutusu yoktur, kayıt okutmadır. Kartta REFAKAT_ADIM_SAYISI satır vardır; daha çok işlem varsa son satır kalan işlem sayısını yazar.
// Fason işlem kamyon, diğerleri tezgâh piktogramıyla (Simge); İşaret yalnız fason işlemde ve son işlemden sonraki çıkış satırındadır.
// Boş satır kaldıysa son işlemin altına çıkış satırı ("Mamul deposu / sevk") yazılır.
export { REFAKAT_ADIM_SAYISI };
// Satır aralığı (mm): on beş satır işlem başlığı ile alt çizgi (143,4 mm) arasına sığar.
export const REFAKAT_SATIR_ARALIGI = 5.2;
// Alt çizgi (mm); işlem satırları ve basım satırı bu çizgiye göre yerleşir.
export const REFAKAT_ALT_CIZGI = 143.4;
export const REFAKAT_KOD_KUTUSU_SATIRI = 14;
export const REFAKAT_CIKIS_SATIRI = 'Mamul deposu / sevk';
export function refakatAdimlari(adimlar: RefakatKartiCevabi['adimlar']): Record<string, string | null> {
  const sonuc: Record<string, string | null> = {};
  const tasan = adimlar.length > REFAKAT_ADIM_SAYISI;
  for (let i = 1; i <= REFAKAT_ADIM_SAYISI; i++) {
    const a = adimlar[i - 1];
    const ozet = tasan && i === REFAKAT_ADIM_SAYISI;
    sonuc[`adim${i}No`] = a === undefined || ozet ? null : String(a.opNo);
    sonuc[`adim${i}Ad`] = a === undefined ? null : ozet ? `+${adimlar.length - REFAKAT_ADIM_SAYISI + 1} işlem daha` : a.ad;
    sonuc[`adim${i}Yer`] = a === undefined || ozet ? null : [a.yer, a.fason && 'fason'].filter(Boolean).join(' · ') || null;
    sonuc[`adim${i}Simge`] = a === undefined || ozet ? null : a.fason ? 'siyah:fason' : 'siyah:tezgah';
    sonuc[`adim${i}Isaret`] = a === undefined || ozet || !a.fason ? null : 'siyah:fason';
  }
  if (!tasan && adimlar.length > 0 && adimlar.length < REFAKAT_ADIM_SAYISI) {
    sonuc[`adim${adimlar.length + 1}Ad`] = REFAKAT_CIKIS_SATIRI;
    sonuc[`adim${adimlar.length + 1}Isaret`] = 'siyah:bayrak';
  }
  return sonuc;
}

// EM-20 (kart #127): refakat partisinin kartı emrin kartıdır; QR ve başlık partinin (RP, emir no-P sıra), lot satırı depodan verilen lotun
// bilgisidir (lot no, tedarikçi partisi, döküm, sertifika).
// 4348 A2: kart kendi adedini basar (3337-3 a; sayım sınırı odur), emrin adedi altında küçük; adedi yazılmamış eski kartta kutu boştur,
// sıfır uydurulmaz. Lot bandında hammaddenin adı kendi satırında: operatör paletteki malzemeyi kartla karşılaştırır.
// 4620 D2b (KURGU madde 8): üretim lotunun kartında büyük satır UL numarasıdır; revizyon lotun doğarken donan MM revizyonu (ürünün
// bugünkü revizyonu değil); emir no ve rota revizyonu alt satırda (adet kutusu uzun emir numarasını kırpar). QR kimliği kartın kendisi (RP) kalır, REV ve RRV lotun donan
// revizyonlarıdır; UL numarası koda okutmayla (D3) girer (kod sözlüğü ortak parçadır).
// Lotsuz hammaddeden doğan lotta lot bandı basılmaz (kaynak uydurulmaz).
export interface UretimLotuBilgisi { no: string; mamulRevizyonu: string | null; rotaRevizyonu: string | null }
export function refakatPartisiDegerleri(
  k: RefakatKartiCevabi, r: { qr: string; etiket: string; adet?: number | null; malzemeAd?: string | null; uretimLot?: UretimLotuBilgisi | null },
  lot: { lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null }, basim: Date,
): AlanDegerleri {
  const temel = refakatDegerleri(k, basim);
  const ul = r.uretimLot ?? null;
  const lotBandi = lot.lotNo === null ? { lot: null, lotNo: null, lotEk: null, lotMalzeme: null } : {
    lot: birlestir([`Lot ${lot.lotNo}`, lot.tedarikciPartiNo && `Parti ${lot.tedarikciPartiNo}`, lot.dokumNo && `Döküm ${lot.dokumNo}`, lot.sertifikaNo && `Sertifika ${lot.sertifikaNo}`]),
    lotNo: lot.lotNo,
    lotEk: birlestir([lot.dokumNo && `Döküm ${lot.dokumNo}`, lot.sertifikaNo && `Sertifika ${lot.sertifikaNo}`, lot.tedarikciPartiNo && `Tedarikçi partisi ${lot.tedarikciPartiNo}`]),
    lotMalzeme: r.malzemeAd ?? null,
  };
  return {
    ...temel,
    qr: ozetKod(r.qr, {
      ...refakatKodAlanlari(k), ...(ul === null ? {} : { REV: ul.mamulRevizyonu, RRV: ul.rotaRevizyonu }), ...(lot.lotNo === null ? {} : { LOT: lot.lotNo }),
    }, null, basim),
    emirNo: ul === null ? r.etiket : ul.no,
    ...(ul === null ? {} : {
      revizyon: ul.mamulRevizyonu === null ? null : `Rev ${ul.mamulRevizyonu}`,
      parti: birlestir([`Emir ${k.emirNo}`, ul.rotaRevizyonu && `Rota rev ${ul.rotaRevizyonu}`, temel['parti'] ?? null]),
    }),
    adet: r.adet == null ? null : String(r.adet),
    adetBaslik: ul === null ? 'KART ADEDİ' : 'LOT ADEDİ',
    adetEmir: `Emir adedi ${k.adet}`,
    // 3758 b: kartın sağ altındaki REFAKAT KODU kutusu 13. satırın altındadır, 14. işlem satırıyla çakışır; uzun rotada basılmaz, kod şeritte kalır.
    kartKodu: (temel[`adim${REFAKAT_KOD_KUTUSU_SATIRI}Ad`] ?? null) === null ? okunurKod(r.qr) : null,
    ...lotBandi,
  };
}

// 2929 a: refakat kartı varsayılan iki kopya basılır. Kopyalar aynı kartın (QR aynı) ayrı kâğıtlarıdır; bölünen teslimde hangi kâğıdın
// hangisi olduğu görünsün diye her biri "Kopya n/N" taşır. Tek kopyada yazı yoktur. Öteki türlerde adet kopyası özdeştir (yazıcı çoğaltır).
export function kopyaDegerleri(degerler: readonly AlanDegerleri[], adet: number): AlanDegerleri[] {
  if (adet <= 1) return [...degerler];
  return degerler.flatMap((d) => Array.from({ length: adet }, (_, i) => ({ ...d, kopya: `Kopya ${i + 1}/${adet}` })));
}

// EM-21 (1285 a): hatalı parça etiketi Üretim Emirleri'nin hatalı kaydını basar. Durum karardan gelir, elle seçilmez; karar yoksa
// "Karar bekliyor". QR parçanın bulunduğu emri gösterir (kol ya da emrin kendisi); yeni kod öneki açılmaz.
export const HATALI_DURUM_ADLARI: Record<NonNullable<HataliKaydiOzeti['karar']>, string> = {
  rework: 'REWORK', hurda: 'HURDA', red: 'RED', kabul: 'KABUL', sartli_kabul: 'ŞARTLI KABUL',
};
export const anYazisi = (an: string): string => { const [gun = '', saat = ''] = tesisSaati(new Date(an)).split(' '); return `${gunAyYil(gun)} ${saat}`; };
// Kod kimliği eskiden olduğu gibi parçanın emridir (UE); hatalı kayıt numarası ve karar ardından yazılır (KURGU 3.4: HP, OP, ADT, KRR).
const HATALI_KARAR_KODU: Record<NonNullable<HataliKaydiOzeti['karar']> | 'bekliyor', string> = {
  bekliyor: 'BEKLIYOR', rework: 'REWORK', hurda: 'HURDA', red: 'RED', kabul: 'KABUL', sartli_kabul: 'SARTLI',
};
// 4694: hatalı parça kendi lotuyla (-H, rework kararından sonra -W) basılır. Lot akışındaki emirde lotu ayrılmamış kayıt bunu açıkça yazar;
// lot akışına girmemiş emirde satır basılmaz.
export function hataliParcaDegerleri(h: HataliKaydiOzeti, basim: Date, lotAkisinda = false): AlanDegerleri {
  const kol = h.hedefEmir.id === h.uretimEmri.id ? null : `kol ${h.hedefEmir.emirNo}`;
  return {
    qr: ozetKod(`${KOD_ONEKI['uretim-emri']}:${h.hedefEmir.id}`, {
      HP: String(h.id), OP: String(h.isEmri.opNo), ADT: String(h.adet), KRR: HATALI_KARAR_KODU[h.karar ?? 'bekliyor'],
    }, ['UE', 'HP', 'OP', 'ADT', 'KRR', 'BT'], basim),
    durum: hataliKararAdi(h.karar),
    emirNo: birlestir([h.uretimEmri.emirNo, kol]),
    parca: birlestir([h.uretimEmri.parcaNo, h.uretimEmri.parcaAd]),
    islem: `OP ${h.isEmri.opNo} ${h.isEmri.ad}`,
    lot: h.lot?.dogan ?? h.lot?.karantina ?? (lotAkisinda ? 'Lot ayrılmadı' : null),
    adetNeden: birlestir([`${h.adet} adet`, h.hurdaNedeni.ad]),
    ayiran: birlestir([h.kisi.ad && `Ayıran ${h.kisi.ad}`, anYazisi(h.zaman)]),
    karar: h.karar === null ? null : birlestir([
      h.kararKisi?.ad ? `Karar ${h.kararKisi.ad}` : null, h.kararZamani && anYazisi(h.kararZamani), h.ncrKimlik && `NCR ${h.ncrKimlik}`, h.kararNotu,
    ]),
    kararSimge: HATALI_KARAR_SIMGESI[h.karar ?? 'bekliyor'],
    redCerceve: h.karar === 'red' ? 'evet' : null,
  };
}

// EM-28 (2168-3 a): karar sağ üst karoda resimle ve karonun dolgusuyla ayrılır; red etiketin tamamı kalın çerçeve alır.
export const HATALI_KARAR_SIMGESI: Record<NonNullable<HataliKaydiOzeti['karar']> | 'bekliyor', string> = {
  bekliyor: 'cizgili:bekliyor', kabul: 'beyaz:onay', sartli_kabul: 'siyah:uyari', rework: 'beyaz:rework', hurda: 'siyah:hurda', red: 'siyah:red',
};
export const KALITE_KARAR_SIMGESI: Record<KaliteDurumu, string> = { karar_bekliyor: 'cizgili:bekliyor', serbest: 'beyaz:onay', sartli: 'siyah:uyari', red: 'siyah:red' };

// EM-22 (1286 a): kalite durum etiketi stokun bakiye satırını basar; durum satırdan okunur, elle seçilmez. Adlar stok ekranındaki
// hal adlarıdır (stok/ortak.tsx KALITE_ROZETI); yalnız şartlı karar etikette tam adıyla basılır (2168-4), ekranda kısadır.
// Ortak sözlük çekirdek isteği. QR lotu gösterir.
export const KALITE_DURUM_ADLARI: Record<KaliteDurumu, string> = { serbest: 'SERBEST', karar_bekliyor: 'KARAR BEKLİYOR', sartli: 'ŞARTLI KABUL', red: 'RED' };
export function kaliteDurumDegerleri(e: {
  lotNo: string; malzemeId: number; malzemeAd: string | null; malzemeKod: string | null; birim: string | null; konumKod: string; miktar: string; kaliteDurumu: KaliteDurumu;
}, basim: Date): AlanDegerleri {
  return {
    qr: ozetKod(`${KOD_ONEKI.lot}:${e.lotNo}`, { DRM: KALITE_DURUM_KODLARI[e.kaliteDurumu].kod }, null, basim),
    durum: KALITE_DURUM_ADLARI[e.kaliteDurumu],
    lotNo: e.lotNo,
    malzeme: birlestir([e.malzemeAd ?? `Kart ${e.malzemeId}`, e.malzemeKod]),
    miktar: birlestir([[miktarYazisi(e.miktar), e.birim].filter(Boolean).join(' '), `Konum ${e.konumKod}`]),
    kararSimge: KALITE_KARAR_SIMGESI[e.kaliteDurumu],
    redCerceve: e.kaliteDurumu === 'red' ? 'evet' : null,
  };
}

// EM-41 (3124 a): malzeme etiketi lot ve kalite durum etiketini tek etikette toplar. Durum bakiye satırınındır; üst bandın adı GKK ile
// birlikte okunur: GKK'sı yazılmamış karar bekleyen mal kabul "MAL KABUL", GKK'da hatalı çıkıp karar bekleyen "HATALI" basılır. Hatalı
// ve red etiketi kalın çerçeve alır. Stoğu kalmamış lotta durum bandı basılmaz. Alan adları eski lot ve kalite şablonlarıyla çakışmaz,
// iki şablon da aynı değerlerle basılabilir. Saat etiketin basıldığı andır (eski etiket yenisinden ayrılsın).
export interface MalzemeGirisOzeti {
  gkkNo: string | null; gkkZaman: string | null; kabulMiktar: string | null; hataliMiktar: string | null;
  karar: 'kabul' | 'sartli_kabul' | 'red' | null; ncrNo: string | null; not: string | null;
}
export interface MalzemeEtiketiGirdisi {
  lotNo: string; malzemeId: number; malzemeAd: string | null; malzemeKod: string | null; malzemeTuru: KatalogTuru | null; birim: string | null;
  tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null; giris: string; girisMiktar: string | null; belgeNo: string | null;
  konumKod: string | null; miktar: string | null; kaliteDurumu: KaliteDurumu | null; malKabulSatirId: number | null;
  // 4592: lotun durduğu konumun türü (kabul alanı mı) ve kabuldeki kullanılabilir lotun göz önerisi (yoksa null).
  konumTur?: string | null; rafOnerisi?: string | null;
  ozellik: { kalite: string | null; durum: string | null; islem: string | null; olcu: string | null } | null;
  // gkkyeGirdi: mal kabul bu satırı GKK'ya gönderdi mi (girişte olan; ilk mal kabul satırı yoksa null).
  tedarikci: string | null; gkkyeGirdi: boolean | null; gkk: MalzemeGirisOzeti | null;
  // 4647: rafa konan malzemenin etiketi nereden geldiğini sipariş numarasıyla söyler (siparişsiz girişte null).
  siparisNo?: string | null;
  // 5459: lot müşterinin malıysa etiketteki sözü; tedarikçi satırında durur, malı o göndermiştir.
  musteriMali?: string | null;
}
type Bant = { ad: string; alt: string; simge: string; cerceve: boolean };
const KULLANILAMAZ = 'kullanılamaz';
export function malzemeBandi(kalite: KaliteDurumu | null, gkkyeGirdi: boolean, gkk: MalzemeGirisOzeti | null): Bant | null {
  if (kalite === null) return null;
  if (kalite === 'serbest') return { ad: 'SERBEST', alt: 'Kullanılabilir', simge: 'beyaz:onay', cerceve: false };
  if (kalite === 'sartli') return { ad: 'ŞARTLI KABUL', alt: gkk?.karar === 'sartli_kabul' && gkk.not !== null ? `Şart: ${gkk.not}` : 'Şartla kullanılır', simge: 'siyah:uyari', cerceve: false };
  if (kalite === 'red') return { ad: 'RED', alt: `${gkk?.karar === 'red' ? 'Tedarikçiye iade' : 'Red'} · ${KULLANILAMAZ}`, simge: 'siyah:red', cerceve: true };
  if (gkk !== null) return { ad: 'HATALI', alt: `Kalite kararı bekliyor · ${KULLANILAMAZ}`, simge: 'siyah:hatali', cerceve: true };
  if (gkkyeGirdi) return { ad: 'MAL KABUL', alt: `GKK bekliyor · ${KULLANILAMAZ}`, simge: 'cizgili:bekliyor', cerceve: false };
  return { ad: KALITE_DURUM_ADLARI.karar_bekliyor, alt: `Kalite kararı bekliyor · ${KULLANILAMAZ}`, simge: 'cizgili:bekliyor', cerceve: false };
}
// 3118: kısmi kabul ve ret ayrı değer değildir, miktar ve karardan çıkar.
export function gkkSonucu(g: MalzemeGirisOzeti, birim: string | null): string {
  const m = (x: string | null) => [miktarYazisi(x ?? '0'), birim].filter(Boolean).join(' ');
  const hatali = Number(g.hataliMiktar ?? '0'), kabul = Number(g.kabulMiktar ?? '0');
  if (hatali <= 0) return `kabul ${m(g.kabulMiktar)}`;
  if (g.karar === null) return `hatalı ${m(g.hataliMiktar)}`;
  if (g.karar === 'sartli_kabul') return `şartlı ${m(g.hataliMiktar)}`;
  if (g.karar === 'kabul') return `hatalı kabul ${m(g.hataliMiktar)}`;
  return kabul > 0 ? `kısmi kabul ${miktarYazisi(g.kabulMiktar ?? '0')}/${m(String(kabul + hatali))}` : 'ret';
}
const buyukHarf = (m: string) => m.toLocaleUpperCase('tr-TR');
export function malzemeEtiketiDegerleri(e: MalzemeEtiketiGirdisi, basim: Date): AlanDegerleri {
  const bant = malzemeBandi(e.kaliteDurumu, e.gkkyeGirdi === true, e.gkk);
  const miktar = (x: string | null) => (x === null ? null : [miktarYazisi(x), e.birim].filter(Boolean).join(' '));
  const gkk = e.gkk === null
    ? e.gkkyeGirdi === null ? null : e.gkkyeGirdi ? 'Bekliyor' : 'Gerekmez'
    : birlestir([e.gkk.gkkNo, e.gkk.gkkZaman && gunAyYil(tesisGunu(new Date(e.gkk.gkkZaman))), gkkSonucu(e.gkk, e.birim), e.gkk.ncrNo]);
  // Ortak etikette GKK no ÇIKTIĞI'nda yazar; GKK satırı tarih, sonuç ve NCR'dir (redde uzun satır kesilmesin).
  const gkkOzet = e.gkk === null ? gkk
    : birlestir([e.gkk.gkkZaman && gunAyYil(tesisGunu(new Date(e.gkk.gkkZaman))), gkkSonucu(e.gkk, e.birim), e.gkk.ncrNo]);
  const [gun, saat] = tesisSaati(basim).split(' ');
  return {
    ...lotDegerleri({ ...e, miktar: e.girisMiktar }, basim, e.kaliteDurumu === null ? null : KALITE_DURUM_KODLARI[e.kaliteDurumu].kod),
    durumBant: bant?.ad ?? null, durumAlt: bant?.alt ?? null, bantSimge: bant?.simge ?? null, cerceve: bant?.cerceve ? 'evet' : null,
    bakiye: birlestir([miktar(e.miktar), e.konumKod]), basimZamani: bant === null ? null : `${gunAyYil(gun ?? '')} ${saat ?? ''}`,
    tur: e.malzemeTuru && buyukHarf(MALZEME_TURU_ADLARI[e.malzemeTuru]),
    olcu: e.ozellik?.olcu ?? null, kalite: e.ozellik?.kalite ?? null, temper: e.ozellik?.durum ?? null, islem: e.ozellik?.islem ?? null,
    tedarikci: e.musteriMali ?? e.tedarikci,
    sertifika: birlestir([e.sertifikaNo, e.dokumNo && `Döküm ${e.dokumNo}`, e.tedarikciPartiNo && `Parti ${e.tedarikciPartiNo}`]),
    girisSatiri: birlestir([gunAyYil(tesisGunu(new Date(e.giris))), miktar(e.girisMiktar), e.belgeNo]),
    girisKaynagi: birlestir([gunAyYil(tesisGunu(new Date(e.giris))), e.belgeNo, e.siparisNo ? `Sip. ${e.siparisNo}` : null]),
    gkk,
    gkkOzet,
    ...lotRotasi(e),
    adet: miktar(e.miktar),
    // Ortak etikette büyük bant yoktur: kalite durumu STATÜ'de, açıklaması ("kullanılamaz" dahil) altındaki DURUM satırında.
    statu: bant?.ad ?? null,
    olcuKalite: birlestir([e.ozellik?.olcu ?? null, e.ozellik?.kalite ?? null, e.ozellik?.durum ?? null]),
  };
}

// 4475 D6 (kart a, 3A): mal kabul ve GKK etiketi ortak malzeme etiketidir; üst köşede tür, ÇIKTIĞI ve SONRAKİ yer.
// SONRAKİ önce kaliteye bakar (Risk U1): reddedilen iade, karar bekleyen kalite kararı bekler; yalnız mal kabulde GKK'ya giren ve henüz
// GKK kaydı olmayan lot GKK'ya gider. Kullanılabilir lot depodaki konumuna gider; kabul alanındaki kullanılabilir lot "DEPO KABUL"a gider
// (4645, kullanıcı 21.12: önerilen göz etikette hangi raf olduğunu söylemiyordu; yeri depo kabulde Depo işleri'ndeki rafa yerleştir satırı verir).
export const DEPO_KABUL = 'DEPO KABUL';
export function lotRotasi(e: Pick<MalzemeEtiketiGirdisi, 'gkk' | 'gkkyeGirdi' | 'kaliteDurumu' | 'malKabulSatirId' | 'belgeNo' | 'konumKod' | 'konumTur'>): { turEtiketi: string; yapildigi: string | null; sonraki: string | null } {
  const nereden = e.gkk !== null ? { turEtiketi: 'GKK', yapildigi: birlestir(['GKK', e.gkk.gkkNo]) }
    : e.malKabulSatirId !== null ? { turEtiketi: 'MAL KABUL', yapildigi: birlestir(['MAL KABUL', e.belgeNo]) }
    : { turEtiketi: 'DEPO', yapildigi: birlestir(['GİRİŞ', e.belgeNo]) };
  const gkkBekler = e.gkk === null && e.gkkyeGirdi === true && e.kaliteDurumu === 'karar_bekliyor';
  const rafa = e.konumTur === 'kabul' ? DEPO_KABUL : null;
  const sonraki = e.kaliteDurumu === 'red' ? 'İADE' : gkkBekler ? 'GKK' : e.kaliteDurumu === 'karar_bekliyor' ? 'KALİTE KARARI' : rafa ?? birlestir(['DEPO', e.konumKod]);
  return { ...nereden, sonraki };
}

// 4596 (kart b, madde 4): açılış sayımı paleti ortak malzeme etiketidir; köşede SAYIM, ÇIKTIĞI "AÇILIŞ SAYIMI · PALET n", SONRAKİ yazılan
// satırda göz, kart onayı bekleyen satırda "KART ONAYI". QR lot no'dur (bekleyen satırın lotu kart onayında aynı numarayla açılır).
// Bekleyen satırda kalite bandı basılmaz (stokta değil).
export function acilisSatiriDegerleri(e: Omit<MalzemeEtiketiGirdisi, 'kaliteDurumu' | 'malKabulSatirId' | 'tedarikci' | 'gkkyeGirdi' | 'gkk'> & { paletNo: number; bekliyor: boolean }, basim: Date): AlanDegerleri {
  const d = malzemeEtiketiDegerleri({ ...e, kaliteDurumu: e.bekliyor ? null : 'serbest', malKabulSatirId: null, tedarikci: null, gkkyeGirdi: null, gkk: null }, basim);
  return {
    ...d, turEtiketi: 'SAYIM', yapildigi: `AÇILIŞ SAYIMI · PALET ${e.paletNo}`,
    sonraki: e.bekliyor ? 'KART ONAYI' : birlestir(['DEPO', e.konumKod]),
    statu: e.bekliyor ? 'KART ONAYI BEKLİYOR' : d['statu'] ?? null,
  };
}

// EM-23 (1287 a): sevk koli etiketi Sevkiyat'ın giden kalemini basar; her koli ayrı etikettir (n/N). Koli içi adet elle girilir;
// girilmezse kalemin adedi basılır. QR kalemin emridir (`UE:`; 1287 a: QR yeter, yeni önek yok); emirsiz kalemde QR basılmaz.
// İrsaliye no uydurulmaz: belge no işin belge numarasıdır, yoksa boş kalır. Müşteri sipariş no, revizyon ve lot da yalnız kayıttan gelir;
// QR'a girmez (okutma değişmez). Kolide hangi lotun olduğu bilinmediğinden birden çok lotta lot yazılmaz.
export const BIRDEN_COK_LOT = 'Birden çok lot';
export function sevkKoliDegerleri(k: {
  musteriSiparisNo: string | null; revizyon: string | null; lotlar: readonly string[];
  firmaAdi: string | null; tarih: string | null; belgeNo: string | null; adet: string | null; aciklama: string | null; uretimEmriId: number | null;
}, emirNo: string | null, malzeme: { ad: string | null; kod: string | null } | null, sira: number, toplam: number, ici: number | null, basim: Date): AlanDegerleri {
  const adet = ici !== null ? miktarYazisi(String(ici)) : k.adet === null ? null : miktarYazisi(k.adet);
  return {
    // Kod kimliği kalemin emridir (UE; koli kimliği kayıtta yok, KOL yazılmaz). Koli sırası n-N, sevk belge no, parça kodu ve koli içi adet eklenir.
    qr: k.uretimEmriId === null ? null : ozetKod(`${KOD_ONEKI['uretim-emri']}:${k.uretimEmriId}`, {
      NN: `${sira}-${toplam}`, SVK: k.belgeNo, PRC: malzeme?.kod, ADT: adet === null ? null : adet.replace(',', '.'),
    }, ['UE', 'NN', 'SVK', 'PRC', 'ADT', 'BT'], basim),
    musteri: k.firmaAdi,
    parca: malzeme === null ? k.aciklama : birlestir([malzeme.kod, malzeme.ad]),
    adet: adet === null ? null : `${ici !== null ? 'Koli içi ' : ''}${adet} adet`,
    koli: `Koli ${sira}/${toplam}`,
    koliSira: `${sira}/${toplam}`,
    adetSayi: adet,
    // Koli içi girilmediyse ve birden çok koli varsa sayı kalemin toplamıdır; koli içi diye basılmaz.
    adetBaslik: ici !== null || toplam === 1 ? 'KOLİ İÇİ' : 'KALEM TOPLAMI',
    emirNo,
    musteriSiparisNo: k.musteriSiparisNo,
    revizyon: k.revizyon,
    lot: k.lotlar.length > 1 ? BIRDEN_COK_LOT : k.lotlar[0] ?? null,
    sevk: birlestir([k.tarih && gunAyYil(k.tarih), k.belgeNo && `Belge ${k.belgeNo}`]),
  };
}

// EM-30 (2223-1 a): bekleyen etiket kaynak kayıttan türetilir. Liste BEKLEYEN_GUN geriye bakar; kayıt, açıldığı ya da durumu
// değiştiği andan sonra basılmadıysa bekler. Zaman metinleri ISO'dur; karşılaştırma ana çevrilerek yapılır.
export const BEKLEYEN_GUN = 30;
export function bekleyenBaslangici(simdi: Date): string {
  return new Date(simdi.getTime() - BEKLEYEN_GUN * 86_400_000).toISOString();
}
export const sonra = (basim: string | undefined, olay: string): boolean => basim !== undefined && Date.parse(basim) >= Date.parse(olay);

// EM-31 (2223-4 a): basılmayacak işareti olaydan sonra verildiyse kayıt düşer; olay işaretten sonraysa yeniden bekler.
export function malKabulBekleyenleri(
  kabuller: readonly { malKabulId: number; no: string; irsaliyeNo: string | null; zaman: string; partiIdler: readonly number[]; etiketSayisi: number }[],
  lotBasimlari: ReadonlyMap<number, string>,
  atlamalar: ReadonlyMap<number, string> = new Map(),
): Bekleyen[] {
  return kabuller.flatMap((k) => {
    if (sonra(atlamalar.get(k.malKabulId), k.zaman)) return [];
    const lotlar = [...new Set(k.partiIdler)];
    const basilmamis = lotlar.filter((p) => !sonra(lotBasimlari.get(p), k.zaman)).length;
    if (basilmamis === 0) return [];
    const ayrinti = [`${String(basilmamis)}/${String(lotlar.length)} lot etiketi basılmadı`, k.irsaliyeNo === null ? null : `İrsaliye ${k.irsaliyeNo}`].filter(Boolean).join(' · ');
    return [{ tur: 'mal-kabul' as const, id: k.malKabulId, baslik: k.no, ayrinti, zaman: k.zaman, etiketSayisi: k.etiketSayisi }];
  });
}

// 5678: hatalı kaydın reddi duruyorsa parçanın kâğıdı o kaydın etiketidir, kalite etiketi ikinci kez istenmez. hataliAdaylari: hatalı etiketi gerçekten
// istenebilen kayıtlar; listeye sığmayan eski kayıtta kalite etiketi durur, parça kâğıtsız kalmaz.
export function kaliteBekleyenleri(
  degisimler: readonly { bakiyeId: number; lotNo: string; malzemeAd: string | null; konumKod: string; kaliteDurumu: KaliteDurumu; degisim: string; reddedilenKayitId: number | null }[],
  basimlar: ReadonlyMap<number, string>,
  atlamalar: ReadonlyMap<number, string> = new Map(),
  hataliAdaylari: ReadonlySet<number> = new Set(),
): Bekleyen[] {
  return degisimler.flatMap((d) => ((d.reddedilenKayitId !== null && hataliAdaylari.has(d.reddedilenKayitId)) || sonra(basimlar.get(d.bakiyeId), d.degisim) || sonra(atlamalar.get(d.bakiyeId), d.degisim) ? [] : [{
    tur: 'kalite-durum' as const, id: d.bakiyeId, baslik: `${d.lotNo} ${d.konumKod}`,
    ayrinti: [KALITE_DURUM_ADLARI[d.kaliteDurumu], d.malzemeAd].filter(Boolean).join(' · '), zaman: d.degisim, etiketSayisi: 1,
  }]));
}

// EM-32 (2223-2 a): depodan emre verilen lotun refakat kartı. Yeni basım deftere partinin kartı olarak yazılır ('refakat-partisi', kimlik
// parti, 3598); eski basım emrin kartıdır ('refakat', kimlik emir) ve verilişten sonra yazıldıysa partiyi basılmış sayar.
export function refakatBekleyenleri(
  verilisler: readonly { refakatPartisiId: number; uretimEmriId: number; sira: number; lotNo: string | null; uretimLotNo?: string | null; malzemeAd: string | null; emirNo: string | null; verilis: string }[],
  emirBasimlari: ReadonlyMap<number, string>,
  atlamalar: ReadonlyMap<number, string> = new Map(),
  partiBasimlari: ReadonlyMap<number, string> = new Map(),
): Bekleyen[] {
  // Parti düzeyli basım o partiyi kapatır. Yeni basım emir satırı yazmaz; eski emir satırı yalnız kendinden önce verilen partileri kapatabilir.
  return verilisler.flatMap((v) => (sonra(partiBasimlari.get(v.refakatPartisiId), v.verilis) || sonra(emirBasimlari.get(v.uretimEmriId), v.verilis) || sonra(atlamalar.get(v.refakatPartisiId), v.verilis) ? [] : [{
    tur: 'refakat-partisi' as const, id: v.refakatPartisiId, baslik: v.uretimLotNo ?? `${v.emirNo ?? `Emir #${String(v.uretimEmriId)}`}-P${String(v.sira)}`,
    ayrinti: [v.uretimLotNo == null ? null : v.emirNo, v.lotNo === null ? null : `Lot ${v.lotNo}`, v.malzemeAd].filter(Boolean).join(' · '), zaman: v.verilis, etiketSayisi: REFAKAT_KOPYA_SAYISI,
  }]));
}

// 4706: üretim lotunun malzeme kartı. Lotun kâğıdı bu kart, isteyen için refakat kartı ya da lotun sonraki teslim etiketidir: biri verilişten
// sonra basıldıysa kart beklemez. Lotun teslim etiketi zaten bekliyorsa kart ikinci kez istenmez.
interface KartVerilisi { refakatPartisiId: number; uretimLotNo: string | null; verilis: string; sonrakiTeslimler: readonly number[] }
export interface KartBasimlari { kart: ReadonlyMap<number, string>; refakat: ReadonlyMap<number, string>; teslim: ReadonlyMap<number, string> }
export type KartKagidi = { hal: 'basildi' | 'basilmayacak' } | { hal: 'bekliyor'; tur: 'malzeme-karti' | 'teslim'; id: number };
export function malzemeKartiKagidi(v: KartVerilisi, basimlar: KartBasimlari, atlamalar: readonly ReadonlyMap<number, string>[], bekleyenTeslimler: ReadonlySet<number>): KartKagidi {
  const id = v.refakatPartisiId;
  const gecerli = (l: readonly (string | undefined)[]): boolean => l.some((z) => sonra(z, v.verilis));
  // Bekleyen teslim etiketi lotun son hareketinin kâğıdıdır; önceki kâğıdın basılmış ya da atlanmış olması onu karşılamaz.
  const teslim = v.sonrakiTeslimler.find((t) => bekleyenTeslimler.has(t));
  if (teslim !== undefined) return { hal: 'bekliyor', tur: 'teslim', id: teslim };
  if (gecerli([basimlar.kart.get(id), basimlar.refakat.get(id), ...v.sonrakiTeslimler.map((t) => basimlar.teslim.get(t))])) return { hal: 'basildi' };
  if (gecerli(atlamalar.map((a) => a.get(id)))) return { hal: 'basilmayacak' };
  return { hal: 'bekliyor', tur: 'malzeme-karti', id };
}
export function malzemeKartiBekleyenleri(
  verilisler: readonly (KartVerilisi & { malzemeAd: string | null; emirNo: string | null })[],
  basimlar: KartBasimlari, atlamalar: readonly ReadonlyMap<number, string>[], bekleyenTeslimler: ReadonlySet<number>,
): Bekleyen[] {
  return verilisler.flatMap((v) => {
    if (v.uretimLotNo === null) return [];
    const k = malzemeKartiKagidi(v, basimlar, atlamalar, bekleyenTeslimler);
    if (k.hal !== 'bekliyor' || k.tur !== 'malzeme-karti') return [];
    return [{ tur: k.tur, id: k.id, baslik: v.uretimLotNo, ayrinti: birlestir([v.emirNo, v.malzemeAd]) ?? '', zaman: v.verilis, etiketSayisi: 1 }];
  });
}

// EM-33 (2223-2 a): hatalı parça etiketi terminalde ayrılınca ve kalite rework, hurda ya da red deyince basılır. Kabul ve şartlı kabul
// parçayı hattına döndürür; etiket beklemez. Olay zamanı karar varsa karar anı, yoksa ayrılma anıdır. 4877: bir kısmına karar verilince
// partinin etiketi geçersizleşir; ayrılan her kararda, kalan da son ayrılma anıyla yeniden etiket bekler.
export const hataliKararAdi = (karar: HataliKaydiOzeti['karar']): string => (karar === null ? 'KARAR BEKLİYOR' : HATALI_DURUM_ADLARI[karar]);
export const hataliAdayi = (h: Pick<HataliKaydiOzeti, 'id' | 'adet' | 'karar'> & { uretimEmri: { emirNo: string }; isEmri: { opNo: number }; hurdaNedeni: { ad: string } }): { tur: 'hatali-parca'; id: number; baslik: string; ayrinti: string } => ({
  tur: 'hatali-parca', id: h.id, baslik: `${h.uretimEmri.emirNo} OP ${String(h.isEmri.opNo)}`,
  ayrinti: [hataliKararAdi(h.karar), `${String(h.adet)} adet`, h.hurdaNedeni.ad].join(' · '),
});
type HataliBekleyenKaydi = Pick<HataliKaydiOzeti, 'id' | 'uretimEmri' | 'isEmri' | 'hurdaNedeni' | 'adet' | 'zaman' | 'karar' | 'kararZamani' | 'bolunenKayitId'>;
// Etiketin yazdığı son olay: kararı, bölündüyse son ayrılma, ikisi de yoksa ayrılma anı. Önceki basım bu olaydan sonra geçersizdir.
function hataliOlaylari(kayitlar: readonly HataliBekleyenKaydi[]): (h: HataliBekleyenKaydi) => string {
  const bolunme = new Map<number, string>();
  for (const h of kayitlar) {
    if (h.bolunenKayitId == null || h.kararZamani === null) continue;
    const onceki = bolunme.get(h.bolunenKayitId);
    if (onceki === undefined || Date.parse(onceki) < Date.parse(h.kararZamani)) bolunme.set(h.bolunenKayitId, h.kararZamani);
  }
  return (h) => h.kararZamani ?? bolunme.get(h.id) ?? h.zaman;
}
export function hataliBekleyenleri(
  kayitlar: readonly HataliBekleyenKaydi[],
  baslangic: string,
  basimlar: ReadonlyMap<number, string>,
  atlamalar: ReadonlyMap<number, string> = new Map(),
): Bekleyen[] {
  const olayi = hataliOlaylari(kayitlar);
  return kayitlar.flatMap((h) => {
    if (!etiketliHataliKarari(h.karar, h.bolunenKayitId)) return [];
    const olay = olayi(h);
    if (Date.parse(olay) < Date.parse(baslangic) || sonra(basimlar.get(h.id), olay) || sonra(atlamalar.get(h.id), olay)) return [];
    return [{ ...hataliAdayi(h), zaman: olay, etiketSayisi: 1 }];
  });
}

// Hiçbiri basılamayan seçimin tek iletisi: çok kayıtta ilk üç neden yazılır, kalanı sayıyla.
const ILETIDE_EN_COK = 3;
export function basilmamaIletisi(l: readonly { baslik: string | null; neden: string }[]): string {
  const ilk = l.slice(0, ILETIDE_EN_COK).map((b) => `${b.baslik ?? 'Kayıt'} ${b.neden}.`);
  return [...ilk, ...(l.length > ILETIDE_EN_COK ? [`${String(l.length - ILETIDE_EN_COK)} kayıt daha basılamıyor.`] : [])].join(' ');
}

// 5346 D5: terminal, hatalı etiketinin halini Basılacaklar ile aynı kuraldan okur; iki ekran aynı kayda ayrı şey söylemez.
export function hataliEtiketHalleri(
  kayitlar: readonly HataliBekleyenKaydi[], baslangic: string, basimlar: ReadonlyMap<number, string>, atlamalar: ReadonlyMap<number, string>,
): Map<number, HataliEtiketHali> {
  const bekleyen = new Set(hataliBekleyenleri(kayitlar, baslangic, basimlar, atlamalar).map((b) => b.id));
  const olayi = hataliOlaylari(kayitlar);
  return new Map(kayitlar.map((h) => [h.id, bekleyen.has(h.id) ? 'bekliyor' : sonra(basimlar.get(h.id), olayi(h)) ? 'basildi' : 'basilmadi']));
}

export const bekleyenSirasi = (a: Bekleyen, b: Bekleyen): number => Date.parse(b.zaman) - Date.parse(a.zaman) || a.tur.localeCompare(b.tur) || b.id - a.id;

export const olcuMetni = (o: { genislik: number; yukseklik: number }): string => `${String(o.genislik).replace('.', ',')}x${String(o.yukseklik).replace('.', ',')}`;
// 3306 a: şablon adı ölçüyü taşır ("Lot 100x50"); varsayılan ölçü değişince ad etkin ölçüyü yazar, anahtar değişmez.
export function olculuAd(ad: string, tasarim: { genislik: number; yukseklik: number }, etkin: { genislik: number; yukseklik: number }): string {
  const eski = olcuMetni(tasarim);
  return ad.includes(eski) ? ad.replace(eski, olcuMetni(etkin)) : `${ad} ${olcuMetni(etkin)}`;
}

// 3306 a: yazıcı denemesi yazıcının kendisini sınar; varsayılan ölçüsü değişmez.
export const olcusuDegisirMi = (tur: string): boolean => tur !== 'deneme';

// 4404: teslimde basılan malzeme etiketi. Kod teslimin kendisidir (TS); emir, adet, sonraki adım ve lot kodun ek alanlarıdır.
// Değeri olmayan alan basılmaz (EM-4): rotasız teslimde adım no, iki lotlu emirde lot boş kalır.
export interface TeslimEtiketiGirdisi {
  id: number; no: string; malzemeKod: string | null; malzemeAd: string | null; miktar: string | null; birim: string | null; statuAd: string | null;
  // depo: uç bir depo konumudur (istasyon değil); etikette "DEPO" diye yazılır (4475).
  // sevk: uç sevkiyat alanıdır; son adımdan çıkan parça etikette "SEVK" yazar (4475 D7).
  // birakildi, firma (5415): fasona gidecek parçanın bırakıldığı yer ve firması; firma null ise seçilmemiştir, yoksa bilinmiyordur.
  kaynak: { ad: string; opNo: number | null; depo?: boolean; birakildi?: string }; hedef: { ad: string; opNo: number | null; depo?: boolean; sevk?: boolean; fason?: boolean; firma?: string | null };
  uretimEmriId: number | null; emirNo: string | null; lotNo: string | null; gonderenAd: string | null; gonderim: string;
  // 4706: lot bir üretim lotudur; başlığın sağında o yazar, teslim no küçük kalır.
  uretimLotu?: boolean;
}
type TeslimUcu = TeslimEtiketiGirdisi['hedef'];
// 4706: 100x100'de adım uzaktan okunur diye ayrı ve büyük basılır; adımı olmayan uçta yerin cinsi (DEPO, SEVK, FASON) onun yerine geçer.
const yerCinsi = (u: TeslimUcu): string | null => (u.depo === true ? 'DEPO' : u.sevk === true ? 'SEVK' : u.fason === true ? 'FASON' : null);
const ucAdimi = (u: TeslimUcu): string | null => (u.opNo === null ? yerCinsi(u) : `OP ${u.opNo}`);
const ucYeri = (u: TeslimUcu): string | null => birlestir([u.opNo === null ? null : yerCinsi(u), u.ad || null]);
// Dar STATÜ hücresinde "OP 10 sonrası" iki satırdır: adım numarası bölünmez, "sonrası" alta iner.
const ADIM_STATUSU = /^(OP \d+) (sonrası)$/;
const statuSatirlari = (statu: string | null): { statuUst: string | null; statuAlt: string | null } => {
  const m = statu === null ? null : ADIM_STATUSU.exec(statu);
  return m === null ? { statuUst: statu, statuAlt: null } : { statuUst: m[1]!, statuAlt: m[2]! };
};
const adimYazisi = (u: { ad: string; opNo: number | null; depo?: boolean; sevk?: boolean; fason?: boolean }): string | null =>
  birlestir([u.depo === true ? 'DEPO' : u.sevk === true ? 'SEVK' : u.fason === true ? 'FASON' : null, u.opNo === null ? null : `OP ${u.opNo}`, u.ad || null]);
const fasonFirmasi = (u: TeslimUcu): string | null => (u.fason !== true || u.firma === undefined ? null : u.firma ?? 'Firma seçilmedi');
// Büyük formda firma ve bırakılan yer kendi satırındadır.
export const altAlta = (l: readonly (string | null)[]): string | null => l.filter((x) => x !== null).join(SATIR_BASI) || null;
// 4475 (ortak malzeme etiketi): üst köşedeki tür, etiketin nereden çıktığını söyler. Depodan çıkan DEPO, adımdan çıkan OP ÇIKIŞI;
// adımı bilinmeyen istasyon teslimi TESLİM. Mal kabul ve GKK aynı yerleşimi kendi türüyle kullanır (D6).
export const teslimTuru = (k: { opNo: number | null; depo?: boolean }): string => (k.depo === true ? 'DEPO' : k.opNo !== null ? 'OP ÇIKIŞI' : 'TESLİM');
export function teslimDegerleri(t: TeslimEtiketiGirdisi, basim: Date): AlanDegerleri {
  const adet = t.miktar === null ? null : miktarYazisi(t.miktar);
  const lotlu = t.uretimLotu === true && t.lotNo !== null;
  return {
    qr: ozetKod(`${KOD_ONEKI.teslim}:${t.id}`, {
      UE: t.uretimEmriId === null ? null : String(t.uretimEmriId), ADT: adet, OP: t.hedef.opNo === null ? null : String(t.hedef.opNo), LOT: t.lotNo,
    }, null, basim),
    tsNo: t.no,
    turEtiketi: teslimTuru(t.kaynak),
    parca: birlestir([t.malzemeKod, t.malzemeAd]),
    adet: adet === null ? null : [adet, t.birim].filter(Boolean).join(' '),
    statu: t.statuAd ?? 'Serbest', ...statuSatirlari(t.statuAd ?? 'Serbest'),
    yapildigi: birlestir([adimYazisi(t.kaynak), t.kaynak.birakildi ?? null]),
    sonraki: birlestir([adimYazisi(t.hedef), fasonFirmasi(t.hedef)]),
    emirNo: t.emirNo,
    lot: t.lotNo,
    gonderen: birlestir([t.gonderenAd, anYazisi(t.gonderim)]),
    gonderenKisi: t.gonderenAd, gonderenZaman: anYazisi(t.gonderim),
    cikanOp: ucAdimi(t.kaynak), cikanYer: altAlta([ucYeri(t.kaynak), t.kaynak.birakildi ?? null]), sonrakiOp: ucAdimi(t.hedef), sonrakiYer: altAlta([ucYeri(t.hedef), fasonFirmasi(t.hedef)]),
    kartAdi: lotlu ? 'MALZEME KARTI' : 'MALZEME ETİKETİ', kartNo: lotlu ? t.lotNo : t.no,
    altNo: lotlu ? `Teslim ${t.no}` : t.lotNo === null ? null : `Lot ${t.lotNo}`,
  };
}

// 4706: üretim lotunun malzeme kartı. Kod lotun kart kaydıdır (RP): okutulunca lotun güncel yeri ve işi açılır, kâğıttaki yer eskise de.
// Statü taşımayan malzemede STATÜ'ye malzemenin türü yazılır.
export function malzemeKartiDegerleri(k: TeslimEtiketiGirdisi & { malzemeTuru: KatalogTuru | null }, basim: Date): AlanDegerleri {
  const temel = teslimDegerleri({ ...k, uretimLotu: true }, basim);
  const statu = k.statuAd ?? (k.malzemeTuru === null ? null : MALZEME_TURU_ADLARI[k.malzemeTuru]);
  return {
    ...temel,
    qr: ozetKod(`${KOD_ONEKI['refakat-partisi']}:${k.id}`, {
      UE: k.uretimEmriId === null ? null : String(k.uretimEmriId), ADT: k.miktar === null ? null : miktarYazisi(k.miktar), OP: k.hedef.opNo === null ? null : String(k.hedef.opNo), LOT: k.lotNo,
    }, MALZEME_KARTI_KOD_SIRASI, basim),
    statu, ...statuSatirlari(statu),
    altNo: null,
  };
}
const MALZEME_KARTI_KOD_SIRASI = [KOD_ONEKI['refakat-partisi'], 'UE', 'ADT', 'OP', 'LOT', 'BT'] as const;

// 4570: teslimsiz üretim etiketi teslim etiketinin alanlarını taşır. QR teslim kimliği değildir (TS önekiyle başka teslim okunmasın):
// malzeme önekiyle karttır, emir, adet, sonraki OP ve lot özet alanlarındadır. Belge no alanı etiket numarasıdır.
export function uretimEtiketiDegerleri(t: TeslimEtiketiGirdisi & { malzemeId: number }, basim: Date): AlanDegerleri {
  const adet = t.miktar === null ? null : miktarYazisi(t.miktar);
  return {
    ...teslimDegerleri(t, basim),
    qr: ozetKod(`${KOD_ONEKI.malzeme}:${t.malzemeId}`, {
      UE: t.uretimEmriId === null ? null : String(t.uretimEmriId), ADT: adet, OP: t.hedef.opNo === null ? null : String(t.hedef.opNo), LOT: t.lotNo,
    }, URETIM_ETIKETI_KOD_SIRASI, basim),
  };
}
const URETIM_ETIKETI_KOD_SIRASI = [KOD_ONEKI.malzeme, 'UE', 'ADT', 'OP', 'LOT', 'BT'] as const;

// 4404: malzeme etiketi yoldaki teslim için bekler; teslimden sonra basılan ya da atlanan düşer. Alınan teslim zaten listede değildir.
export function teslimBekleyenleri(
  teslimler: readonly { id: number; no: string; malzemeAd: string | null; miktar: string; emirNo: string | null; gonderim: string }[],
  basimlar: ReadonlyMap<number, string>, atlamalar: ReadonlyMap<number, string> = new Map(),
): Bekleyen[] {
  return teslimler.flatMap((t) => (sonra(basimlar.get(t.id), t.gonderim) || sonra(atlamalar.get(t.id), t.gonderim) ? [] : [{
    tur: 'teslim' as const, id: t.id, baslik: t.no, ayrinti: birlestir([t.malzemeAd, `${miktarYazisi(t.miktar)} adet`, t.emirNo]) ?? '', zaman: t.gonderim, etiketSayisi: 1,
  }]));
}

// 4652 D2: teslimsiz üretim etiketi kaydı açılıp hiç basılmadıysa (yazıcı yok, baskı düştü ya da "Çıkmadı") Basılacaklar'da bekler. Basılınca
// ya da "Basılmayacak" işaretlenince düşer; kayıt değişmediği için geri gelmez. Satır: etiket no, parça, adet, emir ve sonraki adım.
export function uretimEtiketiBekleyenleri(
  etiketler: readonly { id: number; no: string; malzemeAd: string | null; miktar: string; emirNo: string | null; hedefOpNo: number; hedefAd: string | null; fason: boolean; zaman: string }[],
  basimlar: ReadonlyMap<number, string>, atlamalar: ReadonlyMap<number, string> = new Map(),
): Bekleyen[] {
  return etiketler.flatMap((e) => (sonra(basimlar.get(e.id), e.zaman) || sonra(atlamalar.get(e.id), e.zaman) ? [] : [{
    tur: 'uretim-etiketi' as const, id: e.id, baslik: e.no, zaman: e.zaman, etiketSayisi: 1,
    ayrinti: birlestir([e.malzemeAd, `${miktarYazisi(e.miktar)} adet`, e.emirNo, `sonraki OP ${String(e.hedefOpNo)}${e.hedefAd ? ` ${e.hedefAd}` : ''}${e.fason ? ' (fason)' : ''}`]) ?? '',
  }]));
}

// 4404 tur 3 a (Risk k6): Etiket Merkezi okuması olmayan kişi (operatör) yalnız malzeme etiketini (teslim kaydı) basar, indirir, yazdırır ve
// atlar; 4570 üretim etiketi ve 4596 açılış sayımı satırı da sunucuda yazılmış kayıttır, aynı sınırdadır (sayan kendi paletini basar). Başka kayıt türü ve kayıtsız deneme etiketi değerleri okutmamak için reddedilir. Okuması olanın davranışı değişmez.
export const DAR_BASMA_ILETISI = 'Yalnız malzeme ve hatalı parça etiketini basabilirsiniz; bu etiket için Etiket Merkezi izni gerekir.';
// 4706: malzeme kartı lotla birlikte gezer; işi yapan kişi yırtılan ya da çıkmayan kartı kendisi yeniden basar.
// 4891 a: hatalı parçayı ayıran operatör etiketini de basar.
const DAR_BASILAN: ReadonlySet<KayitTuru> = new Set(['teslim', 'uretim-etiketi', 'acilis-satiri', 'malzeme-karti', 'hatali-parca']);
export function darBasmaEngeli(okur: boolean, kayitTuru: KayitTuru | null): string | null {
  return okur || (kayitTuru !== null && DAR_BASILAN.has(kayitTuru)) ? null : DAR_BASMA_ILETISI;
}
// Karar basmak içindir: hatalı parçanın etiketini "basılmayacak" diye düşürmek, etiketsiz parçayı listeden gizler; o yine okuma ister.
export function darAtlamaEngeli(okur: boolean, kayitTuru: KayitTuru): string | null {
  return !okur && kayitTuru === 'hatali-parca' ? 'Hatalı parça etiketini listeden düşürmek için Etiket Merkezi izni gerekir.' : darBasmaEngeli(okur, kayitTuru);
}
// "Çıkmadı" işareti okuması olmayan kişide yalnız kendi baskısındadır.
export function darCikmadiEngeli(okur: boolean, baskiKisiId: number, kisiId: number): string | null {
  return okur || baskiKisiId === kisiId ? null : 'Yalnız kendi baskınızı çıkmadı diye işaretleyebilirsiniz.';
}

// ---- 4871: arama ve okutma kutusu -------------------------------------------------------------------------------------------------
// Önekli metin (LOT:, RP:, CM1/) okutulan koddur ve yalnız gösterdiği kaydı bulur; önek yoksa yazılan metindir, her türde aranır.
export const onekliKodMu = (q: string): boolean => /^(CM\d+[/.]|[A-Z]{2,3}:)/i.test(q.trim());
export function bulmaNedeni(q: string): string {
  const t = kodTuru(q);
  if (t.tur === 'komut') return 'Bu bir komut kartı; etiketi buradan basılmaz.';
  if (onekliKodMu(q) && t.tur === 'bilinmiyor') return 'Bu kod bir etiket kaydı göstermiyor.';
  return 'Etiketi basılacak kayıt bulunamadı.';
}
