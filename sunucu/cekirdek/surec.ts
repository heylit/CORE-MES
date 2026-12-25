import { inspect } from 'node:util';
import { vtHataIzi, type Veritabani } from './db.ts';

export interface HataGunlugu {
  error(nesne: { err: unknown }, mesaj: string): void;
}

export interface RetKaynagi {
  on(olay: 'unhandledRejection', dinleyici: (sebep: unknown) => void): unknown;
}

export function yakalanmamisRetYaz(gunluk: HataGunlugu, sebep: unknown): void {
  // Veritabanı hatası istek sınırındaki süzgeçten geçer: ham hata satır ve girdi değerini taşır.
  const err = vtHataIzi(sebep) ?? sebep;
  try {
    gunluk.error({ err }, 'Yakalanmamış söz reddi');
  } catch (hata) {
    // Dinleyiciden çıkan hata yakalanmamış istisna olur ve süreci düşürür.
    // Günlükleyicinin kendisi düşmüştür; son çare olarak standart hataya düz satır yazılır.
    process.stderr.write(`Yakalanmamış söz reddi günlüğe yazılamadı: ${inspect(hata)} | ${inspect(err)}\n`);
  }
}

// Dinleyici yokken Node yakalanmamış rette süreci düşürür: tek bir işleyicinin unutulmuş söz zinciri
// bütün sunucuyu indirir. Yakalanmamış istisna bilerek dinlenmez; ondan sonra süreç durumu güvenilmezdir.
export function yakalanmamisRetiDinle(kaynak: RetKaynagi, gunluk: HataGunlugu): void {
  kaynak.on('unhandledRejection', (sebep) => { yakalanmamisRetYaz(gunluk, sebep); });
}

// Sunucunun kendi isteğiyle kapanması (ekrandan yeniden başlatma): ana.ts kapanış işini kaydeder, modül yalnız ister. Süreci yeniden
// açan bekçidir (araclar/bekci.ts); kayıt yoksa (testler, ana.ts dışı açılış) istek kabul edilmez.
type KapanisIsi = (neden: string) => void;
let kapanisIsi: KapanisIsi | null = null;

export function kapanisIsiKur(is: KapanisIsi | null): void {
  kapanisIsi = is;
}

export function kapanisKurulu(): boolean {
  return kapanisIsi !== null;
}

export function kapanisIste(neden: string): boolean {
  if (kapanisIsi === null) return false;
  kapanisIsi(neden);
  return true;
}

// Açılış kancaları (3668-1): açılışta bir kez koşan modül işi (önceki kapanışın kaydını yazmak gibi). Çekirdek modül ithal etmez:
// modül kendini kablolama.ts'te kaydeder, ana.ts dinlemeye başladıktan sonra çalıştırır. Kanca hata atarsa sunucu açılışı etkilenmez.
export interface AcilisBaglami {
  vt: Veritabani;
  gunluk: { error(nesne: { err: unknown }, mesaj: string): void };
  gunlukDizini: string;
  // Sürecin açıldığı an.
  acilis: Date;
}

export type AcilisKancasi = (baglam: AcilisBaglami) => Promise<void>;

const acilisKancalari: AcilisKancasi[] = [];

// Kapanış kancaları: istekler ve işler bittikten sonra, havuzlar kapanmadan önce bir kez koşar (bellekte bekleyeni yazmak gibi).
export interface KapanisBaglami { vt: Veritabani; gunluk: HataGunlugu }
export type KapanisKancasi = (baglam: KapanisBaglami) => Promise<void>;

const kapanisKancalari: KapanisKancasi[] = [];

export function kapanisKancasiKaydet(kanca: KapanisKancasi): void {
  kapanisKancalari.push(kanca);
}

// Kanca kapanışı ne düşürür ne uzatır: süresi dolan beklenmez.
export async function kapanisKancalariniCalistir(baglam: KapanisBaglami, sureMs: number): Promise<void> {
  let saat: NodeJS.Timeout | undefined;
  const doldu = new Promise<void>((coz) => { saat = setTimeout(coz, sureMs); });
  const hepsi = Promise.all(kapanisKancalari.map((kanca) => kanca(baglam).catch((err: unknown) => {
    baglam.gunluk.error({ err: vtHataIzi(err) ?? err }, 'Kapanış kancası başarısız');
  })));
  try {
    await Promise.race([hepsi, doldu]);
  } finally {
    clearTimeout(saat);
  }
}

export function acilisKancasiKaydet(kanca: AcilisKancasi): void {
  acilisKancalari.push(kanca);
}

export async function acilisKancalariniCalistir(baglam: AcilisBaglami): Promise<void> {
  for (const kanca of acilisKancalari) {
    try {
      await kanca(baglam);
    } catch (err) {
      baglam.gunluk.error({ err }, 'Açılış kancası başarısız');
    }
  }
}
