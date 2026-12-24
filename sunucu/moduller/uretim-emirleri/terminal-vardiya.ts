import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { SikNedenlerCevabi, TerminalVardiyaCevabi, TerminalVardiyaSorgusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CIHAZ_DEVRI_KODU, IS_DEGISIMI_KODU } from '#paylasilan/sozlesme/durus-nedenleri-sabitleri.ts';
import { durusNedenleriniListele, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { aktifIstasyonlar, makineler } from '../istasyonlar/disari.ts';
import { kapsaminda } from './servis.ts';
import { adiminVardiyaBasi, istasyonDurusNedenSayilari, istasyonHataliAdedi, istasyonHataliNedenSayilari } from './sorgular/terminal-vardiya/sorgular.ts';
import type { NedenKaydi } from './sorgular/terminal-vardiya/sorgular.ts';

const ISTASYON_YOK = 'İstasyon bulunamadı.';

async function terminalIstasyonu(db: Db, kisiId: number, kod: string): Promise<{ istasyonId: number; makineIdleri: number[] }> {
  const istasyon = (await aktifIstasyonlar(db)).find((i) => i.kod === kod);
  if (istasyon === undefined) throw bulunamadi(ISTASYON_YOK);
  await kapsaminda(db, kisiId, istasyon.id);
  return { istasyonId: istasyon.id, makineIdleri: (await makineler(db, { pasiflerDahil: true })).filter((m) => m.istasyonId === istasyon.id).map((m) => m.id) };
}

// Terminalin Hatalı ve Durdur pencereleri: istasyonda sık seçilen nedenler öne gelir. Dönem kısa tutulur ki eski alışkanlık öne çıkmasın.
const SIK_NEDEN_GUNU = 30;
// Bu iki duruşu iş değişiminde ve cihaz devrinde sistem yazar; operatörün seçimi değildir.
const SISTEMIN_YAZDIGI: ReadonlySet<string> = new Set([IS_DEGISIMI_KODU, CIHAZ_DEVRI_KODU]);
const kodlu = (kayitlar: readonly NedenKaydi[], nedenler: readonly { id: number; kod: string }[]): { kod: string; kayit: number }[] =>
  kayitlar.flatMap((k) => { const n = nedenler.find((x) => x.id === k.neden_id); return n === undefined ? [] : [{ kod: n.kod, kayit: k.kayit }]; });
export async function sikNedenler(db: Db, kisiId: number, kod: string): Promise<SikNedenlerCevabi> {
  const { istasyonId, makineIdleri } = await terminalIstasyonu(db, kisiId, kod);
  return {
    durus: kodlu(await istasyonDurusNedenSayilari(db, istasyonId, SIK_NEDEN_GUNU), (await durusNedenleriniListele(db, { yalnizAktif: true })).filter((n) => !SISTEMIN_YAZDIGI.has(n.kod))),
    hatali: kodlu(await istasyonHataliNedenSayilari(db, istasyonId, makineIdleri, SIK_NEDEN_GUNU), await hurdaNedenleriniListele(db, { yalnizAktif: true })),
  };
}

// Terminalin vardiya hedefi ve hatalı kutusu: sayılar cihazda değil kayıttan, her terminalde aynıdır. Vardiya sınırını terminal verir.
export async function terminalVardiyasi(db: Db, kisiId: number, g: TerminalVardiyaSorgusu): Promise<TerminalVardiyaCevabi> {
  const { istasyonId, makineIdleri } = await terminalIstasyonu(db, kisiId, g.istasyon);
  const bas = g.isEmriId === undefined ? null : await adiminVardiyaBasi(db, g.isEmriId, g.baslangic);
  return { hatali: await istasyonHataliAdedi(db, istasyonId, makineIdleri, g.baslangic), is: bas };
}
