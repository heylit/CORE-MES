import type { Db, Veritabani } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { elleMi, GONDERIM_KIPI_AYARI } from '../elle-gonderim/kurallar.ts';
import { acikIstekler, istekKapat } from '../elle-gonderim/sorgular.ts';
import { geriCekilmeMs, GONDERIM_TUR_SINIRI, gonderimEylemi, kirp } from '../kurallar.ts';
import { satirGondericisi } from '../satir-guncelleme.ts';
import { engel, gidecekIsEmirleri, type GonderimSonucu, sonucYaz, turBasi, type TurOrtami } from '../servis.ts';
import { smartesTarihi } from '../soap.ts';
import { gidenDenemesiYaz, gidenSatirlari, type GidenSatiri } from '../sorgular.ts';
import { kapatilanlar } from '../kapatma/sorgular.ts';
import { bagOzeti, ozetAdedi } from './kurallar.ts';

interface Is { isEmriId: number; adet: number; g: GidenSatiri }

async function isleriBul(db: Db, bugun: string, simdi: Date): Promise<Is[]> {
  const otomatik = !elleMi(await sistemAyariOku(db, GONDERIM_KIPI_AYARI));
  const istekler = await acikIstekler(db);
  if (!otomatik && istekler.size === 0) return [];
  const liste = await gidecekIsEmirleri(db, bugun);
  const gidenler = new Map((await gidenSatirlari(db, liste.map((i) => i.isEmriId))).map((g) => [g.isEmriId, g]));
  const kapatilan = await kapatilanlar(db, [...gidenler.keys()]);
  const isler: Is[] = [];
  for (const { isEmriId, adet, beklemede } of liste) {
    if (beklemede) continue;
    const g = gidenler.get(isEmriId);
    if (g === undefined || g.smartesId === null || !((otomatik && !kapatilan.has(isEmriId)) || istekler.has(isEmriId))) continue;
    const eylem = gonderimEylemi(g, bagOzeti(adet), simdi);
    if (eylem === 'gonder') isler.push({ isEmriId, adet, g });
    else if (eylem === 'atla') await istekKapat(db, [isEmriId], { durum: 'tamam' }, simdi);
  }
  return isler;
}

// 5099: elle eşlenen kaydın SmartES'teki adedi. Yeni iş emri açılmaz, öteki alanlar SmartES'in o anki değeriyle kalır; SmartES'te kapatılmış kayıt
// açılmaz; CORE'dan pasife alınmışsa Gönder açar.
export async function bagGuncellemeTuru(vt: Veritabani, o: TurOrtami): Promise<GonderimSonucu> {
  const simdi = o.saat();
  const bas = await turBasi(vt, o, 'gonderim', async (db) => await engel(db, o.istemci) ?? { tur: 'hazir' as const, isler: await isleriBul(db, smartesTarihi(simdi).slice(0, 10), simdi) });
  if (bas.tur !== 'hazir') return bas;
  if (o.istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const isler = bas.isler.slice(0, GONDERIM_TUR_SINIRI);
  const gonder = satirGondericisi(o.istemci, o, isler.map((x) => x.g.smartesTarihi));
  const sayac = { gonderilen: 0, kapanan: 0, hatali: 0 };
  for (const { isEmriId, adet, g } of isler) {
    const no = g.smartesIsEmriNo;
    const ozet = bagOzeti(adet);
    const r = await gonder({ smartesId: g.smartesId!, yer: { no, silindi: false, ayniNo: 1 }, ozet, adet, beklenen: ozetAdedi(g.ozet), kapanis: null, neden: null, ac: g.durum === 'kapandi' });
    const zaman = o.saat();
    await sonucYaz(vt, o, 'gonderim', { yaz: async (db) => {
      if (r.hata === null) {
        await gidenDenemesiYaz(db, { isEmriId, smartesIsEmriNo: no, zaman, sonuc: { tur: 'gonderildi', ozet }, vardi: true });
        await istekKapat(db, [isEmriId], { durum: 'tamam' }, zaman);
        return;
      }
      // SmartES'e ulaşıldıysa neden kendiliğinden geçmez (kayıt kapalı, adet orada değişmiş): adım durur, istek kapanır.
      const hata = kirp(r.hata);
      const sonraki = r.ulasildi ? null : new Date(zaman.getTime() + geriCekilmeMs(g.ardisikHata + 1));
      await gidenDenemesiYaz(db, { isEmriId, smartesIsEmriNo: no, zaman, sonuc: { tur: 'hata', hata, sonraki, denenen: ozet }, vardi: true });
      if (r.ulasildi) await istekKapat(db, [isEmriId], { durum: 'hata', ileti: hata }, zaman);
    } });
    if (r.hata === null) sayac.gonderilen++; else sayac.hatali++;
    if (!r.ulasildi) break;
  }
  return { tur: 'islendi', ...sayac };
}
