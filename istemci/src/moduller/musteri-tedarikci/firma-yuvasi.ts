import type { ComponentType, ReactNode } from 'react';
import type { Islem } from '#paylasilan/islemler.ts';
import type { FirmaKaydi, FirmaTuru } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';

// 4524 D0: tedarikçi bilgisi tek firma kartında toplanır. Satın alma ve Kalite Merkezi kendi sekmesini ve liste sütununu buraya kurar
// (main.tsx); bu modül onları ithal edemez (onlar bu modüle bağlıdır, döngü olur). Veri her modülün kendi ucundan, firma kimliğiyle gelir;
// tablo sahipliği değişmez. Kurulmamışsa (testte, başka giriş noktasında) kart ve liste bugünkü gibidir.

export interface FirmaSekmesi {
  anahtar: string;
  baslik: string;
  simge: SimgeAdi;
  // Sekmeler bu sıraya göre Kart ve Değerlendirme'den sonra dizilir.
  sira: number;
  // Hangi firma türünde çizilir; müşteri kartında tedarikçi sekmesi yoktur.
  turler: readonly FirmaTuru[];
  // Görmeyen kişiye sekme çizilmez; işlemi yoksa sunucu zaten reddeder, boş sekme gösterilmez.
  gorur: (islemler: readonly Islem[]) => boolean;
  Ekran: ComponentType<{ firmaId: number }>;
}

// Liste sütunları bir kancadan gelir: modül görünen satırların kimlikleriyle tek istek atar, sütunları döner. Kurulum açılışta bir kez
// yapıldığı için kanca sırası her çizimde aynıdır.
export interface FirmaSutunKumesi {
  anahtar: string;
  sira: number;
  useSutunlar: (satirlar: readonly FirmaKaydi[], islemler: readonly Islem[]) => Sutun<FirmaKaydi>[];
  // İlişki hücresinde ve telefon kaydında, sütunları çizilmese de görünmesi gereken uyarı (şartlı ya da onaysız tedarikçi); uyarı yoksa null.
  useUyari?: (islemler: readonly Islem[]) => (firmaId: number) => ReactNode;
}

// 5579: karnenin yanında duran Kalite bilgisi (onay durumu, sertifikalar). Görmeyen kişide kanca null döner, karne ve matris eski hâlindedir.
export interface KarneKaliteBilgisi { onay: ReactNode; sertifika: ReactNode; onayMetni: string | null; sertifikaMetni: string | null }
export interface FirmaKarneParcasi {
  anahtar: string;
  useKalite: (islemler: readonly Islem[]) => ((firmaId: number) => KarneKaliteBilgisi) | null;
}

export interface FirmaParcalari {
  sekmeler: readonly FirmaSekmesi[];
  sutunlar: readonly FirmaSutunKumesi[];
  karne: readonly FirmaKarneParcasi[];
}

// Kart ve Değerlendirme bu modülün kendi sekmeleridir; kurulan sekme bu adları alamaz.
export const KENDI_SEKMELERI = ['kart', 'karne'] as const;

let kurulu: FirmaParcalari = { sekmeler: [], sutunlar: [], karne: [] };

// Bütün parçalar tek çağrıda kurulur (main.tsx); ikinci çağrı öncekinin yerine geçer. Aynı anahtar iki kez ya da Kart/Değerlendirme adı
// kurulursa açılışta hata verir: iki modülün aynı sekmeyi sessizce ezmesi yerine görünür.
export function firmaParcalariniKur(...parcalar: readonly Partial<FirmaParcalari>[]): void {
  const sekmeler = parcalar.flatMap((p) => p.sekmeler ?? []);
  const sutunlar = parcalar.flatMap((p) => p.sutunlar ?? []);
  const karne = parcalar.flatMap((p) => p.karne ?? []);
  for (const liste of [sekmeler.map((s) => s.anahtar), sutunlar.map((s) => s.anahtar), karne.map((k) => k.anahtar)]) {
    const cift = liste.find((a, i) => liste.indexOf(a) !== i);
    if (cift !== undefined) throw new Error(`Firma kartı parçası iki kez kuruldu: ${cift}`);
  }
  const ayrilmis = sekmeler.find((s) => (KENDI_SEKMELERI as readonly string[]).includes(s.anahtar));
  if (ayrilmis !== undefined) throw new Error(`Firma kartı sekmesi bu adı alamaz: ${ayrilmis.anahtar}`);
  kurulu = {
    sekmeler: [...sekmeler].sort((a, b) => a.sira - b.sira),
    sutunlar: [...sutunlar].sort((a, b) => a.sira - b.sira),
    karne,
  };
}

export const firmaParcalari = (): FirmaParcalari => kurulu;

export function firmaSekmeleri(tur: FirmaTuru, islemler: readonly Islem[]): FirmaSekmesi[] {
  return kurulu.sekmeler.filter((s) => s.turler.includes(tur) && s.gorur(islemler));
}

// Kurulan bütün sütun kancaları her çizimde aynı sırayla çağrılır (kurulum açılışta bir kez yapılır, sonra değişmez).
export function useFirmaEkSutunlari(satirlar: readonly FirmaKaydi[], islemler: readonly Islem[]): Sutun<FirmaKaydi>[] {
  return kurulu.sutunlar.flatMap((k) => k.useSutunlar(satirlar, islemler));
}

export function useFirmaUyarisi(islemler: readonly Islem[]): (firmaId: number) => ReactNode {
  const uyarilar = kurulu.sutunlar.flatMap((k) => (k.useUyari ? [k.useUyari(islemler)] : []));
  return (id) => uyarilar.map((u) => u(id)).find((u) => u !== null) ?? null;
}

export function useKarneKalitesi(islemler: readonly Islem[]): ((firmaId: number) => KarneKaliteBilgisi) | null {
  return kurulu.karne.map((k) => k.useKalite(islemler)).find((k) => k !== null) ?? null;
}
