import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { uretimEmriAc } from './is-emri-servis.ts';
import type { UretimEmriGirdisi } from './is-emri-servis.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import { adimaSmartesBagla, smartesBagliAdimlar, smartesKaynakliEmirIdleri } from './sorgular.ts';

// 4531 D3: SmartES'ten gelen grubun CORE emri. Emir olağan açılış komutundan geçer (numara, adımlar, yetki, açıldı olayı aynı); kaynak
// 'smartes' ve SmartES numarası başlığa, her adımın SmartES satırı adıma bağlanır. adimSmartesIdleri adımların sırasıyla aynıdır; null
// SmartES'te olmayan adımdır (4607 a: CORE'da sayılır, bağsız kalır).
export async function smartesEmriAc(
  db: Db, kullanici: Kullanici, g: UretimEmriGirdisi & { smartesNo: string }, adimSmartesIdleri: readonly (number | null)[],
): Promise<{ uretimEmriId: number; isEmriIdleri: number[] }> {
  if (adimSmartesIdleri.length !== g.isEmirleri.length) throw new Error('SmartES satırı ile adım sayısı eşit olmalı.');
  return smartesYazariyla(db, async () => {
    const acilan = await uretimEmriAc(db, kullanici, g);
    // Bağ yazılamazsa (Risk D3 notu 1) emir açılmamış sayılır: satır alındı olup bağsız kalmasın.
    for (const [i, isEmriId] of acilan.isEmriIdleri.entries()) {
      const smartesId = adimSmartesIdleri[i] ?? null;
      if (smartesId !== null && !(await adimaSmartesBagla(db, isEmriId, smartesId))) throw cakisma('SmartES satırı adıma bağlanamadı.');
    }
    return { uretimEmriId: acilan.uretimEmriId, isEmriIdleri: acilan.isEmriIdleri };
  });
}

// SmartES satırlarının CORE adımı (alınmış satırlar); bağı olmayan satır haritada yoktur.
export async function smartesAdimlari(db: Db, smartesIdleri: readonly number[]): Promise<Map<number, { isEmriId: number; emirId: number }>> {
  if (smartesIdleri.length === 0) return new Map();
  return new Map((await smartesBagliAdimlar(db, smartesIdleri)).map((r) => [r.smartesId, { isEmriId: r.isEmriId, emirId: r.emirId }]));
}

// Verilenlerden SmartES kaynaklı emirler: SmartES'e geri gönderilmez, plan canlıya almada atlanır.
export async function smartesKaynakliEmirler(db: Db, emirIdleri: readonly number[]): Promise<Set<number>> {
  return new Set(emirIdleri.length === 0 ? [] : await smartesKaynakliEmirIdleri(db, emirIdleri));
}
