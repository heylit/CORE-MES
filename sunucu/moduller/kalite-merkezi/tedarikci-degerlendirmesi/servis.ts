import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import type { KmTedarikciDurumu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { TD_MUAFIYET_ADLARI, type TdDurumu, type TdFirmaDurumu, type TdMuafiyetTuru } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdAyrintiCevabi, TdBelgeCevabi, TdCevapGovdesi, TdElleDurumGovdesi, TdListeCevabi, TdMuafiyetGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { bildirimGonder, kararMetni } from '../../bildirim/disari.ts';
import { dosyaTutamagi } from '../../dosya/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { firmaOzeti } from '../../musteri-tedarikci/disari.ts';
import { KM_DOSYA_SINIRI, KM_MODULU, tedarikciFirmasiMi } from '../kurallar.ts';
import { tedarikciFirmaSecenekleri } from '../servis.ts';
import {
  ELLE_HEDEF, TD_ILETILERI, cevapReddi, dortGozReddi, durumKorunur, eskiDurumKarsiligi, elleGecisReddi, listeSatiri, muafiyetReddi, muafiyetSonrakisi, onayKarari,
  puanla, tablodanDurum, type ElleGecis,
} from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const dosyaTutamak = dosyaTutamagi(KM_MODULU);
// Belge, değerlendirmenin kendi kaydına bağlanır; Kalite Merkezi belge kimlikleriyle karışmasın diye önekli.
const belgeKaydi = (id: number): string => `tedarikci-degerlendirmesi:${id}`;
// D4: muafiyet kanıtı firmaya bağlanır (öneri kanıttan sonra açılır; reddedilen önerinin kanıtı firmada kalır, silinmez).
const muafiyetKaydi = (firmaId: number): string => `tedarikci-muafiyeti:${firmaId}`;

// İstenen firmaların değerlendirme durumu (disari). D6'dan sonra tek kaynak durum tablosudur (eski Kalite kaydı geçiş göçüyle kopyalandı);
// satırı olmayan firma haritada yoktur ("değerlendirme yok").
export async function tedarikciDegerlendirmeDurumlari(db: Db, firmaIdler: readonly number[]): Promise<Map<number, TdFirmaDurumu>> {
  const tablo = await sorgular.durumlar(db, firmaIdler);
  const puanlar = new Map((await sorgular.sonOnayliPuanlar(db, tablo.map((d) => d.firmaId))).map((p) => [p.firmaId, Number(p.puan)]));
  return new Map(tablo.map((d) => [d.firmaId, tablodanDurum(d, puanlar.get(d.firmaId) ?? null)]));
}

// 4513 D1: değerlendirme listesi. Aktif tedarikçi firmalar, ada göre. D5: DF bitişi, belge bitişi ve uyarılar (bugünle).
export async function liste(db: Db, bugun: string = tesisGunu(Date.now())): Promise<TdListeCevabi> {
  const firmalar = await tedarikciFirmaSecenekleri(db);
  const idler = firmalar.map((f) => f.id);
  const durumlar = await tedarikciDegerlendirmeDurumlari(db, idler);
  const df = new Map((await sorgular.durumlar(db, idler)).map((d) => [d.firmaId, d.dfBitis]));
  const belge = new Map((await sorgular.belgeBitisleri(db, idler)).map((b) => [b.firmaId, b.bitis]));
  const form = new Map((await sorgular.acikFormlar(db, idler)).map((a) => [a.firmaId, { gun: tesisGunu(Date.parse(a.olusturma)), cevap: a.cevap }]));
  return {
    firmalar: firmalar.map((f) => listeSatiri(f, durumlar.get(f.id) ?? null, {
      dfBitis: df.get(f.id) ?? null, belgeBitis: belge.get(f.id) ?? null, acikForm: form.get(f.id) ?? null,
    }, bugun)),
  };
}

// D5 (KURGU Ay sonu ve DF satırı): DF süresi geçen Şartlı onaylı firma Askıda olur; gerekçe "DF süresi doldu", geçmişe girer. Durum
// satırı kişisiz olamaz: kişi, şartlı onayı yazan kişidir (sistem kişisi yok; VARSAYIM, kartta). Saatlik iş; tekrar koşu bir şey değiştirmez.
export async function dfSuresiDolanlariAskiyaAl(db: Db, bugun: string): Promise<number> {
  let n = 0;
  for (const d of await sorgular.dfSuresiDolanlar(db, bugun)) {
    const s = await sorgular.elleDurumYaz(db, d.firmaId, { durum: 'askida', gerekce: TD_ILETILERI.dfDoldu, muafiyetTuru: null, sonraki: null, kisiId: d.kisiId }, d.surum);
    if (s !== null) n += 1;
  }
  return n;
}

const sayiMi = (v: string | null): number | null => (v === null ? null : Number(v));

// 4513 D2: sicil kartı. Açık değerlendirme varsa o, yoksa son onaylanan gösterilir; geçmiş bütün değerlendirmelerdir.
export async function ayrinti(db: Db, kullanici: Kullanici, firmaId: number): Promise<TdAyrintiCevabi> {
  const firma = await firmaOzeti(db, firmaId);
  if (firma === null) throw bulunamadi(TD_ILETILERI.firma);
  const durum = (await tedarikciDegerlendirmeDurumlari(db, [firmaId])).get(firmaId) ?? null;
  const tumu = await sorgular.firmaDegerlendirmeleri(db, firmaId);
  const gosterilen = tumu.find((d) => d.asama !== 'onaylandi') ?? tumu[0] ?? null;
  const cevaplar = gosterilen === null ? [] : await sorgular.cevaplar(db, gosterilen.id);
  const yazanlar = gosterilen === null ? [] : (await sorgular.cevapYazanlar(db, gosterilen.id)).map((y) => y.kisiId);
  const durumGecmisi = await sorgular.durumGecmisi(db, firmaId);
  const kisiler = [...new Set([...yazanlar, ...durumGecmisi.map((g) => g.kisiId), ...tumu.flatMap((d) => [d.olusturanId, d.gonderenId, d.onaylayanId])])]
    .filter((k): k is number => k !== null);
  const adlar = await kisiAdlari(db, kisiler);
  const belgeler = gosterilen === null ? new Map<string, string>() : new Map((await dosyaTutamak.bagliDosyalar(db, belgeKaydi(gosterilen.id))).map((b) => [b.ozet, b.ad]));
  const ad = (id: number | null): string | null => (id === null ? null : adlar.get(id) ?? null);
  const durumSatiri = await sorgular.durumSurumu(db, firmaId);
  const muafiyetler = await sorgular.muafiyetler(db, firmaId);
  const kanitlar = new Map((await dosyaTutamak.bagliDosyalar(db, muafiyetKaydi(firmaId))).map((b) => [b.ozet, b.ad]));
  const muafAdlari = await kisiAdlari(db, [...new Set(muafiyetler.flatMap((m) => [m.onerenId, m.kararVerenId]).filter((k): k is number => k !== null))]);
  const muafAd = (id: number | null): string | null => (id === null ? null : muafAdlari.get(id) ?? null);
  return {
    firma: { id: firma.id, kod: firma.kod, ad: firma.ad },
    durum: durum?.durum ?? null, kaynak: durum?.kaynak ?? null, ilkPuan: durum?.ilkPuan ?? null, anlikPuan: durum?.anlikPuan ?? null,
    sonrakiDegerlendirme: durum?.sonrakiDegerlendirme ?? null,
    durumSurumu: durumSatiri?.surum ?? null,
    muafiyetTuru: (durumSatiri?.muafiyetTuru ?? null) as TdMuafiyetTuru | null,
    muafiyetler: muafiyetler.map((m) => ({
      id: m.id, tur: m.tur, kanit: { ozet: m.kanitKimligi, ad: kanitlar.get(m.kanitKimligi) ?? null }, bitis: m.bitis, asama: m.asama,
      oneren: muafAd(m.onerenId), oneri: m.oneri, kararVeren: muafAd(m.kararVerenId), karar: m.karar, surum: m.surum,
      onerenMi: m.onerenId === kullanici.id,
    })),
    degerlendirme: gosterilen === null ? null : {
      id: gosterilen.id, tur: gosterilen.tur, asama: gosterilen.asama, surum: gosterilen.surum,
      cevaplar: cevaplar.map(({ kisiId: _k, ...c }) => ({ ...c, belgeAdi: c.belgeKimligi === null ? null : belgeler.get(c.belgeKimligi) ?? null })),
      degerlendirenler: yazanlar.map((k) => adlar.get(k)).filter((x): x is string => x !== undefined),
      gonderen: ad(gosterilen.gonderenId), gonderim: gosterilen.gonderim, aciklama: gosterilen.aciklama,
      degerlendirenMi: gosterilen.gonderenId === kullanici.id || yazanlar.includes(kullanici.id),
    },
    durumGecmisi: durumGecmisi.map((g) => ({
      id: g.id, oncekiDurum: g.oncekiDurum as TdDurumu | null, durum: g.durum as TdDurumu, gerekce: g.gerekce, kisi: ad(g.kisiId), zaman: g.zaman,
    })),
    gecmis: tumu.map((d) => ({
      id: d.id, tur: d.tur, asama: d.asama, puan: sayiMi(d.puan), sonuc: d.sonuc, olusturma: d.olusturma, olusturan: ad(d.olusturanId),
      onaylayan: ad(d.onaylayanId), onay: d.onay,
    })),
  };
}

// Yeni değerlendirme: firmanın onaylanmış değerlendirmesi varsa "yeniden", yoksa "ilk". Açık değerlendirme varken 409.
export async function ac(db: Db, kullanici: Kullanici, firmaId: number): Promise<{ id: number; surum: number }> {
  const firma = await firmaOzeti(db, firmaId);
  if (firma === null || !tedarikciFirmasiMi(firma)) throw dogrulama(TD_ILETILERI.firma, 'firmaId');
  await listedenCikarilmadi(db, firmaId);
  const tur = (await sorgular.onaylanmisVarMi(db, firmaId)) ? 'yeniden' : 'ilk';
  const s = await sorgular.degerlendirmeAc(db, firmaId, tur, kullanici.id);
  if (s === null) throw cakisma(TD_ILETILERI.acikVar);
  return s;
}

const durumKorunuyor = async (db: Db, firmaId: number): Promise<boolean> =>
  durumKorunur((await tedarikciDegerlendirmeDurumlari(db, [firmaId])).get(firmaId)?.durum ?? null);

// Listeden çıkarılan firmada değerlendirme açılmaz, gönderilmez, onaylanmaz ve muafiyet verilmez; önce yönetici yeniden açar (409).
async function listedenCikarilmadi(db: Db, firmaId: number): Promise<void> {
  const d = await sorgular.durumKilitle(db, firmaId);
  if (d?.durum === 'listeden_cikarildi') throw cakisma(TD_ILETILERI.listedenCikarildi);
}

async function yazilabilir(db: Db, id: number, surum: number | null): Promise<sorgular.DegerlendirmeSatiri> {
  const d = await sorgular.degerlendirmeKilitle(db, id);
  if (d === null) throw bulunamadi(TD_ILETILERI.degerlendirmeYok);
  if (d.asama !== 'taslak' && d.asama !== 'geri_gonderildi') throw cakisma(TD_ILETILERI.kapali);
  if (surum !== null && d.surum !== surum) throw eskiSurum();
  return d;
}

// Cevaplar yazılır, yazan "değerlendiren" defterine girer (dört göz, D3), puan bütün cevaplardan yeniden hesaplanır.
export async function cevapKaydet(db: Db, kullanici: Kullanici, id: number, g: TdCevapGovdesi): Promise<{ surum: number; puan: number | null }> {
  const d = await yazilabilir(db, id, g.surum);
  for (const c of g.cevaplar) {
    const red = cevapReddi(c);
    if (red !== null) throw dogrulama(red, 'cevaplar');
  }
  const belgeler = [...new Set(g.cevaplar.map((c) => c.belgeKimligi).filter((b): b is string => b !== null))];
  const bagli = new Set(await dosyaTutamak.bagliOlanlar(db, belgeKaydi(id), belgeler));
  if (belgeler.some((b) => !bagli.has(b))) throw dogrulama(TD_ILETILERI.belgeYok, 'cevaplar');
  for (const c of g.cevaplar) await sorgular.cevapYaz(db, id, c, kullanici.id);
  await sorgular.cevapYazanEkle(db, id, kullanici.id);
  const p = puanla(await sorgular.cevaplar(db, id), tesisGunu(Date.now()));
  const s = await sorgular.puanYaz(db, id, p.puan, p.puan === null ? null : p.kaliteRiskli, d.surum);
  if (s === null) throw eskiSurum();
  return { surum: s.surum, puan: p.puan };
}

export async function belgeBagla(db: Db, kullanici: Kullanici, id: number, ozet: string, ad: string): Promise<TdBelgeCevabi> {
  await yazilabilir(db, id, null);
  const b = await dosyaTutamak.dosyaBagla(db, kullanici, { ozet, kayit: belgeKaydi(id), ad, belgeTuru: null }, KM_DOSYA_SINIRI);
  return { ozet: b.ozet, ad: b.ad, boyut: b.boyut, tur: b.tur };
}

export async function belgeOku(db: Db, id: number, ozet: string): Promise<IkiliCevap> {
  const akis = await dosyaTutamak.dosyaAkisi(db, belgeKaydi(id), ozet);
  if (akis === null) throw bulunamadi(TD_ILETILERI.belgeYok);
  return akis;
}

// D3: onaya gönderme. Boş soru varken reddedilir; puan gönderim anında yeniden hesaplanır. Firma durumu "Onay bekliyor" olur.
export async function gonder(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<{ surum: number }> {
  const d = await yazilabilir(db, id, surum);
  const p = puanla(await sorgular.cevaplar(db, id), tesisGunu(Date.now()));
  if (p.puan === null) throw dogrulama(TD_ILETILERI.bosVar, 'cevaplar');
  await listedenCikarilmadi(db, d.firmaId);
  await sorgular.cevapYazanEkle(db, id, kullanici.id);
  const s = await sorgular.gonder(db, id, p.puan, p.kaliteRiskli, kullanici.id, d.surum);
  if (s === null) throw eskiSurum();
  if (!(await durumKorunuyor(db, d.firmaId))) {
    await sorgular.durumYaz(db, d.firmaId, { durum: 'onay_bekliyor', sonraki: null, dfBitis: null, gerekce: null, kisiId: kullanici.id });
  }
  return s;
}

// 5046: kararın sonucu onaya gönderene ya da muafiyeti önerene; firma adı yalnız uygulama içi metindedir.
const SONUC_BASLIGI = {
  'degerlendirme-onaylandi': 'Tedarikçi değerlendirmen onaylandı', 'degerlendirme-geri-gonderildi': 'Tedarikçi değerlendirmen geri gönderildi',
  'muafiyet-onaylandi': 'Muafiyet önerin onaylandı', 'muafiyet-reddedildi': 'Muafiyet önerin reddedildi',
} as const;
async function sonucuBildir(db: Db, kullanici: Kullanici, olay: keyof typeof SONUC_BASLIGI, g: { id: number; firmaId: number; isteyenId: number | null; neden: string | null }): Promise<void> {
  if (g.isteyenId === null) return;
  await bildirimGonder(db, {
    tur: `kalite-merkezi.${olay}`, kayitNo: null, baslik: SONUC_BASLIGI[olay], metin: kararMetni((await firmaOzeti(db, g.firmaId))?.ad ?? null, g.neden),
    yol: '/kalite-merkezi/tedarikciler', kaynakKimlik: String(g.id), kisiler: [g.isteyenId], haric: kullanici.id,
  });
}

async function onayBekleyen(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<sorgular.DegerlendirmeSatiri> {
  const d = await sorgular.degerlendirmeKilitle(db, id);
  if (d === null) throw bulunamadi(TD_ILETILERI.degerlendirmeYok);
  if (d.asama !== 'onay_bekliyor') throw cakisma(TD_ILETILERI.onayBeklemiyor);
  if (d.surum !== surum) throw eskiSurum();
  const yazanlar = (await sorgular.cevapYazanlar(db, id)).map((y) => y.kisiId);
  if (dortGozReddi(kullanici.id, d.gonderenId, yazanlar)) throw yetkiYok(TD_ILETILERI.dortGoz);
  await listedenCikarilmadi(db, d.firmaId);
  return d;
}

// D3: Kalite onayı (dört göz). Puan onay günüyle yeniden hesaplanır (belge bu arada bittiyse Hayır sayılır); durum ve tarihler puandan.
export async function onayla(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<{ surum: number }> {
  const d = await onayBekleyen(db, kullanici, id, surum);
  const bugun = tesisGunu(Date.now());
  const p = puanla(await sorgular.cevaplar(db, id), bugun);
  if (p.puan === null) throw dogrulama(TD_ILETILERI.bosVar, 'cevaplar');
  const k = onayKarari(p.puan, p.kaliteRiskli, bugun);
  const s = await sorgular.onayla(db, id, { puan: p.puan, kaliteRiskli: p.kaliteRiskli, sonuc: k.sonuc, kisiId: kullanici.id }, d.surum);
  if (s === null) throw eskiSurum();
  await sorgular.durumYaz(db, d.firmaId, { durum: k.sonuc, sonraki: k.sonraki, dfBitis: k.dfBitis, gerekce: null, kisiId: kullanici.id });
  await sonucuBildir(db, kullanici, 'degerlendirme-onaylandi', { id, firmaId: d.firmaId, isteyenId: d.gonderenId, neden: null });
  return s;
}

// D3: Kalite gerekçeyle geri gönderir; değerlendirme yeniden yazılabilir, firma durumu "Aday"a döner.
export async function geriGonder(db: Db, kullanici: Kullanici, id: number, surum: number, gerekce: string): Promise<{ surum: number }> {
  const d = await onayBekleyen(db, kullanici, id, surum);
  const s = await sorgular.geriGonder(db, id, gerekce, d.surum);
  if (s === null) throw eskiSurum();
  if (!(await durumKorunuyor(db, d.firmaId))) await sorgular.durumYaz(db, d.firmaId, { durum: 'aday', sonraki: null, dfBitis: null, gerekce, kisiId: kullanici.id });
  await sonucuBildir(db, kullanici, 'degerlendirme-geri-gonderildi', { id, firmaId: d.firmaId, isteyenId: d.gonderenId, neden: gerekce });
  return s;
}

// D4: firma muafiyet kanıtı yükleme ve okuma. Kanıt yüklemek öneri açmaz; öneri kanıt özetini adıyla verir.
export async function muafiyetBelgesiBagla(db: Db, kullanici: Kullanici, firmaId: number, ozet: string, ad: string): Promise<TdBelgeCevabi> {
  const firma = await firmaOzeti(db, firmaId);
  if (firma === null || !tedarikciFirmasiMi(firma)) throw dogrulama(TD_ILETILERI.firma, 'firmaId');
  const b = await dosyaTutamak.dosyaBagla(db, kullanici, { ozet, kayit: muafiyetKaydi(firmaId), ad, belgeTuru: null }, KM_DOSYA_SINIRI);
  return { ozet: b.ozet, ad: b.ad, boyut: b.boyut, tur: b.tur };
}

export async function muafiyetBelgesiOku(db: Db, firmaId: number, ozet: string): Promise<IkiliCevap> {
  const akis = await dosyaTutamak.dosyaAkisi(db, muafiyetKaydi(firmaId), ozet);
  if (akis === null) throw bulunamadi(TD_ILETILERI.kanitYok);
  return akis;
}

// D4: satın alma muafiyet önerir (kanıtlı; EYDEP bitişli). Firma başına tek açık öneri.
export async function muafiyetOner(db: Db, kullanici: Kullanici, firmaId: number, g: TdMuafiyetGovdesi): Promise<{ id: number; surum: number }> {
  const firma = await firmaOzeti(db, firmaId);
  if (firma === null || !tedarikciFirmasiMi(firma)) throw dogrulama(TD_ILETILERI.firma, 'firmaId');
  const red = muafiyetReddi(g.tur, g.bitis, tesisGunu(Date.now()));
  if (red !== null) throw dogrulama(red, 'bitis');
  const bagli = await dosyaTutamak.bagliOlanlar(db, muafiyetKaydi(firmaId), [g.kanitOzeti]);
  if (bagli.length === 0) throw dogrulama(TD_ILETILERI.kanitYok, 'kanitOzeti');
  await listedenCikarilmadi(db, firmaId);
  if (await sorgular.acikMuafiyetVarMi(db, firmaId)) throw cakisma(TD_ILETILERI.muafiyetAcik);
  return sorgular.muafiyetOner(db, { firmaId, tur: g.tur, kanitKimligi: g.kanitOzeti, bitis: g.bitis, onerenId: kullanici.id });
}

// D4: Kalite muafiyeti onaylar ya da reddeder; öneren karar veremez (dört göz, yönetici dahil). Onayda firma Onaylı ve muafiyet türü
// yazılı olur; sonraki değerlendirme türden (TDK-10).
export async function muafiyetKarari(db: Db, kullanici: Kullanici, id: number, surum: number, karar: 'onayla' | 'reddet'): Promise<{ surum: number }> {
  const m = await sorgular.muafiyetKilitle(db, id);
  if (m === null) throw bulunamadi(TD_ILETILERI.muafiyetYok);
  if (m.asama !== 'oneri') throw cakisma(TD_ILETILERI.muafiyetKapali);
  if (m.surum !== surum) throw eskiSurum();
  if (m.onerenId === kullanici.id) throw yetkiYok(TD_ILETILERI.muafiyetDortGoz);
  if (karar === 'onayla') {
    const bugun = tesisGunu(Date.now());
    const red = muafiyetReddi(m.tur, m.bitis, bugun);
    if (red !== null) throw dogrulama(red, 'bitis');
    await listedenCikarilmadi(db, m.firmaId);
    const simdiki = await sorgular.durumSurumu(db, m.firmaId);
    const yazildi = await sorgular.elleDurumYaz(db, m.firmaId, {
      durum: 'onayli', gerekce: `Muafiyet: ${TD_MUAFIYET_ADLARI[m.tur]}`, muafiyetTuru: m.tur, sonraki: muafiyetSonrakisi(m.tur, m.bitis, bugun), kisiId: kullanici.id,
    }, simdiki?.surum ?? null);
    if (yazildi === null) throw eskiSurum();
  }
  const s = await sorgular.muafiyetKarar(db, id, karar === 'onayla' ? 'onaylandi' : 'reddedildi', kullanici.id, m.surum);
  if (s === null) throw eskiSurum();
  await sonucuBildir(db, kullanici, karar === 'onayla' ? 'muafiyet-onaylandi' : 'muafiyet-reddedildi', { id, firmaId: m.firmaId, isteyenId: m.onerenId, neden: null });
  return s;
}

// D4: askıya alma, listeden çıkarma (Kalite) ve yeniden açma (yönetici); hepsi gerekçeli, geçmişe girer, silme yok. Yeniden açılan firma
// Aday olur ve açık değerlendirmesi yoksa yeni "ilk" değerlendirme kaydı açılır (eski kayıt yeniden kullanılmaz).
export async function elleDurum(db: Db, kullanici: Kullanici, firmaId: number, gecis: ElleGecis, g: TdElleDurumGovdesi): Promise<{ surum: number }> {
  const firma = await firmaOzeti(db, firmaId);
  if (firma === null) throw bulunamadi(TD_ILETILERI.firma);
  const simdiki = (await tedarikciDegerlendirmeDurumlari(db, [firmaId])).get(firmaId)?.durum ?? null;
  const red = elleGecisReddi(gecis, simdiki);
  if (red !== null) throw cakisma(red);
  const s = await sorgular.elleDurumYaz(db, firmaId, {
    durum: ELLE_HEDEF[gecis], gerekce: g.gerekce, muafiyetTuru: null, sonraki: null, kisiId: kullanici.id,
  }, g.surum);
  if (s === null) throw eskiSurum();
  if (gecis === 'yeniden_ac') await sorgular.degerlendirmeAc(db, firmaId, 'ilk', kullanici.id);
  return s;
}

// D6 (KMK-2'nin yeni kaynağı): siparişi kapalı durumdaki firmanın askı tarihi = durumun yazıldığı an. Kategori kararları bu firmada onaysız.
export async function firmaAskilari(db: Db, firmaIdler: readonly number[]): Promise<Map<number, string>> {
  return new Map((await sorgular.kapaliDurumlar(db, firmaIdler)).map((d) => [d.firmaId, d.zaman]));
}

// D6: eski tipte (dört değer) firma durumu; kaynak değerlendirme durumudur. Karşılığı olmayan (kapsam dışı) ve durumu olmayan firma yok.
export async function eskiTipDurumlar(db: Db, firmaIdler: readonly number[]): Promise<Map<number, KmTedarikciDurumu>> {
  const sonuc = new Map<number, KmTedarikciDurumu>();
  for (const [id, d] of await tedarikciDegerlendirmeDurumlari(db, firmaIdler)) {
    const e = eskiDurumKarsiligi(d.durum);
    if (e !== null) sonuc.set(id, e);
  }
  return sonuc;
}
