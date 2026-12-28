import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Db } from '#cekirdek/db.ts';
import { adimliEmirAyrintisi, emirAdimlari, isEmriKontrolAdimiMi } from '../../uretim-emirleri/disari.ts';
import type { TeslimRotaAdimi } from '../kurallar.ts';
import { adimStatusu } from './uretim.ts';

// 4666: teslim kuralının okuduğu rota: emrin adımları sırasıyla, istasyonu, öncül bağı (op no) ve çıktı statüsü. Emir yoksa ya da
// arşivdeki adımsız emirse boş. Statü yalnız istenirse çözülür (adım başına bir okuma); statüsüz parçada kural statüye bakmaz.
export async function teslimRotasi(db: Db, uretimEmriId: number, statulu = true): Promise<TeslimRotaAdimi[]> {
  const e = await adimliEmirAyrintisi(db, uretimEmriId).catch((h: unknown) => { if (h instanceof UygulamaHatasi) return null; throw h; });
  if (e === null || e.isEmirleri.length === 0) return [];
  const onculler = new Map((await emirAdimlari(db, [uretimEmriId])).map((a) => [a.isEmriId, a.onculIsEmriIdleri]));
  const opNo = new Map(e.isEmirleri.map((i) => [i.id, i.opNo]));
  const urun = e.urun.id;
  const rota: TeslimRotaAdimi[] = [];
  for (const i of e.isEmirleri) {
    const o = onculler.get(i.id) ?? null;
    rota.push({
      id: i.id, sira: i.sira, opNo: i.opNo, ad: i.ad, istasyonId: i.istasyon?.id ?? null, durum: i.durum,
      ...(i.kaynak?.tur === 'fason' || i.fasonFirmasiz === true ? { fason: true } : {}), ...(isEmriKontrolAdimiMi(i) ? { kontrol: true } : {}),
      onculOpNolari: o === null ? null : o.flatMap((id) => { const n = opNo.get(id); return n === undefined ? [] : [n]; }),
      statuId: !statulu || urun === null || adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: urun, opNo: i.opNo, uretimEmriId }),
    });
  }
  return rota;
}
