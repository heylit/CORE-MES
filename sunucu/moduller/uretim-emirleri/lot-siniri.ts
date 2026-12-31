import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { kararAnlari } from './kurallar.ts';
import { enEskiYetenLot, kararNakilleri, type LotEldekileri, lotEldekileri, lotSiniriIhlali, type SayimTuru } from './lot-siniri-kurallar.ts';
import { lotSoyu } from './sayim-olayi.ts';
import * as sorgular from './sorgular.ts';

// Adımın lotlarının elindeki. Lotu olmayan işte ya da numarasız kartta soy yoktur (numarali false): sınır uygulanmaz. Çağıran emri kilitlemiştir.
export async function adimLotlari(db: Db, uretimEmriId: number, isEmriId: number, lotId: number): Promise<{ lotlar: LotEldekileri; numarali: boolean }> {
  const sayimlar = await sorgular.lotSayimlari(db, isEmriId);
  const soy = await lotSoyu(db, { uretimEmriId, isEmriId, lotId, kartlar: sayimlar.flatMap((s) => (s.lotId === null ? [] : [s.lotId])) });
  return { lotlar: lotEldekileri(sayimlar, soy ?? []), numarali: soy !== null };
}

// Eksi sayım seçilen lotta sayılmış olandan fazlasını düşemez: adım toplamı doğru kalır ama lotun sayımı eksiye, öteki lotunki fazlaya düşerdi.
export async function lotSiniriniDenetle(db: Db, g: { uretimEmriId: number; isEmriId: number | null; lotId: number | null; tur: SayimTuru; fark: number }): Promise<void> {
  if (g.fark >= 0 || g.isEmriId === null || g.lotId === null) return;
  const { lotlar, numarali } = await adimLotlari(db, g.uretimEmriId, g.isEmriId, g.lotId);
  const elde = lotlar.lotun(g.lotId, g.tur);
  if (!numarali || -g.fark <= elde) return;
  const bolundu = (await sorgular.bolunmeAileleri(db, [g.uretimEmriId], true)).some((x) => x.ustId === g.uretimEmriId && x.ayrildigiEmirId === null);
  const ihlal = lotSiniriIhlali(elde, -g.fark, bolundu ? lotlar.bolunen(g.lotId) : 0);
  if (ihlal !== null) throw cakisma(ihlal);
}

export async function yetenLot(db: Db, g: { uretimEmriId: number; isEmriId: number; tur: SayimTuru; fark: number }, adaylar: readonly number[]): Promise<number | null> {
  const [ilk] = adaylar;
  if (ilk === undefined) return null;
  const { lotlar, numarali } = await adimLotlari(db, g.uretimEmriId, g.isEmriId, ilk);
  return !numarali ? null : enEskiYetenLot(adaylar, -g.fark, (id) => lotlar.lotun(id, g.tur));
}

// Adayların adımda sayılmış adedi: ilk aday başta, ötekiler en son sayılandan geriye.
export async function sayilanLotlar<T extends { id: number }>(db: Db, uretimEmriId: number, isEmriId: number, adaylar: readonly T[], tur: SayimTuru): Promise<(T & { eldeki: number })[]> {
  const { lotlar } = await adimLotlari(db, uretimEmriId, isEmriId, adaylar[0]!.id);
  const sonlar = new Map<number, number>();
  for (const [i, k] of (await sorgular.sayilmaSirasi(db, isEmriId, tur)).entries()) sonlar.set(lotlar.bugunku(k), i);
  const [ilk, ...oteki] = adaylar;
  oteki.sort((a, b) => (sonlar.get(b.id) ?? -1) - (sonlar.get(a.id) ?? -1));
  return [ilk!, ...oteki].map((a) => ({ ...a, eldeki: Math.max(lotlar.eldeki(a.id, tur), 0) }));
}

// Kalite kararından önce: bölünmüş lottan düşülen bekleyen üst kartın bekleyeninden inilir, bölünmüş parçanın kararı kendi lotuna yazılır.
// Böylece karar hiçbir karta eksi satır yazmaz.
export async function kararBekleyeniLotlaraDagit(db: Db, uretimEmriId: number, isEmriId: number | null, an: string, kisiId: number): Promise<void> {
  const bekleyenler = await sorgular.kararBekleyenSatirlari(db, uretimEmriId, isEmriId);
  for (const adim of new Set(bekleyenler.map((b) => b.isEmriId))) {
    const kartlar = bekleyenler.flatMap((b) => (b.isEmriId === adim && b.refakatPartisiId !== null ? [b.refakatPartisiId] : []));
    if (adim === null || kartlar[0] === undefined) continue;
    const sayimlar = await sorgular.lotSayimlari(db, adim);
    const soy = await lotSoyu(db, { uretimEmriId, isEmriId: adim, lotId: kartlar[0], kartlar });
    if (soy === null) continue;
    const kalan = bekleyenKalanlari(bekleyenler.filter((b) => b.isEmriId === adim));
    for (const n of kararNakilleri(sayimlar, soy)) {
      let tasinacak = n.adet;
      // En son sayılan parça önce taşınır: düşme de onu düşer.
      for (const b of [...kalan].reverse()) {
        if (tasinacak === 0) break;
        if (b.grup.refakatPartisiId !== n.kaynak || b.adet <= 0) continue;
        const adet = Math.min(b.adet, tasinacak);
        await sorgular.kararNakliEkle(db, uretimEmriId, b.grup, n.hedef, b.zaman, adet, an, kisiId);
        b.adet -= adet;
        tasinacak -= adet;
      }
    }
  }
}
function bekleyenKalanlari(satirlar: readonly sorgular.KararBekleyenSatir[]): { grup: sorgular.KararGrubu; zaman: string; adet: number }[] {
  const gruplar = new Map<string, { grup: sorgular.KararGrubu; satirlar: { zaman: string; adet: number }[] }>();
  for (const { zaman, adet, ...grup } of satirlar) {
    const anahtar = JSON.stringify([grup.istasyonId, grup.kisiId, grup.refakatPartisiId, grup.makineId]);
    const g = gruplar.get(anahtar) ?? { grup, satirlar: [] };
    g.satirlar.push({ zaman, adet });
    gruplar.set(anahtar, g);
  }
  return [...gruplar.values()].flatMap((g) => kararAnlari(g.satirlar).map((a) => ({ grup: g.grup, zaman: a.zaman, adet: a.adet })));
}
