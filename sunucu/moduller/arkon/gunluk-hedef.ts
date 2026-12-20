import type { Db } from '#cekirdek/db.ts';
import type { GunlukHedefCevabi, GunlukHedefSorgusu } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { aktifMakineler, istasyonKisiAtamalari, istasyonlar, makineKisiAtamalari } from '../istasyonlar/disari.ts';
import { kisiSecenekleri } from '../kisiler/disari.ts';
import { canliYerlerAraligi } from '../plan/disari.ts';
import { aralikAdetleri, hedefAdimlari, makineIsAraliklari } from '../uretim-emirleri/disari.ts';
import { calismaTakvimleri, takvimAnahtari } from '../vardiya/disari.ts';
import { gunlukHedefler, kaynakAnahtari, type Adim, type KaynakBilgisi } from './gunluk-hedef-kurallar.ts';
import { tarihEkle } from './kurallar.ts';

// 4640: Üretim > Günlük hedef. Girdiler sahibi modüllerin disari.ts'inden okunur (plan yeri, takvim, adım, sayım, atama); hesap saf
// kurallardadır. Hedef okumada hesaplanır, yazılmaz.
const ms = (t: string | Date): number => (t instanceof Date ? t.getTime() : Date.parse(t));
const sayi = (v: string | null): number | null => (v === null ? null : Number(v));

export async function gunlukHedefleri(db: Db, sorgu: GunlukHedefSorgusu, simdi: number = Date.now()): Promise<GunlukHedefCevabi> {
  const tarih = sorgu.tarih ?? tesisGunu(simdi);
  const gunBasi = tesisGunBasi(tarih);
  const gunSonu = tesisGunBasi(tarihEkle(tarih, 1));
  // Okumalar sırayla: tek bağlantıda (işlem içinde) eşzamanlı sorgu pg'de kullanımdan kalkıyor.
  const makineListesi = await aktifMakineler(db);
  const istasyonListesi = await istasyonlar(db, { pasiflerDahil: true });
  const kisiListesi = await kisiSecenekleri(db);
  const yerler = await canliYerlerAraligi(db, new Date(gunBasi), new Date(gunSonu));
  const makineAtamalari = await makineKisiAtamalari(db, { tarih });
  const istasyonAtamalari = await istasyonKisiAtamalari(db, { tarih });
  const istasyon = new Map(istasyonListesi.map((i) => [i.id, i]));
  const makineler = new Map<number, KaynakBilgisi>(makineListesi.map((m) => {
    const i = m.istasyonId === null ? undefined : istasyon.get(m.istasyonId);
    return [m.id, { kod: m.kod, ad: m.ad, istasyon: i?.ad ?? null, isMerkeziId: i?.isMerkeziId ?? null }];
  }));
  const kisiIstasyonu = new Map<number, number>();
  for (const a of istasyonAtamalari) if (!kisiIstasyonu.has(a.kisiId)) kisiIstasyonu.set(a.kisiId, a.istasyonId);
  const kisiler = new Map<number, KaynakBilgisi>(kisiListesi.map((k) => {
    const i = istasyon.get(kisiIstasyonu.get(k.id) ?? 0);
    return [k.id, { kod: k.sicilNo ?? `#${String(k.id)}`, ad: k.ad, istasyon: i?.ad ?? null, isMerkeziId: i?.isMerkeziId ?? null }];
  }));
  const kisiMakineleri = new Map<number, number[]>();
  for (const a of makineAtamalari) if (makineler.has(a.makineId)) kisiMakineleri.set(a.kisiId, [...(kisiMakineleri.get(a.kisiId) ?? []), a.makineId]);

  // Plan dışı çalışan iş: o gün makinede kullanımı olan iş emri (plan yeri olmasa da satırda görünür).
  const kullanim = await makineIsAraliklari(db, [...makineler.keys()], new Date(gunBasi).toISOString(), new Date(gunSonu).toISOString());
  const isIdleri = [...new Set([...yerler.map((y) => y.isEmriId), ...[...kullanim.values()].flat().flatMap((k) => (k.isEmriId === null ? [] : [k.isEmriId]))])];
  const adimSatirlari = await hedefAdimlari(db, isIdleri);
  const onceki = await aralikAdetleri(db, 'is_emri', isIdleri, '-infinity', new Date(gunBasi).toISOString());
  const gun = await aralikAdetleri(db, 'is_emri', isIdleri, new Date(gunBasi).toISOString(), new Date(gunSonu).toISOString());
  const adimlar = new Map<number, Adim>([...adimSatirlari].map(([id, a]) => [id, {
    emirNo: a.emirNo, parcaNo: a.parcaNo, parcaAd: a.parcaAd, opNo: a.opNo, opAd: a.ad, durum: a.durum, baslama: a.baslama === null ? null : ms(a.baslama),
    ayarDk: sayi(a.ayarSureDk), birimDk: sayi(a.birimSureDk), cevrimdeParca: a.cevrimdeParca, adet: a.adet,
    kaynak: a.makineId !== null ? { tur: 'makine', id: a.makineId } : a.kisiId !== null ? { tur: 'kisi', id: a.kisiId } : null,
  }]));

  const kaynaklar = [...[...makineler.keys()].map((id) => ({ tur: 'makine' as const, id })), ...[...kisiMakineleri.keys(), ...yerler.filter((y) => y.kaynak.tur === 'kisi').map((y) => y.kaynak.id)]
    .filter((id, i, a) => a.indexOf(id) === i).map((id) => ({ tur: 'kisi' as const, id }))];
  const takvim = await calismaTakvimleri(db, kaynaklar, { baslangic: tarih, bitis: tarih });
  const takvimler = new Map(kaynaklar.map((k) => {
    const t = takvim.get(takvimAnahtari(k)) ?? null;
    return [kaynakAnahtari(k), t === null || t.vardiyaTanimli === false ? null : t.araliklar.map((a) => ({ baslangic: ms(a.baslangic), bitis: ms(a.bitis) }))];
  }));
  const satirlar = gunlukHedefler({
    tarih, gunBasi, gunSonu, an: simdi, makineler, kisiler, takvimler,
    planYerleri: yerler.map((y) => ({ isEmriId: y.isEmriId, kaynak: y.kaynak, baslangic: ms(y.baslangic), bitis: ms(y.bitis), adet: y.adet })),
    adimlar, oncekiIyi: new Map([...onceki].map(([id, a]) => [id, a.saglam])), gunIyi: new Map([...gun].map(([id, a]) => [id, a.saglam])), kisiMakineleri,
  });
  return { tarih, an: new Date(simdi).toISOString(), kaynaklar: satirlar };
}
