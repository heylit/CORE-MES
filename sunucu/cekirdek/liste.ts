import { AZAMI_SAYFA_BOYU, VARSAYILAN_SAYFA_BOYU } from '#paylasilan/liste.ts';
import type { SayfaliListe, SiralamaYonu } from '#paylasilan/liste.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { turkceKarsilastir } from '#paylasilan/siralama.ts';
import { yetkiYok } from './hata.ts';

// Sayfalı listenin sunucu yarısı. SQL metni modülün `sorgular.ts` dosyasında kalır; buradan yalnız sınır, atlama,
// sıralama parçası ve cevabın kuruluşu gelir. Sözleşme: `#paylasilan/liste.ts`.

export interface SayfaBoyuSiniri {
  varsayilan?: number;
  azami?: number;
}

// LIMIT ve OFFSET parametreleri: `LIMIT $n OFFSET $m`.
export interface Dilim {
  sinir: number;
  atla: number;
}

const pozitifTamSayi = (n: number): boolean => Number.isSafeInteger(n) && n >= 1;

// İstenen boy verilmezse varsayılan, üst sınırı aşarsa üst sınır uygulanır; cevap uygulananı taşır.
export function uygulananSayfaBoyu(istenen: number | undefined, sinir: SayfaBoyuSiniri = {}): number {
  const varsayilan = sinir.varsayilan ?? VARSAYILAN_SAYFA_BOYU;
  const azami = sinir.azami ?? Math.max(AZAMI_SAYFA_BOYU, varsayilan);
  if (!pozitifTamSayi(varsayilan) || !pozitifTamSayi(azami) || varsayilan > azami) {
    throw new Error(`Geçersiz sayfa boyu sınırı (varsayılan ${varsayilan}, azami ${azami})`);
  }
  if (istenen === undefined) return varsayilan;
  if (!pozitifTamSayi(istenen)) throw new Error(`Geçersiz sayfa boyu: ${istenen}`);
  return Math.min(istenen, azami);
}

export function sayfaDilimi(sayfa: number, sayfaBoyu: number): Dilim {
  if (!pozitifTamSayi(sayfa) || !pozitifTamSayi(sayfaBoyu)) throw new Error(`Geçersiz sayfa (${sayfa}) ya da sayfa boyu (${sayfaBoyu})`);
  return { sinir: sayfaBoyu, atla: (sayfa - 1) * sayfaBoyu };
}

export interface SiralamaSutunu {
  sql: string;
  // Metin Türkçe harmanlamayla dizilir: veritabanı kod sırasındadır, harmanlamasız "Zımba" "Çelik"ten, "ORN-10" "ORN-2"den önce gelir.
  tur: 'metin' | 'sayi' | 'zaman';
  // Boş değer iki yönde de sonda kalır. Yalnız boş olabilen sütunda verilir: hepsine eklenirse düz dizin azalan yönde kullanılamaz.
  bosOlabilir?: true;
  // Değerin birimi ya da para birimi (SQL ifadesi): önce ona göre dizilir, 90 TL ile 50 USD karşılaştırılmaz.
  birim?: string;
  // Değeri görmek için gereken işlem. Değer cevapta gizlense de sıra onu açığa vurur; işlemi olmayan kişi bu sütuna göre sıralayamaz.
  islem?: Islem;
}

// Başka modülün adını gösteren sütun: sahibi modül kimlikleri ada göre sıralı verir ($n::int[]), sorgu onu birleştirip `<ad>.sira`ya göre
// dizer. Listede olmayan kimlik satırı düşürmez, sona kalır.
export const adSirasiBirlesimi = (ad: string, n: number, sutun: string): string =>
  `LEFT JOIN unnest($${String(n)}::int[]) WITH ORDINALITY AS ${ad}(id, sira) ON ${ad}.id = ${sutun}`;
export const adSirasi = (ad: string): SiralamaSutunu => ({ sql: `${ad}.sira`, tur: 'sayi', bosOlabilir: true });
// Durum sütunu ekrandaki adına göre değil iş akışındaki sırasıyla dizilir; değerler sözleşmenin sabit listesidir.
export const durumSirasi = (sutun: string, durumlar: readonly string[]): SiralamaSutunu =>
  ({ sql: `array_position(ARRAY[${durumlar.map((d) => `'${d.replaceAll("'", "''")}'`).join(', ')}]::text[], ${sutun})`, tur: 'sayi' });

export interface SiralamaTanimi<A extends string> {
  // İzinli sıralama anahtarı -> modülün sabit SQL ifadesi (tek ifade; yön ardına eklenir). İstekten gelen ad
  // SQL'e yazılmaz: yalnız bu eşlemenin anahtarı olarak kullanılır.
  sutunlar: Readonly<Record<A, string | SiralamaSutunu>>;
  // Benzersiz sütun (kimlik). Eşit değerli satırların sırası onsuz sorgudan sorguya değişir: aynı satır iki
  // sayfada görünür, bir başkası hiç görünmez. Her sıralamanın sonuna aynı yönle eklenir.
  ikincil: string;
  // İstek sıralama vermediğinde uygulanır; verilmezse yalnız ikincil sütun, artan.
  varsayilan?: { sutun: string | SiralamaSutunu; yon: SiralamaYonu };
}

export interface SiralamaIstegi<A extends string> {
  sirala?: A | undefined;
  yon?: SiralamaYonu | undefined;
}

const SQL_YONU: Record<SiralamaYonu, string> = { artan: 'ASC', azalan: 'DESC' };

// ORDER BY'ın ardına yazılacak parça: `ORDER BY ${siralamaSql(SIRALAMA, sorgu)}`. Düz metin verilen sütunda boş değer PostgreSQL
// varsayılanındadır (artanda sonda, azalanda başta): düz dizin iki yönde de kullanılır. `kullanici` yalnız işlem isteyen sütunda gerekir;
// kullanıcısız çağıran (başka modülün okuması) öteki sütunlarla sıralamayı sürdürür.
export function siralamaSql<A extends string>(tanim: SiralamaTanimi<A>, istek: SiralamaIstegi<A> = {}, kullanici?: { islemler: readonly Islem[] }): string {
  const parca = (sutun: string | SiralamaSutunu, yon: SiralamaYonu): string => {
    // Tipi aşan değer (şemadan geçmemiş istek) sessizce artana düşmez.
    if (!Object.hasOwn(SQL_YONU, yon)) throw new Error(`Geçersiz sıralama yönü: ${String(yon)}`);
    const y = SQL_YONU[yon];
    const son = `${tanim.ikincil} ${y}`;
    if (typeof sutun === 'string') return `${sutun} ${y}, ${son}`;
    if (sutun.islem !== undefined) {
      if (kullanici === undefined) throw new Error('Yetki isteyen sütuna göre sıralama kullanıcı verilmeden yapılamaz');
      if (!kullanici.islemler.includes(sutun.islem)) throw yetkiYok('Bu sütuna göre sıralamak için yetkiniz yok.');
    }
    const bos = sutun.bosOlabilir ? ' NULLS LAST' : '';
    const deger = `${sutun.sql}${sutun.tur === 'metin' ? ' COLLATE public.tr' : ''} ${y}${bos}`;
    return `${sutun.birim === undefined ? '' : `${sutun.birim} ${y}${bos}, `}${deger}, ${son}`;
  };
  if (istek.sirala === undefined) {
    return tanim.varsayilan ? parca(tanim.varsayilan.sutun, tanim.varsayilan.yon) : `${tanim.ikincil} ASC`;
  }
  // Nesnenin kalıtılan adları (constructor, toString) eşleme sayılmaz.
  if (!Object.hasOwn(tanim.sutunlar, istek.sirala)) throw new Error('Sıralama alanı modülün eşlemesinde yok');
  return parca(tanim.sutunlar[istek.sirala], istek.yon ?? 'artan');
}

// Satırları bellekte kurulan (hesaplanan ya da başka modülden gelen) listenin sıralaması; kuralı SQL'dekiyle aynıdır: metin Türkçe ve sayı
// değeriyle, boş değer iki yönde de sonda, eşit değerli satırlar geldikleri sırada. Sıra istenmemişse liste olduğu gibi döner.
export function bellekteSirala<T, A extends string>(
  satirlar: readonly T[], istek: SiralamaIstegi<A>, degerler: Readonly<Record<A, (satir: T) => string | number | null>>,
): readonly T[] {
  if (istek.sirala === undefined) return satirlar;
  if (!Object.hasOwn(degerler, istek.sirala)) throw new Error('Sıralama alanı modülün eşlemesinde yok');
  const isaret = istek.yon === 'azalan' ? -1 : 1;
  const oku = degerler[istek.sirala];
  return satirlar.map((satir) => ({ satir, d: oku(satir) })).sort((a, b) => {
    if (a.d === null || b.d === null) return Number(a.d === null) - Number(b.d === null);
    return isaret * (typeof a.d === 'number' && typeof b.d === 'number' ? a.d - b.d : turkceKarsilastir(String(a.d), String(b.d)));
  }).map((x) => x.satir);
}

export interface ListeKaynagi<T> {
  // Süzgecin tamamına uyan satır sayısı (`SELECT count(*) AS toplam <aynı FROM ve WHERE>`). Verilmezse sayılmaz:
  // cevapta toplam null olur ve taşan sayfa çekilemez, boş döner.
  // `sayimSiniri` verilmişse `say` en çok `ust` satır sayar (`SELECT count(*) FROM (SELECT 1 ... LIMIT ust)`).
  say?: (ust?: number) => Promise<number>;
  satirlar: (dilim: Dilim) => Promise<T[]>;
  sayfaBoyu?: SayfaBoyuSiniri;
  // Sınırı aşan toplam sınır olarak döner ve cevap `toplamSinirli` taşır; sayfa son sayfaya çekilmez, çünkü son
  // sayfa bilinmez.
  sayimSiniri?: number;
}

// Toplam satırlardan önce sayılır: taşan sayfa (son satırı silinen son sayfa, daralan süzgeç) boş dönmek yerine
// son sayfaya çekilir ve cevap uygulanan sayfayı taşır. Okuma ucu tek görüntüde koştuğu için sayım ile satırlar
// birbirini tutar.
export async function sayfaliListe<T>(
  istek: { sayfa: number; sayfaBoyu?: number | undefined },
  kaynak: ListeKaynagi<T>,
): Promise<SayfaliListe<T>> {
  const sayfaBoyu = uygulananSayfaBoyu(istek.sayfaBoyu, kaynak.sayfaBoyu);
  if (kaynak.say === undefined) {
    return { satirlar: await kaynak.satirlar(sayfaDilimi(istek.sayfa, sayfaBoyu)), toplam: null, sayfa: istek.sayfa, sayfaBoyu };
  }
  const sinir = kaynak.sayimSiniri;
  if (sinir !== undefined && (!Number.isSafeInteger(sinir) || sinir < 1)) throw new Error(`Geçersiz sayım sınırı: ${String(sinir)}`);
  const sayilan = sinir === undefined ? await kaynak.say() : await kaynak.say(sinir + 1);
  if (!Number.isSafeInteger(sayilan) || sayilan < 0) throw new Error(`Geçersiz toplam: ${String(sayilan)}`);
  if (sinir !== undefined && sayilan > sinir) {
    const dilim = sayfaDilimi(istek.sayfa, sayfaBoyu);
    return { satirlar: await kaynak.satirlar(dilim), toplam: sinir, sayfa: istek.sayfa, sayfaBoyu, toplamSinirli: true };
  }
  const toplam = sayilan;
  const sayfa = Math.min(istek.sayfa, Math.max(1, Math.ceil(toplam / sayfaBoyu)));
  const dilim = sayfaDilimi(sayfa, sayfaBoyu);
  return { satirlar: toplam === 0 ? [] : await kaynak.satirlar(dilim), toplam, sayfa, sayfaBoyu };
}
