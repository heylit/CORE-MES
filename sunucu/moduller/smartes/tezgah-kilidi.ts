import { kayitNoktasi } from '#cekirdek/db.ts';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { donebilecekIsler, smartesKullanimlari, smartesTezgahinaDon, smartesTezgahiniBirak } from '../uretim-emirleri/disari.ts';
import { tezgahBirakmaAni } from './kurallar.ts';
import * as s from './sorgular.ts';

type Kullanim = Awaited<ReturnType<typeof smartesKullanimlari>>[number];
type TezgahKodu = Kullanim & { kod: string };

// SmartES koduna onaylı eşlenmiş tezgâhlar. Bir kod iki tezgâha eşlenemez (smartes_esleme_kod_tekil).
async function tezgahKodlari(db: Db, makineId: number | null): Promise<Map<number, string>> {
  return new Map((await s.eslemeler(db, 'makine')).filter((e) => makineId === null || e.tmiId === makineId).map((e) => [e.tmiId, e.smartesKod]));
}

// Tur sürer, sonraki tur yeniden dener; aynı hata her turda yinelenirse SmartES akış günlüğünde günde bir satırla görünür.
const GUNLUK_ARALIGI_MS = 24 * 3_600_000;
async function yapilamadi(vt: Veritabani, ne: string, k: { makineId: number; isEmriId: number }, hata: Error, zaman: Date): Promise<void> {
  const ileti = `İş ${ne} (makine ${String(k.makineId)}, iş emri ${String(k.isEmriId)}): ${hata.message}`.slice(0, 300);
  await vt.tx(async (db) => {
    if (await s.gunlukteVarMi(db, 'is-emri-durumu', ileti, new Date(zaman.getTime() - GUNLUK_ARALIGI_MS))) return;
    await s.gunlukYaz(db, { akis: 'is-emri-durumu', yon: 'okuma', sonuc: 'hata', sayi: null, ileti }, zaman);
  });
}

async function tutulanlar(db: Db, makineId: number | null): Promise<TezgahKodu[]> {
  const kodlar = await tezgahKodlari(db, makineId);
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
    else await yapilamadi(vt, 'tezgâhtan ayrılamadı', k, r.hata, zaman);
  }
  return birakilan;
}

// SmartES'ten okunan satırın bugün CORE'a yazılıp yazılmadığı (etkin kaynak, geçerlilik); yönetimi CORE'da olan iş geri alınmaz.
export type KapsamSorusu = (db: Db, k: { smartesId: number; isEmriNo: string; operasyonKodu: string | null; makineKodu: string; baslangic: Date }) => Promise<boolean>;
type Donen = Awaited<ReturnType<typeof donebilecekIsler>>[number] & { kod: string };

async function donecekler(db: Db, makineId: number | null, zaman: Date, kapsamda: KapsamSorusu): Promise<{ k: Donen; an: Date }[]> {
  const kodlar = await tezgahKodlari(db, makineId);
  const adaylar = (await donebilecekIsler(db, [...kodlar.keys()])).map((k) => ({ ...k, kod: kodlar.get(k.makineId)! }));
  if (adaylar.length === 0) return [];
  const satirlar = await s.tezgahSatirlari(db, adaylar.map((k) => ({ isEmriId: k.isEmriId, makineKodu: k.kod, enEski: k.sonKapanis })));
  const sonuc: { k: Donen; an: Date }[] = [];
  for (const [i, k] of adaylar.entries()) {
    const kendi = satirlar.filter((x) => x.sira === i + 1);
    const son = kendi.filter((x) => x.kendi).at(-1);
    if (son === undefined || tezgahBirakmaAni(kendi, zaman) !== null) continue;
    if (!(await kapsamda(db, { smartesId: son.smartesId, isEmriNo: son.isEmriNo, operasyonKodu: son.operasyonKodu, makineKodu: k.kod, baslangic: son.baslangic }))) continue;
    // Araya SmartES'te başka iş girip bittiyse tezgâh ondan sonra bu işindir.
    const araBitis = kendi.flatMap((x) => (x.kendi || x.bitis === null || x.bitis > zaman ? [] : [x.bitis.getTime()]));
    sonuc.push({ k, an: new Date(Math.min(zaman.getTime(), Math.max(k.sonKapanis.getTime(), son.baslangic.getTime(), ...araBitis))) });
  }
  return sonuc;
}

// 4851 D6: terminal işi bitip tezgâh boşaldıysa ve SmartES o tezgâhta hâlâ eski işi gösteriyorsa kullanım yeniden açılır (SmartES yeni bir
// başlatma göndermez). Her tezgâh ayrı işlemde; araya giren başlatma kazanır.
export async function tezgahaDonusTuru(vt: Veritabani, zaman: Date, kapsamda: KapsamSorusu): Promise<number> {
  let donen = 0;
  for (const { k } of await vt.tx((db) => donecekler(db, null, zaman, kapsamda))) {
    const r = await vt.tx((db) => kayitNoktasi(db, () => smartesTezgahinaDon(db, k, async () =>
      (await donecekler(db, k.makineId, zaman, kapsamda)).find((x) => x.k.isEmriId === k.isEmriId)?.an ?? null)));
    if (!r.tamam) await yapilamadi(vt, 'tezgâha dönemedi', k, r.hata, zaman);
    else if (r.deger) donen += 1;
  }
  return donen;
}
