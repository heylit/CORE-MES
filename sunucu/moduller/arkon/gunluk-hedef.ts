import type { Db } from '#cekirdek/db.ts';
import type { GunlukHedefCevabi, GunlukHedefSorgusu } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { aktifMakineler, istasyonKisiAtamalari, istasyonlar, makineKisiAtamalari } from '../istasyonlar/disari.ts';
import { kisiSecenekleri } from '../kisiler/disari.ts';
import { canliYerlerAraligi } from '../plan/disari.ts';
import { aralikAdetleri, hedefAdimlari, isEmriMakineAdetleri, makineIsAraliklari, type HedefAdimiSatiri } from '../uretim-emirleri/disari.ts';
import { calismaTakvimleri, takvimAnahtari } from '../vardiya/disari.ts';
import { gunlukHedefler, kaynakAnahtari, kayitlariUret, kayittanSatirlar, parcaKalanlari, type Adim, type GunlukHedefGirdisi, type GunlukHedefKaydi, type KaynakBilgisi } from './gunluk-hedef-kurallar.ts';
import * as sorgular from './sorgular.ts';
import { tarihEkle } from './kurallar.ts';

// 4640: Raporlar > Günlük hedef. Girdiler sahibi modüllerin disari.ts'inden okunur (plan yeri, takvim, adım, sayım, atama); hesap saf
// kurallardadır. Bugün ve ileri okumada hesaplanır; geçmiş gün kayıttan (D5). Okuma yazmaz; kaydı zamanlanmış iş yazar.
const ms = (t: string | Date): number => (t instanceof Date ? t.getTime() : Date.parse(t));
const sayi = (v: string | null): number | null => (v === null ? null : Number(v));

// Kaynak künyeleri ve atamalar; haftalık rapor da (haftalik-hedef.ts) aynı okumalardan kurulur.
export interface KaynakListeleri { makineler: Map<number, KaynakBilgisi>; istasyon: Map<number, { ad: string; isMerkeziId: number | null }>; kisiler: { id: number; ad: string; sicilNo: string | null }[] }
export async function kaynakListeleri(db: Db): Promise<KaynakListeleri> {
  const makineListesi = await aktifMakineler(db);
  const istasyonListesi = await istasyonlar(db, { pasiflerDahil: true });
  const kisiler = await kisiSecenekleri(db);
  const istasyon = new Map(istasyonListesi.map((i) => [i.id, i]));
  const makineler = new Map<number, KaynakBilgisi>(makineListesi.map((m) => {
    const i = m.istasyonId === null ? undefined : istasyon.get(m.istasyonId);
    return [m.id, { kod: m.kod, ad: m.ad, istasyon: i?.ad ?? null, isMerkeziId: i?.isMerkeziId ?? null }];
  }));
  return { makineler, istasyon, kisiler };
}

export async function kisiBilgileri(db: Db, tarih: string, l: KaynakListeleri): Promise<Map<number, KaynakBilgisi>> {
  const kisiIstasyonu = new Map<number, number>();
  for (const a of await istasyonKisiAtamalari(db, { tarih })) if (!kisiIstasyonu.has(a.kisiId)) kisiIstasyonu.set(a.kisiId, a.istasyonId);
  return new Map(l.kisiler.map((k) => {
    const i = l.istasyon.get(kisiIstasyonu.get(k.id) ?? 0);
    return [k.id, { kod: k.sicilNo ?? `#${String(k.id)}`, ad: k.ad, istasyon: i?.ad ?? null, isMerkeziId: i?.isMerkeziId ?? null }];
  }));
}

export async function kisiMakineleri(db: Db, tarih: string, l: KaynakListeleri): Promise<Map<number, number[]>> {
  const m = new Map<number, number[]>();
  for (const a of await makineKisiAtamalari(db, { tarih })) if (l.makineler.has(a.makineId)) m.set(a.kisiId, [...(m.get(a.kisiId) ?? []), a.makineId]);
  return m;
}

export const adimaCevir = (a: HedefAdimiSatiri): Adim => ({
  emirNo: a.emirNo, parcaNo: a.parcaNo, parcaAd: a.parcaAd, opNo: a.opNo, opAd: a.ad, durum: a.durum, baslama: a.baslama === null ? null : ms(a.baslama),
  ayarDk: sayi(a.ayarSureDk), birimDk: sayi(a.birimSureDk), cevrimdeParca: a.cevrimdeParca, adet: a.adet,
  kaynak: a.makineId !== null ? { tur: 'makine', id: a.makineId } : a.kisiId !== null ? { tur: 'kisi', id: a.kisiId } : null,
});

// `sabahPlani`: bugünün gün başı planı; canlı planda yeri kalmamış ama bugün üretilmiş iş için okunur.
async function hesapla(db: Db, tarih: string, simdi: number, kayitlar: readonly GunlukHedefKaydi[], sabahPlani: readonly GunlukHedefKaydi[] = []): Promise<{ g: GunlukHedefGirdisi; satirlar: GunlukHedefCevabi['kaynaklar'] }> {
  const gunBasi = tesisGunBasi(tarih);
  const gunSonu = tesisGunBasi(tarihEkle(tarih, 1));
  // Okumalar sırayla: tek bağlantıda (işlem içinde) eşzamanlı sorgu pg'de kullanımdan kalkıyor.
  const listeler = await kaynakListeleri(db);
  const { makineler } = listeler;
  const isYerleri = (await canliYerlerAraligi(db, new Date(gunBasi), new Date(gunSonu), true))
    .map((y) => ({ isEmriId: y.isEmriId, kaynak: y.kaynak, baslangic: ms(y.baslangic), bitis: ms(y.bitis), adet: y.adet }));
  const yerler = isYerleri.filter((y) => y.baslangic < gunSonu && y.bitis > gunBasi);
  const atamalar = await kisiMakineleri(db, tarih, listeler);
  const kisiler = await kisiBilgileri(db, tarih, listeler);
  // Gün başı hedefi olan kişinin işi plandan kalksa da satırı kalır (makine satırları hep vardır).
  for (const k of kayitlar) if (k.kaynakTur === 'kisi' && !atamalar.has(k.kaynakId)) atamalar.set(k.kaynakId, []);

  const gunAraligi: [string, string] = [new Date(gunBasi).toISOString(), new Date(gunSonu).toISOString()];
  // Plan dışı çalışan iş: o gün makinede kullanımı olan iş emri (plan yeri olmasa da satırda görünür).
  const kullanim = await makineIsAraliklari(db, [...makineler.keys()], ...gunAraligi);
  const gunBasiUretimi = await aralikAdetleri(db, 'is_emri', [...new Set(sabahPlani.map((k) => k.isEmriId))], ...gunAraligi);
  const sabahtan = sabahPlani.filter((k) => (gunBasiUretimi.get(k.isEmriId)?.saglam ?? 0) !== 0);
  const isIdleri = [...new Set([...sabahtan.map((k) => k.isEmriId), ...kayitlar.map((k) => k.isEmriId), ...yerler.map((y) => y.isEmriId), ...[...kullanim.values()].flat().flatMap((k) => (k.isEmriId === null ? [] : [k.isEmriId]))])];
  const adimSatirlari = await hedefAdimlari(db, isIdleri);
  const onceki = await aralikAdetleri(db, 'is_emri', isIdleri, '-infinity', new Date(gunBasi).toISOString());
  const gun = await aralikAdetleri(db, 'is_emri', isIdleri, ...gunAraligi);
  const [makineOnceki, makineGun] = await isEmriMakineAdetleri(db, isIdleri, ['-infinity', ...gunAraligi]);
  const adimlar = new Map<number, Adim>([...adimSatirlari].map(([id, a]) => [id, adimaCevir(a)]));

  const kaynaklar = [...[...makineler.keys()].map((id) => ({ tur: 'makine' as const, id })), ...[...atamalar.keys(), ...yerler.filter((y) => y.kaynak.tur === 'kisi').map((y) => y.kaynak.id)]
    .filter((id, i, a) => a.indexOf(id) === i).map((id) => ({ tur: 'kisi' as const, id }))];
  const takvim = await calismaTakvimleri(db, kaynaklar, { baslangic: tarih, bitis: tarih });
  const takvimler = new Map(kaynaklar.map((k) => {
    const t = takvim.get(takvimAnahtari(k)) ?? null;
    return [kaynakAnahtari(k), t === null || t.vardiyaTanimli === false ? null : t.araliklar.map((a) => ({ baslangic: ms(a.baslangic), bitis: ms(a.bitis) }))];
  }));
  const oncekiIyi = new Map([...onceki].map(([id, a]) => [id, a.saglam]));
  const g: GunlukHedefGirdisi = {
    tarih, gunBasi, gunSonu, an: simdi, makineler, kisiler, takvimler,
    planYerleri: parcaKalanlari(isYerleri, oncekiIyi, makineOnceki ?? new Map()).filter((y) => y.baslangic < gunSonu && y.bitis > gunBasi),
    adimlar, oncekiIyi, gunIyi: new Map([...gun].map(([id, a]) => [id, a.saglam])),
    makineIyi: makineGun ?? new Map(), kisiMakineleri: atamalar,
    gunBasiPlani: new Map(sabahtan.map((k) => [k.isEmriId, sabahtan.filter((x) => x.isEmriId === k.isEmriId).map((x) => ({ kaynak: { tur: x.kaynakTur, id: x.kaynakId }, hedef: x.hedef }))])),
  };
  return { g, satirlar: gunlukHedefler(g) };
}

// Gün başı planı ve ondan sonra bugünün planına giren işler (Sapmalar'ın gün kaydı): gün içinde eklenip aynı gün plandan kalkan iş iki ekranda da
// plandadır; gün başı hedefi olmadığı için burada hedefsizdir (4978).
async function gununKaydi(db: Db, tarih: string): Promise<GunlukHedefKaydi[]> {
  const sabah = (await sorgular.gunlukHedefKayitlari(db, tarih)).filter((k) => k.tur === 'planlanan');
  const sabahtaki = new Set(sabah.map((k) => k.isEmriId));
  const sonradan = (await sorgular.anomaliSatirlari(db, tarih, tarih, ['is_emri'])).flatMap((r): GunlukHedefKaydi[] => (sabahtaki.has(r.kimlik) || r.kaynakId === null || (r.kaynakTur !== 'makine' && r.kaynakTur !== 'kisi') ? []
    : [{ kaynakTur: r.kaynakTur, kaynakId: r.kaynakId, isEmriId: r.kimlik, tur: 'planlanan', hedef: null, neden: null }]));
  return [...sabah, ...sonradan];
}

export async function gunlukHedefleri(db: Db, sorgu: GunlukHedefSorgusu, simdi: number = Date.now()): Promise<GunlukHedefCevabi> {
  const tarih = sorgu.tarih ?? tesisGunu(simdi);
  if (tarih >= tesisGunu(simdi)) {
    const sabahPlani = tarih === tesisGunu(simdi) ? await gununKaydi(db, tarih) : [];
    const { satirlar } = await hesapla(db, tarih, simdi, [], sabahPlani);
    return { tarih, an: new Date(simdi).toISOString(), hesap: 'canli', kaynaklar: satirlar };
  }
  const kayitlar = await sorgular.gunlukHedefKayitlari(db, tarih);
  const gunAlindi = await sorgular.gunlukHedefGunuVarMi(db, tarih);
  const { g, satirlar } = await hesapla(db, tarih, simdi, kayitlar);
  return { tarih, an: new Date(simdi).toISOString(), hesap: 'kayit', kaynaklar: kayittanSatirlar(g, satirlar, kayitlar, gunAlindi) };
}

// Zamanlanmış iş (arkon-gunluk-hedef-kaydi): bugünün planlananı günün ilk koşusunda tek işlemde (gün işareti, gün kilidi), başlayan
// işin kesin hedefi ilk görüldüğünde yazılır. Sonraki koşu var olanı değiştirmez (ON CONFLICT DO NOTHING, tablo yalnız eklenir).
export async function gunlukHedefKaydet(db: Db, simdi: number = Date.now()): Promise<{ planlanan: number; kesin: number }> {
  const tarih = tesisGunu(simdi);
  await sorgular.gunlukHedefKilidi(db, tarih);
  const gunAlindi = await sorgular.gunlukHedefGunuVarMi(db, tarih);
  const { g } = await hesapla(db, tarih, simdi, []);
  const kayitlar = kayitlariUret(g);
  const yazilacak: GunlukHedefKaydi[] = kayitlar.filter((k) => k.tur === 'kesin' || !gunAlindi);
  await sorgular.gunlukHedefleriYaz(db, tarih, yazilacak);
  if (!gunAlindi) await sorgular.gunlukHedefGunuYaz(db, tarih);
  return { planlanan: yazilacak.filter((k) => k.tur === 'planlanan').length, kesin: yazilacak.filter((k) => k.tur === 'kesin').length };
}
