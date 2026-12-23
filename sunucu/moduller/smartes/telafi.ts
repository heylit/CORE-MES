import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { TOPLAM_TURLERI } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { TelafiIstegi } from '../uretim-emirleri/disari.ts';
import { adimFarklari } from './adim-farki.ts';
import { CORE_FAZLA } from './devreye-alma-kurallar.ts';
import { acikTelafileriKilitle, telafiEkle, telafiKapanislariYaz } from './sorgular/telafi/sorgular.ts';
import { TELAFI_KIP_SEC, telafiAyir, telafiBekle } from './telafi-kurallar.ts';
import { takiliSayimlar } from './takili-sayim.ts';

// 4770 D4: SmartES'in saydığı adımda kişinin yazdığı toplamın defteri; SmartES'in sonraki sayımından düşülmesi telafi-dus.ts'tedir.
// SmartES'e hiçbir şey yazılmaz.

// Toplam değişmeden önce, emir kilidi altında çağrılır. Yazılmamış SmartES sayımı varken farkın ne olduğu bilinmez: 409.
export async function telafiYaz(db: Db, g: TelafiIstegi): Promise<void> {
  const takili = (await takiliSayimlar(db, [{ isEmriId: g.isEmriId, emirKapali: g.emirBitti }])).get(g.isEmriId);
  if (takili !== undefined) throw cakisma(telafiBekle(takili.metin));
  const f = (await adimFarklari(db, [[g.isEmriId]])).get(g.isEmriId);
  if (g.fark.saglam !== 0 && f !== undefined && f.engel !== null && f.engel !== CORE_FAZLA) throw cakisma(telafiBekle(f.engel));
  for (const tur of TOPLAM_TURLERI) {
    if (g.fark[tur] === 0) continue;
    const { geriAlinan, yeni } = telafiAyir(g.fark[tur], tur === 'saglam' ? f?.fark ?? 0 : 0, await acikTelafileriKilitle(db, g.isEmriId, tur));
    await telafiKapanislariYaz(db, geriAlinan, null);
    if (yeni === 0) continue;
    if (g.kip === null) throw dogrulama(TELAFI_KIP_SEC, 'telafi');
    await telafiEkle(db, { isEmriId: g.isEmriId, tur, adet: yeni, kip: g.kip, neden: g.neden, kisiId: g.kisiId });
  }
}
