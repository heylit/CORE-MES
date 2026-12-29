import * as akis from '../moduller/akis/disari.ts';
import * as arkon from '../moduller/arkon/disari.ts';
import { kurumLogosuOku, sistemAyariOku } from '../moduller/ayarlar/disari.ts';
import * as bildirim from '../moduller/bildirim/disari.ts';
import { epostaAdresCozucusuKaydet as bildirimEpostaAdresCozucusu, epostaAyarOkuyucusuKaydet as bildirimEpostaAyarOkuyucusu, epostaLogoOkuyucusuKaydet as bildirimEpostaLogoOkuyucusu, istasyonCozucusuKaydet as bildirimIstasyonCozucusu } from '../moduller/bildirim/disari.ts';
import * as ik from '../moduller/ik/disari.ts';
import { aktifIstasyonlar, istasyondakiKisiler, kisilerinKapsamKisiti } from '../moduller/istasyonlar/disari.ts';
import { aletKimlikleri as kalibrasyonAletleri } from '../moduller/kalibrasyon/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import { kisilerinIslemleri } from '../moduller/kisiler/disari.ts';
import * as projeler from '../moduller/projeler/disari.ts';
import { satinAlmaKademeOkuyucusu } from '../moduller/satin-alma/disari.ts';
import { onayBekleyenSiparisler, siparisAcanlari, takvimKayitlari as siparisTakvimi } from '../moduller/siparisler/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// 3405 a: kademeli uyarı kaynakları, yalnız kaynak modülün dışa açık okumasıyla. Kaydın sorumlu kişisi olmayan kaynakta K2-K3 işi
// yapan işlemi, K4-K5 yönetici işlemi taşıyanlara gider (motor ayardaki rolü ekler). Kayıt dönemi taşır: yeni vade yeni kayıttır.
const GUN_MS = 86_400_000;
const gunEkle = (t: string, g: number): string => new Date(Date.parse(`${t}T00:00:00Z`) + g * GUN_MS).toISOString().slice(0, 10);
async function islemSahipleri(db: Db): Promise<(islem: Islem) => number[]> {
  const l = [...await kisilerinIslemleri(db)];
  return (islem) => l.filter(([, i]) => i.includes(islem)).map(([k]) => k);
}
// Eşleme saftır (kademe-okuyuculari.test.ts sınar); okuyucu yalnız kaynak modülün okumasını ve işlem sahiplerini verir.
type Sahip = (islem: Islem) => number[];
export const kalibrasyonKademeKayitlari = (aletler: Awaited<ReturnType<typeof kalibrasyonAletleri>>, sahip: Sahip): bildirim.KademeKaydi[] => {
  const yapan = sahip('kalibrasyon.yaz');
  return aletler.flatMap((a) => (a.vade === null || a.durum === 'kullanim-disi' || a.durum === 'kayit-yok' ? [] : [{
    kayit: `${String(a.id)}:${a.vade}`, no: a.no, baslik: `${a.no} · ${a.tur}`, yol: `/kalibrasyon?alet=${String(a.id)}` as const, sonGun: a.vade, yapanlar: yapan, yoneticiler: [],
  }]));
};
export const bakimKademeKayitlari = (planlar: Awaited<ReturnType<typeof arkon.periyodikBakimlar>>, sahip: Sahip): bildirim.KademeKaydi[] => {
  const yapan = sahip('arkon.bakim');
  const amir = sahip('arkon.amir');
  return planlar.flatMap((p) => {
    if (p.sonYapilma === null) return [];
    const vade = gunEkle(tesisGunu(p.sonYapilma), p.herGun);
    return [{ kayit: `${p.kimlik}:${vade}`, no: p.makineKod, baslik: p.baslik === '' ? p.makineKod : `${p.makineKod} · ${p.baslik}`, yol: '/arkon/bakim' as const,
      sonGun: vade, yapanlar: yapan, yoneticiler: amir }];
  });
};
export const siparisTerminKademeKayitlari = (kayitlar: Awaited<ReturnType<typeof siparisTakvimi>>, sahip: Sahip, acanlar: ReadonlyMap<number, number> = new Map()): bildirim.KademeKaydi[] => {
  const yazan = sahip('siparisler.yaz');
  const onaylayan = sahip('siparisler.onayla');
  return kayitlar.flatMap((k) => (k.bitti ? [] : [{
    kayit: `${k.kimlik}:${k.tarih}`, no: k.no ?? k.kimlik, baslik: k.baslik, yol: `/siparisler/${encodeURIComponent(k.kimlik)}` as const, sonGun: k.tarih, sahip: acanlar.get(Number(k.kimlik)) ?? null,
    yapanlar: yazan, yoneticiler: onaylayan,
  }]));
};
// 3478: onay bekleyen satış siparişi; işi onaylayanlar yapar, yönetici ayardaki rol ya da kademe yöneticileridir. Kayıt açılış anını taşır.
export const siparisOnayKademeKayitlari = (siparisler: Awaited<ReturnType<typeof onayBekleyenSiparisler>>, sahip: Sahip): bildirim.KademeKaydi[] => {
  const onaylayan = sahip('siparisler.onayla');
  return siparisler.map((s) => ({
    kayit: `${String(s.id)}:${s.beklemeAni}`, no: s.no, baslik: `${s.no}: onay bekliyor`, yol: `/siparisler/${String(s.id)}` as const,
    baslangic: tesisGunu(new Date(s.beklemeAni)), baslangicAni: s.beklemeAni, sahip: s.acanId, yapanlar: onaylayan, yoneticiler: [],
  }));
};
// 3478: açık DÖF termini kaliteyi yazana, MRB kararı bekleyen uygunsuzluk kararı verene (onaylayan) gider; yönetici ayardaki rol.
export const dofKademeKayitlari = (dofler: Awaited<ReturnType<typeof kaliteMerkezi.acikDofler>>, sahip: Sahip): bildirim.KademeKaydi[] => {
  const yazan = sahip('kalite-merkezi.yaz');
  const goren = new Set([...sahip('kalite-merkezi.oku'), ...yazan]);
  return dofler.map((d) => {
    const { sorumluId } = d;
    return {
      kayit: `${d.kimlik}:${d.termin}`, no: d.no, baslik: `${d.no}: DÖF termini`, yol: `/kalite-merkezi/dof?ac=${encodeURIComponent(d.kimlik)}` as const, sonGun: d.termin,
      yapanlar: sorumluId !== null && goren.has(sorumluId) && !yazan.includes(sorumluId) ? [...yazan, sorumluId] : yazan, yoneticiler: [],
      ...(sorumluId === null || goren.has(sorumluId) ? {} : { gormeyenSorumlu: { kisi: sorumluId, tur: 'kalite-merkezi.dof-termini' as const, kaynakKimlik: d.kimlik } }),
    };
  });
};
export const hataliParcaKademeKayitlari = (ncrler: Awaited<ReturnType<typeof kaliteMerkezi.kararBekleyenNcrler>>, sahip: Sahip): bildirim.KademeKaydi[] => {
  const karar = sahip('kalite-merkezi.onayla');
  return ncrler.map((n) => ({
    kayit: `${n.kimlik}:${n.tarih}`, no: n.no, baslik: `${n.no}: karar bekliyor`, yol: `/kalite-merkezi/uygunsuzluklar?ac=${encodeURIComponent(n.kimlik)}` as const, baslangic: n.tarih, yapanlar: karar, yoneticiler: [],
  }));
};
// 3429-2 D: termin riskli onaylı sipariş; işi satış yazanlar yapar, onaylayanlar yönetir (siparisler.termin ile aynı alıcılar).
export const siparisTerminRiskiKademeKayitlari = (
  riskler: readonly akis.SiparisTerminRiski[], numaralar: ReadonlyMap<number, string>, sahip: Sahip, acanlar: ReadonlyMap<number, number> = new Map(),
): bildirim.KademeKaydi[] => {
  const yazan = sahip('siparisler.yaz');
  const onaylayan = sahip('siparisler.onayla');
  return riskler.map((r) => {
    const no = numaralar.get(r.siparisId) ?? String(r.siparisId);
    return {
      kayit: `${String(r.siparisId)}:${r.termin}`, no, baslik: `Sipariş ${no}: plan termini ${String(r.gun)} gün aşıyor`, yol: `/siparisler/${String(r.siparisId)}` as const,
      sonGun: r.termin, sahip: acanlar.get(r.siparisId) ?? null, yapanlar: yazan, yoneticiler: onaylayan,
    };
  });
};
// 5415: bırakılan, deponun almadığı parça; depo işlemi olup istasyonu kapsamında olanlara gider. Alacak kişi ya da alınacak yer yoksa yapan
// yoktur: kayıt doğrudan yöneticiye çıkar.
export const fasonTeslimKademeKayitlari = (birakmalar: readonly stok.TeslimBekleyenBirakma[], sahip: Sahip, kisitlar: ReadonlyMap<number, readonly number[]>): bildirim.KademeKaydi[] => {
  const depo = sahip('stok.transfer');
  const kapsaminda = (kisi: number, isMerkeziId: number | null): boolean => isMerkeziId === null || (kisitlar.get(kisi)?.includes(isMerkeziId) ?? true);
  return birakmalar.map((b) => ({
    kayit: b.birakmaKimligi, no: b.no, baslik: `${b.emirNo} OP ${String(b.opNo)}${b.adim === null ? '' : ` ${b.adim}`}: ${b.yer} istasyonundan ${String(b.adet)} adet teslim alınmadı`,
    yol: `/stok?tur=fason&emir=${String(b.uretimEmriId)}` as const, baslangic: tesisGunu(new Date(b.zaman)), baslangicAni: new Date(b.zaman).toISOString(),
    yapanlar: b.alinabilir ? depo.filter((k) => kapsaminda(k, b.isMerkeziId)) : [], yoneticiler: [],
  }));
};
const fasonTeslimleri = async (db: Db) => {
  const birakmalar = await stok.teslimBekleyenBirakmalar(db);
  if (birakmalar.length === 0) return [];
  const sahip = await islemSahipleri(db);
  return fasonTeslimKademeKayitlari(birakmalar, sahip, await kisilerinKapsamKisiti(db, sahip('stok.transfer')));
};
const kalibrasyonVadeleri = async (db: Db) => kalibrasyonKademeKayitlari(await kalibrasyonAletleri(db), await islemSahipleri(db));
const bakimVadeleri = async (db: Db) => bakimKademeKayitlari(await arkon.periyodikBakimlar(db), await islemSahipleri(db));
const siparisTerminleri = async (db: Db) => {
  const bugun = tesisGunu(new Date());
  const kayitlar = await siparisTakvimi(db, gunEkle(bugun, -400), gunEkle(bugun, 60));
  return siparisTerminKademeKayitlari(kayitlar, await islemSahipleri(db), await siparisAcanlari(db, kayitlar.map((k) => Number(k.kimlik))));
};
// Açık (bitmemiş) siparişler termin takviminden; risk yalnız onaylıda hesaplanır (akış). VARSAYIM: termini 60 günden uzak sipariş
// henüz izlenmez (takvim penceresi siparisler.termin ile aynı).
const siparisOnaylari = async (db: Db) => siparisOnayKademeKayitlari(await onayBekleyenSiparisler(db), await islemSahipleri(db));
const dofTerminleri = async (db: Db) => dofKademeKayitlari(await kaliteMerkezi.acikDofler(db), await islemSahipleri(db));
const hataliParcaKararlari = async (db: Db) => hataliParcaKademeKayitlari(await kaliteMerkezi.kararBekleyenNcrler(db), await islemSahipleri(db));
const siparisTerminRiskleriOku = async (db: Db) => {
  const bugun = tesisGunu(new Date());
  const acik = (await siparisTakvimi(db, gunEkle(bugun, -400), gunEkle(bugun, 60))).filter((k) => !k.bitti);
  const numaralar = new Map(acik.map((k) => [Number(k.kimlik), k.no ?? k.kimlik]));
  return siparisTerminRiskiKademeKayitlari(await akis.siparisTerminRiskleri(db, [...numaralar.keys()]), numaralar, await islemSahipleri(db), await siparisAcanlari(db, [...numaralar.keys()]));
};

// `bildirim` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function bildirimBaglari(): Bag[] {
  return [
    // 3405 a: kademeli uyarı kaynakları açık kayıtlarını ortak motora verir; iş günü İK resmi tatilini düşer.
    bag('İK resmi tatil -> kademeli uyarı', bildirim.kademeTatilCozucusuKaydet, typeof ik.resmiTatilGunleri === 'function'
      ? async (db: Db, bas: string, bit: string) => (await ik.resmiTatilGunleri(db, bas, bit)).map((t) => t.tarih) : undefined),
    ...(['satin-alma.talep-onay', 'satin-alma.siparis-verilmedi', 'satin-alma.teklif-cevapsiz', 'satin-alma.teslim'] as const).map((k) =>
      bag(`satın alma ${k} -> kademeli uyarı`, (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet(k, o); }, typeof satinAlmaKademeOkuyucusu === 'function' ? satinAlmaKademeOkuyucusu(k) : undefined)),
    bag('projeler proje görevi -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('projeler.gorev', o); }, projeler.projeGoreviKademeKayitlari),
    bag('projeler proje bitişi -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('projeler.proje-bitis', o); }, projeler.projeBitisKademeKayitlari),
    bag('kalibrasyon vadesi -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('kalibrasyon.vade', o); }, typeof kalibrasyonAletleri === 'function' ? kalibrasyonVadeleri : undefined),
    bag('arkon bakım vadesi -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('arkon.bakim-vade', o); }, typeof arkon.periyodikBakimlar === 'function' ? bakimVadeleri : undefined),
    bag('satış siparişi termini -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('siparisler.termin', o); }, typeof siparisTakvimi === 'function' ? siparisTerminleri : undefined),
    bag('satış siparişi onayı -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('siparisler.onay', o); }, typeof onayBekleyenSiparisler === 'function' ? siparisOnaylari : undefined),
    bag('kalite DÖF termini -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('kalite-merkezi.dof', o); }, typeof kaliteMerkezi.acikDofler === 'function' ? dofTerminleri : undefined),
    bag('kalite hatalı parça kararı -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('kalite-merkezi.hatali-parca', o); }, typeof kaliteMerkezi.kararBekleyenNcrler === 'function' ? hataliParcaKararlari : undefined),
    bag('stok fason teslimi -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('stok.fason-teslim', o); }, typeof stok.teslimBekleyenBirakmalar === 'function' ? fasonTeslimleri : undefined),
    bag('satış siparişi termin riski -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('siparisler.plan-riski', o); }, typeof akis.siparisTerminRiskleri === 'function' ? siparisTerminRiskleriOku : undefined),
    // 3416-1 a: bekletilen emir neden başına ve aynı nedenle süren bekleme.
    ...(['uretim-emirleri.bekleme-malzeme', 'uretim-emirleri.bekleme-fason', 'uretim-emirleri.bekleme-takim', 'uretim-emirleri.bekleme-kalite',
      'uretim-emirleri.bekleme-muhendislik', 'uretim-emirleri.bekleme-teslim', 'uretim-emirleri.bekleme-suruyor'] as const).map((k) =>
      bag(`üretim emri bekletme ${k} -> kademeli uyarı`, (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet(k, o); }, uretimEmirleri.bekletmeKademeOkuyucusu(k))),
    bag('projeler hazırlık görevi -> kademeli uyarı', (o: bildirim.KademeOkuyucusu) => { bildirim.kademeKaynagiKaydet('projeler.hazirlik', o); }, projeler.hazirlikKademeKayitlari),
    bag('istasyon kişileri -> bildirim yayını', bildirimIstasyonCozucusu, [aktifIstasyonlar, istasyondakiKisiler].every((f) => typeof f === 'function')
      ? async (db: Db) => {
        const sonuc: { id: number; ad: string; kisiIdleri: number[] }[] = [];
        for (const i of await aktifIstasyonlar(db)) sonuc.push({ id: i.id, ad: i.ad, kisiIdleri: (await istasyondakiKisiler(db, i.id)).map((k) => k.kisiId) });
        return sonuc;
      }
      : undefined),
    // 3397: bildirim e-postasının adresi İK'daki iş e-postası (İK bildirim'i ithal eder: döngü olmasın diye burada).
    bag('İK iş e-postası -> bildirim e-postası', bildirimEpostaAdresCozucusu, typeof ik.kisilerinIsEpostalari === 'function'
      ? (db: Db, kisiIdleri: readonly number[]) => ik.kisilerinIsEpostalari(db, kisiIdleri) : undefined),
    bag('sistem ayarları -> bildirim e-postası', bildirimEpostaAyarOkuyucusu, sistemAyariOku),
    bag('kurum logosu -> bildirim e-postası', bildirimEpostaLogoOkuyucusu, async (db) => (await kurumLogosuOku(db)).logo),
  ];
}
