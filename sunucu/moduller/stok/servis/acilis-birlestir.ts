import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AcilisBirlestirCevabi, AcilisTaslakKartlariCevabi, AcilisTaslakKarti } from '#paylasilan/sozlesme/stok.ts';
import { katalogKartiniIptalEt, katalogKartlariniKilitle, logoKayitNolari, malzemeBirimDonusumleri, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { acilisBirlestirmesi, type AcilisBirlestirmeKarti } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { acilisBekleyenleriYaz } from './acilis.ts';

// 4596 M7: sayımdan gelen onay bekleyen kartlar. Bekleyen paleti olan kart taslak ya da onaydaysa listelenir; kart onayı Malzemeler'dedir.
const TASLAK_KART_SINIRI = 200;
export async function acilisTaslakKartlari(db: Db): Promise<AcilisTaslakKartlariCevabi> {
  const l = await sorgular.acilisBekleyenKartlari(db, TASLAK_KART_SINIRI + 1);
  const idler = l.slice(0, TASLAK_KART_SINIRI).map((x) => x.malzemeId);
  const ozet = await malzemeOzetleri(db, idler);
  const logo = await logoKayitNolari(db, idler);
  const kartlar: AcilisTaslakKarti[] = [];
  for (const x of l.slice(0, TASLAK_KART_SINIRI)) {
    const o = ozet.get(x.malzemeId);
    if (!o || (o.onayDurumu !== 'taslak' && o.onayDurumu !== 'onayda')) continue;
    kartlar.push({
      malzemeId: x.malzemeId, kimlik: o.kimlik, kod: o.kod, ad: o.ad, birim: o.birim, tur: o.tur as AcilisTaslakKarti['tur'], onayDurumu: o.onayDurumu,
      palet: x.palet, miktar: x.miktar, logoda: logo.has(x.malzemeId),
    });
  }
  return { kartlar, kesildi: l.length > TASLAK_KART_SINIRI };
}

// Risk plan tur 3: kartlar kart onayıyla aynı sırada kilitlenir (katalog satırı -> açılış kartı -> oturum -> satır). Taslak kartın bütün
// oturumlardaki satırları hedef karta geçer, taslak kart katalogdaki iptal yoluyla iptal edilir; geçen bekleyen satırlar hedef kartla yeniden
// denetlenip stoğa yazılır (tutmayan nedeniyle bekler). Lot no ve etiketin QR'ı değişmez; etiketteki kod eskidir (yeniden basılabilir).
export async function acilisKartiBirlestir(db: Db, k: Kullanici, taslakId: number, hedefId: number): Promise<AcilisBirlestirCevabi> {
  await katalogKartlariniKilitle(db, [taslakId, hedefId]);
  for (const id of [taslakId, hedefId].sort((a, b) => a - b)) await sorgular.acilisKartKilidi(db, id);
  const ozet = await malzemeOzetleri(db, [taslakId, hedefId]);
  const logo = await logoKayitNolari(db, [taslakId]);
  const donusum = await malzemeBirimDonusumleri(db, [hedefId]);
  const kart = (id: number): AcilisBirlestirmeKarti | null => {
    const o = ozet.get(id);
    return o ? { id, kod: o.kod, birim: o.birim, onayDurumu: o.onayDurumu, logoda: logo.has(id) } : null;
  };
  const hedef = kart(hedefId);
  const karar = acilisBirlestirmesi({
    taslak: kart(taslakId), hedef, yazilmisPalet: await sorgular.kartinYazilmisAcilisSatiri(db, taslakId), donusum: donusum.get(hedefId) ?? null,
  });
  if ('engel' in karar) throw dogrulama(karar.engel, 'hedefMalzemeId');
  // İki kartın oturumları tek geçişte artan sırayla kilitlenir (Risk D6a not 1): hedefin bekleyen satırının oturumu da burada alınır,
  // acilisBekleyenleriYaz aynı kilitleri yeniden ister.
  const oturumlar = new Set([...await sorgular.kartinBekleyenOturumlari(db, taslakId), ...await sorgular.kartinBekleyenOturumlari(db, hedefId)]);
  for (const id of [...oturumlar].sort((a, b) => a - b)) await sorgular.acilisSayimiBul(db, id, true);
  const tasinan = await sorgular.acilisSatirlariniTasi(db, { taslakId, hedefId, carpan: karar.carpan });
  await katalogKartiniIptalEt(db, k, taslakId);
  await acilisBekleyenleriYaz(db, k, hedefId);
  const durumlar = await sorgular.acilisSatirDurumlari(db, tasinan);
  const yazilan = durumlar.filter((x) => x.durum === 'yazildi').length;
  return { tasinan: tasinan.length, yazilan, bekleyen: tasinan.length - yazilan, hedefKod: hedef!.kod };
}
