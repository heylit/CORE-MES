import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { kapsamdaMi, kapsamSuzgeci } from '#cekirdek/kapsam.ts';
import type { Kapsam } from '#cekirdek/kapsam.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { duzeltmeHedefi } from '#paylasilan/sozlesme/vardiya.ts';
import type { DuzeltmeGovdesi, DuzeltmeListesi, DuzeltmeOzeti, DuzeltmeOzetiGovdesi, DuzeltmeSatiri } from '#paylasilan/sozlesme/vardiya.ts';
import { bordrosuKesinAylar, departmanListesi } from '../ik/disari.ts';
import { isMerkezleri, istasyonlar } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { duzeltmeleriUygula, gunFarki, gununDuzeni, hedefleriPaketle, tarihEkle } from './kurallar.ts';
import {
  VARDIYA_KISITLARI, VARDIYA_YOK, duzenDonemleriniOku, duzenFarkiniDuyur, duzeniSakla, duzenler, gunleriOku, hedefMerkezleriDenetle, kapsamiAl, kisilerinIsMerkezi, mesaiVardiyayaDeger, satiriTabloyaYaz, tesisGeneliDenetle, topluKapsamDisi,
  vardiyaDenetle,
} from './servis.ts';
import * as s from './sorgular.ts';

// VR-35 (4931): geçmiş günün vardiya düzenini gerekçeyle düzeltme. Uç `vardiya.gecmis-yaz` ister; hedefin bugünkü yazma yetkisi, kapsamı ve
// kuralları burada, bugünkü komutlardaki gibi denetlenir. Bir komut tek işlemdir: ya bütün satırları yazılır ya hiçbiri.
const LISTE_SINIRI = 200;
const hedefler = (l: readonly DuzeltmeSatiri[], tur: 'vardiya' | 'matris' | 'kisi' | 'vardiya-gunu' | 'departman'): number[] =>
  [...new Set(l.flatMap((x) => (x.tur === tur ? [x.hedefId] : [])))];
const tesisGeneli = (x: DuzeltmeSatiri): boolean => x.tur !== 'matris' && x.tur !== 'kisi';

const yazabilir = (kullanici: Kullanici, l: readonly DuzeltmeSatiri[]): boolean => kullanici.islemler.includes('vardiya.yaz')
  || (kullanici.islemler.includes('vardiya.tanim-yaz') && !l.some((x) => x.tur === 'matris'));

function yetkiDenetle(kullanici: Kullanici, l: readonly DuzeltmeSatiri[]): void {
  if (!yazabilir(kullanici, l)) throw yetkiYok();
}

async function kisiKapsamiDenetle(db: Db, kullanici: Kullanici, l: readonly DuzeltmeSatiri[]): Promise<void> {
  const kisiler = hedefler(l, 'kisi');
  if (kisiler.length === 0) return;
  const kapsam = await kapsamiAl(db, kullanici);
  const merkezi = await kisilerinIsMerkezi(db, kisiler);
  const disi = kisiler.filter((k) => !kapsamdaMi(kapsam, merkezi.get(k) ?? null));
  if (disi.length) throw topluKapsamDisi({ kisiIdleri: disi });
}

// Yazılacak satırlar: hedefi ve değerindeki vardiyalar var olmalı, hepsi kişinin kapsamında olmalı.
export async function satirlariDenetle(db: Db, kullanici: Kullanici, l: readonly DuzeltmeSatiri[]): Promise<void> {
  yetkiDenetle(kullanici, l);
  if (l.some(tesisGeneli)) await tesisGeneliDenetle(db, kullanici);
  const merkezler = hedefler(l, 'matris');
  if (merkezler.length) await hedefMerkezleriDenetle(db, kullanici, merkezler, 'satirlar');
  await kisiKapsamiDenetle(db, kullanici, l);
  const kisiler = hedefler(l, 'kisi');
  if (kisiler.length) {
    const adlar = await kisiAdlari(db, kisiler);
    if (kisiler.some((k) => !adlar.has(k))) throw dogrulama('Kişi bulunamadı.', 'satirlar');
  }
  const departmanlar = hedefler(l, 'departman');
  if (departmanlar.length) {
    const varolan = new Set((await departmanListesi(db)).map((d) => d.no));
    if (departmanlar.some((d) => !varolan.has(d))) throw dogrulama('Departman bulunamadı.', 'satirlar');
  }
  const vardiyalar = new Set((await s.vardiyalar(db)).map((v) => v.id));
  const anilan = l.flatMap((x): (number | null)[] => {
    switch (x.tur) {
      case 'vardiya': case 'vardiya-gunu': return [x.hedefId];
      case 'matris': return x.deger;
      case 'kisi': case 'departman': case 'varsayilan': return [x.deger];
    }
  });
  if (anilan.some((v) => v !== null && !vardiyalar.has(v))) throw dogrulama(VARDIYA_YOK, 'satirlar');
  for (const x of l) if (x.tur === 'vardiya') vardiyaDenetle(x.deger);
}

// Son gün en geç dündür; dün kilitten sonraki saatten gelir (gece yarısını bekleyen yazma doğru günü alır).
function araligiCoz(g: DuzeltmeOzetiGovdesi, dun: string): string {
  if (g.sonGun !== null && g.sonGun > dun) throw dogrulama('Son gün en geç dün olabilir. Bugün de değişecekse "ve bundan sonra" seçin.', 'sonGun');
  const sonGun = g.sonGun ?? dun;
  if (g.ilkGun > sonGun) throw dogrulama(g.sonGun === null ? 'İlk gün en geç dün olabilir.' : 'Son gün ilk günden önce olamaz.', g.sonGun === null ? 'ilkGun' : 'sonGun');
  return sonGun;
}

// "Ve bundan sonra": aynı satırlar bugünkü düzene de yazılır.
async function bugunuYaz(db: Db, g: DuzeltmeGovdesi): Promise<void> {
  await s.matrisiKilitle(db);
  const vardiyalar = new Map((await s.vardiyalar(db)).map((v) => [v.id, v]));
  for (const x of g.satirlar) {
    if (x.tur !== 'vardiya') { await satiriTabloyaYaz(db, x); continue; }
    const surum = g.vardiyaSurumleri?.[String(x.hedefId)];
    if (surum === undefined) throw dogrulama('Bugünkü vardiya saatini değiştirmek için okunan sürüm gerekir.', 'vardiyaSurumleri');
    const { molalar, ...saatler } = x.deger;
    await kisitKorumali(VARDIYA_KISITLARI, () => surumluGuncelle({
      guncelle: () => s.vardiyaGuncelle(db, x.hedefId, { ad: vardiyalar.get(x.hedefId)!.ad, ...saatler, surum }),
      varMi: () => s.vardiyaVarMi(db, x.hedefId),
      bulunamadiIletisi: VARDIYA_YOK,
    }));
    await s.molalariYaz(db, x.hedefId, molalar);
  }
}

export async function duzeltmeYaz(db: Db, kullanici: Kullanici, g: DuzeltmeGovdesi): Promise<DuzeltmeListesi> {
  await satirlariDenetle(db, kullanici, g.satirlar);
  const sonGun = araligiCoz(g, (await s.duzenGecmisiniKilitle(db)).dun);
  const once = await duzenDonemleriniOku(db);
  let oncekiDuzen = null;
  if (g.sonGun === null) {
    await duzeniSakla(db);
    oncekiDuzen = hedefleriPaketle(gununDuzeni(await duzenler(db, sonGun, false), sonGun), g.satirlar);
    await bugunuYaz(db, g);
  }
  await s.duzeltmeEkle(db, { ilkGun: g.ilkGun, sonGun, oncekiDuzen, gerekce: g.gerekce, satirlar: g.satirlar }, kullanici.id);
  await duzenFarkiniDuyur(db, once);
  return duzeltmeListesi(db, kullanici);
}

// Geri alma, yazmayla aynı şartı ister; silinmiş hedef geri almayı durdurmaz.
export async function geriAlmaDenetle(db: Db, kullanici: Kullanici, l: readonly DuzeltmeSatiri[]): Promise<void> {
  yetkiDenetle(kullanici, l);
  if (l.some(tesisGeneli)) await tesisGeneliDenetle(db, kullanici);
  const kapsam = await kapsamiAl(db, kullanici);
  const disi = hedefler(l, 'matris').filter((m) => !kapsamdaMi(kapsam, m));
  if (disi.length) throw topluKapsamDisi({ isMerkeziIdleri: disi });
  await kisiKapsamiDenetle(db, kullanici, l);
}

// Geri alma işlemin tamamınadır ve bugünkü düzene dokunmaz.
export async function duzeltmeGeriAl(db: Db, kullanici: Kullanici, id: number, gerekce: string): Promise<DuzeltmeListesi> {
  await s.duzenGecmisiniKilitle(db);
  const d = await s.duzeltme(db, id);
  if (d === null) throw bulunamadi('Düzeltme bulunamadı.');
  await geriAlmaDenetle(db, kullanici, d.satirlar);
  if (d.iptal !== null) throw cakisma('Bu düzeltme zaten geri alınmış.');
  const once = await duzenDonemleriniOku(db);
  await s.duzeltmeIptalEkle(db, id, gerekce, kullanici.id);
  await duzenFarkiniDuyur(db, once);
  return duzeltmeListesi(db, kullanici);
}

// Kaydetmeden önceki özet; hiçbir şey yazmaz. Kişi adı ve tutar dönmez.
export async function duzeltmeOzeti(db: Db, kullanici: Kullanici, g: DuzeltmeOzetiGovdesi): Promise<DuzeltmeOzeti> {
  await satirlariDenetle(db, kullanici, g.satirlar);
  const sonGun = araligiCoz(g, tarihEkle(await s.bugun(db), -1));
  const onceki = await duzenler(db, tarihEkle(g.ilkGun, -2));
  const yeni = duzeltmeleriUygula(onceki, [{ id: 0, ilkGun: g.ilkGun, sonGun, satirlar: g.satirlar }]);
  const ilk = tarihEkle(g.ilkGun, -1), son = tarihEkle(sonGun, 1);
  const mesailer = await s.fazlaMesailer(db, ilk, son, false);
  const kapali = new Set(mesailer.length ? (await gunleriOku(db, tarihEkle(ilk, -1), tarihEkle(son, 1))).map((x) => x.tarih) : []);
  const istasyonMerkezi = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  const kisiMerkezi = await kisilerinIsMerkezi(db, [...new Set(mesailer.flatMap((f) => f.kisiIdleri))]);
  const degecek = mesailer.filter((f) => {
    const merkez = f.isMerkeziId ?? (f.istasyonId === null ? null : istasyonMerkezi.get(f.istasyonId) ?? null);
    const kaynaklar = f.kisiIdleri.length ? f.kisiIdleri.map((k) => ({ kisiId: k, merkez: kisiMerkezi.get(k) ?? merkez })) : [{ kisiId: null, merkez }];
    return kaynaklar.some((k) => k.merkez !== null
      && mesaiVardiyayaDeger(f, yeni, kapali, k.merkez, k.kisiId) && !mesaiVardiyayaDeger(f, onceki, kapali, k.merkez, k.kisiId));
  });
  const anahtarlar = new Set(g.satirlar.map(duzeltmeHedefi));
  const { duzeltmeler } = await s.duzenGecmisi(db, g.ilkGun);
  return {
    sonGun, gunSayisi: gunFarki(g.ilkGun, sonGun), kesinlesmisAylar: await bordrosuKesinAylar(db, g.ilkGun, sonGun), fazlaMesaiSayisi: degecek.length,
    oncekiDuzeltmeSayisi: duzeltmeler.filter((d) => d.ilkGun <= sonGun && d.satirlar.some((x) => anahtarlar.has(duzeltmeHedefi(x)))).length,
  };
}

// Listede gösterim: satırın hedef adı ve kişinin satır üzerindeki kapsamı. Kapsam dışındaki satır gösterilmez.
export interface SatirGosterimi {
  kisiAdi: (id: number) => string | null; hedefAdi: (x: DuzeltmeSatiri) => string | null; gorunur: (x: DuzeltmeSatiri) => boolean;
  tesisYazar: boolean;
  // Satırların tamamını yazabilen kişi geri alır: hepsi görünür, yetkisi ve tesis geneli şartı uyar.
  hepsiniYazar: (l: readonly DuzeltmeSatiri[]) => boolean;
}
export async function satirGosterimi(db: Db, kullanici: Kullanici, satirlar: readonly DuzeltmeSatiri[], yazanlar: readonly number[]): Promise<SatirGosterimi> {
  const kapsam = await kapsamiAl(db, kullanici);
  const kisiler = hedefler(satirlar, 'kisi');
  const kisiMerkezi = await kisilerinIsMerkezi(db, kisiler);
  const adlar = await kisiAdlari(db, [...new Set([...kisiler, ...yazanlar])]);
  const vardiyaAdi = new Map((await s.vardiyalar(db)).map((v) => [v.id, v.ad]));
  const merkezAdi = new Map((await isMerkezleri(db, { pasiflerDahil: true })).map((m) => [m.id, m.ad]));
  const departmanAdi = new Map((await departmanListesi(db)).map((d) => [d.no, d.ad]));
  const tesisYazar = kapsamSuzgeci(kapsam) === null;
  const gorur = (x: DuzeltmeSatiri): boolean => gorunur(kapsam, kisiMerkezi, x);
  return {
    kisiAdi: (id) => adlar.get(id) ?? null, gorunur: gorur, tesisYazar,
    hepsiniYazar: (l) => yazabilir(kullanici, l) && l.every(gorur) && (tesisYazar || !l.some(tesisGeneli)),
    hedefAdi: (x) => {
      switch (x.tur) {
        case 'matris': return merkezAdi.get(x.hedefId) ?? null;
        case 'kisi': return adlar.get(x.hedefId) ?? null;
        case 'departman': return departmanAdi.get(x.hedefId) ?? null;
        case 'varsayilan': return 'Tesis varsayılanı';
        case 'vardiya': case 'vardiya-gunu': return vardiyaAdi.get(x.hedefId) ?? null;
      }
    },
  };
}

const gorunur = (kapsam: Kapsam, kisiMerkezi: ReadonlyMap<number, number | null>, x: DuzeltmeSatiri): boolean => {
  if (x.tur === 'matris') return kapsamdaMi(kapsam, x.hedefId);
  return x.tur !== 'kisi' || kapsamdaMi(kapsam, kisiMerkezi.get(x.hedefId) ?? null);
};

// Son düzeltmeler, yeniden eskiye. Kapsam dışındaki satır gösterilmez; hiç satırı görünmeyen işlem listede yoktur.
export async function duzeltmeListesi(db: Db, kullanici: Kullanici): Promise<DuzeltmeListesi> {
  const kayitlar = await s.duzeltmeler(db, LISTE_SINIRI);
  if (kayitlar.length === 0) return { duzeltmeler: [] };
  const g = await satirGosterimi(db, kullanici, kayitlar.flatMap((d) => d.satirlar), kayitlar.flatMap((d) => [d.yazanId, ...(d.iptal ? [d.iptal.yazanId] : [])]));
  return {
    duzeltmeler: kayitlar.flatMap((d) => {
      const satirlar = d.satirlar.filter(g.gorunur);
      if (satirlar.length === 0) return [];
      return [{
        id: d.id, ilkGun: d.ilkGun, sonGun: d.sonGun, bundanSonra: d.bundanSonra, gerekce: d.gerekce, yazan: g.kisiAdi(d.yazanId), yazildi: d.yazildi,
        satirlar: satirlar.map((satir) => ({ satir, hedefAd: g.hedefAdi(satir) })),
        iptal: d.iptal === null ? null : { gerekce: d.iptal.gerekce, yazan: g.kisiAdi(d.iptal.yazanId), yazildi: d.iptal.yazildi },
        geriAlinabilir: d.iptal === null && kullanici.islemler.includes('vardiya.gecmis-yaz') && g.hepsiniYazar(d.satirlar),
      }];
    }),
  };
}
