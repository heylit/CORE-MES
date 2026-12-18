import type { Db } from '#cekirdek/db.ts';
import { gecersiz } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { smartesEmriAc as uretimSmartesEmriAc } from '../../uretim-emirleri/disari.ts';
import { emreKopyalanabilirMi } from '../kurallar.ts';
import * as s from '../sorgular.ts';
import { isEmirlerineSabitle, isEmriGirdileri, revizyonuAl, urunOzetiAl } from './ortak.ts';
import { revizyonGetir } from './okuma.ts';

// 4531 D3: SmartES eşleştirmesinin gördüğü rota: kartın yürürlükteki (Seri) rotasının adımları, sırasıyla. Rotası olmayan kart haritada yok.
// 4556: sayimsiz = fason ya da dış kontrol adımı (sayım almaz; SmartES satırı elle bağlanamaz).
export interface SmartesRotaAdimi { opNo: number; operasyonTipiId: number; sira: number; ad: string; sayimsiz: boolean }
export async function smartesRotaAdimlari(db: Db, malzemeIdleri: readonly number[]): Promise<Map<number, SmartesRotaAdimi[]>> {
  const sonuc = new Map<number, SmartesRotaAdimi[]>();
  for (const malzemeId of new Set(malzemeIdleri)) {
    const id = await s.yururluktekiRevizyonId(db, malzemeId);
    const r = id === null ? null : await revizyonGetir(db, id);
    if (r === null) continue;
    sonuc.set(malzemeId, [...r.adimlar].sort((a, b) => a.sira - b.sira).map((a) => ({
      opNo: a.opNo, operasyonTipiId: a.operasyonTipiId, sira: a.sira, ad: a.ad, sayimsiz: a.fason !== null || a.kontrolDisi !== null,
    })));
  }
  return sonuc;
}

// 4531 D3: SmartES grubunun emri, kartın yürürlükteki rotasından (rota emre kopyayla aynı girdi: talimat, süre, bileşen); 4607 a ile
// rotanın bütün adımlarıyla. Adımlar rota sırasıyla birbirini bekler (dal ve öncül kopyalanmaz).
// Kart kullanımda değilse ya da rota yürürlükte değilse açılmaz. Eski programın işinin CORE'da projesi ve siparişi yoktur: tür "Stoğa
// üretim" (projesiz açılabilen tür; tür etikettir, kural değiştirmez).
export async function smartesEmriAc(db: Db, kullanici: Kullanici, g: {
  malzemeId: number; adet: number; teslim: string | null; smartesNo: string; adimlar: readonly { opNo: number; smartesId: number }[];
  // 4584 md4: SmartES projesiyle eşleşen ya da elle seçilen aktif CORE projesi; tür yine "Stoğa üretim" (proje zorunlu değil).
  projeId?: number | null;
  // 4598: "Bu ayrı bir iş" ile açılan emrin açıklaması (engelleyen emirler ve gerekçe).
  aciklama?: string | null;
}): Promise<{ uretimEmriId: number; isEmriIdleri: number[] }> {
  const urun = await urunOzetiAl(db, g.malzemeId);
  if (urun.onayDurumu !== 'aktif') throw gecersiz('Kart kullanımda değil; emir açılamaz.');
  const id = await s.yururluktekiRevizyonId(db, g.malzemeId);
  if (id === null) throw gecersiz('Kartın yürürlükte rotası yok.');
  const r = revizyonuAl(await s.revizyonOku(db, id));
  const rota = await revizyonGetir(db, id);
  const ret = emreKopyalanabilirMi({ durum: r.durum, adimSayisi: rota?.adimlar.length ?? 0 });
  if (ret || !rota) throw gecersiz(ret ?? 'Rota bulunamadı.');
  const smartesi = new Map(g.adimlar.map((a) => [a.opNo, a.smartesId]));
  if (smartesi.size !== g.adimlar.length) throw gecersiz('Aynı rota adımına iki SmartES satırı bağlanamaz.');
  // 4607 a: emir rotanın bütün adımlarıyla açılır; SmartES satırı olmayan adım (tesviye, muayene, sevk, fason) bağsız kalır, CORE'da sayılır.
  const girdiler = (await isEmriGirdileri(db, r.malzemeId, rota)).sort((a, b) => a.sira - b.sira);
  if (girdiler.filter((x) => smartesi.has(x.opNo)).length !== smartesi.size) throw gecersiz('SmartES satırının rota adımı bulunamadı.');
  const acilan = await uretimSmartesEmriAc(db, kullanici, {
    malzemeNo: r.malzemeId, adet: g.adet, teslim: g.teslim, kaynakRotaRevizyonId: r.id, smartesNo: g.smartesNo, emirTuru: 'stok', projeId: g.projeId ?? null, aciklama: g.aciklama ?? null,
    isEmirleri: girdiler.map((x) => ({ ...x, dal: null, onculler: null })),
  }, girdiler.map((x) => smartesi.get(x.opNo) ?? null));
  await isEmirlerineSabitle(db, kullanici.id, r.id, acilan.isEmriIdleri.flatMap((ieId, i) => {
    const x = girdiler[i];
    return x ? [{ id: ieId, opNo: x.opNo }] : [];
  }));
  return acilan;
}
