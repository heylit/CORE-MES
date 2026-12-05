import type { Db } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { uretimKaynaklari } from '../istasyonlar/disari.ts';

// 4219 D2: sayımı SmartES'ten gelen adımlar (komutlardaki SmartES engeliyle aynı kural: "SmartES: sayım aktarımı" açık ve adımın
// makinesinin, makine atanmamışsa istasyonun bütün makinelerinin etkin kaynağı SmartES). Anahtar kapalıyken sahip terminaldir: boş küme.
export async function smartesSahibiAdimlar(
  db: Db, adimlar: readonly { id: number; istasyonId: number | null; makineId: number | null }[],
): Promise<Set<number>> {
  const istasyonlu = adimlar.filter((a): a is typeof a & { istasyonId: number } => a.istasyonId !== null);
  if (istasyonlu.length === 0 || !(await sistemAyariOku(db, 'smartes.sayim-aktarimi'))) return new Set();
  const kaynaklar = await uretimKaynaklari(db, [...new Set(istasyonlu.map((a) => a.istasyonId))]);
  return new Set(istasyonlu.filter((a) => kaynaklar.smartesUretirMi(a.istasyonId, a.makineId === null ? [] : [a.makineId])).map((a) => a.id));
}
