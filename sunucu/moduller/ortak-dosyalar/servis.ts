import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import { SON_EKLENEN_SINIRI } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import type {
  BilgiGirdisi, DosyaListesiCevabi, DosyalarCevabi, GecmisCevabi, KaynakTuru, Klasor, KlasorDuzeyi, KlasorlerCevabi, OrtakDosya, SurumlerCevabi, VerilenDuzey, YetkiCevabi,
} from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { DOSYA_SINIRI, denetimSatiri, dosyaTutamagi } from '../dosya/disari.ts';
import { kisiAdlari, kisininRolleri, rollerVeBayraklari } from '../kisiler/disari.ts';
import {
  FIYATLI_FORMLAR_ISLEMI, FIYATLI_FORMLAR_KAYNAGI, ILETILER, ORTAK_DOSYA_TURLERI, adAnahtari, adOneki, arsivdeMi, duzeyCoz, enAzMi, fiyatliFormlarDuzeyi, gorunurMu,
  formAgacindaMi, formSablonlariDuzeyi, kaynakAgacindaMi, SATIN_ALMA_FIYAT_ISLEMLERI, SATIN_ALMA_KOK_KAYNAGI, kayitSecimiCoz, uzantiUyarMi, yetkiKaynagi,
} from './kurallar.ts';
import { bilgiHazirla, bilgileriKur } from './belge-turleri.ts';
import { adlariOku, kayitKimlikleri, secimDogrula, secimHakkiIste } from './musteri-proje.ts';
import type { KlasorDugumu } from './kurallar.ts';
import * as s from './sorgular.ts';

export const MODUL = 'ortak-dosyalar';
const tutamak = dosyaTutamagi(MODUL);
const BAG_SINIRI = { turler: ORTAK_DOSYA_TURLERI, azamiBayt: DOSYA_SINIRI.dosyaBayt };
const GECMIS_SINIRI = 200;

// Bir isteğin yetki resmi: ağaç, satırlar ve kişinin rolleri her istekte veritabanından okunur (ekranda gizlemek yetki değildir).
export interface Gorunum {
  kisiId: number;
  klasorler: Map<number, s.KlasorSatiri>;
  yonetici: boolean;
  duzey: (id: number) => KlasorDuzeyi;
  gorunur: (id: number) => boolean;
}

export async function gorunumKur(db: Db, kullanici: Kullanici): Promise<Gorunum> {
  const satirlar = await s.klasorleriOku(db);
  const yetkiSatirlari = await s.yetkileriOku(db);
  const roller = await kisininRolleri(db, kullanici.id);
  const klasorler = new Map(satirlar.map((k) => [k.id, k]));
  const yetkiler = new Map<number, Map<number, VerilenDuzey>>();
  for (const y of yetkiSatirlari) {
    const m = yetkiler.get(y.klasorId) ?? new Map<number, VerilenDuzey>();
    m.set(y.rolId, y.duzey);
    yetkiler.set(y.klasorId, m);
  }
  const onbellek = new Map<number, KlasorDuzeyi>();
  const yonetici = roller.some((r) => r.yonetici);
  const fiyatGorur = islemVarMi(kullanici, FIYATLI_FORMLAR_ISLEMI);
  const satinAlmaFiyatGorur = SATIN_ALMA_FIYAT_ISLEMLERI.some((i) => islemVarMi(kullanici, i));
  const duzey = (id: number): KlasorDuzeyi => {
    const var_ = onbellek.get(id);
    if (var_ !== undefined) return var_;
    const satirDuzeyi = duzeyCoz(id, klasorler, yetkiler, roller);
    const kaynak = yetkiKaynagi(id, klasorler);
    // 4517: satın alma ağacının kitlesi kişinin satın alma fiyat hakkıdır (alt klasörde ayrı düzey verilse de).
    const d = kaynakAgacindaMi(id, klasorler, SATIN_ALMA_KOK_KAYNAGI) ? fiyatliFormlarDuzeyi(satirDuzeyi, satinAlmaFiyatGorur, yonetici)
      : formAgacindaMi(id, klasorler) ? formSablonlariDuzeyi(satirDuzeyi, yonetici)
      : kaynak !== null && klasorler.get(kaynak)?.kaynakTur === FIYATLI_FORMLAR_KAYNAGI ? fiyatliFormlarDuzeyi(satirDuzeyi, fiyatGorur, yonetici) : satirDuzeyi;
    onbellek.set(id, d);
    return d;
  };
  // Arşivdeki klasör ve altı kimseye görünmez (ADR 0030 eki); toplu işin geri alınması ve sipariş iptali klasörü buraya kaldırır.
  return {
    kisiId: kullanici.id, klasorler, yonetici, duzey, gorunur: (id) => !arsivdeMi(id, klasorler) && gorunurMu(id, klasorler, duzey),
  };
}

// Görünmeyen klasör yok sayılır (404): varlığı sızdırılmaz. Görünür ama düzeyi yetmeyen klasörde 403.
export function klasorIste(g: Gorunum, id: number, gereken: KlasorDuzeyi): s.KlasorSatiri {
  const k = g.klasorler.get(id);
  if (k === undefined || !g.gorunur(id)) throw bulunamadi(ILETILER.klasorYok);
  if (!enAzMi(g.duzey(id), gereken)) throw yetkiYok(ILETILER.yetkiYok);
  return k;
}

const klasorCevabi = (g: Gorunum, k: s.KlasorSatiri): Klasor => ({
  id: k.id, ustId: k.ustId, ad: k.ad, ozelYetki: k.ozelYetki, duzey: g.duzey(k.id), dosyaSayisi: k.dosyaSayisi, surum: k.surum,
  kaynak: k.kaynakTur === null ? null : { tur: k.kaynakTur as KaynakTuru, id: k.kaynakId },
});

function klasorZinciri(g: Gorunum, id: number): s.KlasorSatiri[] {
  const yol: s.KlasorSatiri[] = [];
  const gorulen = new Set<number>();
  let k = g.klasorler.get(id);
  while (k !== undefined && !gorulen.has(k.id)) {
    yol.unshift(k);
    gorulen.add(k.id);
    k = k.ustId === null ? undefined : g.klasorler.get(k.ustId);
  }
  return yol;
}
const klasorYolu = (g: Gorunum, id: number): string[] => klasorZinciri(g, id).map((k) => k.ad);

async function dosyalariKur(db: Db, g: Gorunum, satirlar: s.DosyaSatiri[]): Promise<OrtakDosya[]> {
  const istekler = new Map((await s.acikIstekler(db, satirlar.map((d) => d.id))).map((i) => [i.dosyaId, i]));
  const adlar = await kisiAdlari(db, [...satirlar.map((d) => d.yukleyenId), ...[...istekler.values()].map((i) => i.isteyenId)]);
  const kayit = await adlariOku(db, satirlar);
  const bilgi = await bilgileriKur(db, satirlar);
  return satirlar.map((d) => {
    const i = istekler.get(d.id);
    return {
      id: d.id, klasorId: d.klasorId, klasorYolu: klasorYolu(g, d.klasorId), ad: d.ad, surumSirasi: d.surumSirasi, boyut: d.boyut,
      yukleyenAd: adlar.get(d.yukleyenId) ?? null, zaman: d.zaman, arsiv: d.arsiv, surum: d.surum,
      firma: kayit.firma(d.firmaId), proje: kayit.proje(d.projeId),
      silmeIstegi: i === undefined ? null : { isteyenAd: adlar.get(i.isteyenId) ?? null, zaman: i.zaman, kendi: i.isteyenId === g.kisiId },
      belgeTuru: bilgi.tur(d.belgeTuruId), bilgiler: bilgi.bilgiler(d.id),
    };
  });
}

// Kayda bağlı klasörün müşterisi ve projesi (OD-31); serbest klasörde null.
export async function kayitSecimi(db: Db, g: Gorunum, klasorId: number): Promise<DosyalarCevabi['kayitSecimi']> {
  const c = kayitSecimiCoz(klasorZinciri(g, klasorId));
  if (c === null) return null;
  const kayit = await adlariOku(db, [c]);
  return { firma: kayit.firma(c.firmaId), proje: kayit.proje(c.projeId) };
}

const aramaAnahtari = (ara: string | undefined): string | null => (ara === undefined || ara.trim() === '' ? null : adAnahtari(ara));

export async function klasorler(db: Db, kullanici: Kullanici): Promise<KlasorlerCevabi> {
  const g = await gorunumKur(db, kullanici);
  const gorunen = [...g.klasorler.values()].filter((k) => g.gorunur(k.id));
  const yonetilen = gorunen.filter((k) => enAzMi(g.duzey(k.id), 'yonetir')).map((k) => k.id);
  return {
    klasorler: gorunen.map((k) => klasorCevabi(g, k)),
    yonetici: g.yonetici,
    arsivSayisi: await s.arsivSayisi(db, yonetilen),
  };
}

export async function klasorDosyalari(db: Db, kullanici: Kullanici, klasorId: number, ara: string | undefined): Promise<DosyalarCevabi> {
  const g = await gorunumKur(db, kullanici);
  const k = klasorIste(g, klasorId, 'gorur');
  const altlar = [...g.klasorler.values()].filter((a) => a.ustId === k.id && g.gorunur(a.id));
  return {
    klasor: klasorCevabi(g, k),
    altKlasorler: altlar.map((a) => klasorCevabi(g, a)),
    dosyalar: await dosyalariKur(db, g, await s.klasorDosyalari(db, k.id, aramaAnahtari(ara))),
    adOnerisi: adOneki(klasorZinciri(g, k.id)),
    kayitSecimi: await kayitSecimi(db, g, k.id),
  };
}

export async function sonEklenenler(
  db: Db, kullanici: Kullanici, sorgu: { ara?: string | undefined; firmaId?: number | undefined; projeId?: number | undefined },
): Promise<DosyaListesiCevabi> {
  const g = await gorunumKur(db, kullanici);
  const gorunen = [...g.klasorler.keys()].filter((id) => g.gorunur(id));
  const suzgec = { firmaId: sorgu.firmaId ?? null, projeId: sorgu.projeId ?? null };
  return { dosyalar: await dosyalariKur(db, g, await s.sonDosyalar(db, gorunen, aramaAnahtari(sorgu.ara), SON_EKLENEN_SINIRI, suzgec)) };
}

// Arşiv yalnız yönetebildiği klasörlerin dosyalarını gösterir: geri alabileceği dosyalar.
export async function arsiv(db: Db, kullanici: Kullanici, onayBekleyen: boolean): Promise<DosyaListesiCevabi> {
  const g = await gorunumKur(db, kullanici);
  const yonetilen = [...g.klasorler.keys()].filter((id) => g.gorunur(id) && enAzMi(g.duzey(id), 'yonetir'));
  return { dosyalar: await dosyalariKur(db, g, await s.arsivDosyalari(db, yonetilen, onayBekleyen)) };
}

export async function gecmis(db: Db, kullanici: Kullanici, klasorId: number): Promise<GecmisCevabi> {
  const g = await gorunumKur(db, kullanici);
  klasorIste(g, klasorId, 'gorur');
  const satirlar = await s.gecmisOku(db, klasorId, GECMIS_SINIRI);
  const adlar = await kisiAdlari(db, satirlar.flatMap((o) => (o.kisiId === null ? [] : [o.kisiId])));
  return {
    olaylar: satirlar.map((o) => ({
      olay: o.olay, kisiAd: o.kisiId === null ? null : adlar.get(o.kisiId) ?? null, zaman: o.zaman, dosyaAdi: o.dosyaAdi, surumSirasi: o.surumSirasi,
    })),
  };
}

export async function dosyaIste(db: Db, g: Gorunum, klasorId: number, dosyaId: number, gereken: KlasorDuzeyi): Promise<s.DosyaSatiri> {
  klasorIste(g, klasorId, gereken);
  const d = await s.dosyaOku(db, klasorId, dosyaId);
  if (d === null) throw bulunamadi(ILETILER.dosyaYok);
  return d;
}

export async function surumler(db: Db, kullanici: Kullanici, klasorId: number, dosyaId: number): Promise<SurumlerCevabi> {
  const g = await gorunumKur(db, kullanici);
  const d = await dosyaIste(db, g, klasorId, dosyaId, 'gorur');
  if (d.arsiv) throw bulunamadi(ILETILER.dosyaYok);
  const satirlar = await s.surumleriOku(db, d.id);
  const adlar = await kisiAdlari(db, satirlar.map((x) => x.yukleyenId));
  const [dosya] = await dosyalariKur(db, g, [d]);
  if (dosya === undefined) throw new Error(`Dosya kurulamadı: ${d.id}`);
  return {
    dosya,
    surumler: satirlar.map((x) => ({ sira: x.sira, boyut: x.boyut, yukleyenAd: adlar.get(x.yukleyenId) ?? null, zaman: x.zaman })),
  };
}

// İndirme: arşivdeki dosya indirilmez (ADR 0030, 6). Ad kayıttaki addır; indirme denetim kaydına çekirdekte yazılır.
export async function indir(db: Db, kullanici: Kullanici, klasorId: number, dosyaId: number, sira: number): Promise<IkiliCevap> {
  const g = await gorunumKur(db, kullanici);
  const d = await dosyaIste(db, g, klasorId, dosyaId, 'gorur');
  if (d.arsiv) throw bulunamadi(ILETILER.dosyaYok);
  const v = await s.surumOku(db, d.id, sira);
  if (v === null) throw bulunamadi(ILETILER.surumYok);
  const akis = await tutamak.dosyaAkisi(db, String(v.id), v.ozet);
  if (akis === null) throw new Error(`Sürümün dosya bağı yok: ${v.id}`);
  return akis;
}

const KLASOR_KISITLARI = { ortak_dosyalar_klasor_ad_tekil: { ileti: ILETILER.klasorAdiVar, alan: 'ad' } };
const DOSYA_KISITLARI = { ortak_dosyalar_dosya_ad_tekil: { ileti: ILETILER.dosyaAdiVar, alan: 'ad' } };

// Üst düzey klasörü yalnız yönetici açar ve klasör özel yetkiyle, satırsız açılır (yalnız yönetici görür). Alt klasör için üstte
// `yonetir` gerekir; alt klasör üstün yetkisini alır.
export async function klasorAc(db: Db, kullanici: Kullanici, ustId: number | null, ad: string): Promise<Klasor> {
  const g = await gorunumKur(db, kullanici);
  if (ustId === null) {
    if (!g.yonetici) throw yetkiYok(ILETILER.kokYalnizYonetici);
  } else {
    klasorIste(g, ustId, 'yonetir');
    await s.klasorKilitle(db, ustId);
  }
  const temiz = ad.trim();
  const id = await kisitKorumali(KLASOR_KISITLARI, () => s.klasorEkle(db, {
    ustId, ad: temiz, adAnahtari: adAnahtari(temiz), ozelYetki: ustId === null, kisiId: kullanici.id,
  }));
  const yeni = await gorunumKur(db, kullanici);
  const k = yeni.klasorler.get(id);
  if (k === undefined) throw new Error(`Açılan klasör okunamadı: ${id}`);
  return klasorCevabi(yeni, k);
}

// Aynı adlı etkin dosya varsa yeni sürüm eklenir, yoksa dosya açılır (ADR 0030, 7). Yükleyen içeriği kendisi göndermiş olmalıdır
// (dosya modülü denetler); tür ve boyut modülün bağ sınırıyla denetlenir. Klasör kilitli ve düzeyi denetlenmiş olmalıdır.
async function dosyaYaz(
  db: Db, kullanici: Kullanici, klasorId: number, girdi: { ad: string; ozet: string },
  secimBul: () => Promise<{ firmaId: number | null; projeId: number | null }>, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<{ dosyaId: number; surumSirasi: number; yeni: boolean }> {
  const ad = girdi.ad.trim();
  const anahtar = adAnahtari(ad);
  const var_ = await s.etkinDosyaKilitle(db, klasorId, anahtar);
  // Müşteri ve proje yalnız dosya açılırken yazılır (yeni sürüm değiştirmez); kayda bağlı klasörde klasörün kaydıdır (OD-31).
  const secim = var_ === null ? await secimBul() : { firmaId: null, projeId: null };
  const dosyaId = var_?.id ?? await kisitKorumali(DOSYA_KISITLARI, () => s.dosyaEkle(db, { klasorId, ad, adAnahtari: anahtar, ...secim }));
  const sira = await s.surumEkle(db, { dosyaId, ozet: girdi.ozet, boyut: 0, kisiId: kullanici.id });
  const bag = await tutamak.dosyaBagla(db, kullanici, { ozet: girdi.ozet, kayit: String(sira.id), ad, belgeTuru: null }, BAG_SINIRI);
  // Çağıran transaction içindedir: ret açılan dosyayı, sürümü ve bağı geri alır.
  if (!uzantiUyarMi(ad, bag.tur)) throw dogrulama(ILETILER.uzantiUyusmuyor, 'ad');
  await s.surumBoyutuYaz(db, sira.id, bag.boyut);
  if (var_ !== null) await s.dosyaSurumunuArtir(db, dosyaId);
  denetimEki([{ ...denetimSatiri('bagla', { ...bag }), dosyaId, surumSirasi: sira.sira }]);
  return { dosyaId, surumSirasi: sira.sira, yeni: var_ === null };
}

export async function yukle(
  db: Db, kullanici: Kullanici, klasorId: number,
  girdi: { ad: string; ozet: string; firmaId?: number | null | undefined; projeId?: number | null | undefined; bilgi?: BilgiGirdisi | undefined },
  denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<OrtakDosya> {
  const g = await gorunumKur(db, kullanici);
  klasorIste(g, klasorId, 'ekler');
  const kayitli = kayitSecimiCoz(klasorZinciri(g, klasorId));
  // Kayda bağlı klasörde gönderilen seçim zaten kullanılmaz; ret yalnız serbest klasördedir.
  if (kayitli === null && ((girdi.firmaId ?? null) !== null || (girdi.projeId ?? null) !== null)) secimHakkiIste(kullanici);
  await s.klasorKilitle(db, klasorId);
  const { dosyaId, yeni } = await dosyaYaz(db, kullanici, klasorId, girdi, () => (
    kayitli === null ? secimDogrula(db, { firmaId: girdi.firmaId ?? null, projeId: girdi.projeId ?? null }) : kayitKimlikleri(db, kayitli)
  ), denetimEki);
  // Belge türü ve alanlar yalnız dosya açılırken yazılır (4179 a); yeni sürüm türü değiştirmez.
  if (yeni && girdi.bilgi !== undefined) {
    const b = await bilgiHazirla(db, kullanici, null, girdi.bilgi);
    await s.dosyaBilgisiYaz(db, dosyaId, b.belgeTuruId, b.degerler);
  }
  const d = await s.dosyaOku(db, klasorId, dosyaId);
  if (d === null) throw new Error(`Yüklenen dosya okunamadı: ${dosyaId}`);
  const [cevap] = await dosyalariKur(db, g, [d]);
  if (cevap === undefined) throw new Error(`Dosya kurulamadı: ${dosyaId}`);
  return cevap;
}

// 4102-5 b (ADR 0030 eki): sistem yüklemesi klasör düzeyine takılmaz; yetki çağıran modülün ucunda denetlenmiştir. Yalnız sistem
// klasörüne yazar (çağıran klasörü kendi kaynağından bulur); müşteri ve proje yazılmaz. İçerik yine yükleyen kişinin olmalıdır.
export async function sistemYukle(
  db: Db, kullanici: Kullanici, klasorId: number, girdi: { ad: string; ozet: string }, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<{ dosyaId: number; surumSirasi: number; yeni: boolean }> {
  await s.klasorKilitle(db, klasorId);
  return dosyaYaz(db, kullanici, klasorId, girdi, async () => ({ firmaId: null, projeId: null }), denetimEki);
}

export { dosyalariKur };

// 4179 a: dosyanın belge türü ve alanları; klasörde `ekler` düzeyi gerekir (yükleyebilen bilgisini de yazar). Arşivdeki dosya
// düzenlenmez. Dosyanın sürümü koşullu artar: iki kişi aynı anda düzenlerse ikincisi eski sürüm alır.
export async function dosyaBilgisiDuzenle(
  db: Db, kullanici: Kullanici, klasorId: number, dosyaId: number, surum: number, girdi: BilgiGirdisi,
): Promise<OrtakDosya> {
  const g = await gorunumKur(db, kullanici);
  const d = await dosyaIste(db, g, klasorId, dosyaId, 'ekler');
  if (d.arsiv) throw bulunamadi(ILETILER.dosyaYok);
  await surumluGuncelle({
    guncelle: () => s.dosyaSurumuKosullu(db, d.id, surum, kullanici.id),
    varMi: async () => (await s.dosyaOku(db, klasorId, dosyaId)) !== null,
    bulunamadiIletisi: ILETILER.dosyaYok,
  });
  const b = await bilgiHazirla(db, kullanici, d.belgeTuruId, girdi);
  await s.dosyaBilgisiYaz(db, d.id, b.belgeTuruId, b.degerler);
  const yeni = await s.dosyaOku(db, klasorId, dosyaId);
  if (yeni === null) throw new Error(`Dosya okunamadı: ${dosyaId}`);
  const [cevap] = await dosyalariKur(db, g, [yeni]);
  if (cevap === undefined) throw new Error(`Dosya kurulamadı: ${dosyaId}`);
  return cevap;
}

export async function arsivDegistir(
  db: Db, kullanici: Kullanici, klasorId: number, dosyaId: number, surum: number, arsive: boolean,
): Promise<OrtakDosya> {
  const g = await gorunumKur(db, kullanici);
  const d = await dosyaIste(db, g, klasorId, dosyaId, 'yonetir');
  if (d.arsiv === arsive) throw cakisma(arsive ? ILETILER.zatenArsivde : ILETILER.arsivdeDegil);
  await kisitKorumali(DOSYA_KISITLARI, () => surumluGuncelle({
    guncelle: () => s.arsivYaz(db, d.id, surum, arsive, kullanici.id),
    varMi: async () => (await s.dosyaOku(db, klasorId, dosyaId)) !== null,
    bulunamadiIletisi: ILETILER.dosyaYok,
  }));
  // Arşivden geri alınan dosyanın açık silme isteği düşer: silinecek dosya artık arşivde değildir.
  if (!arsive) {
    const istek = await s.acikIstekKilitle(db, d.id);
    if (istek !== null) await s.istekSonucla(db, istek.id, 'dustu', kullanici.id, null);
  }
  const yeni = await s.dosyaOku(db, klasorId, dosyaId);
  if (yeni === null) throw new Error(`Dosya okunamadı: ${dosyaId}`);
  const [cevap] = await dosyalariKur(db, g, [yeni]);
  if (cevap === undefined) throw new Error(`Dosya kurulamadı: ${dosyaId}`);
  return cevap;
}

// Yetki sekmesi (yalnız `ortak-dosyalar.yetki-ver`, yalnız yönetici rolünde). Yönetici her klasörü görür; görünürlük yine çözülür.
export async function yetkiOku(db: Db, kullanici: Kullanici, klasorId: number): Promise<YetkiCevabi> {
  const g = await gorunumKur(db, kullanici);
  const k = klasorIste(g, klasorId, 'yonetir');
  const kaynakId = yetkiKaynagi(k.id, g.klasorler as ReadonlyMap<number, KlasorDugumu>);
  const kaynak = kaynakId === null ? undefined : g.klasorler.get(kaynakId);
  if (kaynak === undefined) throw new Error(`Klasörün yetki kaynağı yok: ${k.id}`);
  const satirlar = (await s.yetkileriOku(db)).filter((y) => y.klasorId === kaynak.id).map((y) => ({ rolId: y.rolId, duzey: y.duzey }));
  const roller = await rollerVeBayraklari(db);
  return {
    klasorId: k.id, ozelYetki: k.ozelYetki, kaynakId: kaynak.id, kaynakAd: kaynak.ad,
    roller: roller.map((r) => ({ id: r.id, ad: r.ad, yonetici: r.yonetici })), satirlar, surum: k.surum,
  };
}

export async function yetkiYazKomutu(
  db: Db, kullanici: Kullanici, klasorId: number, g: { surum: number; ozelYetki: boolean; satirlar: readonly { rolId: number; duzey: VerilenDuzey }[] },
): Promise<YetkiCevabi> {
  const gr = await gorunumKur(db, kullanici);
  const k = klasorIste(gr, klasorId, 'yonetir');
  if (k.ustId === null && !g.ozelYetki) throw dogrulama(ILETILER.kokOzelOlmali, 'ozelYetki');
  const satirlar = g.ozelYetki ? g.satirlar : [];
  if (satirlar.length > 0) {
    const roller = new Map((await rollerVeBayraklari(db)).map((r) => [r.id, r]));
    for (const satir of satirlar) {
      const r = roller.get(satir.rolId);
      if (r === undefined) throw dogrulama(ILETILER.rolYok, 'satirlar');
      if (r.yonetici) throw dogrulama(ILETILER.yoneticiSatiri, 'satirlar');
    }
  }
  await surumluGuncelle({
    guncelle: () => s.yetkiYaz(db, k.id, g.surum, g.ozelYetki, kullanici.id),
    varMi: () => s.klasorVarMi(db, k.id),
    bulunamadiIletisi: ILETILER.klasorYok,
  });
  await s.yetkiSatirlariniYaz(db, k.id, satirlar);
  return yetkiOku(db, kullanici, k.id);
}
