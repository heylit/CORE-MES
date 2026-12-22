import type { Db } from '#cekirdek/db.ts';
import type { HaftalikHedef } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { canliYerlerAraligi } from '../plan/disari.ts';
import { aralikAdetleri, denemeEmirleri, gunlukAralikAdetleri, hedefAdimlari, isEmriMakineAdetleri, makineIsAraliklari } from '../uretim-emirleri/disari.ts';
import { adimaCevir, kaynakListeleri, kisiBilgileri, kisiMakineleri } from './gunluk-hedef.ts';
import { gunPaylari } from './gunluk-hedef-kurallar.ts';
import { haftaninHedefi, type HaftaGunu } from './haftalik-hedef-kurallar.ts';
import { tarihEkle } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// 4712: haftalık raporun hedefi, Günlük hedef'in geçmiş gün okumasıyla aynı girdiler ve pay kuralı; haftanın okumaları tek seferdedir.
// Bugün de gün başı görüntüsünden okunur: gün içinde plan değişince haftanın hedefi oynamaz. Okuma yazmaz.
export async function haftalikHedef(db: Db, aralik: { baslangic: string; bitis: string }, simdi: number): Promise<HaftalikHedef> {
  const bugun = tesisGunu(simdi);
  const tarihler: string[] = [];
  for (let t = aralik.baslangic; t <= aralik.bitis; t = tarihEkle(t, 1)) tarihler.push(t);
  const sinirlar = [...tarihler, tarihEkle(aralik.bitis, 1)].map((t) => tesisGunBasi(t));
  const iso = (ms: number): string => new Date(ms).toISOString();
  const haftaBasi = sinirlar[0]!;
  const haftaSonu = sinirlar.at(-1)!;

  const listeler = await kaynakListeleri(db);
  const { ilk, gunler: alinanlar } = await sorgular.gunlukHedefGunleri(db, aralik.baslangic, aralik.bitis);
  const kayitlar = await sorgular.gunlukHedefAraligi(db, aralik.baslangic, aralik.bitis);
  const yerler = (await canliYerlerAraligi(db, new Date(haftaBasi), new Date(haftaSonu)))
    .map((y) => ({ isEmriId: y.isEmriId, kaynak: y.kaynak, baslangic: y.baslangic.getTime(), bitis: y.bitis.getTime(), adet: y.adet }));
  const kullanim = [...(await makineIsAraliklari(db, [...listeler.makineler.keys()], iso(haftaBasi), iso(haftaSonu))).values()].flat()
    .flatMap((k) => (k.isEmriId === null ? [] : [{ isEmriId: k.isEmriId, baslangic: Date.parse(k.baslangic), bitis: k.bitis === null ? Number.POSITIVE_INFINITY : Date.parse(k.bitis) }]));
  const adimSatirlari = await hedefAdimlari(db, [...kayitlar, ...yerler, ...kullanim].map((x) => x.isEmriId));
  const denemeler = await denemeEmirleri(db, [...new Set([...adimSatirlari.values()].map((a) => a.emirId))]);
  for (const [id, a] of adimSatirlari) if (denemeler.has(a.emirId)) adimSatirlari.delete(id);
  const isIdleri = [...adimSatirlari.keys()];
  const onceki = await aralikAdetleri(db, 'is_emri', isIdleri, '-infinity', iso(haftaBasi));
  const gunAdetleri = await gunlukAralikAdetleri(db, 'is_emri', isIdleri, sinirlar.map(iso));
  const makineAdetleri = await isEmriMakineAdetleri(db, isIdleri, sinirlar.map(iso));
  const kisiler = await kisiBilgileri(db, aralik.bitis < bugun ? aralik.bitis : bugun, listeler);

  const gunler: HaftaGunu[] = [];
  for (const [i, tarih] of tarihler.entries()) {
    if (tarih > bugun) { gunler.push({ tarih, gelecek: true, gunAlindi: false, paylar: [], kisiMakineleri: new Map() }); continue; }
    const gunBasi = sinirlar[i]!;
    const gunSonu = sinirlar[i + 1]!;
    const atamalar = await kisiMakineleri(db, tarih, listeler);
    const gunKayitlari = kayitlar.filter((k) => k.tarih === tarih);
    const icinde = (x: { baslangic: number; bitis: number }): boolean => x.baslangic < gunSonu && x.bitis > gunBasi;
    const idler = new Set([...gunKayitlari, ...yerler.filter(icinde), ...kullanim.filter(icinde)].map((x) => x.isEmriId));
    const paylar = gunPaylari({
      // Takvim yalnız kesin hedefe gerekir; haftanın hedefi gün başı kaydıdır, nedeni de kayıttadır.
      tarih, gunBasi, gunSonu, an: simdi, makineler: listeler.makineler, kisiler, takvimler: new Map(), planYerleri: yerler,
      adimlar: new Map([...adimSatirlari].filter(([id]) => idler.has(id)).map(([id, a]) => [id, adimaCevir(a)])), oncekiIyi: new Map(),
      gunIyi: new Map([...(gunAdetleri[i] ?? [])].map(([id, a]) => [id, a.saglam])), makineIyi: makineAdetleri[i] ?? new Map(), kisiMakineleri: atamalar,
    }, gunKayitlari);
    gunler.push({ tarih, gelecek: false, gunAlindi: alinanlar.includes(tarih), paylar, kisiMakineleri: atamalar });
  }
  return haftaninHedefi({
    ilkKayit: ilk, gunler, makineler: listeler.makineler, kisiler,
    isler: new Map([...adimSatirlari].map(([id, a]) => [id, {
      emirId: a.emirId, emirNo: a.emirNo, parca: a.parcaAd ?? a.parcaNo, opNo: a.opNo, opAd: a.ad, haftaBasiKalani: Math.max(0, a.adet - (onceki.get(id)?.saglam ?? 0)),
    }])),
  });
}
