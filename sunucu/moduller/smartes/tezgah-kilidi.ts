import { kayitNoktasi } from '#cekirdek/db.ts';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { smartesKullanimlari, smartesTezgahiniBirak } from '../uretim-emirleri/disari.ts';
import { tezgahBirakmaAni } from './kurallar.ts';
import * as s from './sorgular.ts';

type Kullanim = Awaited<ReturnType<typeof smartesKullanimlari>>[number];
type TezgahKodu = Kullanim & { kod: string };

// Tek SmartES koduna onaylı eşlenmiş tezgâhları tutan SmartES işleri. İki tezgâha eşlenmiş kod hangi tezgâhı anlattığı bilinmediğinden atlanır.
async function tutulanlar(db: Db, makineId: number | null): Promise<TezgahKodu[]> {
  const eslemeler = await s.eslemeler(db, 'makine');
  const sayi = new Map<string, number>();
  for (const e of eslemeler) sayi.set(e.smartesKod, (sayi.get(e.smartesKod) ?? 0) + 1);
  const kodlar = new Map(eslemeler.filter((e) => sayi.get(e.smartesKod) === 1 && (makineId === null || e.tmiId === makineId)).map((e) => [e.tmiId, e.smartesKod]));
  return (await smartesKullanimlari(db, [...kodlar.keys()])).flatMap((k) => {
    const kod = kodlar.get(k.makineId);
    return kod === undefined ? [] : [{ ...k, kod }];
  });
}

async function birakilacaklar(db: Db, tutulan: readonly TezgahKodu[], zaman: Date): Promise<{ k: TezgahKodu; an: Date }[]> {
  if (tutulan.length === 0) return [];
  const satirlar = await s.tezgahSatirlari(db, tutulan.map((k) => ({ isEmriId: k.isEmriId, makineKodu: k.kod, enEski: k.baslama })));
  return tutulan.flatMap((k, i) => {
    const an = tezgahBirakmaAni(satirlar.filter((x) => x.sira === i + 1), zaman);
    return an === null ? [] : [{ k, an }];
  });
}

const birak = (db: Db, k: TezgahKodu, an: Date, zaman: Date): Promise<number> => smartesTezgahiniBirak(
  db, k.kisiId, { emirId: k.emirId, isEmriId: k.isEmriId, makineId: k.makineId, an: an.toISOString() },
  async () => (await birakilacaklar(db, [k], zaman)).length > 0,
);

// 4851 D2: tezgâhı tutan SmartES işi SmartES'te bitmiş ya da tezgâh başka işe geçmişse kullanım o anla kapanır. Hareket kuyruğuna değil okunan
// satırlara bakılır: yazılamayan sayım ya da reddedilen "bitir" tezgâhı kilitli bırakmasın. Yeni işin CORE'da emri olması gerekmez.
// Tezgâhı bırakılan adımın sayımı ve hareketleri kuyrukta kalır. Çağıranın işleminde, istenirse tek makinede.
export async function tezgahlariBirak(db: Db, zaman: Date, makineId: number | null = null): Promise<number> {
  let birakilan = 0;
  for (const { k, an } of await birakilacaklar(db, await tutulanlar(db, makineId), zaman)) birakilan += await birak(db, k, an, zaman);
  return birakilan;
}

// Okuma turunda: her tezgâh ayrı işlemde bırakılır; terminalin devralmasıyla ters sırada emir kilitlenmez, birinin hatası ötekileri kilitli
// bırakmaz (sonraki tur yeniden dener).
export async function tezgahBirakmaTuru(vt: Veritabani, zaman: Date): Promise<number> {
  let birakilan = 0;
  for (const { k, an } of await vt.tx(async (db) => birakilacaklar(db, await tutulanlar(db, null), zaman))) {
    const r = await vt.tx((db) => kayitNoktasi(db, () => birak(db, k, an, zaman)));
    if (r.tamam) birakilan += r.deger;
  }
  return birakilan;
}
