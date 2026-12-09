import type { Db } from '#cekirdek/db.ts';
import { ADIM_YERI_TURLERI, isEmriYerleri } from '../../rota/disari.ts';
import { emirAdimlari } from '../../uretim-emirleri/disari.ts';
import * as sorgular from '../sorgular.ts';

// 4248 R (D7c): adımın rota yerleri, emrin rota kopyasından (rota_is_emri_yeri).
// - Giriş: adımın giriş yeri, yoksa istasyonunun konumu.
// - Nereye: adımın çıkış yeri, yoksa sonraki adımın giriş yeri, yoksa sonraki adımın istasyonu; sonraki adım fasonsa ve çıkış yeri
//   yoksa firma (sonrakiFasonIsEmriId); son adımda çıkış yeri yoksa yok.
// - Tüketim adayları (STK-UA6 genişlemesi): adımın giriş yeri ve önceki adımın çıkış yeri, yalnız istasyon ve ara alan türünde
//   (depo türü rota yeri yalnız varsayılandır, tüketimde aday değil; Risk g).
// Kopya okunurken konum bugün kullanımda ve türü izinli değilse yok sayılır, bugünkü kurala düşülür (Risk j).
export interface AdimRotaYeri {
  girisKonumId: number | null;
  nereyeKonumId: number | null;
  sonrakiFasonIsEmriId: number | null;
  tuketimKonumlari: number[];
}
const TUKETIM_TURLERI: readonly string[] = ['istasyon', 'ara_alan'];

export async function adimRotaYerleri(db: Db, adimlar: readonly { isEmriId: number; uretimEmriId: number }[]): Promise<Map<number, AdimRotaYeri>> {
  if (adimlar.length === 0) return new Map();
  const sirali = await emirAdimlari(db, [...new Set(adimlar.map((a) => a.uretimEmriId))]);
  const kopya = new Map((await isEmriYerleri(db, sirali.map((a) => a.isEmriId))).map((y) => [y.isEmriId, y]));
  const konumIdleri = [...new Set([...kopya.values()].flatMap((y) => [y.girisKonumId, y.cikisKonumId]).filter((x): x is number => x !== null))];
  const turu = new Map((await sorgular.teslimUclari(db, konumIdleri)).filter((k) => k.aktif && ADIM_YERI_TURLERI.includes(k.tur)).map((k) => [k.konumId, k.tur]));
  const yer = (id: number | null | undefined): number | null => (id != null && turu.has(id) ? id : null);
  const istasyonlar = [...new Set(sirali.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])))];
  const istKonum = new Map((istasyonlar.length === 0 ? [] : await sorgular.istasyonKonumlari(db, istasyonlar)).map((r) => [r.istasyonId, r.konumId]));
  const istasyonu = (a: { istasyonId: number | null }): number | null => (a.istasyonId === null ? null : istKonum.get(a.istasyonId) ?? null);
  const istenen = new Set(adimlar.map((a) => a.isEmriId));
  const sonuc = new Map<number, AdimRotaYeri>();
  sirali.forEach((a, i) => {
    if (!istenen.has(a.isEmriId)) return;
    const b = sirali[i + 1];
    const p = sirali[i - 1];
    const sonraki = b?.uretimEmriId === a.uretimEmriId ? b : undefined;
    const onceki = p?.uretimEmriId === a.uretimEmriId ? p : undefined;
    const giris = yer(kopya.get(a.isEmriId)?.girisKonumId);
    const cikis = yer(kopya.get(a.isEmriId)?.cikisKonumId);
    const sonrakiGiris = sonraki === undefined || sonraki.fason ? null : yer(kopya.get(sonraki.isEmriId)?.girisKonumId) ?? istasyonu(sonraki);
    const oncekiCikis = onceki === undefined ? null : yer(kopya.get(onceki.isEmriId)?.cikisKonumId);
    sonuc.set(a.isEmriId, {
      girisKonumId: giris ?? istasyonu(a),
      nereyeKonumId: cikis ?? sonrakiGiris,
      sonrakiFasonIsEmriId: cikis === null && sonraki?.fason === true ? sonraki.isEmriId : null,
      tuketimKonumlari: [...new Set([giris, oncekiCikis].filter((x): x is number => x !== null && TUKETIM_TURLERI.includes(turu.get(x) ?? '')))],
    });
  });
  return sonuc;
}
