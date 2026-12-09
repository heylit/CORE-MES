import type { Db } from '#cekirdek/db.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kilitliEmriBol, siradakiIstasyonuYaz } from './is-emri-servis.ts';
import { ustEmirBul } from './sorgular.ts';

// 4282 D6: /bol yalnız kol ayırır; partiye bölme bütün adedi dağıtır. Dağıtımdan önce açılmış (ana emirde adet kalan) partiler veride
// durur (KURGU-4282 madde 12); o veriyi ve onun üstünde çalışan kuralları sınayan testler partiyi sahibinin bölme yoluyla kurar.
export async function eskiPartiBol(
  db: Db, kisiId: number, emirId: number, g: { adimSira: number; adet: number; emirTuru?: EmirTuru },
): Promise<number> {
  const e = await ustEmirBul(db, emirId, true);
  if (e === null) throw new Error(`emir yok: ${String(emirId)}`);
  const alt = await kilitliEmriBol(db, kisiId, e, { adimSira: g.adimSira, adet: g.adet, birlesmeOpNo: null, emirTuru: g.emirTuru });
  await siradakiIstasyonuYaz(db, alt);
  return alt;
}
