import { sistemAyariOku } from '../moduller/ayarlar/disari.ts';
import { bildirimGonder } from '../moduller/bildirim/disari.ts';
import { cizimdekiYerler, kaydaBagliBelgeler, kayitAramaKaynaklari as cizimAramasi } from '../moduller/belge-merkezi/disari.ts';
import { gkkOrtakDosyayaYaz } from '../moduller/kalite-merkezi/disari.ts';
import { kayitAramaKaynaklari as malzemeAramasi } from '../moduller/malzemeler/disari.ts';
import { firmaAra, firmaOzetleri, kayitAramaKaynaklari as firmaAramasi, tumFirmalar } from '../moduller/musteri-tedarikci/disari.ts';
import * as ortakDosyalar from '../moduller/ortak-dosyalar/disari.ts';
import * as plan from '../moduller/plan/disari.ts';
import * as projeler from '../moduller/projeler/disari.ts';
import { ROTA_OKUMA_ISLEMLERI, talimatSurumuAdimlari as rotaTalimatSurumuAdimlari } from '../moduller/rota/disari.ts';
import { kayitAramaKaynaklari as satinAlmaAramasi, siparisSatiriBelgeleri, siparisSatirlari } from '../moduller/satin-alma/disari.ts';
import { kayitAramaKaynaklari as siparisAramasi, siparisListesi, siparisSatiriOzetleri } from '../moduller/siparisler/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import { siparisListesiSorgusu } from '#paylasilan/sozlesme/siparisler.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';
import { type Zincir, musteriMi, firmaBilgisi, siparisBilgisi } from './ortak.ts';

// Hazır listeler (kart 3390, 3390 a). Risk K1: her grup dosyanın kaynak ucundaki okuma işlemiyle süzülür; o işlem yoksa grup hiç gelmez.
// İşlem listeleri kaynak uçlarınınkiyle aynıdır (belge-merkezi OKUMA, satin-alma belge ucu, stok OKUMA ve SON_PARTI_OKUMA).
const CIZIM_OKUMA: readonly Islem[] = ['sayfa.cizimler', 'belge-merkezi.oku'];
const SATIN_ALMA_OKUMA: readonly Islem[] = ['satin-alma.oku', 'satin-alma.yaz'];
const PARTI_OKUMA: readonly Islem[] = ['sayfa.stok', ...STOK_ISLEMLERI];
const IRSALIYE_OKUMA: readonly Islem[] = [...PARTI_OKUMA, ...SATIN_ALMA_OKUMA];
// 3390-2: adım fotoğrafı, plan ve talimat medyası listeleri kaynak modülün disari.ts'inden gelir (uçlarıyla tek liste).
const okur = (k: Kullanici, islemler: readonly Islem[]): boolean => islemler.some((i) => k.islemler.includes(i));
const yol = (...p: (string | number)[]): string => `/${p.map(String).join('/')}`;
async function emirAyrintisiOku(db: Db, id: number) {
  try {
    return await uretimEmirleri.adimliEmirAyrintisi(db, id);
  } catch (h) {
    if (h instanceof UygulamaHatasi && h.durum === 404) return null;
    throw h;
  }
}
// Sağlayıcıların okuduğu kaynak işlevleri; test, süzmeyi gerçek sağlayıcıyla sahte kaynak üstünde ölçer.
export const URETIM_EMRI_KAYNAKLARI = {
  liste: (db: Db) => uretimEmirleri.adimliEmirListesi(db, false, null, true),
  bitenler: (db: Db, ara: string | null, sinir: number) => uretimEmirleri.adimliBitenEmirler(db, { durum: 'bitti', ara }, { sayfa: 1, sayfaBoyu: sinir }),
  planAraligi: plan.canliPlanAraligi,
  isEmriBilgileri: uretimEmirleri.isEmriPlanBilgileri,
  emir: emirAyrintisiOku,
  cizimler: (db: Db, malzemeId: number) => kaydaBagliBelgeler(db, 'malzemeler', malzemeId),
  talimatKunyeleri: uretimEmirleri.emrinTalimatKunyeleri,
  talimatAdimlari: rotaTalimatSurumuAdimlari,
  listeFotograflari: uretimEmirleri.emirListeFotograflari,
  partiBelgeleri: stok.emrinPartiBelgeleri,
  siparisSatirlari: siparisSatiriOzetleri,
};
export const SATIN_ALMA_KAYNAKLARI = { satirlar: siparisSatirlari, belgeler: siparisSatiriBelgeleri, stokBelgeleri: stok.siparisSatirlarininBelgeleri };
type EmirKaynaklari = typeof URETIM_EMRI_KAYNAKLARI;
type Emir = NonNullable<Awaited<ReturnType<EmirKaynaklari['emir']>>>;
type Grup = ortakDosyalar.HazirKayitSonucu['gruplar'][number];
// Plan listesinin penceresi: bugünün başından 7 gün (K2: plan yalnız çizim ve talimatı açar).
const PLAN_GUN = 7;
const planPenceresi = (simdi: Date): [Date, Date] => {
  const bas = tesisGunBasi(tesisGunu(simdi));
  return [new Date(bas), new Date(bas + PLAN_GUN * 86_400_000)];
};
const emirSatiri = (e: { id: number; emirNo: string; urun: { kod: string; ad: string }; adet: number }, alt?: string) =>
  ({ anahtar: String(e.id), no: e.emirNo, baslik: `${e.urun.kod} ${e.urun.ad}`.trim(), alt: alt ?? `${String(e.adet)} adet` });
// Emrin kaynak grupları; her grup kendi kaynak ucunun okuma işlemiyle süzülür (Risk K1). `tam` değilse yalnız çizim ve talimat (K2).
async function emirGruplari(db: Db, kaynak: EmirKaynaklari, k: Kullanici, e: Emir, tam: boolean): Promise<Grup[]> {
  const gruplar: Grup[] = [];
  if (e.urun.id !== null && okur(k, CIZIM_OKUMA)) {
    const belgeler = (await kaynak.cizimler(db, e.urun.id)).flatMap((b) => (b.revizyonId === null ? [] : [{ ...b, revizyonId: b.revizyonId }]));
    gruplar.push({ kaynak: 'cizim', dosyalar: belgeler.map((b) => ({
      ad: b.ad, dosyaTuru: b.dosyaTuru, bilgi: b.revKodu === null ? null : `Rev ${b.revKodu}`, zaman: null,
      indir: yol('cizimler', b.id, 'revizyonlar', b.revizyonId, 'dosya'), ac: yol('cizimler', 'belge', b.id),
    })) });
  }
  if (okur(k, ROTA_OKUMA_ISLEMLERI)) {
    const dosyalar: Grup['dosyalar'] = [];
    const gorulen = new Set<string>();
    for (const t of await kaynak.talimatKunyeleri(db, e.id)) {
      for (const a of (await kaynak.talimatAdimlari(db, t.malzemeNo, t.opNo, t.surum)) ?? []) {
        for (const m of a.medya) {
          if (gorulen.has(m.ozet)) continue;
          gorulen.add(m.ozet);
          dosyalar.push({ ad: m.ad, dosyaTuru: null, bilgi: `OP${String(t.opNo)} · talimat ${String(t.surum)}`, zaman: null, ac: null, indir: yol('rota', 'talimat-medyasi', m.ozet) });
        }
      }
    }
    gruplar.push({ kaynak: 'talimat', dosyalar });
  }
  if (!tam) return gruplar;
  if (okur(k, uretimEmirleri.ADIM_DURUMU_OKUMA_ISLEMLERI)) {
    gruplar.push({ kaynak: 'adim-foto', dosyalar: (await kaynak.listeFotograflari(db, e.id)).map((f) => ({
      ad: `${f.ad}.jpg`, dosyaTuru: 'jpg', bilgi: f.ad, zaman: f.zaman, ac: null, indir: yol('adimli-emirler', e.id, 'liste-fotografi', f.adimId, f.ozet),
    })) });
  }
  if (okur(k, PARTI_OKUMA)) {
    gruplar.push({ kaynak: 'parti', dosyalar: (await kaynak.partiBelgeleri(db, e.id)).map((b) => ({
      ad: b.ad, dosyaTuru: null, bilgi: b.lotNo === null ? null : `Parti ${b.lotNo}`, zaman: null, ac: null, indir: yol('stok', 'partiler', b.partiId, 'belgeler', b.belgeId),
    })) });
  }
  return gruplar;
}
type EmirListesi = 'uretim-emri' | 'uretim-kaydi' | 'plan';
const EMIR_LISTE_OKUMA: Record<EmirListesi, readonly Islem[]> = {
  'uretim-emri': ADIMLI_OKUMA_ISLEMLERI, 'uretim-kaydi': ADIMLI_OKUMA_ISLEMLERI, plan: plan.PLAN_OKUMA_ISLEMLERI,
};
// Üç liste aynı emir kaydını okur: açık ve kapalı bütün emirler, yalnız bitenler (üretim kayıtları) ve bu haftanın canlı planı.
export const uretimEmriSaglayicisi = (
  kaynak: EmirKaynaklari = URETIM_EMRI_KAYNAKLARI, liste: EmirListesi = 'uretim-emri', simdi: () => Date = () => new Date(),
): ortakDosyalar.HazirSaglayici => {
  async function plandakiler(db: Db): Promise<Map<number, string>> {
    const [bas, bit] = planPenceresi(simdi());
    const isler = await kaynak.planAraligi(db, bas, bit);
    const bilgi = await kaynak.isEmriBilgileri(db, isler.map((x) => x.isEmriId));
    const ilk = new Map<number, string>();
    for (const x of isler) {
      const emirId = bilgi.get(x.isEmriId)?.uretimEmriId;
      if (emirId !== undefined && !ilk.has(emirId)) ilk.set(emirId, x.baslangic);
    }
    return ilk;
  }
  return {
    okuma: EMIR_LISTE_OKUMA[liste],
    async kayitlar(db, ara, sinir) {
      if (liste === 'uretim-kaydi') {
        return (await kaynak.bitenler(db, ara, sinir)).satirlar.map((e) => emirSatiri(e));
      }
      const { emirler } = await kaynak.liste(db);
      if (liste === 'plan') {
        const ilk = await plandakiler(db);
        const bul = new Map(emirler.map((e) => [e.id, e]));
        return [...ilk].flatMap(([id, bas]) => {
          const e = bul.get(id);
          return e === undefined || !ortakDosyalar.aramaUyar(ara, e.emirNo, e.urun.kod, e.urun.ad) ? [] : [emirSatiri(e, `${String(e.adet)} adet · plan ${ortakDosyalar.planSaati(new Date(bas))}`)];
        }).slice(0, sinir);
      }
      return emirler.filter((e) => ortakDosyalar.aramaUyar(ara, e.emirNo, e.urun.kod, e.urun.ad)).slice(0, sinir).map((e) => emirSatiri(e));
    },
    async kayit(db, k, anahtar) {
      const id = Number(anahtar);
      if (!Number.isSafeInteger(id) || id <= 0) return null;
      const e = await kaynak.emir(db, id);
      if (e === null) return null;
      if (liste === 'uretim-kaydi' && e.durum !== 'bitti') return null;
      if (liste === 'plan' && !(await plandakiler(db)).has(e.id)) return null;
      const gruplar = await emirGruplari(db, kaynak, k, e, liste !== 'plan');
      const satir = e.siparisSatiriId == null ? null : (await kaynak.siparisSatirlari(db, [e.siparisSatiriId])).get(e.siparisSatiriId) ?? null;
      const klasorler: ortakDosyalar.HazirKayitSonucu['klasorler'] = liste === 'plan' ? [] : [
        ...(satir === null ? [] : [{ tur: 'siparis' as const, id: satir.siparisId }]),
        ...(e.projeId == null ? [] : [{ tur: 'proje' as const, id: e.projeId }]),
      ];
      return {
        kayit: emirSatiri(e, `${String(e.adet)} adet${satir === null ? '' : ` · ${satir.siparisNo}`}`),
        kayitYolu: yol('uretim-emirleri', e.id), gruplar, klasorler,
      };
    },
  };
};
// Satın alma siparişi satırların sipariş numarasıyla toplanır (VARSAYIM: sipariş no tekil; satin_alma_siparis talep ve teklifle anahtarlanır).
export const satinAlmaSaglayicisi = (kaynak: typeof SATIN_ALMA_KAYNAKLARI = SATIN_ALMA_KAYNAKLARI): ortakDosyalar.HazirSaglayici => ({
  okuma: SATIN_ALMA_OKUMA,
  async kayitlar(db, ara, sinir) {
    const gruplar = new Map<string, { tedarikci: string; satir: number; kalemler: string[] }>();
    for (const x of await kaynak.satirlar(db)) {
      const g = gruplar.get(x.siparisNo) ?? { tedarikci: x.tedarikciAdi, satir: 0, kalemler: [] };
      g.satir += 1;
      g.kalemler.push(x.kalemAdi);
      gruplar.set(x.siparisNo, g);
    }
    return [...gruplar].filter(([no, g]) => ortakDosyalar.aramaUyar(ara, no, g.tedarikci, ...g.kalemler))
      .sort(([a], [b]) => b.localeCompare(a, 'tr')).slice(0, sinir)
      .map(([no, g]) => ({ anahtar: no, no, baslik: g.tedarikci, alt: `${String(g.satir)} satır` }));
  },
  async kayit(db, k, anahtar) {
    const satirlar = (await kaynak.satirlar(db)).filter((x) => x.siparisNo === anahtar);
    if (satirlar.length === 0) return null;
    const kalem = new Map(satirlar.map((x) => [x.id, x.kalemAdi]));
    const ids = satirlar.map((x) => x.id);
    const gruplar: ortakDosyalar.HazirKayitSonucu['gruplar'] = [];
    const belgeler = await kaynak.belgeler(db, ids);
    gruplar.push({ kaynak: 'satin-alma', dosyalar: [...belgeler].flatMap(([satirId, l]) => l.map((b) => ({
      ad: b.ad, dosyaTuru: null, bilgi: kalem.get(satirId) ?? null, zaman: null, ac: null, indir: yol('satin-alma-siparis-satirlari', satirId, 'belgeler', b.id, 'dosya'),
    }))) });
    if (okur(k, IRSALIYE_OKUMA) || okur(k, PARTI_OKUMA)) {
      const st = await kaynak.stokBelgeleri(db, ids);
      if (okur(k, IRSALIYE_OKUMA)) {
        gruplar.push({ kaynak: 'irsaliye', dosyalar: st.irsaliyeler.map((b) => ({
          ad: b.ad, dosyaTuru: null, bilgi: `Mal kabul ${b.malKabulNo}`, zaman: null, ac: null, indir: yol('stok', 'mal-kabuller', b.malKabulId, 'irsaliyeler', b.belgeId),
        })) });
      }
      if (okur(k, PARTI_OKUMA)) {
        gruplar.push({ kaynak: 'parti', dosyalar: st.partiBelgeleri.map((b) => ({
          ad: b.ad, dosyaTuru: null, bilgi: b.lotNo === null ? null : `Parti ${b.lotNo}`, zaman: null, ac: null, indir: yol('stok', 'partiler', b.partiId, 'belgeler', b.belgeId),
        })) });
      }
    }
    return {
      kayit: { anahtar, no: anahtar, baslik: satirlar[0]!.tedarikciAdi, alt: `${String(satirlar.length)} satır` },
      kayitYolu: '/satin-alma/siparisler', gruplar, klasorler: [],
    };
  },
});
// Toplu komutun kaynağı: bütün müşteri firmaları, siparişler (sayfa sayfa) ve projeler; zincir firma ve sipariş başına bir kez okunur.
async function mevcutKayitlar(db: Db): Promise<Zincir[]> {
  const firmalar = new Map((await tumFirmalar(db)).map((f) => [f.id, f]));
  const sonuc: Zincir[] = [...firmalar.values()].filter((f) => musteriMi(f.tur)).map((f) => ({ tur: 'firma', firma: firmaBilgisi(f) }));
  const siparisler = new Map<number, ReturnType<typeof siparisBilgisi> & { firmaId: number }>();
  for (let sayfa = 1; ; sayfa += 1) {
    const l = await siparisListesi(db, siparisListesiSorgusu.parse({ sayfa, sayfaBoyu: 200, sirala: 'no', yon: 'artan' }));
    for (const sp of l.satirlar) siparisler.set(sp.id, { ...siparisBilgisi(sp), firmaId: sp.firmaId });
    if (l.satirlar.length < l.sayfaBoyu) break;
  }
  for (const { firmaId, ...sp } of siparisler.values()) {
    const f = firmalar.get(firmaId);
    if (f !== undefined) sonuc.push({ tur: 'siparis', firma: firmaBilgisi(f), siparis: sp });
  }
  for (const p of await projeler.projeSecenekleri(db, { yalnizAktif: false })) {
    const f = p.firmaId === null ? undefined : firmalar.get(p.firmaId);
    const sp = p.siparisId === null ? undefined : siparisler.get(p.siparisId);
    sonuc.push({
      tur: 'proje', firma: f === undefined ? null : firmaBilgisi(f), siparis: sp === undefined ? null : { id: sp.id, no: sp.no, musteriSiparisNo: sp.musteriSiparisNo, iptal: sp.iptal },
      proje: { id: p.id, kod: p.kod, ad: p.ad },
    });
  }
  return sonuc;
}
// 3443: Ortak Dosyalar'da dosyanın müşterisi ve projesi. Müşteri araması firma modülünün sınırıyla (en çok 50) gelir; proje listesi
// müşteriye göre kaynakta, metinle burada süzülür (proje sayısı yüzlerle sınırlı, VARSAYIM).
const kucuk = (m: string): string => m.trim().toLocaleLowerCase('tr-TR');
export const ortakDosyalarMusteriProjeKaynagi = (): ortakDosyalar.MusteriProjeKaynagi => ({
  firmalar: async (db, idler) => new Map([...(await firmaOzetleri(db, [...idler])).values()].map((f) => [f.id, { ad: f.ad, tur: f.tur }])),
  projeler: async (db, idler) => {
    const istenen = new Set(idler);
    const satirlar = (await projeler.projeSecenekleri(db, { yalnizAktif: false })).filter((p) => istenen.has(p.id));
    return new Map(satirlar.map((p) => [p.id, { kod: p.kod, ad: p.ad, firmaId: p.firmaId }]));
  },
  musteriAra: (db, metin, sinir) => firmaAra(db, { metin, sinir, tur: 'musteri' }),
  projeAra: async (db, metin, firmaId, sinir) => {
    const ara = kucuk(metin);
    const satirlar = await projeler.projeSecenekleri(db, firmaId === null ? {} : { firmaId });
    return satirlar.filter((p) => ara === '' || kucuk(`${p.kod} ${p.ad}`).includes(ara)).slice(0, sinir).map((p) => ({ id: p.id, kod: p.kod, ad: p.ad, firmaId: p.firmaId }));
  },
});

// `ortak-dosyalar` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function ortakDosyalarBaglari(): Bag[] {
  return [
    bag('çizim kopyaları -> ortak dosyalar aynı dosya uyarısı', ortakDosyalar.ayniDosyaKaynagiKaydet, cizimdekiYerler),
    bag('mevcut kayıtlar -> ortak dosyalar toplu komut', ortakDosyalar.kayitKaynagiKaydet, mevcutKayitlar),
    bag('firma ve proje -> ortak dosyalar müşteri/proje seçimi', (f: () => ortakDosyalar.MusteriProjeKaynagi) => { ortakDosyalar.musteriProjeKaynagiKaydet(f()); }, ortakDosyalarMusteriProjeKaynagi),
    bag('kalite GKK formu -> ortak dosyalar yeniden dene', ortakDosyalar.gkkUreticiKaydet, async (...a: Parameters<typeof gkkOrtakDosyayaYaz>) => {
      await gkkOrtakDosyayaYaz(...a);
    }),
    bag('ayar -> ortak dosyalar kalıcı silme dört göz', ortakDosyalar.silmeDortGozOkuyucuKaydet, (db: Db) => sistemAyariOku(db, 'ortak-dosyalar.silme-dort-goz')),
    bag('ortak dosyalar kalıcı silme kararı -> isteyene bildirim', ortakDosyalar.silmeSonucuDinleyiciKaydet, async (db: Db, o: ortakDosyalar.SilmeSonucu) => {
      await bildirimGonder(db, {
        tur: `ortak-dosyalar.silme-${o.sonuc}`, kayitNo: null, baslik: `Kalıcı silme isteğin ${o.sonuc === 'onaylandi' ? 'onaylandı' : 'reddedildi'}`, metin: o.dosyaAdi,
        yol: '/ortak-dosyalar/arsiv', kaynakKimlik: String(o.istekId), kisiler: [o.isteyenId], haric: o.kararVerenId,
      });
    }),
    bag('üretim emri dosyaları -> ortak dosyalar hazır liste', (f: () => ortakDosyalar.HazirSaglayici) => { ortakDosyalar.hazirSaglayiciKaydet('uretim-emri', f()); }, () => uretimEmriSaglayicisi()),
    bag('üretim kaydı dosyaları -> ortak dosyalar hazır liste', (f: () => ortakDosyalar.HazirSaglayici) => { ortakDosyalar.hazirSaglayiciKaydet('uretim-kaydi', f()); }, () => uretimEmriSaglayicisi(URETIM_EMRI_KAYNAKLARI, 'uretim-kaydi')),
    bag('plan dosyaları -> ortak dosyalar hazır liste', (f: () => ortakDosyalar.HazirSaglayici) => { ortakDosyalar.hazirSaglayiciKaydet('plan', f()); }, () => uretimEmriSaglayicisi(URETIM_EMRI_KAYNAKLARI, 'plan')),
    // 4179 a: dosya alanının kayıt bağı, genel aramanın aynı kaynaklarıyla kişinin kendi yetkisinde doğrulanır.
    bag('kayıt arama kaynakları -> ortak dosyalar dosya alanı kayıt bağı', ortakDosyalar.kayitBagiKaynaklariKaydet,
      () => [...malzemeAramasi, ...uretimEmirleri.kayitAramaKaynaklari, ...siparisAramasi, ...satinAlmaAramasi, ...firmaAramasi, ...cizimAramasi]),
    bag('satın alma siparişi dosyaları -> ortak dosyalar hazır liste', (f: () => ortakDosyalar.HazirSaglayici) => { ortakDosyalar.hazirSaglayiciKaydet('satin-alma-siparisi', f()); }, () => satinAlmaSaglayicisi()),
  ];
}
