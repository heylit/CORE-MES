import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, cokBuyuk, dogrulama, eskiSurum } from '#cekirdek/hata.ts';
import { DENETIM_EKI_SATIR_SINIRI, type DenetimSecimi, type IkiliCevap } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SablonSahneHareketi, TalimatEksikTipleriCevabi, TalimatOzetiCevabi, TalimatlarCevabi, TalimatAdimi, TalimatSablonKopyalariCevabi, TalimatSablonlariCevabi, TalimatSablonuCevabi, TaslakSahnesi } from '#paylasilan/sozlesme/rota.ts';
import { MEDYA_SINIRI, sablonSahneHareketiSemasi, taslakSahnesiSemasi } from '#paylasilan/sozlesme/rota.ts';
import { malzemeModelRevizyonlari } from '../../geometri/disari.ts';
import { denetimSatiri, medyaTutamagi } from '../../dosya/disari.ts';
import type { BagliDosya } from '#paylasilan/sozlesme/dosya.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { operasyonTipleri as katalogTipleri } from '../../istasyonlar/disari.ts';
import { adimliTalimatMetni, eskiTalimatAdimi, kontrolAyrisi, medyaSinirHatasi, medyaTuru, sahneHatasi, talimatAdimiHatasi, taslakSahnesiKirp, urunMedyaToplami } from '../kurallar.ts';
import type { TalimatAdimiYazisi } from '../kurallar.ts';
import * as s from '../sorgular.ts';
import { SARTNAME_YOK, surumAdimlari, talimatAdimlariKur, urunOzetleri } from './ortak.ts';

// Uç ekrandaki OP numarasıyla gelir (aşama 2'ye kadar); içeride her şey operasyonun kimliğiyle (3250 b).
const opYok = (opNo: number) => dogrulama(`OP ${opNo} bu ürünün hiçbir revizyonunda yok; talimat yazılamaz.`, 'opNo');
async function yazilacakOperasyon(db: Db, urunId: number, opNo: number, revizyonId?: number): Promise<s.OperasyonKimligi> {
  const op = revizyonId !== undefined || (await s.opNoAdimiVarMi(db, urunId, opNo)) ? await s.ekrandakiOperasyon(db, urunId, opNo, revizyonId) : null;
  if (op === null) throw opYok(opNo);
  return op;
}

export async function talimatListesi(db: Db, urunId: number, opNo: number, revizyonId?: number): Promise<TalimatlarCevabi> {
  const op = await s.ekrandakiOperasyon(db, urunId, opNo, revizyonId);
  return op === null ? { taslak: null, surumler: [] } : operasyonTalimatlari(db, op);
}

/* ---------------- taslağın 3B sahnesi (3846 1b) ---------------- */

// Tabloya yazılanı yeniden okurken biçim yine denetlenir: elle bozulmuş satır sahnesiz sayılır, ekrana ve yayına geçmez.
const taslakSahnesiOku = (x: unknown): TaslakSahnesi | null => {
  const r = taslakSahnesiSemasi.safeParse(x);
  return r.success ? r.data : null;
};
const sahneAlani = (x: TaslakSahnesi | null): { sahne?: TaslakSahnesi } => (x === null ? {} : { sahne: x });
const TASLAK_MODEL_YOK = 'Sahnenin 3B modeli bu ürünün yayındaki modeli değil; stüdyoda modeli yeniden seçin.';

// Sahne taslağın adımlarıyla birlikte denetlenir (RT-90..RT-91, 3846); model ürünün yayındaki 3B modellerinden biri olmalıdır.
async function taslakSahnesiDenetle(db: Db, urunId: number, sahne: TaslakSahnesi, adimSayisi: number): Promise<void> {
  if (!(await malzemeModelRevizyonlari(db, urunId)).includes(sahne.modelRevizyonId)) throw dogrulama(TASLAK_MODEL_YOK, 'sahne');
  const hata = sahneHatasi(sahne.adimlar, adimSayisi);
  if (hata !== null) throw dogrulama(hata, 'sahne');
}

async function operasyonTalimatlari(db: Db, op: s.OperasyonKimligi): Promise<TalimatlarCevabi> {
  const satirlar = await s.talimatlar(db, op);
  const tsl = await s.talimatTaslagi(db, op);
  const adlar = await kisiAdlari(db, [...satirlar.map((t) => t.yazanKisiId), ...(tsl ? [tsl.yazanKisiId] : [])]);
  const adimlar = await surumAdimlari(db, satirlar.map((t) => t.id));
  const kokenler = new Map((await s.talimatKokenleri(db, satirlar.map((t) => t.id))).map((k) => [k.sahipId, k]));
  return {
    taslak: tsl && {
      surum: tsl.surum, tabanSurum: tsl.tabanSurum, yazan: { id: tsl.yazanKisiId, ad: adlar.get(tsl.yazanKisiId) ?? null }, yazma: tsl.yazma,
      adimlar: talimatAdimlariKur(await s.taslakAdimlari(db, tsl.id), await s.taslakMedyalari(db, tsl.id)).get(tsl.id) ?? [],
      koken: kokenCevabi(await s.taslakKokeni(db, tsl.id)),
      ...sahneAlani(taslakSahnesiOku(tsl.sahne)),
    },
    surumler: satirlar.map((t) => {
      const a = adimlar.get(t.id);
      return {
        surum: t.surum, metin: t.metin, yazan: { id: t.yazanKisiId, ad: adlar.get(t.yazanKisiId) ?? null }, yazma: t.yazma,
        adimli: a !== undefined, adimlar: a ?? [eskiTalimatAdimi(t.metin)], koken: kokenCevabi(kokenler.get(t.id) ?? null),
      };
    }),
  };
}

/* ---------------- şablon kökeni (2588 a) ---------------- */

type KaynakSablon = { id: number; surum: number };

const kokenCevabi = (k: s.KokenSatiri | null): TalimatlarCevabi['surumler'][number]['koken'] =>
  k && { sablon: { id: k.sablonId, kod: k.sablonKodu, ad: k.sablonAdi }, surum: k.sablonSurum };

// Köken ekranın gördüğü şablon sürümüyle yazılır: şablon o arada değiştiyse kopya eski içeriktir, kayıt yanlış sürümü göstermesin.
// Şablon satırı kilitlenir; böylece denetimle yazım arasında şablon değişemez.
async function kokenDenetle(db: Db, k: KaynakSablon): Promise<s.KokenYazisi> {
  const x = await s.talimatSablonKilitle(db, k.id);
  if (!x) throw bulunamadi(TALIMAT_SABLONU_YOK);
  if (x.surum !== k.surum) throw eskiSurum();
  return { sablonId: k.id, sablonSurum: k.surum };
}

// Verilmeyen köken dayanılan yayın sürümünden gelir: kopyadan düzenlenen sürüm "nereden başladı" bilgisini kaybetmesin (Mimar K1).
async function tabanKokeni(db: Db, op: s.OperasyonKimligi, surum: number | null): Promise<s.KokenYazisi | null> {
  if (surum === null) return null;
  const t = await s.talimatSurumuKimligi(db, op, surum);
  const k = t && (await s.talimatKokenleri(db, [t.id]))[0];
  return k ? { sablonId: k.sablonId, sablonSurum: k.sablonSurum } : null;
}

const kokenCoz = async (db: Db, k: KaynakSablon | null | undefined, taban: () => Promise<s.KokenYazisi | null>): Promise<s.KokenYazisi | null> =>
  k ? kokenDenetle(db, k) : k === null ? null : taban();

/* ---------------- talimat medyası (995 a, 1004 a) ---------------- */

// İçerik ortak dosya deposundadır (ADR 0009); bağ özet başına tek kayıttır, böylece sürümler ve şablon kopyası dosyayı yeniden
// yüklemeden kullanır. İlk bağlayan içeriği kendisi göndermiş olmalıdır (DSb); bağlı dosya her oturuma açıktır (talimat da öyledir).
const medyaDeposu = medyaTutamagi('rota');
const medyaKaydi = (ozet: string): string => `medya:${ozet}`;
// Video yalnız disk deposu açıkken bağlanır (tutamak kapalıyken mp4'ü sınırdan düşürür).
const MEDYA_DOSYA_TURLERI = ['png', 'jpeg', 'webp', 'mp4'] as const;

// Uç denetim ekini komut başına bir kez kabul eder: bir kayıtta birden çok yeni dosya bağlanabildiğinden bağlar ve bırakılan dosyalar burada
// toplanır, komutun sonunda tek çağrıyla yazılır. Sınırı aşan listede son satır yazılmayan satır sayısını söyler.
function ekToplayici(denetimEki: DenetimEki): { ekle: DenetimEki; yaz: () => void } {
  const satirlar: DenetimSecimi[] = [];
  return {
    ekle: (x) => { satirlar.push(...x); },
    yaz: () => {
      if (satirlar.length === 0) return;
      if (satirlar.length <= DENETIM_EKI_SATIR_SINIRI) { denetimEki(satirlar); return; }
      const kalan = satirlar.length - (DENETIM_EKI_SATIR_SINIRI - 1);
      denetimEki([...satirlar.slice(0, DENETIM_EKI_SATIR_SINIRI - 1), { islem: 'dosya-bagi', kalanSatir: kalan }]);
    },
  };
}

async function medyaCoz(
  db: Db, kullanici: Kullanici, m: { ozet: string; ad: string }, denetimEki: DenetimEki,
): Promise<s.MedyaYazisi> {
  const kayit = medyaKaydi(m.ozet);
  const bagli: BagliDosya = (await medyaDeposu.bagliDosyalar(db, kayit))[0]
    ?? await medyaDeposu.dosyaBagla(db, kullanici, { ozet: m.ozet, kayit, ad: m.ad, belgeTuru: null }, {
      turler: MEDYA_DOSYA_TURLERI, azamiBayt: Math.max(MEDYA_SINIRI.resimBayt, MEDYA_SINIRI.videoBayt),
    }).then((d) => { denetimEki([denetimSatiri('bagla', d)]); return d; });
  const tur = medyaTuru(bagli.tur);
  if (tur === null) throw dogrulama('Talimata yalnız resim ve video eklenir.', 'medya');
  const hata = medyaSinirHatasi(tur, bagli.boyut, MEDYA_SINIRI);
  if (hata) throw cokBuyuk(hata);
  return { ozet: m.ozet, ad: m.ad, tur, boyut: bagli.boyut };
}

async function adimYazilari(
  db: Db, kullanici: Kullanici, adimlar: readonly TalimatAdimiYazisi[], denetimEki: DenetimEki,
): Promise<s.TalimatAdimiYazisi[]> {
  for (const [i, a] of adimlar.entries()) {
    const hata = talimatAdimiHatasi(a);
    if (hata) throw dogrulama(hata, `adimlar.${i}`);
  }
  const sonuc: s.TalimatAdimiYazisi[] = [];
  for (const a of adimlar) {
    const medya: s.MedyaYazisi[] = [];
    for (const m of a.medya) medya.push(await medyaCoz(db, kullanici, m, denetimEki));
    const { tur, ayar } = kontrolAyrisi(a.kontrol);
    sonuc.push({ baslik: a.baslik, metin: a.metin, kontrolTuru: tur, kontrolAyari: ayar, zorunlu: a.zorunlu, medya, asama: a.asama, hedefSureDk: a.hedefSureDk });
  }
  return sonuc;
}

// Rotada artık kullanılmayan dosyanın bağı kalkar; dosya modülü bağsız dosyayı süresi dolunca siler.
async function kullanilmayanMedyayiBirak(db: Db, ozetler: readonly string[], denetimEki: DenetimEki): Promise<void> {
  const kullanilan = new Set(await s.kullanilanMedyalar(db, ozetler));
  for (const ozet of new Set(ozetler)) {
    if (kullanilan.has(ozet)) continue;
    for (const d of await medyaDeposu.bagKaldir(db, medyaKaydi(ozet), ozet)) denetimEki([denetimSatiri('kaldir', d)]);
  }
}

// Bağlı medya her oturuma okunur: talimat ve şablon da oturumla okunur.
export async function talimatMedyasi(db: Db, ozet: string): Promise<IkiliCevap> {
  const akis = await medyaDeposu.dosyaAkisi(db, medyaKaydi(ozet), ozet);
  if (!akis) throw bulunamadi('Medya bulunamadı.');
  return akis;
}

export async function talimatYaz(
  db: Db, kullanici: Kullanici, urunId: number, govde: { opNo: number; revizyonId?: number | undefined; metin: string; okunanSurum: number | null },
): Promise<TalimatlarCevabi> {
  const op = await yazilacakOperasyon(db, urunId, govde.opNo, govde.revizyonId);
  const son = (await s.talimatlar(db, op))[0]?.surum ?? null;
  if (son !== govde.okunanSurum) {
    throw eskiSurum();
  }
  await s.talimatEkle(db, op, (son ?? 0) + 1, govde.metin, kullanici.id);
  return operasyonTalimatlari(db, op);
}

// Adımlı yazım da yeni talimat sürümüdür (989 a): metni adım başlıklarıdır, adımlar ayrı tabloda sürüme bağlanır.
export async function adimliTalimatYaz(
  db: Db, kullanici: Kullanici, urunId: number,
  govde: { opNo: number; revizyonId?: number | undefined; okunanSurum: number | null; adimlar: readonly TalimatAdimiYazisi[]; kaynakSablon?: KaynakSablon | null | undefined },
  denetimEki: DenetimEki,
): Promise<TalimatlarCevabi> {
  const ek = ekToplayici(denetimEki);
  const op = await yazilacakOperasyon(db, urunId, govde.opNo, govde.revizyonId);
  const yazilar = await adimYazilari(db, kullanici, govde.adimlar, ek.ekle);
  const toplam = urunMedyaToplami(await s.urunMedyalari(db, urunId), yazilar.flatMap((a) => a.medya));
  if (toplam > MEDYA_SINIRI.urunBayt) throw cokBuyuk('Ürünün talimat medyası 1 GB sınırını aşıyor.');
  const son = (await s.talimatlar(db, op))[0]?.surum ?? null;
  if (son !== govde.okunanSurum) throw eskiSurum();
  const koken = await kokenCoz(db, govde.kaynakSablon, () => tabanKokeni(db, op, son));
  const id = await s.talimatEkle(db, op, (son ?? 0) + 1, adimliTalimatMetni(govde.adimlar), kullanici.id);
  await s.talimatAdimlariniEkle(db, id, yazilar);
  if (koken) await s.talimatKokeniYaz(db, id, koken);
  ek.yaz();
  return operasyonTalimatlari(db, op);
}

/* ---------------- talimat taslağı ve yayını (1194 b) ---------------- */

// Taslak OP başına tektir ve yayınlanana kadar emre geçmez. Yayın, taslağın dayandığı sürümden sonra başka sürüm yayınlanmadıysa yapılır.
const TALIMAT_TASLAGI_KISITLARI = { rota_talimat_taslagi_op_tekil: { ileti: 'Bu OP için başka bir taslak açıldı; ekranı yenile.', alan: 'opNo' } };
const TALIMAT_TASLAGI_YOK = 'Bu OP için talimat taslağı yok.';

const sonYayin = async (db: Db, op: s.OperasyonKimligi): Promise<number | null> => (await s.talimatlar(db, op))[0]?.surum ?? null;

async function taslakAl(db: Db, urunId: number, opNo: number, taslakSurum: number, revizyonId?: number): Promise<{ t: s.TalimatTaslagiSatiri; op: s.OperasyonKimligi }> {
  const op = await s.ekrandakiOperasyon(db, urunId, opNo, revizyonId);
  const t = op === null ? null : await s.talimatTaslagi(db, op, true);
  if (!t || op === null) throw bulunamadi(TALIMAT_TASLAGI_YOK);
  if (t.surum !== taslakSurum) throw eskiSurum();
  return { t, op };
}

export async function talimatTaslakKaydet(
  db: Db, kullanici: Kullanici, urunId: number,
  govde: {
    opNo: number; revizyonId?: number | undefined; okunanSurum: number | null; taslakSurum: number | null; adimlar: readonly TalimatAdimiYazisi[]; kaynakSablon?: KaynakSablon | null | undefined;
    sahne?: TaslakSahnesi | null | undefined;
  },
  denetimEki: DenetimEki,
): Promise<TalimatlarCevabi> {
  const ek = ekToplayici(denetimEki);
  const op = await yazilacakOperasyon(db, urunId, govde.opNo, govde.revizyonId);
  const mevcut = await s.talimatTaslagi(db, op, true);
  if ((mevcut?.surum ?? null) !== govde.taslakSurum) throw eskiSurum();
  if ((await sonYayin(db, op)) !== govde.okunanSurum) throw eskiSurum();
  const koken = govde.kaynakSablon === undefined && mevcut ? undefined
    : await kokenCoz(db, govde.kaynakSablon, () => tabanKokeni(db, op, govde.okunanSurum));
  const yazilar = await adimYazilari(db, kullanici, govde.adimlar, ek.ekle);
  const toplam = urunMedyaToplami(await s.urunMedyalari(db, urunId), yazilar.flatMap((a) => a.medya));
  if (toplam > MEDYA_SINIRI.urunBayt) throw cokBuyuk('Ürünün talimat medyası 1 GB sınırını aşıyor.');
  // Sahne verilmezse (talimat düzenleyicisi) eskisi korunur, kalmayan adımların hareketi düşer; verilirse taslak adımlarıyla denetlenir.
  const eskiSahne = mevcut ? taslakSahnesiOku(mevcut.sahne) : null;
  const sahne = govde.sahne === undefined ? (eskiSahne && taslakSahnesiKirp(eskiSahne, yazilar.length)) : govde.sahne;
  if (govde.sahne) await taslakSahnesiDenetle(db, urunId, govde.sahne, yazilar.length);
  const onceki = mevcut ? (await s.taslakMedyalari(db, mevcut.id)).map((m) => m.ozet) : [];
  const taslakId = await kisitKorumali(TALIMAT_TASLAGI_KISITLARI, () => s.talimatTaslagiYaz(db, {
    operasyonId: op, tabanSurum: govde.okunanSurum, kisiId: kullanici.id, adimlar: yazilar, sahne,
  }, mevcut));
  if (koken !== undefined) await s.taslakKokeniYaz(db, taslakId, koken);
  await kullanilmayanMedyayiBirak(db, onceki, ek.ekle);
  ek.yaz();
  return operasyonTalimatlari(db, op);
}

export async function talimatYayinla(
  db: Db, kullanici: Kullanici, urunId: number, govde: { opNo: number; taslakSurum: number; revizyonId?: number | undefined },
): Promise<TalimatlarCevabi> {
  const { t, op } = await taslakAl(db, urunId, govde.opNo, govde.taslakSurum, govde.revizyonId);
  const son = await sonYayin(db, op);
  if (son !== t.tabanSurum) {
    throw cakisma(`Taslak açıldıktan sonra OP ${govde.opNo} talimatının ${String(son)}. sürümü yayınlandı; taslağı son sürüme bakarak yeniden kaydet.`);
  }
  const satirlar = await s.taslakAdimlari(db, t.id);
  const medyalar = await s.taslakMedyalari(db, t.id);
  const yazilar: s.TalimatAdimiYazisi[] = satirlar.map((a) => ({
    baslik: a.baslik, metin: a.metin, kontrolTuru: a.kontrolTuru, kontrolAyari: a.kontrolAyari, zorunlu: a.zorunlu, asama: a.asama, hedefSureDk: a.hedefSureDk,
    medya: medyalar.filter((m) => m.adimSira === a.sira).map((m) => ({ ozet: m.ozet, ad: m.ad, tur: m.tur, boyut: m.boyut })),
  }));
  // Taslağın sahnesi yeni sürümün ilk sahne sürümüdür (tek kayıt); model bu arada yayından düştüyse yayın durur.
  const sahne = taslakSahnesiOku(t.sahne);
  if (sahne) await taslakSahnesiDenetle(db, urunId, sahne, yazilar.length);
  const yeniSurum = (son ?? 0) + 1;
  const id = await s.talimatEkle(db, op, yeniSurum, adimliTalimatMetni(yazilar), kullanici.id);
  await s.talimatAdimlariniEkle(db, id, yazilar);
  if (sahne) {
    await s.sahneEkle(db, {
      operasyonId: op, talimatSurum: yeniSurum, sahneSurum: 1, modelRevizyonId: sahne.modelRevizyonId,
      adimlar: [...sahne.adimlar].sort((a, b) => a.sira - b.sira), kisiId: kullanici.id,
    });
  }
  const koken = await s.taslakKokeni(db, t.id);
  if (koken) await s.talimatKokeniYaz(db, id, koken);
  await s.talimatTaslagiSil(db, t.id);
  return operasyonTalimatlari(db, op);
}

export async function talimatTaslakSil(
  db: Db, urunId: number, govde: { opNo: number; taslakSurum: number; revizyonId?: number | undefined }, denetimEki: DenetimEki,
): Promise<TalimatlarCevabi> {
  const ek = ekToplayici(denetimEki);
  const { t, op } = await taslakAl(db, urunId, govde.opNo, govde.taslakSurum, govde.revizyonId);
  const ozetler = (await s.taslakMedyalari(db, t.id)).map((m) => m.ozet);
  await s.talimatTaslagiSil(db, t.id);
  await kullanilmayanMedyayiBirak(db, ozetler, ek.ekle);
  ek.yaz();
  return operasyonTalimatlari(db, op);
}

// Emre sabitlenen talimat sürümünün adımları (terminal okur); sürüm yoksa null, düz metin sürüm tek adımdır.
// Emirden gelen okuma iş emrinin operasyon kimliğini verir (3250-2); kimliği olmayan eski iş emri numara defterinden çözülür.
export async function talimatSurumuAdimlari(
  db: Db, malzemeId: number, opNo: number, surum: number, operasyonId: number | null = null,
): Promise<TalimatAdimi[] | null> {
  const op = operasyonId === null ? await s.operasyonBul(db, malzemeId, opNo) : s.operasyonKimligi(operasyonId);
  return op === null ? null : operasyonTalimatAdimlari(db, op, surum);
}

export async function operasyonTalimatAdimlari(db: Db, operasyonId: s.OperasyonKimligi, surum: number): Promise<TalimatAdimi[] | null> {
  const t = await s.talimatSurumuKimligi(db, operasyonId, surum);
  if (!t) return null;
  return (await surumAdimlari(db, [t.id])).get(t.id) ?? [eskiTalimatAdimi(t.metin)];
}

/* ---------------- talimat şablonu (989 a) ---------------- */

type DenetimEki = (satirlar: readonly DenetimSecimi[]) => void;

const TALIMAT_SABLONU_YOK = 'Talimat şablonu bulunamadı.';
const TALIMAT_SABLON_KISITLARI = {
  rota_talimat_sablonu_kod_tekil: { ileti: 'Bu kod başka bir talimat şablonunda kullanılıyor.', alan: 'kod' },
  rota_talimat_sablonu_emre_gelir_tekil: { ileti: 'Bu operasyon tipinde emre kendiliğinden gelen başka bir şablon var.', alan: 'emreGelir' },
};
const OPERASYON_TIPI_YOK = 'Operasyon tipi bulunamadı.';
const EMRE_GELIR_TIPSIZ = 'Emre kendiliğinden gelmesi için operasyon tipi seçin.';

type TipAdlari = ReadonlyMap<number, { id: number; kod: string; ad: string }>;
const tipAdlari = async (db: Db): Promise<TipAdlari> =>
  new Map((await katalogTipleri(db, { pasiflerDahil: true })).map((t) => [t.id, { id: t.id, kod: t.kod, ad: t.ad }]));
const sablonOzeti = (x: s.TalimatSablonSatiri, tipler: TipAdlari) => ({
  id: x.id, kod: x.kod, ad: x.ad, aktif: x.aktif, surum: x.surum, adimSayisi: x.adimSayisi,
  kontrolSayisi: x.kontrolSayisi, resimSayisi: x.resimSayisi, videoSayisi: x.videoSayisi,
  sartname: x.sartnameId === null ? null : { id: x.sartnameId, kod: x.sartnameKodu ?? '', ad: x.sartnameAdi ?? '' },
  operasyonTipi: x.operasyonTipiId === null ? null : (tipler.get(x.operasyonTipiId) ?? { id: x.operasyonTipiId, kod: '', ad: '' }),
  emreGelir: x.emreGelir,
});

export async function talimatSablonlari(db: Db): Promise<TalimatSablonlariCevabi> {
  const tipler = await tipAdlari(db);
  return { sablonlar: (await s.talimatSablonlari(db)).map((x) => sablonOzeti(x, tipler)) };
}

// 4472: Reçete ve Rota adım listesinin "Kendi talimatı" işareti; ekrandaki revizyonda ürünün yayında talimatı olan OP'leri tek okumada.
export async function talimatOzeti(db: Db, urunId: number, revizyonId: number): Promise<TalimatOzetiCevabi> {
  const gecerli = new Map((await s.gecerliTalimatlar(db, urunId)).map((t) => [t.operasyonId, t.surum]));
  const adimlar = (await s.revizyonUrunOperasyonlari(db, revizyonId, urunId)).flatMap((a) => {
    const surum = gecerli.get(a.operasyonId);
    return surum === undefined ? [] : [{ opNo: a.opNo, surum }];
  });
  return { adimlar };
}

// 4472: Talimat şablonları ekranının üst satırı; pasif tip de adıyla gelir (yürürlükteki rotada adı geçiyorsa).
export async function talimatEksikTipleri(db: Db): Promise<TalimatEksikTipleriCevabi> {
  const tipler = await tipAdlari(db);
  return { tipler: (await s.sablonsuzYururlukTipleri(db)).flatMap((x) => { const t = tipler.get(x.operasyonTipiId); return t === undefined ? [] : [t]; }) };
}

export async function talimatSablonu(db: Db, id: number): Promise<TalimatSablonuCevabi> {
  const x = (await s.talimatSablonlari(db, [id]))[0];
  if (!x) throw bulunamadi(TALIMAT_SABLONU_YOK);
  const hareketler = new Map((await s.talimatSablonHareketleri(db, id)).flatMap((h) => {
    const r = sablonSahneHareketiSemasi.safeParse(h.hareket);
    return r.success ? [[h.adimSira, r.data] as const] : [];
  }));
  const adimlar = talimatAdimlariKur(await s.talimatSablonAdimlari(db, id), await s.sablonMedyalari(db, id)).get(id) ?? [];
  return { sablon: { ...sablonOzeti(x, await tipAdlari(db)), adimlar: adimlar.map((a) => ({ ...a, sahneHareketi: hareketler.get(a.sira) ?? null })) } };
}

// Kopyalar şablonun güncel sürümüyle karşılaştırılır; ürün özeti malzemeler modülünden toplu alınır.
export async function talimatSablonKopyalari(db: Db, id: number): Promise<TalimatSablonKopyalariCevabi> {
  const x = (await s.talimatSablonlari(db, [id]))[0];
  if (!x) throw bulunamadi(TALIMAT_SABLONU_YOK);
  const satirlar = await s.sablonKopyalari(db, id);
  const urunler = await urunOzetleri(db, satirlar.map((k) => k.malzemeId));
  return {
    sablon: { id: x.id, kod: x.kod, ad: x.ad, surum: x.surum },
    kopyalar: satirlar.flatMap((k) => {
      const urun = urunler.get(k.malzemeId);
      return urun ? [{ urun, opNo: k.opNo, talimatSurumu: k.talimatSurumu, taslak: k.taslak, sablonSurumu: k.sablonSurumu, geride: k.sablonSurumu < x.surum, gecerli: k.gecerli }] : [];
    }),
  };
}

async function sablonSartnamesiDenetle(db: Db, sartnameId: number | null): Promise<void> {
  if (sartnameId !== null && !(await s.sartnameVarMi(db, sartnameId))) throw dogrulama(SARTNAME_YOK, 'sartnameId');
}

// 3249 b: tip katalogda olmalı (pasif tip eski şablonda kalabilir, yeni seçimde de kabul edilir: emre gelmesi rota adımına bağlıdır).
async function sablonOperasyonu(db: Db, tipId: number | null, emreGelir: boolean): Promise<{ operasyonTipiId: number | null; emreGelir: boolean }> {
  if (tipId !== null && !(await tipAdlari(db)).has(tipId)) throw dogrulama(OPERASYON_TIPI_YOK, 'operasyonTipiId');
  if (emreGelir && tipId === null) throw dogrulama(EMRE_GELIR_TIPSIZ, 'emreGelir');
  return { operasyonTipiId: tipId, emreGelir };
}

export async function talimatSablonEkle(
  db: Db, kullanici: Kullanici,
  g: { kod: string; ad: string; sartnameId: number | null; adimlar: readonly TalimatAdimiYazisi[]; operasyonTipiId?: number | null | undefined; emreGelir?: boolean | undefined },
  denetimEki: DenetimEki,
): Promise<TalimatSablonuCevabi> {
  const ek = ekToplayici(denetimEki);
  await sablonSartnamesiDenetle(db, g.sartnameId);
  const op = await sablonOperasyonu(db, g.operasyonTipiId ?? null, g.emreGelir ?? false);
  const yazilar = await adimYazilari(db, kullanici, g.adimlar, ek.ekle);
  const id = await kisitKorumali(TALIMAT_SABLON_KISITLARI, () => s.talimatSablonEkle(db, { ...g, ...op }));
  await s.talimatSablonAdimlariniYaz(db, id, yazilar);
  await s.talimatSablonHareketleriniYaz(db, id, sahneHareketleri(g.adimlar));
  ek.yaz();
  return talimatSablonu(db, id);
}

// Hareketi olmayan adım için satır yazılmaz; sıra adımın yeni sırasıdır (adımlar bütün olarak 1'den yeniden yazılır).
const sahneHareketleri = (adimlar: readonly TalimatAdimiYazisi[]): { adimSira: number; hareket: SablonSahneHareketi }[] =>
  adimlar.flatMap((a, i) => (a.sahneHareketi ? [{ adimSira: i + 1, hareket: a.sahneHareketi }] : []));

async function sablonKomutIcinAl(db: Db, id: number, surum: number): Promise<void> {
  const x = await s.talimatSablonKilitle(db, id);
  if (!x) throw bulunamadi(TALIMAT_SABLONU_YOK);
  if (x.surum !== surum) throw eskiSurum();
}

export async function talimatSablonKaydet(
  db: Db, kullanici: Kullanici, id: number,
  g: { surum: number; ad: string; sartnameId: number | null; adimlar: readonly TalimatAdimiYazisi[]; operasyonTipiId?: number | null | undefined; emreGelir?: boolean | undefined },
  denetimEki: DenetimEki,
): Promise<TalimatSablonuCevabi> {
  const ek = ekToplayici(denetimEki);
  await sablonKomutIcinAl(db, id, g.surum);
  await sablonSartnamesiDenetle(db, g.sartnameId);
  const simdi = (await s.talimatSablonlari(db, [id]))[0];
  const op = await sablonOperasyonu(db, g.operasyonTipiId === undefined ? (simdi?.operasyonTipiId ?? null) : g.operasyonTipiId, g.emreGelir ?? simdi?.emreGelir ?? false);
  const yazilar = await adimYazilari(db, kullanici, g.adimlar, ek.ekle);
  const onceki = (await s.sablonMedyalari(db, id)).map((m) => m.ozet);
  await kisitKorumali(TALIMAT_SABLON_KISITLARI, () => s.talimatSablonGuncelle(db, id, { ...g, ...op }));
  await s.talimatSablonAdimlariniYaz(db, id, yazilar);
  await s.talimatSablonHareketleriniYaz(db, id, sahneHareketleri(g.adimlar));
  await kullanilmayanMedyayiBirak(db, onceki, ek.ekle);
  ek.yaz();
  return talimatSablonu(db, id);
}

// Şablon silinmez, pasife alınır: kopyalanmış talimatlar şablona bağlı değildir, pasif şablon yalnız seçimden çıkar.
export async function talimatSablonDurumuYaz(db: Db, id: number, g: { surum: number; aktif: boolean }): Promise<TalimatSablonuCevabi> {
  await sablonKomutIcinAl(db, id, g.surum);
  await s.talimatSablonDurumu(db, id, g.aktif);
  return talimatSablonu(db, id);
}

// 3249-2 a: Adım Durumu'nun "Şablona da ekle"si. Hedef adımın operasyon tipinin emre gelen aktif şablonudur; madde şablonun sonuna
// eklenir ve şablon kaydetle aynı yoldan (aynı adım kuralları, sürüm artışı, denetim) yeni sürüm alır. Açık emirler değişmez: şablon
// emre kopyalanır, bağ kurulmaz. Yetki çağıran ucun işidir (iki yetki birlikte, Risk K2).
const EMRE_GELEN_SABLON_YOK = 'Bu adımın operasyon tipinin emre gelen şablonu yok.';
const SABLON_DOLU = 'Şablonda en çok 30 adım olur.';
export async function emreGelenSablonOzetleri(db: Db, tipIdleri: readonly number[]): Promise<Map<number, { id: number; kod: string; ad: string }>> {
  const tekil = [...new Set(tipIdleri)];
  if (tekil.length === 0) return new Map();
  const baglar = await s.emreGelenSablonlar(db, tekil);
  const satirlar = new Map((await s.talimatSablonlari(db, baglar.map((b) => b.id))).map((x) => [x.id, x]));
  return new Map(baglar.flatMap((b) => {
    const x = satirlar.get(b.id);
    return x === undefined ? [] : [[b.operasyonTipiId, { id: x.id, kod: x.kod, ad: x.ad }] as const];
  }));
}
export async function emreGelenSablonaAdimEkle(
  db: Db, kullanici: Kullanici, operasyonTipiId: number, adim: { baslik: string; kontrol: TalimatAdimi['kontrol']; asama: TalimatAdimi['asama'] }, denetimEki: DenetimEki,
): Promise<{ id: number; kod: string; surum: number }> {
  const bag = (await s.emreGelenSablonlar(db, [operasyonTipiId]))[0];
  if (bag === undefined) throw cakisma(EMRE_GELEN_SABLON_YOK);
  const x = (await s.talimatSablonlari(db, [bag.id]))[0];
  if (x === undefined) throw cakisma(EMRE_GELEN_SABLON_YOK);
  const mevcut = (await talimatSablonu(db, bag.id)).sablon.adimlar;
  if (mevcut.length >= 30) throw cakisma(SABLON_DOLU);
  const adimlar: TalimatAdimiYazisi[] = [
    ...mevcut.map((a) => ({ baslik: a.baslik, metin: a.metin, kontrol: a.kontrol, zorunlu: a.zorunlu, medya: a.medya.map((m) => ({ ozet: m.ozet, ad: m.ad })), asama: a.asama, hedefSureDk: a.hedefSureDk, sahneHareketi: a.sahneHareketi })),
    { baslik: adim.baslik, metin: null, kontrol: adim.kontrol, zorunlu: false, medya: [], asama: adim.asama, hedefSureDk: null },
  ];
  const c = await talimatSablonKaydet(db, kullanici, bag.id, { surum: x.surum, ad: x.ad, sartnameId: x.sartnameId, adimlar, operasyonTipiId: x.operasyonTipiId, emreGelir: x.emreGelir }, denetimEki);
  return { id: c.sablon.id, kod: c.sablon.kod, surum: c.sablon.surum };
}
