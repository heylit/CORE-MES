import type { Db } from '#cekirdek/db.ts';

// Fabrika Haritası'nın stoka verdiği haberler (kart 2902). Stok atölyeyi okur; atölye stoku ithal etseydi modüller döngüye girerdi.
// Bu yüzden dinleyici `sunucu/kablolama.ts`'te bağlanır (ADR 0006 madde 6). Olay komutla aynı işlemde verilir; dinleyicinin reddi
// bütün işlemi geri alır.

// Yeni bölüm açıldı. `islemler` açan kişinindir: dinleyen kendi yetki kuralını uygular (stok deposu yalnız stok.harita-yaz ile açılır).
export interface BolumAcildiOlayi {
  salonId: number;
  kod: string;
  kisiId: number;
  islemler: readonly string[];
}

// 4604: harita kaydı (bölüm yerleşimi ya da fabrika planı) aynı işlemde stok konumlarına yansır; "Haritadan eşle" adımı yoktur.
// Dinleyici kodu değişen konumları ve konum olamayan yerleri döner, kayıt cevabına eklenir. `islemler` kaydedenin değildir:
// konum, depo olan bölümdeki öğenin sonucudur; bölümü depo yapma kararı ayrı yetkiyle verilir.
export interface HaritaKaydedildiOlayi {
  salonIdler: readonly number[];
  kisiId: number;
}
export interface HaritaYansimasi {
  koduDegisenler: { konumId: number; eskiKod: string; yeniKod: string; satirSayisi: number }[];
  uyarilar: { kural: string; mesaj: string; ogeler: string[] }[];
}

type Dinleyici<T, R> = (db: Db, olay: T) => Promise<R>;

// Aynı dinleyici iki kez kaydedilmez (kablolama yeniden koşabilir); dönen işlev kaydı siler. Dinleyicilerin sonuçları sırayla döner.
function kayit<T, R = unknown>() {
  const dinleyiciler: Dinleyici<T, R>[] = [];
  const dinle = (d: Dinleyici<T, R>): (() => void) => {
    if (!dinleyiciler.includes(d)) dinleyiciler.push(d);
    return () => {
      const i = dinleyiciler.indexOf(d);
      if (i >= 0) dinleyiciler.splice(i, 1);
    };
  };
  const bildir = async (db: Db, olay: T): Promise<R[]> => {
    const sonuclar: R[] = [];
    for (const d of [...dinleyiciler]) sonuclar.push(await d(db, olay));
    return sonuclar;
  };
  return { dinle, bildir };
}

const bolumAcildi = kayit<BolumAcildiOlayi>();
export const bolumAcildiDinle = bolumAcildi.dinle;
export const bolumAcildiBildir = bolumAcildi.bildir;

const haritaKaydedildi = kayit<HaritaKaydedildiOlayi, HaritaYansimasi>();
export const haritaKaydedildiDinle = haritaKaydedildi.dinle;
export async function haritaKaydedildiBildir(db: Db, olay: HaritaKaydedildiOlayi): Promise<HaritaYansimasi> {
  const sonuclar = await haritaKaydedildi.bildir(db, olay);
  return { koduDegisenler: sonuclar.flatMap((s) => s.koduDegisenler), uyarilar: sonuclar.flatMap((s) => s.uyarilar) };
}
