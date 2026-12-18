import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { AcilisTekrarCevabi, AcilisTekrari } from '#paylasilan/sozlesme/stok.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { ACILIS_OTURUM_IPTAL, ACILIS_TEKRAR_ILK_SAYAN, acilisTekrarIstekEngeli, acilisTekrarKarari, acilisTekrarSayimEngeli, binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { bakiyeDegistir, hareket, korumali } from './ortak.ts';

// 4596 M8: açılış sayımında palet başına tekrar sayım. Kör sayım (M9 gibi uçta): sayım onaylamayan, ilk miktarı ve ikinci sayıyı görmez,
// yalnız sayılacak paletleri (göz, malzeme, lot) görür. Kilit sırası satır yazımıyla aynı: kart -> oturum -> satır -> görev -> bakiye.
const onaylar = (k: Kullanici) => islemVarMi(k, 'stok.sayim-onayla');

export async function acilisTekrarlari(db: Db, k: Kullanici, sayimId: number): Promise<AcilisTekrari[]> {
  const l = await sorgular.acilisTekrarlari(db, sayimId);
  const tumu = onaylar(k);
  // Sayan karar bekleyen görevi görmez: sayısını girdi, seçim onaylayanın.
  const gorunen = tumu ? l : l.filter((t) => t.durum === 'bekliyor');
  const ozet = await malzemeOzetleri(db, [...new Set(gorunen.map((t) => t.malzemeId))]);
  const kisiler = await kisiAdlari(db, [...new Set(gorunen.flatMap((t) => [t.ilkSayanId, ...(t.sayanId === null ? [] : [t.sayanId])]))]);
  return gorunen.map((t) => {
    const o = ozet.get(t.malzemeId);
    return {
      id: t.id, satirId: t.satirId, lotNo: t.lotNo, paletNo: t.paletNo, konumKod: t.konumKod, malzemeId: t.malzemeId, malzemeKod: o?.kod ?? null,
      malzemeAd: o?.ad ?? null, birim: o?.birim ?? null, durum: t.durum as AcilisTekrari['durum'],
      ilk: tumu ? t.satirMiktar : null, ikinci: tumu ? t.ikinciMiktar : null,
      ilkSayanAd: tumu ? kisiler.get(t.ilkSayanId) ?? null : null, sayanAd: tumu && t.sayanId !== null ? kisiler.get(t.sayanId) ?? null : null,
    };
  });
}
const cevap = async (db: Db, k: Kullanici, sayimId: number, e: { esit?: boolean; farkHareketi?: boolean } = {}): Promise<AcilisTekrarCevabi> =>
  ({ tekrarlar: await acilisTekrarlari(db, k, sayimId), esit: e.esit ?? null, farkHareketi: e.farkHareketi ?? null });

// Satır, kartı ve oturumuyla kilitlenir (satır yazımı ve kart onayıyla aynı sıra); görev ondan sonra.
async function satiriKilitle(db: Db, satirId: number): Promise<{ satir: sorgular.AcilisSatiriHam; oturum: sorgular.AcilisSayimiHam }> {
  const on = await sorgular.acilisSatiriBul(db, satirId);
  if (!on) throw bulunamadi('Açılış sayımı satırı bulunamadı.');
  await sorgular.acilisKartKilidi(db, on.malzemeId);
  const oturum = (await sorgular.acilisSayimiBul(db, on.sayimId, true))!;
  return { satir: (await sorgular.acilisSatiriBul(db, satirId, true))!, oturum };
}
async function gorevle(db: Db, id: number): Promise<{ g: sorgular.AcilisTekrarHam; satir: sorgular.AcilisSatiriHam; oturum: sorgular.AcilisSayimiHam }> {
  const on = await sorgular.acilisTekrarBul(db, id);
  if (!on) throw bulunamadi('Tekrar sayım görevi bulunamadı.');
  const { satir, oturum } = await satiriKilitle(db, on.satirId);
  return { g: (await sorgular.acilisTekrarBul(db, id, true))!, satir, oturum };
}

export async function acilisTekrarIste(db: Db, k: Kullanici, satirId: number): Promise<AcilisTekrarCevabi> {
  const { satir, oturum } = await satiriKilitle(db, satirId);
  if (oturum.durum === 'iptal') throw cakisma(ACILIS_OTURUM_IPTAL);
  const engel = acilisTekrarIstekEngeli({ oturumAcik: oturum.durum === 'acik', satirDurumu: satir.durum });
  if (engel) throw cakisma(engel);
  // Açık görev varsa yenisi açılmaz (tekrarlanan istek aynı görevi bulur).
  await sorgular.acilisTekrarAc(db, { satirId, kisiId: k.id });
  return cevap(db, k, oturum.id);
}

export async function acilisTekrarSay(db: Db, k: Kullanici, id: number, miktar: string): Promise<AcilisTekrarCevabi> {
  const { g, satir, oturum } = await gorevle(db, id);
  if (oturum.durum === 'iptal') throw cakisma(ACILIS_OTURUM_IPTAL);
  const engel = acilisTekrarSayimEngeli({ oturumAcik: oturum.durum === 'acik', gorevDurumu: g.durum, sayanId: k.id, ilkSayanId: satir.kisiId, miktar });
  if (engel === ACILIS_TEKRAR_ILK_SAYAN) throw yetkiYok(engel);
  if (engel) throw cakisma(engel);
  const m = bindenMetin(binde(miktar));
  const esit = binde(m) === binde(satir.miktar);
  if (!(await sorgular.acilisTekrarSayildi(db, { id, kisiId: k.id, miktar: m, esit }))) throw cakisma('Görev bu sırada değişti; yeniden deneyin.');
  return cevap(db, k, oturum.id, { esit });
}

// Karar oturum bittikten sonra da verilir: sayılmış farkı düzeltmek bitirden bağımsızdır (bitir yalnız açılış görüntüsünü sıfırlar).
export async function acilisTekrarKarar(db: Db, k: Kullanici, id: number, secim: 'ilk' | 'ikinci'): Promise<AcilisTekrarCevabi> {
  const { g, satir, oturum } = await gorevle(db, id);
  if (g.durum !== 'karar' || g.ikinciMiktar === null) throw cakisma('Bu görev karar beklemiyor.');
  if (satir.durum === 'iptal') throw cakisma('Palet iptal edildi; görevi kapatın.');
  const { secilen, fark } = acilisTekrarKarari({ secim, taban: satir.miktar, ikinci: g.ikinciMiktar });
  return korumali(async () => {
    let hareketId: number | null = null;
    if (fark !== 0n && satir.durum === 'yazildi') {
      // Fark o lota, paletin sayıldığı göze yazılır. Gözdeki lot kayıtlı miktarın altındaysa (taşındı ya da kullanıldı) iki yönde de
      // karar durur: eksi yönde göz eksiye inebilir, artı yönde fazla eski göze yazılır (Risk D6b not 1).
      const b = await sorgular.bakiyeKilitle(db, satir.malzemeId, satir.konumId, satir.partiId);
      const simdi = binde(b?.miktar ?? '0');
      if (simdi < binde(satir.miktar)) {
        throw dogrulama(`${satir.lotNo ?? satir.konumKod}: ${satir.konumKod} gözündeki stok ${bindenMetin(simdi)}, kayıtlı palet ${bindenMetin(binde(satir.miktar))}. Lot taşınmış ya da kullanılmış; farkı sayımla düzeltin.`, 'secim');
      }
      const yon = fark > 0n ? { tur: 'sayim_fazla' as const, hedefKonumId: satir.konumId } : { tur: 'sayim_eksik' as const, kaynakKonumId: satir.konumId };
      hareketId = await sorgular.hareketYaz(db, hareket({
        ...yon, malzemeId: satir.malzemeId, miktar: bindenMetin(fark < 0n ? -fark : fark), kisiId: k.id, partiId: satir.partiId,
        partiSecimi: satir.partiId === null ? null : 'kisi', aciklama: `Açılış sayımı ${oturum.depoKod}: tekrar sayım ${satir.lotNo ?? `palet ${satir.paletNo}`}`,
      }));
      await bakiyeDegistir(db, { malzemeId: satir.malzemeId, konumId: satir.konumId, partiId: satir.partiId, fark });
    }
    if (fark !== 0n) await sorgular.acilisSatirMiktari(db, { id: satir.id, miktar: secilen });
    if (!(await sorgular.acilisTekrarSecildi(db, { id, kisiId: k.id, taban: satir.miktar, secilen, hareketId }))) throw cakisma('Görev bu sırada değişti; yeniden deneyin.');
    return cevap(db, k, oturum.id, { farkHareketi: hareketId !== null });
  });
}

export async function acilisTekrarKapat(db: Db, k: Kullanici, id: number): Promise<AcilisTekrarCevabi> {
  const { g, oturum } = await gorevle(db, id);
  if (g.durum === 'bekliyor' || g.durum === 'karar') await sorgular.acilisTekrarIptal(db, { id, kisiId: k.id });
  return cevap(db, k, oturum.id);
}
