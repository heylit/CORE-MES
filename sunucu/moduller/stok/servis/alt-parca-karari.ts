// 5830: üst işin, kararı verilmemiş ya da reddedilmiş alt parçası.
import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import { bolunmeAilesi, emirAdimlari, fasonYoluOku, operatorUyarisiAcik } from '../../uretim-emirleri/disari.ts';
import { altParcaIletileri, altParcaPaylari, kullanilabilirMi } from '../alis-sirasi-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { lotDogmazNedeni } from '../uretim-lotu-kurallar.ts';
import { eksidenDuran } from './alt-parca-bugun.ts';
import { altIsleri, besleyeninPartisiMi, reddedilensiz } from './girdi-kaynaklari.ts';

type Paylar = ReturnType<typeof altParcaPaylari>;
// İstasyona taşınmadan sayılan alt parça lotsuz eksiye düşer; kararı alt işte duran parçadan bilinir. null: malzeme bir alt işin ürünü değil.
export async function teslimsizAltParca(db: Db, g: { uretimEmriId: number; konumId: number; malzemeId: number; statuId: number | null }, eksik: bigint): Promise<Paylar | null> {
  if (g.statuId !== null) return null;
  const aile = (await bolunmeAilesi(db, g.uretimEmriId)).map((x) => x.emirId);
  const uyeler: [number, ...number[]] = [g.uretimEmriId, ...aile.filter((e) => e !== g.uretimEmriId)];
  const altIsler = await altIsleri(db, uyeler, g.malzemeId);
  if (altIsler.length === 0) return null;
  const duranlar = await reddedilensiz(db, g.malzemeId, null, await sorgular.besleyeninDuranlari(db, g.malzemeId, altIsler, g.konumId));
  const gelecegi = await donusuKararBekler(db, altIsler) ? 'karar_bekliyor' as const : 'serbest' as const;
  if (gelecegi === 'serbest' && duranlar.every((d) => d.kaliteDurumu === 'serbest')) return [{ kalite: 'serbest', miktar: eksik }];
  const onceki = await eksidenDuran(db, uyeler, g.malzemeId);
  // Beklerken alınanın kararı sonradan verilmiş olabilir: önce karar verilmiş duranlardan düşer.
  for (const ne of ['serbest', 'sartli', 'red'] as const) {
    const varOlan = duranlar.filter((d) => d.kaliteDurumu === ne).reduce((t, d) => t + binde(d.serbest), 0n) - onceki[ne], m = varOlan < onceki.karar_bekliyor ? varOlan : onceki.karar_bekliyor;
    if (m > 0n) { onceki[ne] += m; onceki.karar_bekliyor -= m; }
  }
  return altParcaPaylari(duranlar.map((d) => ({ kalite: d.kaliteDurumu, miktar: binde(d.serbest) })), onceki, eksik, gelecegi);
}
// Son operasyonu fasonda olan alt işin dönecek parçası giriş kontrolünün kararını bekleyecektir. Kontrolü ayrı adımda olan emirde karar ürüne
// bağlanmaz (ürün stoğa kararla girmez): beklenen çözülemezdi, orada aranmaz.
async function donusuKararBekler(db: Db, altIsler: readonly number[]): Promise<boolean> {
  const sonlar = new Map<number, Awaited<ReturnType<typeof emirAdimlari>>[number]>();
  for (const a of await emirAdimlari(db, altIsler)) if (a.opNo >= (sonlar.get(a.uretimEmriId)?.opNo ?? 0)) sonlar.set(a.uretimEmriId, a);
  for (const a of sonlar.values()) if (a.fason && a.durum !== 'tamam' && a.emirDurumu !== 'bitti' && a.emirDurumu !== 'iptal' && (await fasonYoluOku(db, a.uretimEmriId, a.isEmriId)).malKabul === 'gkk') return true;
  return false;
}

// Bir sayımda alt işten alınan kararsız ve reddedilmiş miktar.
export interface AltParcaSayimi { isle: (malzemeId: number, x: { partiEmriId?: number | null; kaliteDurumu: string; miktar: bigint }) => Promise<void>; eksiden: (paylar: Paylar) => void; uyarilar: () => Promise<string[]> }
export function altParcaSayimi(db: Db, uretimEmriId: number): AltParcaSayimi {
  const toplam = { karar_bekliyor: 0n, red: 0n };
  const ekle = (kalite: string, miktar: bigint): void => { if (kalite === 'karar_bekliyor' || kalite === 'red') toplam[kalite] += miktar; };
  return {
    async isle(malzemeId, x) {
      if (x.partiEmriId == null || (x.kaliteDurumu !== 'karar_bekliyor' && x.kaliteDurumu !== 'red') || x.partiEmriId === uretimEmriId) return;
      if ((await altIsleri(db, [uretimEmriId], malzemeId)).includes(x.partiEmriId)) ekle(x.kaliteDurumu, x.miktar);
    },
    eksiden(paylar) { for (const p of paylar) ekle(p.kalite, p.miktar); },
    async uyarilar() {
      if (toplam.karar_bekliyor + toplam.red === 0n || !(await operatorUyarisiAcik(db, 'istasyonda-red'))) return [];
      const metni = (m: bigint): string | null => (m === 0n ? null : bindenMetin(m));
      return altParcaIletileri({ bekleyen: metni(toplam.karar_bekliyor), red: metni(toplam.red) });
    },
  };
}

// Kararı verilmemiş ya da reddedilmiş alt parça üst işin istasyonuna o işin adıyla verilmez. Depoya, kaliteye ve kaynağına dönüşe engel değildir.
export async function altParcaVerilir(db: Db, t: { uretimEmriId: number | null; malzemeId: number; partiId: number | null; statuId: number | null; kalite: Parameters<typeof lotDogmazNedeni>[0]['kalite']; hedefKonumId: number }): Promise<void> {
  if (t.kalite === undefined || kullanilabilirMi(t.kalite) || t.uretimEmriId === null || t.partiId === null || t.statuId !== null) return;
  if ((await sorgular.konumBul(db, t.hedefKonumId))?.tur !== 'istasyon' || !(await besleyeninPartisiMi(db, t.partiId, t.uretimEmriId))) return;
  throw dogrulama(lotDogmazNedeni({ kalite: t.kalite }), 'uretimEmriId');
}
