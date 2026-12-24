import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { TerminalVardiyaCevabi, TerminalVardiyaSorgusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { aktifIstasyonlar, makineler } from '../istasyonlar/disari.ts';
import { kapsaminda } from './servis.ts';
import { adiminVardiyaBasi, istasyonHataliAdedi } from './sorgular/terminal-vardiya/sorgular.ts';

const ISTASYON_YOK = 'İstasyon bulunamadı.';

// Terminalin vardiya hedefi ve hatalı kutusu: sayılar cihazda değil kayıttan, her terminalde aynıdır. Vardiya sınırını terminal verir.
export async function terminalVardiyasi(db: Db, kisiId: number, g: TerminalVardiyaSorgusu): Promise<TerminalVardiyaCevabi> {
  const istasyon = (await aktifIstasyonlar(db)).find((i) => i.kod === g.istasyon);
  if (istasyon === undefined) throw bulunamadi(ISTASYON_YOK);
  await kapsaminda(db, kisiId, istasyon.id);
  const makineIdleri = (await makineler(db, { pasiflerDahil: true })).filter((m) => m.istasyonId === istasyon.id).map((m) => m.id);
  const bas = g.isEmriId === undefined ? null : await adiminVardiyaBasi(db, g.isEmriId, g.baslangic);
  return { hatali: await istasyonHataliAdedi(db, istasyon.id, makineIdleri, g.baslangic), is: bas };
}
