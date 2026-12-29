import { alan, liste, sayi } from '../senaryolar/uretim.ts';
import { emriOku, terminaleGonder } from '../tiklama/hazirlik.ts';
import { HazirlikHatasi } from '../tiklama/istemci.ts';
import type { Emir, Istasyon } from '../tiklama/hazirlik.ts';
import type { Istemci } from '../tiklama/istemci.ts';

export interface ReworkIsi { emir: Emir; reworkOp: number; tekrarOp: number }

// Rework önerisi onaylanır, kaydın iki adımı (rework ve tekrar) aynı tezgâha planlanır ve terminale gönderilir. Planlamacının işidir,
// senaryonun sınadığı şey operatörün sonrasında gördüğüdür.
export async function reworkPlanla(i: Istemci, emirId: number, ist: Istasyon): Promise<ReworkIsi> {
  const kayit = liste(await i.oku('ornek.planlama', `/hatali-parcalar?emirId=${String(emirId)}`), 'kayitlar').find((x) => typeof alan(x, 'reworkIsEmriId') === 'number');
  if (kayit === undefined) throw new HazirlikHatasi('rework kaydı yok');
  const hedefId = sayi(kayit, 'hedefEmir', 'id'), reworkId = sayi(kayit, 'reworkIsEmriId');
  const yol = `/adimli-emirler/${String(hedefId)}`;
  const surum = async (): Promise<number> => sayi(await i.oku('ornek.planlama', yol), 'emir', 'surum');
  const kaynak = { tur: 'makine', id: ist.makineId };
  const tip = sayi(liste(await i.oku('ornek.planlama', '/rota/secenekler'), 'operasyonTipleri').find((x) => alan(x, 'kod') === 'FRZ'), 'id');
  await i.yaz('ornek.planlama', `/rework-onerileri/${String(sayi(kayit, 'oneri', 'id'))}/onayla`,
    { surum: sayi(kayit, 'oneri', 'surum'), adim: { ad: 'Rework', operasyonTipiId: tip, kaynak, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, aciklama: null }, sartnameler: [] });
  const { isEmirleri } = await emriOku(i, hedefId);
  const sira = isEmirleri.findIndex((x) => x.id === reworkId);
  const [rework, tekrar] = [isEmirleri[sira], isEmirleri[sira + 1]];
  if (rework === undefined || tekrar === undefined) throw new HazirlikHatasi('rework adımı ya da tekrarı yok');
  await i.yaz('ornek.planlama', `${yol}/adim-kaynagi`, { opNo: tekrar.opNo, kaynak, surum: await surum() });
  await terminaleGonder(i, [rework, tekrar]);
  return { emir: await emriOku(i, hedefId), reworkOp: rework.opNo, tekrarOp: tekrar.opNo };
}
