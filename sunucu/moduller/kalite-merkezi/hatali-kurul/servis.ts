import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { HATALI_KOK_NEDEN_ADLARI, type FormKurulu } from '#paylasilan/hatali-formu.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { KmHataliKararCevabi, KmHataliKararYazisi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { HATALI_KURUL_BIRIM_ADLARI, HATALI_KURUL_ISLEMLERI, HATALI_KURUL_YERINE, eksikBirakir, sokmeUyarisi } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import type { KurulKipi } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import type { KmHataliKurulu, KmKurulImzaCevabi, KmKurulImzaYazisi, KmKurullarCevabi } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import type { HataliKarari, HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { kisiAdlari, kisilerinVerilenIslemleri, rollerdekiKisiler, rollerVeBayraklari } from '../../kisiler/disari.ts';
import { emirDurumlari, hataliKarariKurulaHazirla, hataliKaydi, hataliKaydiKilitle, hataliKayitlari, imzadakiOneriyiKapat, kurulKarariniDenetle, onaylananKarariUygula, reworkOnayaDusur, reworkOner, type ReworkOnerisiSatiri, type EmirIptalOlayi, type HataliKurulBeklemesi } from '../../uretim-emirleri/disari.ts';
import { dosyaOku, hataliIncelemeEkle, hataliKarari, hataliNcrYaz, hurdaNcrsiniKapat, incelemeKaynaklari } from '../servis.ts';
import { imzaGorevleriniEsitle, imzaGorevleriniKapat, redGoreviniKapat, onayiBildir, redKabuluIste, retiBildir, telafiyiBildir } from './gorevler.ts';
import {
  KURUL_AYARLARI, KURUL_ILETILERI, hataliImzaEngeli, hataliImzaGerekceIster, hataliKurulDurumu, hataliKurulHakki, hataliKurulSonucu, redKabulEdenler,
  type HataliKurulBirimDurumu, type HataliKurulKisisi,
} from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { KurulImzasi, KurulKaydi } from './sorgular.ts';

const BUTUN_KURULLARI_GORENLER = ['kalite-merkezi.oku', 'kalite-merkezi.onayla'] as const satisfies readonly Islem[];
const I = HATALI_KURUL_ISLEMLERI;
const TELAFI_ISLEMI = 'uretim-emirleri.emir-ac' satisfies Islem;
export const KURUL_IMZACILARI = [HATALI_KURUL_YERINE, I.kalite, I.uretim, I['satin-alma'], I.cam, I['kalite-yonetim'], I['genel-mudur']] as const satisfies readonly Islem[];
export const KURUL_OKUYANLAR = [...BUTUN_KURULLARI_GORENLER, ...KURUL_IMZACILARI] as const;

// Bayraklı rolün "bütün işlemler"i birim yetkisi sayılmaz; yöneticide yalnız yerine imza işlemi vardır.
async function kurulKisileri(db: Db): Promise<HataliKurulKisisi[]> {
  const yoneticiler = new Set(await rollerdekiKisiler(db, (await rollerVeBayraklari(db)).filter((r) => r.yonetici).map((r) => r.id)));
  return [...await kisilerinVerilenIslemleri(db)].map(([id, islemler]) => ({
    id, sistemYoneticisi: yoneticiler.has(id), islemler: yoneticiler.has(id) ? [...islemler, HATALI_KURUL_YERINE] : islemler,
  }));
}
const girdisi = (k: KurulKaydi, imzalar: readonly KurulImzasi[], kisiler: readonly HataliKurulKisisi[]) => ({
  ciddiyet: k.ciddiyet, acik: k.hal === 'bekliyor', yazanKisiId: k.yazanKisiId, imzalar: imzalar.filter((i) => i.kurulId === k.id), kisiler,
});
const redBekliyorMu = (k: KurulKaydi): boolean => k.cozulmemis && k.hal === 'reddedildi';

const BOS_IS = { sartnameId: null, operasyonTipiId: null, aciklama: null };
// 5453: rework uygulanmaz, planlamaya önerilir. Bugünkü bütün retlerden geçer, kısmi adet hemen ayrılır; uygunsuzluk kaydını onay yazar.
async function reworkOnerisi(db: Db, kullanici: Kullanici, kayitId: number, g: KmHataliKararYazisi, kurulSonra: boolean): Promise<KmHataliKararCevabi> {
  if (!islemVarMi(kullanici, 'kalite-merkezi.yaz')) throw yetkiYok();
  const { kayit, kalan } = await hataliKarariKurulaHazirla(db, kullanici, kayitId, { karar: g.karar, not: g.not ?? null, ncrKimlik: g.ncrKimlik, adet: g.adet, beklenenAdet: g.beklenenAdet });
  if (g.inceleme !== undefined) await hataliIncelemeEkle(db, kullanici.id, kayitId, g.inceleme);
  const oneri = await reworkOner(db, {
    ...(g.onerilenIs ?? BOS_IS), hataliKaydiId: kayit.id, ciddiyet: g.ciddiyet, not: g.not ?? null, ncrKimlik: g.ncrKimlik, ncrNo: g.ncrNo ?? null, kurulSonra, onerenKisiId: kullanici.id,
  }, 'bekliyor');
  return { kayit: { ...kayit, oneri }, uyari: null, ncrNo: null, kalan, kurul: null, oneri };
}

// Planlama öneriyi onayladı (kablolama): kararın uygunsuzluk kaydı öneren adına yazılır, Geç kipindeki kurul şimdi imzaya açılır.
export async function reworkUygulandi(db: Db, o: ReworkOnerisiSatiri, kayit: HataliKaydiOzeti): Promise<void> {
  const yazan: Kullanici = { id: o.onerenKisiId, ad: (await kisiAdlari(db, [o.onerenKisiId])).get(o.onerenKisiId) ?? '', islemler: [] };
  await hataliNcrYaz(db, yazan, kayit, { karar: 'rework', ciddiyet: o.ciddiyet, not: o.not, ncrNo: o.ncrNo, ncrKimlik: o.ncrKimlik, acikKalsin: false });
  if (!o.kurulSonra || (o.ciddiyet !== 'Majör' && o.ciddiyet !== 'Kritik')) return;
  await kuruluBaslat(db, await sorgular.kurulEkle(db, {
    hataliId: kayit.id, ciddiyet: o.ciddiyet, karar: 'rework', not: o.not, ncrKimlik: o.ncrKimlik, ncrNo: o.ncrNo, kip: 'gec', yazanKisiId: o.onerenKisiId,
  }), kayit);
}

// 4877: minörde karar hemen uygulanır (rework önerilir). Majör ve kritikte kurul açılır: Durdur ve Uyar'da karar yazılır ama uygulanmaz, Geç'te hemen uygulanır.
export async function kararVer(db: Db, kullanici: Kullanici, kayitId: number, g: KmHataliKararYazisi): Promise<KmHataliKararCevabi> {
  if (g.karar !== 'rework' && g.onerilenIs !== undefined) throw dogrulama('Önerilen iş yalnız Rework kararında yazılır.', 'onerilenIs');
  if (g.ciddiyet === 'Minör') return g.karar === 'rework' ? reworkOnerisi(db, kullanici, kayitId, g, false) : hataliKarari(db, kullanici, kayitId, g);
  const kip = (await sistemAyariOku(db, KURUL_AYARLARI[g.karar])) as KurulKipi;
  const { ciddiyet } = g;
  const ac = (hataliId: number) => sorgular.kurulEkle(db, {
    hataliId, ciddiyet, karar: g.karar, not: g.not ?? null, ncrKimlik: g.ncrKimlik, ncrNo: g.ncrNo ?? null, kip, yazanKisiId: kullanici.id,
  });
  if (kip === 'gec') {
    if (g.karar === 'rework') return reworkOnerisi(db, kullanici, kayitId, g, true);
    const sonuc = await hataliKarari(db, kullanici, kayitId, g, true);
    return { ...sonuc, kurul: await kuruluBaslat(db, await ac(sonuc.kayit.id), sonuc.kayit) };
  }
  // Uygunsuzluk kaydını son imza yazar; onu yazabilme yetkisi karar yazılırken aranır.
  if (!islemVarMi(kullanici, 'kalite-merkezi.yaz')) throw yetkiYok();
  const { kayit, kalan } = await hataliKarariKurulaHazirla(db, kullanici, kayitId, { karar: g.karar, not: g.not ?? null, ncrKimlik: g.ncrKimlik, adet: g.adet, beklenenAdet: g.beklenenAdet });
  if (g.inceleme !== undefined) await hataliIncelemeEkle(db, kullanici.id, kayitId, g.inceleme);
  if (g.karar === 'rework') {
    await reworkOner(db, {
      ...(g.onerilenIs ?? BOS_IS), hataliKaydiId: kayit.id, ciddiyet, not: g.not ?? null, ncrKimlik: g.ncrKimlik, ncrNo: g.ncrNo ?? null, kurulSonra: false, onerenKisiId: kullanici.id,
    }, 'imzada');
  }
  const kurul = await kuruluBaslat(db, await ac(kayit.id), kayit);
  return { kayit: { ...kayit, kurul: { karar: g.karar, ciddiyet } }, uyari: null, ncrNo: null, kalan, kurul };
}

// Kararı yazan kalite kontrol birimindense yazması o birimin imzasıdır.
async function kuruluBaslat(db: Db, kurulId: number, h: HataliKaydiOzeti): Promise<{ id: number; bekleyenler: string[] }> {
  const k = (await sorgular.kurulBul(db, kurulId))!;
  const kisiler = await kurulKisileri(db);
  if (kisiler.some((x) => x.id === k.yazanKisiId && x.islemler.includes(HATALI_KURUL_ISLEMLERI.kalite))) {
    await sorgular.kurulImzasiEkle(db, k.id, { birim: 'kalite', karar: 'onay', kisiId: k.yazanKisiId, aciklama: null, yerine: false });
  }
  const satirlar = hataliKurulDurumu(girdisi(k, await sorgular.kurulImzalari(db, [k.id]), kisiler));
  await imzaGorevleriniEsitle(db, k, h, [], satirlar);
  return { id: k.id, bekleyenler: satirlar.filter((s) => s.hal !== 'uygun').map((s) => HATALI_KURUL_BIRIM_ADLARI[s.birim]) };
}

// Kilit sırası kararla aynıdır: üst emir, hedef emir, hatalı kayıt, kurul. Kişiler ve imzalar kilitten sonra okunur.
async function kilitliKurul(db: Db, kurulId: number): Promise<{ k: KurulKaydi; h: HataliKaydiOzeti; kisiler: HataliKurulKisisi[]; imzalar: KurulImzasi[] }> {
  const ilk = await sorgular.kurulBul(db, kurulId);
  if (ilk === null) throw bulunamadi(KURUL_ILETILERI.yok);
  await hataliKaydiKilitle(db, ilk.hataliId);
  const k = (await sorgular.kurulKilitle(db, kurulId))!;
  return { k, h: (await hataliKaydi(db, k.hataliId))!, kisiler: await kurulKisileri(db), imzalar: await sorgular.kurulImzalari(db, [k.id]) };
}

export async function imzala(db: Db, kullanici: Kullanici, kurulId: number, g: KmKurulImzaYazisi): Promise<KmKurulImzaCevabi> {
  const { k, h, kisiler, imzalar } = await kilitliKurul(db, kurulId);
  const girdi = girdisi(k, imzalar, kisiler);
  const engel = hataliImzaEngeli(girdi, g.birim, kisiler.find((x) => x.id === kullanici.id) ?? { id: kullanici.id, sistemYoneticisi: false, islemler: [] });
  if (engel !== null) throw engel.tur === 'cakisma' ? cakisma(engel.ileti) : yetkiYok(engel.ileti);
  const once = hataliKurulDurumu(girdi);
  const yerine = once.some((s) => s.birim === g.birim && s.yerineImzalayanlar.includes(kullanici.id));
  if (g.aciklama === null && hataliImzaGerekceIster(g.karar, yerine)) throw dogrulama(g.karar === 'ret' ? KURUL_ILETILERI.redGerekcesi : KURUL_ILETILERI.yerineGerekcesi, 'aciklama');
  if (g.karar === 'onay' && k.kip !== 'gec') await kurulKarariniDenetle(db, h.id, k.karar);
  await sorgular.kurulImzasiEkle(db, k.id, { birim: g.birim, karar: g.karar, kisiId: kullanici.id, aciklama: g.aciklama, yerine });
  const yeniImzalar = await sorgular.kurulImzalari(db, [k.id]);
  const sonuc = hataliKurulSonucu(k.ciddiyet, yeniImzalar);
  if (sonuc === null) {
    await imzaGorevleriniEsitle(db, k, h, once, hataliKurulDurumu(girdisi(k, yeniImzalar, kisiler)));
    return { hal: 'bekliyor', uyari: null, telafiEmriId: null };
  }
  await imzaGorevleriniKapat(db, k);
  await sorgular.kurulKapat(db, k.id, { hal: sonuc, kisiId: kullanici.id, gerekce: sonuc === 'reddedildi' ? g.aciklama : null });
  if (sonuc === 'reddedildi') {
    await reddet(db, k, h, kullanici.id, g.aciklama!, kisiler);
    return { hal: 'reddedildi', uyari: null, telafiEmriId: null };
  }
  const uyari = await uygula(db, k, h);
  // Geç'te karar yazılırken uygulandı; telafi o anda önerildi.
  const telafiEmriId = k.kip !== 'gec' && eksikBirakir(k.karar) ? h.uretimEmri.id : null;
  const yazan = kisiler.find((x) => x.id === k.yazanKisiId);
  const yazanAcar = yazan !== undefined && (yazan.sistemYoneticisi || yazan.islemler.includes(TELAFI_ISLEMI));
  await onayiBildir(db, k, h, uyari, yazanAcar && telafiEmriId !== null, kullanici.id);
  return { hal: 'onaylandi', uyari, telafiEmriId: islemVarMi(kullanici, TELAFI_ISLEMI) ? telafiEmriId : null };
}

async function reddet(db: Db, k: KurulKaydi, h: HataliKaydiOzeti, reddeden: number, neden: string, kisiler: readonly HataliKurulKisisi[]): Promise<void> {
  if (k.kip === 'gec') await redKabuluIste(db, k, h, neden, redKabulEdenler({ ...k, reddedenKisiId: reddeden, kisiler }));
  else {
    await imzadakiOneriyiKapat(db, h.id, { durum: 'dustu', kisiId: reddeden, neden });
    await telafiyiBildir(db, k, h);
  }
  await retiBildir(db, k, h, neden, reddeden);
}

// Son imza kararı, yazan adına ve bu anın tarihiyle uygular; uygulama reddedilirse imza da geri alınır. Geç'te karar uygulanmıştır: yalnız imzalar
// bitene dek açık tutulan hurda kaydı kapanır.
async function uygula(db: Db, k: KurulKaydi, h: HataliKaydiOzeti): Promise<string | null> {
  const yazan: Kullanici = { id: k.yazanKisiId, ad: (await kisiAdlari(db, [k.yazanKisiId])).get(k.yazanKisiId) ?? '', islemler: [] };
  if (k.kip === 'gec') {
    if (k.karar === 'hurda') await hurdaNcrsiniKapat(db, yazan, k.ncrKimlik);
    return null;
  }
  if (k.karar === 'rework') {
    await reworkOnayaDusur(db, { hataliKaydiId: h.id, ciddiyet: k.ciddiyet, not: k.not, ncrKimlik: k.ncrKimlik, ncrNo: k.ncrNo, kurulSonra: false, onerenKisiId: k.yazanKisiId });
    return 'Rework planlamanın onayına düştü.';
  }
  const sonuc = await onaylananKarariUygula(db, k.yazanKisiId, h.id, { karar: k.karar, not: k.not, ncrKimlik: k.ncrKimlik });
  await hataliNcrYaz(db, yazan, sonuc.kayit, { karar: k.karar, ciddiyet: k.ciddiyet, not: k.not, ncrNo: k.ncrNo, ncrKimlik: k.ncrKimlik, acikKalsin: false });
  // Bölünen partinin ayrılan parçası yeni etiket alır.
  return [h.bolunenKayitId == null ? sokmeUyarisi(k.karar) : null, sonuc.uyari].filter((u) => u !== null).join(' · ') || null;
}

export async function geriCek(db: Db, kullanici: Kullanici, kurulId: number, gerekce: string): Promise<{ tamam: true }> {
  const { k, h } = await kilitliKurul(db, kurulId);
  if (k.kip === 'gec') throw cakisma(KURUL_ILETILERI.gecGeriCekilmez);
  if (k.hal !== 'bekliyor') throw cakisma(KURUL_ILETILERI.kapandi);
  await sorgular.kurulKapat(db, k.id, { hal: 'geri_cekildi', kisiId: kullanici.id, gerekce });
  await imzadakiOneriyiKapat(db, h.id, { durum: 'geri_cekildi', kisiId: kullanici.id, neden: gerekce });
  await imzaGorevleriniKapat(db, k);
  await telafiyiBildir(db, k, h);
  return { tamam: true };
}

export async function reddiKabulEt(db: Db, kullanici: Kullanici, kurulId: number, gerekce: string): Promise<{ tamam: true }> {
  const { k, kisiler } = await kilitliKurul(db, kurulId);
  if (!redBekliyorMu(k)) throw cakisma(KURUL_ILETILERI.redYok);
  if (!redKabulEdenler({ ...k, reddedenKisiId: k.kapatanKisiId, kisiler }).includes(kullanici.id)) throw yetkiYok(KURUL_ILETILERI.redKabulYetkisi);
  await sorgular.redKabulYaz(db, k.id, { kisiId: kullanici.id, gerekce });
  await redGoreviniKapat(db, k.id);
  return { tamam: true };
}

// Kalite Merkezi'ni görmeyen imzacı yalnız kendisinden imza ya da kabul bekleyen ve kendisinin imzaladığı kurulu görür.
async function gorunenler(db: Db, kullanici: Kullanici, kurullar: readonly KurulKaydi[]): Promise<KmHataliKurulu[]> {
  if (kurullar.length === 0) return [];
  const kisiler = await kurulKisileri(db);
  const imzalar = await sorgular.kurulImzalari(db, kurullar.map((k) => k.id));
  const hepsi = BUTUN_KURULLARI_GORENLER.some((i) => islemVarMi(kullanici, i));
  const secilen = kurullar.flatMap((k) => {
    const girdi = girdisi(k, imzalar, kisiler);
    const satirlar = hataliKurulDurumu(girdi);
    const hakkim = hataliKurulHakki(satirlar, kullanici.id);
    const redKabulEdebilir = redBekliyorMu(k) && redKabulEdenler({ ...k, reddedenKisiId: k.kapatanKisiId, kisiler }).includes(kullanici.id);
    return hepsi || hakkim !== null || redKabulEdebilir || girdi.imzalar.some((i) => i.kisiId === kullanici.id) ? [{ k, satirlar, hakkim, redKabulEdebilir, imzalar: girdi.imzalar }] : [];
  });
  const adlar = await kisiAdlari(db, secilen.flatMap(({ k, imzalar: l }) => [k.yazanKisiId, k.kapatanKisiId, k.kabulKisiId, ...l.map((i) => i.kisiId)].filter((x) => x !== null)));
  const ad = (id: number): string => adlar.get(id) ?? '';
  const sonuc: KmHataliKurulu[] = [];
  for (const { k, satirlar, hakkim, redKabulEdebilir, imzalar: l } of secilen) {
    const h = await hataliKaydi(db, k.hataliId);
    if (h !== null) sonuc.push(await kurulCevabi(db, kullanici, k, h, satirlar, l, ad, { hakkim, redKabulEdebilir }));
  }
  return sonuc;
}

const imzaSatirlari = (satirlar: readonly HataliKurulBirimDurumu[], imzalar: readonly KurulImzasi[], ad: (id: number) => string): KmHataliKurulu['satirlar'] => satirlar.map((s) => {
  const i = imzalar.find((x) => x.birim === s.birim);
  return { birim: s.birim, onay: s.onay, hal: s.hal, imza: i === undefined ? null : { kisi: ad(i.kisiId), zaman: i.zaman, aciklama: i.aciklama, yerine: i.yerine } };
});

// Yazdırılan formun kurulu: imza bekleyen ya da uygulanmış kararınki; geri çekilen ve uygulanmadan reddedilen basılmaz.
export async function formKurulu(db: Db, hataliId: number, kararli: boolean): Promise<FormKurulu | null> {
  const k = (await sorgular.hatalininKurullari(db, hataliId)).at(-1);
  if (k === undefined || k.hal === 'geri_cekildi' || (k.hal !== 'bekliyor' && !kararli)) return null;
  const imzalar = await sorgular.kurulImzalari(db, [k.id]);
  const adlar = await kisiAdlari(db, [k.yazanKisiId, ...imzalar.map((i) => i.kisiId)]);
  const ad = (id: number): string => adlar.get(id) ?? '';
  return { karar: k.karar, ciddiyet: k.ciddiyet, gerekce: k.not, yazan: ad(k.yazanKisiId), zaman: k.yazildi, satirlar: imzaSatirlari(hataliKurulDurumu({ ...girdisi(k, imzalar, []), acik: false }), imzalar, ad) };
}

const kanitKayitlari = (h: HataliKaydiOzeti): number[] => (h.bolunenKayitId == null ? [h.id] : [h.bolunenKayitId, h.id]);

async function kurulCevabi(
  db: Db, kullanici: Kullanici, k: KurulKaydi, h: HataliKaydiOzeti, satirlar: readonly HataliKurulBirimDurumu[], imzalar: readonly KurulImzasi[], ad: (id: number) => string,
  haklar: Pick<KmHataliKurulu, 'hakkim' | 'redKabulEdebilir'>,
): Promise<KmHataliKurulu> {
  const gorur = BUTUN_KURULLARI_GORENLER.some((i) => islemVarMi(kullanici, i));
  const inceleme = await sorgular.kurulIncelemesi(db, (await incelemeKaynaklari(db, [h]))[0]!, k.yazildi);
  return {
    id: k.id, hataliId: h.id, ...(gorur ? { ncrKimlik: k.ncrKimlik } : {}), hal: k.hal, kip: k.kip, emirNo: h.uretimEmri.emirNo, opNo: h.isEmri.opNo, opAd: h.isEmri.ad, parcaNo: h.uretimEmri.parcaNo, parcaAd: h.uretimEmri.parcaAd,
    adet: h.adet, neden: h.hurdaNedeni.ad, lot: gorur ? h.lot?.karantina ?? null : null,
    inceleme: inceleme === null ? null : [inceleme.kokNeden === null ? null : HATALI_KOK_NEDEN_ADLARI[inceleme.kokNeden], inceleme.bulgu].filter((x) => x !== null).join(': ') || null,
    dosyalar: await sorgular.kurulDosyalari(db, kanitKayitlari(h), k.yazildi),
    karar: k.karar, ciddiyet: k.ciddiyet, gerekce: k.not, yazan: ad(k.yazanKisiId), zaman: k.yazildi,
    satirlar: imzaSatirlari(satirlar, imzalar, ad),
    ...haklar, geriCekebilir: k.hal === 'bekliyor' && k.kip !== 'gec' && islemVarMi(kullanici, 'kalite-merkezi.onayla'),
    kapanis: k.kapandi === null ? null : { kisi: ad(k.kapatanKisiId!), zaman: k.kapandi, gerekce: k.kapanisGerekcesi },
    redKabulu: k.kabulZamani === null ? null : { kisi: ad(k.kabulKisiId!), zaman: k.kabulZamani, gerekce: k.kabulGerekcesi! }, redBekliyor: redBekliyorMu(k),
  };
}

export async function kurullar(db: Db, kullanici: Kullanici, hataliId: number | undefined): Promise<KmKurullarCevabi> {
  return { kurullar: await gorunenler(db, kullanici, hataliId === undefined ? await sorgular.acikKurullar(db) : await sorgular.hatalininKurullari(db, hataliId)) };
}
export async function kurulOku(db: Db, kullanici: Kullanici, kurulId: number): Promise<KmHataliKurulu> {
  const k = await sorgular.kurulBul(db, kurulId);
  const [gorunen] = k === null ? [] : await gorunenler(db, kullanici, [k]);
  if (gorunen === undefined) throw bulunamadi(KURUL_ILETILERI.yok);
  return gorunen;
}
export async function kurulDosyasi(db: Db, kullanici: Kullanici, kurulId: number, kimlik: string): Promise<IkiliCevap> {
  if (!(await kurulOku(db, kullanici, kurulId)).dosyalar.some((d) => d.kimlik === kimlik)) throw bulunamadi(KURUL_ILETILERI.dosyaYok);
  return dosyaOku(db, kimlik);
}

// Üretim emirlerinin sorduğu: hangi hatalı kaydın kararı imza bekliyor (kablolama).
export async function kurulBeklemeleri(db: Db, hataliIdler: readonly number[]): Promise<Map<number, HataliKurulBeklemesi>> {
  return new Map((await sorgular.karariBekleyenler(db, hataliIdler)).map((x) => [x.hataliId, { karar: x.karar, ciddiyet: x.ciddiyet, durdur: x.kip === 'durdur' }]));
}

// Üretim emirlerinin karar uygularken sorduğu: kaydın son kurulu onaylandıysa kararı (kablolama).
export async function onayliKurulKarari(db: Db, hataliId: number): Promise<HataliKarari | null> {
  const k = (await sorgular.hatalininKurullari(db, hataliId)).at(-1);
  return k?.hal === 'onaylandi' ? k.karar : null;
}

// Üretim emirlerinin operatör iptalinde sorduğu: kaydın reddedilmiş kurulu var mı (kablolama).
export const kurulReddi = async (db: Db, hataliId: number): Promise<boolean> => (await sorgular.hatalininKurullari(db, hataliId)).some((k) => k.hal === 'reddedildi');

// Emir iptal edildi: uygulanamayacak kararın imza görevleri kalkar, kurul geri çekilene dek durur. Arşive alınan emirde rework dışındaki karar
// bugünkü gibi uygulanır (kök de iptaldir), imzası beklenir; yalnız hatalı parçanın kolu iptal edilmişse hiçbir karar uygulanamaz.
export async function emirIptalKurulGorevleri(db: Db, olay: EmirIptalOlayi): Promise<void> {
  const kokler = new Map((await hataliKayitlari(db, { acik: true, emirId: olay.uretimEmriId })).map((h) => [h.id, h.uretimEmri.id]));
  if (kokler.size === 0) return;
  const durumlar = await emirDurumlari(db, [...kokler.values()]);
  for (const k of await sorgular.acikKurullar(db)) {
    const kok = kokler.get(k.hataliId);
    if (kok === undefined || k.hal !== 'bekliyor' || k.kip === 'gec') continue;
    if (k.karar === 'rework' || durumlar.get(kok) !== 'iptal') await imzaGorevleriniKapat(db, k);
  }
}
