import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { DenetciKademeleriCevabi, DenetciKademesi, KademeYazGovdesi } from '#paylasilan/sozlesme/denetim-plani.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { kisiAdlari, kisiSecenekleri } from '../../kisiler/disari.ts';
import { kademeEkle, kademeSatirlari } from './sorgular.ts';

export async function denetciKademeleri(db: Db, bugun = tesisGunu(new Date())): Promise<DenetciKademeleriCevabi> {
  const satirlar = await kademeSatirlari(db);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.flatMap((s) => [s.kisiId, s.yazanId]))]);
  const kisi = (id: number) => ({ id, ad: adlar.get(id) ?? 'Bilinmeyen kişi' });
  const kademeler = [...new Set(satirlar.map((s) => s.kisiId))].map((id) => ({
    kisi: kisi(id),
    gecmis: satirlar.filter((s) => s.kisiId === id).map((s) => ({ id: s.id, kademe: s.kademe, dayanak: s.dayanak, gecerlilik: s.gecerlilik, yazan: kisi(s.yazanId), zaman: s.zaman })),
  })).sort((a, b) => a.kisi.ad.localeCompare(b.kisi.ad, 'tr-TR'));
  return { bugun, kisiler: (await kisiSecenekleri(db)).map((k) => ({ id: k.id, ad: k.ad })), kademeler };
}

export async function kademeYaz(db: Db, kullanici: Kullanici, g: KademeYazGovdesi, bugun = tesisGunu(new Date())): Promise<DenetciKademeleriCevabi> {
  if (!(await kisiSecenekleri(db)).some((k) => k.id === g.kisiId)) throw dogrulama('Etkin bir kişi seçin.', 'kisiId');
  // Son satır hemen geçerli sayılır; ileri tarihli kademe bugünden geçerli görünürdü.
  if (g.gecerlilik > bugun) throw dogrulama('Tarih bugünden ileri olamaz.', 'gecerlilik');
  await kademeEkle(db, g, kullanici.id);
  return denetciKademeleri(db, bugun);
}

export async function gecerliKademeler(db: Db): Promise<ReadonlyMap<number, DenetciKademesi>> {
  const gecerli = new Map<number, DenetciKademesi>();
  for (const s of await kademeSatirlari(db)) if (!gecerli.has(s.kisiId)) gecerli.set(s.kisiId, s.kademe);
  return gecerli;
}
