// 5416: depodan gönderim. Bırakma, taşıma, işten ayrılma ve stok çıkışı tek işlemdedir. Kilit sırası: plan ve iş, emir ve satış satırı, kalem, stok.
import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { DepoCikisCevabi, DepoGonderimBilgisi, DepoGonderimGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { cikisAraciniYaz, gonderimBilgisi, gonderimiHazirla, gonderimIsiniKilitle, kontrolListesiMaddeleri, type SevkYazan } from '../../sevkiyat/disari.ts';
import { fasonEmriniKilitle } from '../../uretim-emirleri/disari.ts';
import { depoCikisiYap, gidisKaynaginiKilitle } from './dis-akis.ts';
import { gonderimTeslimi } from './fason-gonderim-teslimi.ts';

export const depoGonderimBilgisiOku = async (db: Db, h: { birak?: string | undefined; kalemId?: number | undefined }, teslimAlir: boolean): Promise<DepoGonderimBilgisi> => ({
  ...await gonderimBilgisi(db, { birak: h.birak ?? null, kalemId: h.kalemId ?? null }), maddeler: await kontrolListesiMaddeleri(db), teslim: await gonderimTeslimi(db, h, teslimAlir),
});

export async function depodanGonder(db: Db, yazan: SevkYazan, g: DepoGonderimGovdesi, gunluk?: Gunluk): Promise<DepoCikisCevabi> {
  const is = await gonderimIsiniKilitle(db, g.kalemId ?? null);
  const [tur, no] = g.birak === undefined ? ['kalem', g.kalemId!] : [g.birak.split(':')[0], Number(g.birak.split(':')[1])];
  if (tur === 'fason') await fasonEmriniKilitle(db, no);
  else await gidisKaynaginiKilitle(db, no);
  const { kalemId, arac, uyarilar } = await gonderimiHazirla(db, yazan, is, {
    birak: g.birak ?? null, kalemId: g.kalemId ?? null, gorulenIsId: g.gorulenIsId ?? null, tasima: g.tasima, eylem: g.eylem, aracId: g.aracId ?? null, soforKisiId: g.soforKisiId ?? null,
  });
  if (g.eylem === 'plana-birak') return { kalemId, hareketIdler: [], ...(uyarilar.length > 0 ? { uyarilar } : {}) };
  const cikis = await depoCikisiYap(db, yazan.kisiId, kalemId, { adet: g.adet, fazlaOnayi: g.fazlaOnayi, kontrol: g.kontrol }, gunluk, { beklemeden: true, teslimAlir: yazan.yetkili('stok.transfer') });
  if (arac !== null) await cikisAraciniYaz(db, kalemId, arac);
  const hepsi = [...uyarilar, ...cikis.uyarilar ?? []];
  return { kalemId, hareketIdler: cikis.hareketIdler, ...(hepsi.length > 0 ? { uyarilar: hepsi } : {}) };
}
