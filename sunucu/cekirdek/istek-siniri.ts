import type { FastifyInstance } from 'fastify';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import { HATA_DURUMU } from '#paylasilan/hata.ts';
import { cokIstek } from './hata.ts';
import { istekKisisi } from './red-kaydi.ts';

// Genel istek hızı sınırı (4119 a kural 4). Karar ve kip Güvenlik Merkezi'nindir; çekirdek yalnız sayar, aşımı tampona yazar
// ve kip "engelle" ise aşan anahtarı süreyle durdurur. Sayım bellektedir, veritabanına gitmez. Anahtar önce kişi, kişi yoksa
// cihaz adresidir (4119 eki 3): aynı kişinin sayacı adres değişince sıfırlanmaz. Süreç yeniden başlayınca sayım sıfırdan başlar.

export type IstekSiniriKipi = 'kapali' | 'kaydet' | 'engelle';

export const ISTEK_SINIRI = { pencereMs: 60_000, esik: 600, cezaMs: 60_000 } as const;

export interface IstekAsimi {
  kip: 'kaydet' | 'engelle';
  kisiId: number | null;
  ip: string | null;
  sayi: number;
  bitisMs: number;
}

interface Sayac { kisiId: number | null; ip: string | null; sayi: number; asti: boolean }

interface Durum {
  kip: IstekSiniriKipi;
  // Kişisiz istekte sayılmayan adresler: sunucunun kendisi ve önündeki vekil (vekil tanımsızken bütün cihazlar onun adresiyle gelir).
  muaf: ReadonlySet<string>;
  pencereBasi: number;
  sayaclar: Map<string, Sayac>;
  // Anahtar → bitiş (ms); yalnız "engelle" kipinde dolar.
  durdurulan: Map<string, number>;
  asimlar: IstekAsimi[];
}

const yeniDurum = (): Durum => ({ kip: 'kapali', muaf: new Set(), pencereBasi: 0, sayaclar: new Map(), durdurulan: new Map(), asimlar: [] });
let durum: Durum = yeniDurum();

const kisiAnahtari = (kisiId: number): string => `k:${String(kisiId)}`;
const adresAnahtari = (ip: string): string => `i:${ip}`;

export function istekSiniriniKur(kip: IstekSiniriKipi, muaf: readonly string[]): void {
  durum.kip = kip;
  durum.muaf = new Set(muaf);
  if (kip !== 'engelle') durum.durdurulan.clear();
}

export function istekSiniriniSifirla(): void {
  durum = yeniDurum();
}

// Sabit pencere: dakika dolunca sayaçlar baştan başlar. Bir anahtar pencere başına en çok bir aşım yazar.
export function istekSay(kisiId: number | null, ip: string | null, simdiMs: number = Date.now()): void {
  if (durum.kip === 'kapali') return;
  if (kisiId === null && (ip === null || ip === '' || durum.muaf.has(ip))) return;
  if (simdiMs - durum.pencereBasi >= ISTEK_SINIRI.pencereMs) {
    durum.pencereBasi = simdiMs;
    durum.sayaclar.clear();
  }
  const anahtar = kisiId === null ? adresAnahtari(ip ?? '') : kisiAnahtari(kisiId);
  const sayac = durum.sayaclar.get(anahtar) ?? { kisiId, ip, sayi: 0, asti: false };
  sayac.sayi += 1;
  durum.sayaclar.set(anahtar, sayac);
  if (sayac.asti || sayac.sayi <= ISTEK_SINIRI.esik) return;
  sayac.asti = true;
  const bitisMs = simdiMs + ISTEK_SINIRI.cezaMs;
  durum.asimlar.push({ kip: durum.kip, kisiId, ip, sayi: sayac.sayi, bitisMs });
  if (durum.kip === 'engelle') durum.durdurulan.set(anahtar, bitisMs);
}

function durdurulduMu(anahtar: string, simdiMs: number): boolean {
  const bitis = durum.durdurulan.get(anahtar);
  if (bitis === undefined) return false;
  if (bitis > simdiMs) return true;
  durum.durdurulan.delete(anahtar);
  return false;
}

// Bellekteki durdurma sayısı (test ve izleme için).
export const istekSiniriDurdurmaSayisi = (): number => durum.durdurulan.size;

export const istekSiniriKisiDurdurulduMu = (kisiId: number, simdiMs: number = Date.now()): boolean => durdurulduMu(kisiAnahtari(kisiId), simdiMs);
export const istekSiniriAdresDurdurulduMu = (ip: string, simdiMs: number = Date.now()): boolean => durdurulduMu(adresAnahtari(ip), simdiMs);

// Tarama tamponu boşaltıp Güvenlik Merkezi'ne yazar; tampon taramalar arası dolanı tutar (anahtar başına pencerede bir satır).
// Süresi geçmiş durdurmalar da burada silinir: geri dönmeyen anahtar bellekte kalmaz.
export function istekSiniriAsimlariniBosalt(simdiMs: number = Date.now()): IstekAsimi[] {
  for (const [anahtar, bitis] of durum.durdurulan) if (bitis <= simdiMs) durum.durdurulan.delete(anahtar);
  const asimlar = durum.asimlar;
  durum.asimlar = [];
  return asimlar;
}

// Yöneticinin kaldırdığı durdurma süresini beklemez.
export function istekSiniriDurdurmasiniKaldir(kaynak: { kisiId: number | null; ip: string | null }): void {
  if (kaynak.kisiId !== null) durum.durdurulan.delete(kisiAnahtari(kaynak.kisiId));
  if (kaynak.ip !== null) durum.durdurulan.delete(adresAnahtari(kaynak.ip));
}

// Kural 4'ün cevabı standart "çok istek"tir (4119 eki 1); eşik ve süre söylenmez.
export const ISTEK_SINIRI_ILETISI = 'Çok fazla istek. Biraz sonra yeniden deneyin.';

export function istekSiniriHatasi(): ReturnType<typeof cokIstek> {
  return cokIstek(ISTEK_SINIRI_ILETISI);
}

// Kişisiz istek kapıda, kişili istek uç katmanında kişi tanındıktan sonra durdurulur (uc.ts). Sayım cevaptan sonradır: kişi
// ancak o zaman bilinir.
export function istekSiniriniKapiyaKur(app: FastifyInstance): void {
  app.addHook('onRequest', async (istek, yanit) => {
    if (durum.kip !== 'engelle' || !istekSiniriAdresDurdurulduMu(istek.ip)) return undefined;
    const govde: HataGovdesi = { kod: 'COK_ISTEK', mesaj: ISTEK_SINIRI_ILETISI };
    return yanit.code(HATA_DURUMU.COK_ISTEK).send(govde);
  });
  app.addHook('onResponse', async (istek) => {
    istekSay(istekKisisi(istek), istek.ip);
  });
}
