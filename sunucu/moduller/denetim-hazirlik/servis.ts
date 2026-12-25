import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, cokBuyuk, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { AZAMI_EK_BAYT } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import type { BelgeCevabi, BenCevabi, EkCevabi, EkIcerikCevabi, Filtre, KilitCevabi, OlcuAletleriCevabi, Sira, SorguCevabi, YazGovdesi } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import { ekMime } from '../dosya/disari.ts';
import { aletlerVeKayitlari } from '../kalibrasyon/disari.ts';
import { kisileriListele } from '../kisiler/disari.ts';
import {
  OLCU_ALETI_KAYIT_ADEDI, olcuAletleriKaydi, AZAMI_YENI_ANMA, belgeKotaReddi, kilitSahibi, yeniAnmalar,
  KURULUM_ISARETI, baslangicBelgeleri, ekAnmasi, ekKotaReddi, ekOkunurMu, degistirebilirMi, derinBirlestir, erisebilirMi, izinliBelgeMi, izinliKoleksiyonMu, kilitAlinirMi, sonParca, sorgula, ustYolu,
  yonetimGerekirMi, ORTAK_KAYIT_YOLU, takvimDenetimleri,
} from './kurallar.ts';
import type { Veri } from './kurallar.ts';
import { belgeDenetimiTakvimi, aktarilmayanlar } from './belge-denetimleri/servis.ts';
import { icDenetimTakvimi } from './ic-denetimler/servis.ts';
import * as sorgular from './sorgular.ts';
import type { KilitliBelge } from './sorgular.ts';

// Akış: yetkiyi uç verir; burada kişiye özel alan, sürüm denetimi ve birleştirme uygulanır.

const ISLEM_YAZ = 'denetim-hazirlik.yaz';
const ISLEM_YONET = 'denetim-hazirlik.yonet';

function erisimDenetle(kullanici: Kullanici, yol: string): void {
  if (!erisebilirMi(yol, kullanici.id)) throw yetkiYok('Bu kayıt başka bir kişiye özeldir.');
}

const DEPO_DISI = 'Bu uç yalnız Denetim sayfasının kaydına açıktır.';
function belgeDenetle(kullanici: Kullanici, yol: string): void {
  if (!izinliBelgeMi(yol)) throw yetkiYok(DEPO_DISI);
  erisimDenetle(kullanici, yol);
}

// Kimlik oturumdan gelir; gövdedeki hiçbir alan sahipliği belirlemez.
function sahiplikDenetle(kullanici: Kullanici, yol: string, mevcut: KilitliBelge | null): void {
  if (mevcut !== null && !degistirebilirMi(yol, kullanici.id, mevcut.olusturanKisiId)) {
    throw yetkiYok('Bu kaydı yalnız oluşturan kişi değiştirebilir ya da silebilir.');
  }
}

// 226 a: uç yazma yetkisini verir; ortak kaydı silen ya da boşaltan sonuç ayrıca yönetim ister (kural `yonetimGerekirMi`).
function yonetimDenetle(kullanici: Kullanici, yol: string, eski: Veri | null, yeni: Veri | null): void {
  if (!kullanici.islemler.includes(ISLEM_YONET) && yonetimGerekirMi(yol, eski, yeni)) {
    throw yetkiYok('Profil silme, sıfırlama ve bütün kaydı silme yalnız yönetici tarafından yapılabilir.');
  }
}

// Yeni belge kotası (DH-3): yalnız belge yokken; var olanın güncellenmesi sayılmaz.
async function belgeKotaDenetle(db: Db, kullanici: Kullanici, mevcut: KilitliBelge | null): Promise<void> {
  if (mevcut !== null) return;
  await sorgular.belgeKotaKilidi(db);
  const ret = belgeKotaReddi(await sorgular.belgeSayilari(db, kullanici.id));
  if (ret === 'kisi') throw cokBuyuk('Denetim sayfasında açtığınız kayıtların sayısı kişi sınırına ulaştı.');
  if (ret === 'toplam') throw cokBuyuk('Denetim sayfasının kayıt deposu dolu.');
}

// Yazma, kişinin okuyamadığı eki belgeye anarak kendine açamaz (DH-3); anma eki okutur. Olmayan ek ile okunamayan ek aynı
// cevabı alır (`ekOku` gibi): kimlik yoklanamaz.
async function anmaDenetle(db: Db, kullanici: Kullanici, eski: Veri | null, yeni: Veri): Promise<void> {
  const yeniler = yeniAnmalar(eski, yeni);
  if (yeniler.length > AZAMI_YENI_ANMA) throw dogrulama(`Bir yazmada en çok ${String(AZAMI_YENI_ANMA)} yeni ek anılabilir.`, 'veri');
  for (const id of yeniler) {
    const yukleyen = await sorgular.ekYukleyeni(db, id);
    if (yukleyen === null || !ekOkunurMu(yukleyen, await sorgular.ekiAnanYollar(db, ekAnmasi(id)), kullanici.id)) {
      throw bulunamadi('Dosya bulunamadı.');
    }
  }
}

// Eski denetim kaydı (4881 D2c) okunur, yazılmaz. Yazan üç uç da buradan geçer; kişiye özel ekran durumu (`data/users/...`) açıktır.
function eskiKayitDenetle(yol: string): void {
  if (yol === ORTAK_KAYIT_YOLU) throw yetkiYok('Eski denetim kaydı artık salt okunur; yeni kayıtlar İç denetim ve Belge denetimleri bölümlerine girilir.');
}

export async function sorgu(
  db: Db, kullanici: Kullanici, k: { koleksiyon: string; filtreler?: Filtre[] | undefined; sira?: Sira | undefined; sinir?: number | undefined },
): Promise<SorguCevabi> {
  if (!izinliKoleksiyonMu(k.koleksiyon)) throw yetkiYok(DEPO_DISI);
  erisimDenetle(kullanici, k.koleksiyon);
  const belgeler = sorgula(await sorgular.koleksiyonBelgeleri(db, k.koleksiyon), {
    ...(k.filtreler === undefined ? {} : { filtreler: k.filtreler }),
    ...(k.sira === undefined ? {} : { sira: k.sira }),
    ...(k.sinir === undefined ? {} : { sinir: k.sinir }),
  });
  return { belgeler, damga: await sorgular.damga(db) };
}

export async function belgeOku(db: Db, kullanici: Kullanici, yol: string): Promise<BelgeCevabi> {
  belgeDenetle(kullanici, yol);
  return { belge: await sorgular.belgeGetir(db, yol), damga: await sorgular.damga(db) };
}

export async function belgeYaz(db: Db, kullanici: Kullanici, g: YazGovdesi): Promise<BelgeCevabi> {
  belgeDenetle(kullanici, g.yol);
  eskiKayitDenetle(g.yol);
  const mevcut = await sorgular.belgeKilitle(db, g.yol);
  sahiplikDenetle(kullanici, g.yol, mevcut);
  if (g.beklenenSurum !== undefined && (mevcut?.surum ?? null) !== g.beklenenSurum) {
    throw cakisma('Kayıt siz açtıktan sonra değişti; sayfayı yenileyip yeniden deneyin.');
  }
  let veri: Veri = g.veri;
  if (g.kip === 'birlestir') {
    if (mevcut === null) throw bulunamadi('Güncellenecek kayıt yok.');
    veri = derinBirlestir(mevcut.veri, g.veri);
  }
  yonetimDenetle(kullanici, g.yol, mevcut?.veri ?? null, veri);
  await anmaDenetle(db, kullanici, mevcut?.veri ?? null, veri);
  await belgeKotaDenetle(db, kullanici, mevcut);
  const belge = await sorgular.belgeYaz(db, { yol: g.yol, ust: ustYolu(g.yol), kimlik: sonParca(g.yol), veri, kisiId: kullanici.id });
  return { belge, damga: belge.surum };
}

export async function belgeSil(db: Db, kullanici: Kullanici, yol: string): Promise<{ silindi: boolean; damga: number }> {
  belgeDenetle(kullanici, yol);
  eskiKayitDenetle(yol);
  const mevcut = await sorgular.belgeKilitle(db, yol);
  sahiplikDenetle(kullanici, yol, mevcut);
  yonetimDenetle(kullanici, yol, mevcut?.veri ?? null, null);
  const silindi = await sorgular.belgeSil(db, yol);
  return { silindi, damga: await sorgular.damga(db) };
}

// Belge yoksa boş gövdeyle açılır; kilit verisi verildiyse belgeye birleşir.
export async function kilitle(db: Db, kullanici: Kullanici, g: { yol: string; sahip: string; sureMs: number; veri?: Veri | undefined }): Promise<KilitCevabi> {
  belgeDenetle(kullanici, g.yol);
  eskiKayitDenetle(g.yol);
  const mevcut = await sorgular.belgeKilitle(db, g.yol);
  sahiplikDenetle(kullanici, g.yol, mevcut);
  const simdi = await sorgular.simdiMs(db);
  const sahip = kilitSahibi(kullanici.id, g.sahip);
  if (mevcut !== null && !kilitAlinirMi({ sahip: mevcut.kilitSahibi, bitis: mevcut.kilitBitis }, sahip, simdi)) {
    return { alindi: false, surum: null, bitis: await sorgular.kilitBitisi(db, g.yol) };
  }
  if (mevcut === null || g.veri !== undefined) {
    const veri = derinBirlestir(mevcut?.veri ?? {}, g.veri ?? {});
    yonetimDenetle(kullanici, g.yol, mevcut?.veri ?? null, veri);
    await anmaDenetle(db, kullanici, mevcut?.veri ?? null, veri);
    await belgeKotaDenetle(db, kullanici, mevcut);
    await sorgular.belgeYaz(db, { yol: g.yol, ust: ustYolu(g.yol), kimlik: sonParca(g.yol), veri, kisiId: kullanici.id });
  }
  const kilit = await sorgular.kilitYaz(db, g.yol, sahip, g.sureMs);
  return { alindi: true, surum: kilit.surum, bitis: kilit.bitis };
}

// 329 a: prototipin kalibrasyon sekmesindeki cihaz listesi; ölçü aletlerinin tek kaynağı Kalibrasyondur.
export async function olcuAletleri(db: Db): Promise<OlcuAletleriCevabi> {
  return { aletler: olcuAletleriKaydi(await aletlerVeKayitlari(db, OLCU_ALETI_KAYIT_ADEDI)) };
}

export async function damga(db: Db): Promise<{ damga: number }> {
  return { damga: await sorgular.damga(db) };
}

export async function ben(db: Db, kullanici: Kullanici): Promise<BenCevabi> {
  const kurulumGerekli = KURULUM_ISARETI !== null && (await sorgular.varOlanYollar(db, [KURULUM_ISARETI])).length === 0;
  return {
    kisi: { id: kullanici.id, ad: kullanici.ad },
    yazabilir: false,
    yonetici: false,
    denetimYazabilir: kullanici.islemler.includes(ISLEM_YAZ),
    kurulumGerekli,
  };
}

// Prototiplerin kişi seçimi ve adları için aktif kişiler; adı başka modülün (kisiler) tek kaynağından gelir.
export async function kisiler(db: Db): Promise<{ kisiler: { id: number; ad: string }[] }> {
  return { kisiler: (await kisileriListele(db)).filter((k) => k.aktif).map(({ id, ad }) => ({ id, ad })) };
}

// Yalnız işaret belgesi yokken; var olan belge üzerine yazılmaz.
export async function kurulum(db: Db, kullanici: Kullanici): Promise<{ kurulan: number }> {
  if (KURULUM_ISARETI === null || (await sorgular.varOlanYollar(db, [KURULUM_ISARETI])).length > 0) return { kurulan: 0 };
  const belgeler = baslangicBelgeleri({ id: kullanici.id, ad: kullanici.ad }, await sorgular.simdiMs(db));
  const varOlan = new Set(await sorgular.varOlanYollar(db, belgeler.map((b) => b.yol)));
  let kurulan = 0;
  for (const b of belgeler) {
    if (varOlan.has(b.yol)) continue;
    await sorgular.belgeYaz(db, { yol: b.yol, ust: ustYolu(b.yol), kimlik: sonParca(b.yol), veri: b.veri, kisiId: kullanici.id });
    kurulan += 1;
  }
  return { kurulan };
}

// Tür yükleyenin bildirdiğinden değil içerikten bulunur (GG-1): HTML ya da SVG Blob olarak açılınca betik çalıştırırdı.
export async function ekYukle(db: Db, kullanici: Kullanici, g: { ad: string; veri: string }): Promise<EkCevabi> {
  const icerik = Buffer.from(g.veri, 'base64');
  if (icerik.length === 0) throw dogrulama('Dosya boş.', 'veri');
  if (icerik.length > AZAMI_EK_BAYT) throw dogrulama('Dosya bu modülde en çok 700 KB olabilir.', 'veri');
  await sorgular.ekKotaKilidi(db);
  const ret = ekKotaReddi({ ...(await sorgular.ekBaytlari(db, kullanici.id)), yeniBayt: icerik.length });
  if (ret === 'kisi') throw cokBuyuk('Yüklediğiniz eklerin toplamı bu modüldeki kişi sınırını aşıyor.');
  if (ret === 'toplam') throw cokBuyuk('Denetim sayfasının ek deposu dolu.');
  return sorgular.ekEkle(db, { ad: g.ad, tur: ekMime(icerik), icerik, kisiId: kullanici.id });
}

// Okunamayan ek ile olmayan ek aynı cevabı alır: kimlik yoklanamaz. Tür okurken de içerikten bulunur; eski satırların
// bildirilmiş türü kullanılmaz.
export async function ekOku(db: Db, kullanici: Kullanici, id: string): Promise<EkIcerikCevabi> {
  const ek = await sorgular.ekGetir(db, id);
  if (ek === null || !ekOkunurMu(ek.yukleyenKisiId, await sorgular.ekiAnanYollar(db, ekAnmasi(id)), kullanici.id)) {
    throw bulunamadi('Dosya bulunamadı.');
  }
  return { id: ek.id, ad: ek.ad, tur: ekMime(ek.icerik), boyut: ek.boyut, veri: ek.icerik.toString('base64') };
}

// Takvim (891): yetkiyi çağıran modül denetler (denetim-hazirlik.oku). Ortak kayıt okunur; kişiye özel alan okunmaz.
export async function takvimKayitlari(db: Db, baslangic: string, bitis: string, bugun = tesisGunu(new Date())): Promise<TakvimKaydi[]> {
  const belge = await sorgular.belgeGetir(db, ORTAK_KAYIT_YOLU);
  // Yeni yere kopyalanan tarih yalnız oradan okunur; kopyalanamayan elle eklenir, eskisi gösterilirse kapatılamaz.
  const kalan = new Set((await aktarilmayanlar(db) ?? []).filter((d) => d.sorun === null).map((d) => d.kimlik));
  const eski: TakvimKaydi[] = takvimDenetimleri(belge?.veri ?? null, baslangic, bitis, bugun).filter((d) => kalan.has(d.kimlik)).map((d) => ({
    kaynak: 'denetim', kimlik: d.kimlik, tarih: d.tarih, no: null, baslik: d.baslik, ilgili: d.profil, durum: d.durum, bitti: d.bitti,
  }));
  return [...eski, ...await belgeDenetimiTakvimi(db, baslangic, bitis, bugun), ...await icDenetimTakvimi(db, baslangic, bitis)].sort((a, b) => (a.tarih < b.tarih ? -1 : a.tarih > b.tarih ? 1 : 0));
}
