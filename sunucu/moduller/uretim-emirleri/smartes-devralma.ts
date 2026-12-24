import type { Db } from '#cekirdek/db.ts';
import { devreyeFarkYaz } from './devreye-alma.ts';
import { ustuOnceKilitle } from './is-emri-servis.ts';
import { fasonMu, kontrolAdimiMi } from './kurallar.ts';
import { smartesTezgahiniBirak } from './servis.ts';
import * as s from './sorgular.ts';

// 4850: SmartES emrinin CORE'a devralınmasının üretim emri tarafı. SmartES kuyruğunu smartes modülü kapatır; yönetim, çalışma ve adet burada
// aynı işlemde yazılır.
export interface DevralmaAdimKaydi {
  id: number; opNo: number; ad: string; istasyonId: number | null; durum: string; sayilir: boolean;
  bagli: boolean; smartes: boolean; suruyor: boolean; saglam: number;
  // makineler: açık, yoksa son çalışmanın makineleri; hiç çalışmadıysa adımın atanmış makinesi.
  acikMakineler: number[]; makineler: number[];
}
export interface DevralmaKaydi { emir: s.DevralmaEmri; adimlar: DevralmaAdimKaydi[] }

// kilit: üst kayıt ve emir yazma için kilitlenir, kilitten sonraki hâl okunur; sayım yazan yollar da emri kilitler.
export async function devralmaOku(db: Db, emirId: number, kilit: boolean): Promise<DevralmaKaydi | null> {
  if (kilit) {
    await ustuOnceKilitle(db, emirId);
    await s.emirKilitle(db, emirId);
  }
  const emir = await s.devralmaEmri(db, emirId);
  if (emir === null) return null;
  const isEmirleri = (await s.isEmirleriGetir(db, [emirId])).sort((a, b) => a.sira - b.sira);
  const ekler = new Map((await s.devralmaAdimlari(db, emirId)).map((x) => [x.id, x]));
  const sayac = new Map((await s.adimSayaclariGetir(db, isEmirleri.map((i) => i.id))).map((x) => [x.isEmriId, x.saglam + x.kararBekliyor]));
  const calisilan = await s.calisilanMakineleriGetir(db, isEmirleri.map((i) => i.id));
  return {
    emir,
    adimlar: isEmirleri.map((i) => {
      const kendi = calisilan.filter((k) => k.isEmriId === i.id);
      return {
        ...ekler.get(i.id)!, id: i.id, opNo: i.opNo, ad: i.ad, istasyonId: i.istasyonId, durum: i.durum, sayilir: !fasonMu(i) && !kontrolAdimiMi(i), saglam: sayac.get(i.id) ?? 0,
        acikMakineler: kendi.filter((k) => k.acik).map((k) => k.makineId),
        makineler: kendi.length > 0 ? kendi.map((k) => k.makineId) : i.makineId === null ? [] : [i.makineId],
      };
    }),
  };
}

// Emir devralmaOku ile kilitlenmiş olmalıdır. farklar: SmartES adedine getirilecek adımlar; geçmiş üretim olarak yazılır (stok ve süre
// oluşmaz). SmartES'in saydığı her açık çalışma durur, tezgâhı boşalır ve sahibi açık kalır.
export async function yonetimiDevral(
  db: Db, k: DevralmaKaydi, g: s.YonetimKaydi & { sinir: Date | null; zaman: Date; adimlar: readonly Omit<s.YonetimAdimi, 'durduruldu'>[] },
): Promise<void> {
  const emirId = k.emir.id;
  // SmartES'in saati ilerideyse son kaydı şimdiden sonradır; duraklatma onun önüne düşmez.
  const son = await s.emrinSonAni(db, emirId);
  const an = (son !== null && Date.parse(son) > g.zaman.getTime() ? new Date(son) : g.zaman).toISOString();
  await s.yonetimiYaz(db, { emirId, sayim: g.sayim, sinir: g.sinir, esitlemeAni: g.zaman });
  const durdurulan = g.tur === 'devral' || g.sayim === 'durdur' ? k.adimlar.filter((a) => a.smartes) : [];
  const kayitId = await s.yonetimKaydiYaz(db, { ...g, emirId, an, adimlar: g.adimlar.map((a) => ({ ...a, durduruldu: durdurulan.some((d) => d.id === a.isEmriId) })) });
  for (const a of durdurulan) {
    if (a.suruyor && a.istasyonId !== null) await s.olayEkle(db, emirId, g.kisiId, a.istasyonId, 'duraklat', null, an, a.id);
    await smartesTezgahiniBirak(db, g.kisiId, { emirId, isEmriId: a.id, an });
    await s.calismaDevriYaz(db, { kayitId, isEmriId: a.id, an });
  }
  await devreyeFarkYaz(db, { uretimEmriId: emirId, kisiId: g.kisiId, farklar: new Map(g.adimlar.filter((a) => a.eklenen > 0).map((a) => [a.isEmriId, a.eklenen])) });
}
