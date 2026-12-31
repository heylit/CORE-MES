import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { HataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hataliKaydet } from './hatali-parca.ts';
import { adimaGiren, fasonOzeti, topluGirenOkumasi } from './is-emri-servis.ts';
import { adetOnculleri, adimTuketimi, EMIR_YOK, fasonMu, IS_EMRI_YOK, KAPANIS_KILITLI, onculdenGelen } from './kurallar.ts';
import { saglamSayimiBildir } from './sayim-olayi.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import * as s from './sorgular.ts';
import type { IsEmriSatiri } from './sorgular.ts';

// 4877 D3c: sınır dışı ölçüm yüzünden parçanın sağlamdan karar bekleyene ayrılması ve ayrılanın kararı. Hangi parçanın ayrılacağını Kalite
// Merkezi hesaplar (ölçüm onundur); stok yarısını aynı işlemde o çağırır.

// Hatalı kaydıyla aynı kilit: sağlamı azaltan işlem, emri bütün üstleriyle birlikte yazmak için kilitler. Kararı da burada kilitlenir (hesabiKilitle).
export async function olcumAyirmasiIcinKilitle(db: Db, uretimEmriId: number): Promise<void> {
  if (!(await s.hesabiKilitle(db, uretimEmriId, { ustleriyle: true }))) throw bulunamadi(EMIR_YOK);
}

export interface OlcumAyirmasiOkumasi {
  uretimEmriId: number; opNo: number; kapanisTamam: boolean; calisiyor: boolean; smartesYonetiyor: boolean;
  // Adımın bütün sağlam satırları; aynı balon için ayrılıp kaliteden sağlam dönenler ayrıca.
  sayimlar: (s.AyrilabilirSayim & { gecmis: boolean })[]; kararliSaglam: { zaman: string; adet: number }[];
  // Adımın sağlamından sonraki adımın almadığı; kolda sonraki adım katıldığı emirdedir.
  ilerlememis: number;
  ardiliBasladi: boolean;
}
export async function olcumAyirmasiOkumasi(db: Db, isEmriId: number, makineId: number, ayirmaIdleri: readonly number[]): Promise<OlcumAyirmasiOkumasi> {
  const adim = await s.isEmriBul(db, isEmriId);
  if (adim === null) throw bulunamadi(IS_EMRI_YOK);
  const adimSaglami = Math.max(0, (await s.adimSayaclariGetir(db, [isEmriId]))[0]?.saglam ?? 0);
  const { kalan, basladi } = await sonrakindenKalan(db, adim);
  return {
    uretimEmriId: adim.uretimEmriId, opNo: adim.opNo, calisiyor: adim.durum === 'calisiyor',
    kapanisTamam: await s.kapanmisMi(db, adim.uretimEmriId), smartesYonetiyor: (await s.ustEmirBul(db, adim.uretimEmriId))?.smartesYonetiyor === true,
    sayimlar: await s.adiminSaglamSatirlari(db, isEmriId), kararliSaglam: await s.ayirmadanSaglamDenenler(db, isEmriId, makineId, ayirmaIdleri),
    ilerlememis: kalan === null ? adimSaglami : Math.min(adimSaglami, Math.max(0, kalan)), ardiliBasladi: basladi,
  };
}

// Adımı bekleyen adımların girenden daha almadığı, bu adımın birimiyle; bekleyen adım yoksa null. Başka öncülün azlığı bu adımın parçasını
// ilerlemiş göstermez: giren yalnız bu öncülden okunur.
async function sonrakindenKalan(db: Db, adim: IsEmriSatiri): Promise<{ kalan: number | null; basladi: boolean }> {
  const kendi = await s.isEmirleriGetir(db, [adim.uretimEmriId]);
  let hepsi = kendi;
  let ardillar = kendi.filter((i) => i.bagimlilik !== 'bagimsiz' && adetOnculleri(kendi, i).some((o) => o.id === adim.id));
  let kolda = false;
  if (ardillar.length === 0) {
    const [hedef] = await s.katildigiEmirler(db, [adim.uretimEmriId]);
    if (hedef?.opNo == null) return { kalan: null, basladi: false };
    hepsi = await s.isEmirleriGetir(db, [hedef.emirId]);
    ardillar = hepsi.filter((i) => i.opNo === hedef.opNo);
    kolda = true;
  }
  if (ardillar.length === 0) return { kalan: null, basladi: false };
  const okuma = topluGirenOkumasi(db, hepsi);
  const sayac = new Map((await s.adimSayaclariGetir(db, [adim.id, ...ardillar.map((a) => a.id)])).map((x) => [x.isEmriId, x]));
  const verdigi = (o: IsEmriSatiri): number => (o.durum === 'tamam' ? o.saglamAdet ?? 0 : sayac.get(o.id)?.saglam ?? 0);
  const kalanlar: number[] = [];
  for (const a of ardillar) {
    const giren = await adimaGiren(db, a.uretimEmriId, hepsi, a, kolda ? undefined : (o) => (o.id === adim.id ? verdigi(o) : Infinity), okuma);
    if (giren === null || !Number.isFinite(giren)) continue;
    const aldigi = fasonMu(a) ? fasonOzeti(await okuma.fasonHareketleri(a.id)).gonderilen : adimTuketimi(sayac.get(a.id));
    kalanlar.push(onculdenGelen(Math.max(0, giren - aldigi), a, adim));
  }
  return { kalan: kalanlar.length === 0 ? null : Math.min(...kalanlar), basladi: ardillar.some((a) => a.durum !== 'bekliyor') };
}

// Kapanışı onaylanmış emrin sayımı değişmez; SmartES'in yönettiği emirde satır yeni parça saymaz, sayılmışı sınıflar.
async function yazariyla<T>(db: Db, uretimEmriId: number, yaz: () => Promise<T>): Promise<T> {
  const e = await s.ustEmirBul(db, uretimEmriId);
  if (e === null) throw bulunamadi(EMIR_YOK);
  if (await s.kapanmisMi(db, uretimEmriId)) throw cakisma(KAPANIS_KILITLI);
  return e.smartesYonetiyor ? smartesYazariyla(db, yaz) : yaz();
}

export async function sayimlariAyir(db: Db, g: { uretimEmriId: number; isEmriId: number; ayirmaId: number; kisiId: number; satirlar: readonly s.AyrilabilirSayim[] }): Promise<void> {
  const adet = g.satirlar.reduce((t, x) => t + x.adet, 0);
  if (adet === 0) return;
  await yazariyla(db, g.uretimEmriId, async () => {
    const an = await s.anAl(db);
    for (const { zaman, adet: n, ...grup } of g.satirlar) await s.ayirmaSatirlariEkle(db, g.uretimEmriId, grup, zaman, n, g.ayirmaId, an, g.kisiId);
    await s.bitmisSaglamaEkle(db, g.uretimEmriId, g.isEmriId, -adet);
  });
}

// Ayrılanın kararı: sağlam geri döner, red redde kalır (ilk parça reddindeki gibi). Stok yarısı çağıranındır.
export async function ayrilaniSonuclandir(
  db: Db, g: { uretimEmriId: number; isEmriId: number; ayirmaId: number; kisiId: number; karar: 'saglam' | 'red'; satirlar: readonly s.AyrilanSatiri[] },
): Promise<void> {
  await yazariyla(db, g.uretimEmriId, async () => {
    const an = await s.anAl(db);
    for (const { emirId, zaman, adet, ...grup } of g.satirlar) await s.kararSatirlariEkle(db, emirId, grup, g.karar, zaman, adet, an, g.kisiId, g.ayirmaId);
    if (g.karar === 'saglam') await s.bitmisSaglamaEkle(db, g.uretimEmriId, g.isEmriId, g.satirlar.reduce((t, x) => t + x.adet, 0));
  });
}

// Adım sürerken hatalı kararı operatörün hatalı kaydıyla aynı yoldur; parça sağlamdan değil ayrılandan düşer. Satırlar tek lotundur.
export async function ayrilaniHataliKaydet(
  db: Db, kullanici: Kullanici,
  g: { uretimEmriId: number; isEmriId: number; makineId: number; ayirmaId: number; hurdaNedeniKodu: string; aciklama: string | null; satirlar: readonly s.AyrilanSatiri[] },
): Promise<HataliCevabi> {
  const adet = g.satirlar.reduce((t, x) => t + x.adet, 0);
  const refakatPartisiId = g.satirlar[0]?.refakatPartisiId ?? null;
  return yazariyla(db, g.uretimEmriId, () => hataliKaydet(db, kullanici.id, g.uretimEmriId, {
    adet, hurdaNedeniKodu: g.hurdaNedeniKodu, aciklama: g.aciklama, isEmriId: g.isEmriId, saglamdan: true, ...(refakatPartisiId === null ? {} : { refakatPartisiId }),
  }, false, {
    makineId: g.makineId,
    dus: async () => {
      const an = await s.anAl(db);
      const uyarilar: string[] = [];
      for (const { emirId, zaman, adet: n, ...grup } of g.satirlar) await s.ayrilandanDus(db, emirId, grup, zaman, n, g.ayirmaId, an, kullanici.id);
      for (const istasyonId of new Set(g.satirlar.map((x) => x.istasyonId))) {
        const fark = -g.satirlar.reduce((t, x) => t + (x.istasyonId === istasyonId ? x.adet : 0), 0);
        const uyari = await saglamSayimiBildir(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, istasyonId, kisiId: kullanici.id, fark, kaliteDurumu: 'karar_bekliyor', ayirmaId: g.ayirmaId, refakatPartisiId, olcumleAyrilan: true });
        if (uyari !== null) uyarilar.push(uyari);
      }
      return [...new Set(uyarilar)].join(' ') || null;
    },
  }));
}
