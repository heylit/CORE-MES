import type { Db } from '#cekirdek/db.ts';
import { bitmisAdimHedefleri } from './is-emri-servis.ts';
import { eksikDalAdaylari, eksikDallar, GERI_AL_KAPANIS_ONAYLI, type EksikDal } from './kurallar.ts';
import { geriAlmaEngeli } from './servis.ts';
import * as sorgular from './sorgular/aile/sorgular.ts';

// 5623: "Ayrı ilerler" denmiş işte eksik adetle bitmiş öteki dal. Gereken adet, "Devam et"in de baktığı hedeftir. Yalnız okur.
// Yeniden açılamayacak operasyon dönmez; yalnız kapanış onayı geri alınabildiği için döner, engel nedenini taşır.
const GRUP = 300;
export async function eksikKalanDallar(db: Db): Promise<(EksikDal & { engel: string | null })[]> {
  const kollar = await sorgular.ayriKollar(db), kokler = [...new Set(kollar.map((k) => k.kokId))];
  const sonuc: (EksikDal & { engel: string | null })[] = [];
  for (let i = 0; i < kokler.length; i += GRUP) {
    const grup = new Set(kokler.slice(i, i + GRUP)), { emirler, adimlar } = await sorgular.dalAileleri(db, [...grup]);
    const adaylar = eksikDalAdaylari(kollar.filter((k) => grup.has(k.kokId)), emirler, adimlar);
    for (const d of eksikDallar(adaylar, await bitmisAdimHedefleri(db, adaylar.map((a) => a.emirId)))) {
      const engel = await geriAlmaEngeli(db, d.emirId, d.isEmriId);
      if (engel === null || engel === GERI_AL_KAPANIS_ONAYLI) sonuc.push({ ...d, engel });
    }
  }
  return sonuc;
}
