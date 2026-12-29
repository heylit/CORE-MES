import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { SiparisBagiBekleyenlerCevabi, SiparisBagiGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { siparisSatirlari, teslimIsle } from '../../satin-alma/disari.ts';
import { fasonDonusIslemleri, fasonFirmasiniSiparistenYaz, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import {
  binde, bindenMetin, farkliKartOnayiGerekir, stoklanirMi, FASON_ISI_SIPARISTEN_FARKLI, SIPARIS_BAGI_ADET_YOK, SIPARIS_BAGI_BEKLEMIYOR, SIPARIS_BAGI_FIRMA_FARKLI, SIPARIS_BAGI_HIZMET_DEGIL, siparisMiktariYazin,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { fasonDonusBelgeleri } from './fason-gidis.ts';
import { fasonTeslimi } from './giris.ts';

// 4560 D3 (karar tur 2 a, 17.12): hizmet siparişi olmadan yazılmış fason dönüşleri. Stok girişi kabul anında yazıldı; teslim ve maliyet
// bağlama anında yazılır; teslim günü malın geldiği gündür (4859 a): vade ve karne geç bağlamayla kaymaz.
export async function siparisBagiBekleyenleri(db: Db): Promise<SiparisBagiBekleyenlerCevabi> {
  const l = await sorgular.siparisBagiBekleyenler(db, null);
  const isler = await isEmriOzetleri(db, l.map((x) => x.isEmriId));
  const firmaIdler = [...new Set([...isler.values()].flatMap((i) => (i.kaynak?.tur === 'fason' && i.kaynak.id !== null ? [i.kaynak.id] : [])))];
  const firmasizVar = [...isler.values()].some((i) => i.fason && i.kaynak?.id == null);
  const firmalar = firmaIdler.length === 0 ? new Map<number, string>() : await firmaAdlari(db, firmaIdler);
  const kartlar = await malzemeOzetleri(db, l.map((x) => x.malzemeId));
  // Adaylar açık sipariş satırlarından; bekleyen yoksa sipariş okunmaz.
  const acik = l.length === 0 ? [] : (await siparisSatirlari(db)).filter((x) => x.firmaId !== null && (firmasizVar || firmaIdler.includes(x.firmaId)));
  const hizmetKartlari = await malzemeOzetleri(db, acik.flatMap((x) => (x.malzemeNo === null ? [] : [x.malzemeNo])));
  // Firması seçilmemiş işte her tedarikçinin satırı adaydır; hangisinin olduğu satırda yazar.
  const tedarikciler = firmasizVar ? await firmaAdlari(db, [...new Set(acik.flatMap((x) => (x.firmaId === null ? [] : [x.firmaId])))]) : null;
  const hizmetler = acik.filter((x) => x.malzemeNo !== null && !stoklanirMi(hizmetKartlari.get(x.malzemeNo)?.tur ?? 'hammadde'));
  return {
    satirlar: l.map((x) => {
      const is = isler.get(x.isEmriId);
      const firmaId = is?.kaynak?.tur === 'fason' ? is.kaynak.id : null;
      const k = kartlar.get(x.malzemeId);
      return {
        satirId: x.satirId, malKabulId: x.malKabulId, malKabulNo: x.malKabulNo, zaman: x.zaman, isEmriId: x.isEmriId, emirNo: is?.emirNo ?? '', opNo: is?.opNo ?? 0,
        firmaId, firmaAdi: firmaId === null ? null : (firmalar.get(firmaId) ?? null),
        malzeme: { malzemeId: x.malzemeId, kod: k?.kod ?? null, ad: k?.ad ?? null, birim: k?.birim ?? null }, miktar: bindenMetin(binde(x.miktar)),
        adaylar: hizmetler.filter((h) => (firmaId === null || h.firmaId === firmaId) && (h.isEmriId == null || h.isEmriId === x.isEmriId)).map((h) => ({
          siparisSatirId: h.id, siparisNo: h.siparisNo, kalemAdi: firmaId === null ? [tedarikciler?.get(h.firmaId!), h.kalemAdi].filter(Boolean).join(' · ') : h.kalemAdi, kalanMiktar: h.kalanMiktar, birim: h.birim, isineBagli: h.isEmriId === x.isEmriId,
          farkliKart: farkliKartOnayiGerekir({ siparisinParcasi: h.uygulananMalzemeNo, donenKart: x.malzemeId, onay: false, oncedenKabulEdildi: false }),
        })),
      };
    }),
  };
}

// 4828: dönen adet, belgeyle birlikte yazılan dönüş kaydındadır; stok miktarından geri hesaplanmaz (rotadaki adet başına miktar sonradan
// değişmiş olabilir). Aynı belgede aynı işin birden çok satırı yazıldığı sırayla eşlenir. Eşi belirsizse null (4708'in kuralı).
async function donusunAdedi(db: Db, b: sorgular.SiparisBagiBekleyenHam): Promise<bigint | null> {
  const belgeler = await fasonDonusBelgeleri(db, [b.isEmriId]);
  const d = (await fasonDonusIslemleri(db, [b.isEmriId])).filter((x) => belgeler.get(x.id) === b.malKabulNo)[b.isSirasi];
  return d === undefined ? null : BigInt(d.adet) * 1000n;
}

export async function siparisBagla(
  db: Db, k: Kullanici, satirId: number, g: SiparisBagiGovdesi, denetimEki: (x: readonly DenetimSecimi[]) => void,
): Promise<{ satirId: number; siparisSatirId: number }> {
  // Satır okunmadan kilitlenir: bu sırada bağlanan satırın dönüş kaydı artık eşleşmez, kaybeden istek "zaten bağlandı" yerine adet sorardı.
  await sorgular.malKabulSatiriKilitle(db, satirId);
  const [b] = await sorgular.siparisBagiBekleyenler(db, satirId);
  if (!b) throw cakisma(SIPARIS_BAGI_BEKLEMIYOR);
  const siparisSatirId = Number(g.siparisSatirId);
  const [ss] = await siparisSatirlari(db, [siparisSatirId]);
  if (!ss) throw dogrulama('Sipariş satırı bulunamadı.', 'siparisSatirId');
  const hizmet = ss.malzemeNo === null ? null : await malzemeOzeti(db, ss.malzemeNo);
  if (!hizmet || stoklanirMi(hizmet.tur)) throw dogrulama(SIPARIS_BAGI_HIZMET_DEGIL, 'siparisSatirId');
  // 3990: işe bağlı hizmet satırı yalnız kendi işinin dönüşünü alır.
  if (ss.isEmriId != null && ss.isEmriId !== b.isEmriId) throw dogrulama(FASON_ISI_SIPARISTEN_FARKLI, 'siparisSatirId');
  const is = (await isEmriOzetleri(db, [b.isEmriId])).get(b.isEmriId);
  const firmaId = is?.kaynak?.tur === 'fason' ? is.kaynak.id : null;
  // Firması seçilmeden giden işin firması, dönüşünün bağlandığı siparişin tedarikçisidir.
  const firmaYazildi = firmaId === null && is?.fason === true && ss.firmaId !== null && await fasonFirmasiniSiparistenYaz(db, k.id, b.isEmriId, ss.firmaId, true);
  if (!firmaYazildi && (firmaId === null || ss.firmaId !== firmaId)) throw dogrulama(SIPARIS_BAGI_FIRMA_FARKLI, 'siparisSatirId');
  if (farkliKartOnayiGerekir({ siparisinParcasi: ss.uygulananMalzemeNo, donenKart: b.malzemeId, onay: g.farkliKartOnayi === true, oncedenKabulEdildi: false })) {
    throw dogrulama('Siparişin işlediği parçadan farklı kart dönmüş; "Farklı kartla bağla" onayı olmadan bağlanmaz.', 'farkliKartOnayi');
  }
  const adet = await donusunAdedi(db, b);
  if (adet === null && g.siparisMiktari === undefined) throw dogrulama(`${SIPARIS_BAGI_ADET_YOK} ${siparisMiktariYazin(ss.birim)}`, 'siparisMiktari');
  const teslim = await fasonTeslimi(db, ss.birim, b.malzemeId, { adet: adet ?? 0n, miktar: binde(b.miktar) }, g.siparisMiktari, 'siparisMiktari');
  if ('eksik' in teslim) throw dogrulama(`${teslim.eksik} ${siparisMiktariYazin(ss.birim)}`, 'siparisMiktari');
  // Atomik: bu arada düzeltilen belge burada düşer; teslim yalnız bağ yazılınca.
  if (!(await sorgular.siparisBagiYaz(db, satirId, siparisSatirId))) throw cakisma(SIPARIS_BAGI_BEKLEMIYOR);
  await teslimIsle(db, k, { siparisSatirId, ...teslim, malKabulSatirId: satirId, an: b.zaman });
  denetimEki([{ malKabulSatirId: satirId, eskiSiparisSatirId: null, yeniSiparisSatirId: siparisSatirId, malKabulNo: b.malKabulNo }]);
  return { satirId, siparisSatirId };
}
