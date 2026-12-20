import type { Db } from '#cekirdek/db.ts';
import { PLAN_AYARLARI } from '#paylasilan/ayarlar/plan.ts';
import type { ZamanindaCevabi } from '#paylasilan/sozlesme/plan.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { bitenIsEmirleri, emirDurumlari, emirlerinIsEmriIdleri, isEmriZamanlari } from '../uretim-emirleri/disari.ts';
import { ZAMANINDA_GUN, emirGirdisi, zamanindaOrani } from './olcu-kurallar.ts';
import { planSapmalari } from './sapma.ts';
import { tabanOku } from './sorgular.ts';

const GUN_MS = 86_400_000;

// Son ZAMANINDA_GUN günde biten üretim emirleri (4625 a: birim emir). Emir "bitti" durumundadır ve tamamlanan son adımı pencerededir;
// iptal edilen adım sayılmaz, iptal emir girmez. Kayma plan sapmasının taban ölçüsünden (ilk canlı yer, hiç değişmez; 33 a).
export async function zamanindaOlcusu(db: Db, simdi: Date): Promise<ZamanindaCevabi> {
  const bas = simdi.getTime() - ZAMANINDA_GUN * GUN_MS;
  const toleransSaat = (await sistemAyariOku(db, 'plan.zamaninda-tolerans-saat')) ?? PLAN_AYARLARI['plan.zamaninda-tolerans-saat'].varsayilan;
  const adaylar = [...new Set((await bitenIsEmirleri(db, new Date(bas).toISOString(), simdi.toISOString())).map((b) => b.uretimEmriId))];
  const durumlar = await emirDurumlari(db, adaylar);
  const emirler = adaylar.filter((id) => durumlar.get(id) === 'bitti');
  const adimlari = await emirlerinIsEmriIdleri(db, emirler);
  const hepsi = [...adimlari.values()].flat();
  const zamanlar = await isEmriZamanlari(db, hepsi);
  const sapma = await planSapmalari(db, { isEmriIdleri: hepsi, simdi: simdi.getTime() });
  const surum = new Map((await tabanOku(db, { uretimEmriIdleri: emirler })).map((t) => [t.isEmriId, t.planSurumu]));
  const girdi = emirler.flatMap((id) => {
    const adimlar = (adimlari.get(id) ?? []).flatMap((a) => {
      const z = zamanlar.get(a);
      if (z?.durum !== 'tamam' || z.bitis === null) return [];
      const s = sapma.get(a);
      return [{ tabanBitis: s?.taban ? Date.parse(s.taban.bitis) : null, tabanSurumu: surum.get(a) ?? null, gercekBitis: Date.parse(z.bitis), tabanKaymaDk: s?.tabanBitisKaymasiDk ?? null }];
    });
    if (adimlar.length === 0) return [];
    const bitis = Math.max(...adimlar.map((a) => a.gercekBitis));
    return bitis >= bas && bitis < simdi.getTime() ? [emirGirdisi(adimlar)] : [];
  });
  return { gun: ZAMANINDA_GUN, ...zamanindaOrani(girdi, toleransSaat * 60) };
}
