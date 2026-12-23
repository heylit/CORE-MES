// 4760 D4: devreye alma fişlerinin Logo yanı. Fiş kendiliğinden gitmez; kişi gönderir, gitmeden vazgeçer. Düzeltme ve geri alma bekleyen isteği
// kapatır: gönderirken görülen miktar değişmişse Logo'ya gitmez. Kilit sırası: fiş, sonra Logo'nun giden satırı.
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { DevreyeFisi, DevreyeLogoFisi, LogoFisBilgisi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeFisiNo } from './kurallar.ts';
import { BILINMIYOR, fisSatirlariOku, type LogoIcinFis, logoFisleri } from './malzeme-fisi.ts';
import * as sorgular from './sorgular.ts';
import type { DevreyeFisiHam } from './sorgular.ts';

// Logo modülü verir (bağ `sunucu/kablolama/stok.ts`).
export type DevreyeLogoSorusu = LogoIcinFis & { tur: DevreyeLogoFisi; satirVar: boolean };
export interface DevreyeLogoHali { logo: LogoFisBilgisi; logodaEski: boolean; gonderilebilir: boolean; vazgecilebilir: boolean; istekBekliyor: boolean; gitmisOlabilir: boolean }
export type DevreyeLogoCozucusu = (db: Db, fisler: readonly DevreyeLogoSorusu[]) => Promise<Map<number, DevreyeLogoHali>>;
export type DevreyeLogoVazgecici = (db: Db, g: { tur: DevreyeLogoFisi; id: number; istek: string; logodakiDurur: boolean }) => Promise<boolean>;
let cozucu: DevreyeLogoCozucusu | null = null;
let vazgecici: DevreyeLogoVazgecici | null = null;
export function devreyeLogoCozucusuKaydet(c: DevreyeLogoCozucusu | null): void { cozucu = c; }
export function devreyeLogoVazgeciciKaydet(c: DevreyeLogoVazgecici | null): void { vazgecici = c; }

export const DEVREYE_ARA_GITMEZ = "Ara parçanın Logo'da karşılığı yok; bu fiş Logo'ya gitmez.";
export const DEVREYE_FISI_YOK = 'Devreye alma fişi bulunamadı.';
export const DEVREYE_VAZGECILEMEZ = "Fişten artık vazgeçilemez: Logo'ya gitti ya da gidiyor. Sayfayı yenileyin.";
export const devreyeFisiGidiyor = (no: string): string => `${no} fişi Logo'ya gidiyor ya da gidip gitmediği belli değil; Fişler sekmesinde sonucu görmeden düzeltilemez.`;

const logoyaGider = (f: DevreyeFisiHam): f is DevreyeFisiHam & { tur: DevreyeLogoFisi } => f.tur !== 'devreye_ara';
async function haller(db: Db, fisler: readonly DevreyeFisiHam[]): Promise<Map<number, DevreyeLogoHali>> {
  const gidenler = fisler.filter(logoyaGider);
  if (cozucu === null || gidenler.length === 0) return new Map();
  const logo = await logoFisleri(db, gidenler);
  return cozucu(db, gidenler.map((f) => { const l = logo.get(f.id)!; return { ...l, tur: f.tur, satirVar: l.satirlar.length > 0 }; }));
}

export async function devreyeFisleri(db: Db, fisler: readonly DevreyeFisiHam[]): Promise<DevreyeFisi[]> {
  const satirlar = await fisSatirlariOku(db, fisler);
  const hal = await haller(db, fisler);
  return fisler.map((f) => {
    const h = hal.get(f.id);
    return {
      id: f.id, no: malzemeFisiNo(f), tur: f.tur, acilis: f.acilis, satirlar: satirlar.get(f.id) ?? [],
      logo: h?.logo ?? (f.tur === 'devreye_ara' ? { ...BILINMIYOR, durum: 'gonderilmez', neden: DEVREYE_ARA_GITMEZ } : BILINMIYOR),
      logodaEski: h?.logodaEski ?? false, istekBekliyor: h?.istekBekliyor ?? false, gonderilebilir: h?.gonderilebilir ?? false, vazgecilebilir: h?.vazgecilebilir ?? false, surum: f.surum,
    };
  });
}
export const emrinDevreyeFisleri = async (db: Db, emirId: number): Promise<DevreyeFisi[]> => devreyeFisleri(db, await sorgular.emrinDevreyeFisleri(db, emirId));

async function kilitliFis(db: Db, id: number): Promise<{ ham: DevreyeFisiHam; fis: DevreyeFisi }> {
  const [ham] = await sorgular.devreyeFisleriKilitle(db, [id]);
  if (ham === undefined) throw bulunamadi(DEVREYE_FISI_YOK);
  return { ham, fis: (await devreyeFisleri(db, [ham]))[0]! };
}
const yenidenOku = async (db: Db, id: number): Promise<DevreyeFisi> => (await devreyeFisleri(db, await sorgular.devreyeFisleriKilitle(db, [id])))[0]!;

export async function devreyeFisiGonder(db: Db, kisiId: number, id: number, g: { surum: number }): Promise<DevreyeFisi> {
  const { fis } = await kilitliFis(db, id);
  if (!fis.gonderilebilir) throw cakisma(fis.logo.durum === 'bekliyor' && !fis.logodaEski ? 'Fiş zaten sırada.' : fis.logo.neden ?? "Fiş Logo'da güncel; gönderilecek değişiklik yok.", { durum: fis.logo.durum });
  await surumluGuncelle({ guncelle: () => sorgular.gonderimIstegiYaz(db, id, g.surum, kisiId), varMi: () => Promise.resolve(true), bulunamadiIletisi: DEVREYE_FISI_YOK });
  return yenidenOku(db, id);
}

export async function devreyeFisindenVazgec(db: Db, id: number, g: { surum: number }): Promise<DevreyeFisi> {
  const { ham, fis } = await kilitliFis(db, id);
  if (!fis.vazgecilebilir || vazgecici === null || !logoyaGider(ham) || ham.gonderimIstegi === null) throw cakisma(DEVREYE_VAZGECILEMEZ);
  await surumluGuncelle({ guncelle: () => sorgular.gonderimIstegiKapat(db, id, g.surum), varMi: () => Promise.resolve(true), bulunamadiIletisi: DEVREYE_FISI_YOK });
  if (!(await vazgecici(db, { tur: ham.tur, id, istek: ham.gonderimIstegi, logodakiDurur: true }))) throw cakisma(DEVREYE_VAZGECILEMEZ);
  return yenidenOku(db, id);
}

// Fişin satırları değişmeden önce bekleyen gönderim kapanır. belirsizGecer: geri almada sonucu bilinmeyen eski gönderim engel değildir, pencere
// uyarır; o an giden istek her zaman engeldir.
export async function devreyeGonderiminiKapat(db: Db, fisIdler: readonly number[], belirsizGecer: boolean): Promise<void> {
  const fisler = await sorgular.devreyeFisleriKilitle(db, fisIdler);
  const hal = await haller(db, fisler);
  for (const f of fisler.filter(logoyaGider)) {
    const h = hal.get(f.id);
    if (h === undefined) continue;
    if (h.gitmisOlabilir && (h.istekBekliyor || !belirsizGecer)) throw cakisma(devreyeFisiGidiyor(malzemeFisiNo(f)));
    if (!h.istekBekliyor || f.gonderimIstegi === null) continue;
    if (vazgecici === null || !(await vazgecici(db, { tur: f.tur, id: f.id, istek: f.gonderimIstegi, logodakiDurur: false }))) throw cakisma(devreyeFisiGidiyor(malzemeFisiNo(f)));
    await sorgular.gonderimIstegiKapat(db, f.id, f.surum);
  }
}

// Geri alma penceresi için: Logo'daki fiş geri almayla değişmez.
export async function devreyeLogoUyarilari(db: Db, devreyeAlmaId: number): Promise<{ engeller: string[]; uyarilar: string[] }> {
  const fisler = await sorgular.almaninDevreyeFisleri(db, devreyeAlmaId);
  const hal = await haller(db, fisler);
  const engeller: string[] = [];
  const uyarilar: string[] = [];
  for (const f of fisler) {
    const h = hal.get(f.id);
    if (h === undefined) continue;
    const no = malzemeFisiNo(f);
    if (h.gitmisOlabilir && h.istekBekliyor) engeller.push(`${no} fişi şu an Logo'ya gidiyor; sonucu belli olunca geri alın.`);
    else if (h.gitmisOlabilir) uyarilar.push(`${no} fişinin Logo'ya gidip gitmediği belli değil; geri aldıktan sonra Logo'da kontrol edin.`);
    else if (h.logo.kayitNo !== null) uyarilar.push(`${no}: Logo'daki fiş durur; geri aldıktan sonra fişten güncelleyin.`);
  }
  return { engeller, uyarilar };
}
