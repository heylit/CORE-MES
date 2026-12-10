// 4370 madde 5 (kullanıcı kararı 10.12): işe giren sevk kalemi satış kaleminin takvim satırını (takvimsizde kalemi) aşarsa uyarı; kayıt
// durmaz (Uyarıyla geç). Kural kurallar.ts sevkFazlalari'ndadır; burada yalnız bağlar okunur. Emirsiz ve satırsız kalem kuralın dışındadır.
import type { Db } from '#cekirdek/db.ts';
import { siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { siparisSatirlarininEmirTakvimleri, uretimEmriOzeti } from '../uretim-emirleri/disari.ts';
import { fazlaSevkUyarisi, sevkFazlalari } from './kurallar.ts';
import * as sorgu from './sorgular.ts';

export async function fazlaSevkUyarilari(db: Db, kalemIdleri: readonly number[]): Promise<string[]> {
  const kalemler = await sorgu.sevkBaglari(db, kalemIdleri);
  const emirSatiri = new Map<number, number>();
  for (const k of kalemler) {
    if (k.kaynak !== 'urun' || k.uretimEmriId === null || emirSatiri.has(k.uretimEmriId)) continue;
    const satirId = (await uretimEmriOzeti(db, k.uretimEmriId))?.siparisSatiriId ?? null;
    if (satirId !== null) emirSatiri.set(k.uretimEmriId, satirId);
  }
  const satirIdleri = [...new Set([
    ...kalemler.flatMap((k) => (k.kaynak === 'siparis' && k.satisSiparisSatiriId !== null ? [k.satisSiparisSatiriId] : [])), ...emirSatiri.values(),
  ])].sort((a, b) => a - b);
  if (satirIdleri.length === 0) return [];
  const emirler = await siparisSatirlarininEmirTakvimleri(db, satirIdleri);
  const emirBagi = new Map(emirler.map((e) => [e.emirId, e]));
  const isteki = await sorgu.istekiSevkBaglari(db, satirIdleri, emirler.map((e) => e.emirId));
  const satirlar = await siparisSatiriOzetleri(db, satirIdleri);
  const uyarilar: string[] = [];
  for (const satirId of satirIdleri) {
    const satir = satirlar.get(satirId);
    if (satir === undefined) continue;
    const bagli = isteki.flatMap((k) => {
      const adet = Number(k.adet);
      if (k.kaynak === 'siparis') return k.satisSiparisSatiriId === satirId ? [{ takvimId: k.satisTakvimId, adet }] : [];
      const e = k.uretimEmriId === null ? undefined : emirBagi.get(k.uretimEmriId);
      return e?.satirId === satirId ? [{ takvimId: e.takvimId, adet }] : [];
    });
    const etiket = `${satir.siparisNo} kalem ${String(satir.sira)}`;
    for (const f of sevkFazlalari({ miktar: satir.miktar, takvim: satir.teslimTakvimi }, bagli)) {
      uyarilar.push(fazlaSevkUyarisi(f.sira === null ? etiket : `${etiket} teslim ${String(f.sira)}/${String(satir.teslimTakvimi.length)}`, f.fazla));
    }
  }
  return uyarilar;
}
