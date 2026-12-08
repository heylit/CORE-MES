import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { TerminalKomutCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { makinelerdekiIsler } from '../uretim-emirleri/disari.ts';
import { esleme } from './deneme-servis.ts';

// Örnek makine terminali (4289): komut eşlenmiş makinedeki süren işe gider. Tezgâha yazma yoktur (ADR 0033/0034).
export type TerminalKomutu = 'sayim-onayla' | 'fire' | 'durdur' | 'devam' | 'bitir';

export interface TerminalHedefi {
  cihazAdi: string;
  makineId: number;
  emirId: number;
  isEmriId: number;
}

export const ESLENMEDI = 'Tezgâh bir makineyle eşlenmedi; önce Eşleme sekmesinden makine seçin.';
export const SUREN_IS_YOK = 'Bu makinede terminalde açılmış iş yok; işi Üretim Terminali\'nden başlatın.';
export const YAZMA_KAPALI = 'Örnek terminalin kayıt yazması henüz açılmadı.';

export async function terminalHedefi(db: Db, cihazAdi: string): Promise<TerminalHedefi> {
  const e = await esleme(db);
  const c = e.cihazlar.find((x) => x.cihazAdi === cihazAdi);
  if (c === undefined) throw bulunamadi('Tezgâh bulunamadı.');
  if (c.makineId === null) throw cakisma(ESLENMEDI);
  const is = (await makinelerdekiIsler(db, [c.makineId])).get(c.makineId);
  if (is === undefined) throw cakisma(SUREN_IS_YOK);
  return { cihazAdi, makineId: c.makineId, emirId: is.emirId, isEmriId: is.isEmriId };
}

// İskelet (D1): hedef ve gövde denetlenir, kayıt yazılmaz. Yazma D2'de üretim emri komutlarıyla gelir.
export async function terminalKomutu(db: Db, _kullanici: Kullanici, cihazAdi: string, _komut: TerminalKomutu, _govde: unknown): Promise<TerminalKomutCevabi> {
  await terminalHedefi(db, cihazAdi);
  throw cakisma(YAZMA_KAPALI);
}
