import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { fasonMalzemesiAyrintisi } from '#paylasilan/sozlesme/stok.ts';
import type { UretimGirisiKontrolGirdisi, UretimGirisiSecimi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { siparisSatirlari } from '../../satin-alma/disari.ts';
import { almaIsleriniKilitle, type AlmaKilidi } from '../../sevkiyat/disari.ts';
import { fasonFirmasiniSiparistenYaz, isEmriOzetleri, type FasonDonusu } from '../../uretim-emirleri/disari.ts';
import { bindenMetin, binde, stoklanirMi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import {
  DONUS_FARKLI_KART, DONUS_KART_YOK, DONUS_SATIR_SEC, DONUS_SIPARISSIZ, DONUS_YETKISI, DONUS_BELGESI_BUGUN, DONUS_FIRMASI_SIPARISTEN, donusSiparisi, donusSiparisAsimi,
} from '../uretim-girisi-kurallar.ts';
import { fasonDonenKartlari, siradakiDonusMiktari, gidisHedefi } from './dis-akis.ts';
import { almaSuzgeci, fasonTeslimi, malKabulNosuAl, malKabulYap } from './giris.ts';
import { malzemesizIsleriKilitle } from './malzemesiz-fason.ts';

// 4770 D3: tabloda yazılan fason dönüşü mal kabulle girer. Belge no sayacı ve malı almaya gidecek sevkiyat işi mal kabuldeki gibi emirlerden önce
// kilitlenir; ters sıra iki kaydı birbirine kilitlerdi. Malzemesiz işin ailesi de öyle.
export interface DonusBelgesi { no: string; almaKilidi: AlmaKilidi }
export async function donusBelgeleri(db: Db, g: UretimGirisiKontrolGirdisi): Promise<Map<number, DonusBelgesi>> {
  const artan = g.operasyonlar.filter((o) => [o.saglam, o.hurda].some((t) => t !== undefined && t.yeni > (t.eski ?? 0))).map((o) => o.isEmriId);
  const isler = artan.length === 0 ? new Map() : await isEmriOzetleri(db, artan);
  const donenler = artan.filter((id) => isler.get(id)?.fason === true), belgeler = new Map<number, DonusBelgesi>();
  if (donenler.length === 0) return belgeler;
  const almaKilidi = await almaIsleriniKilitle(db, await almaSuzgeci(db, donenler.map((id) => ({ fasonIsi: { isEmriId: id } }))));
  for (const id of donenler) belgeler.set(id, { no: await malKabulNosuAl(db), almaKilidi });
  await malzemesizIsleriKilitle(db, donenler);
  return belgeler;
}

export async function donusYaz(db: Db, k: Kullanici, belge: DonusBelgesi | undefined, g: FasonDonusu): Promise<string[]> {
  if (!islemVarMi(k, 'stok.giris') && !islemVarMi(k, 'stok.fason-donus')) throw yetkiYok(DONUS_YETKISI);
  const malzemeId = (await fasonDonenKartlari(db, [g.isEmriId])).get(g.isEmriId);
  if (malzemeId === undefined) throw cakisma(DONUS_KART_YOK);
  const uygun = await hizmetSatirlari(db, g.isEmriId);
  const satir = uygun.length === 1 ? uygun[0] : uygun.find((x) => x.id === g.siparisSatirId);
  if (satir === undefined && uygun.length > 0) {
    throw dogrulama(DONUS_SATIR_SEC, 'siparisSatirId', { secim: { tur: 'siparis', isEmriId: g.isEmriId, secenekler: uygun.map((x) => ({ id: x.id, ad: donusSiparisi(x) })) } satisfies UretimGirisiSecimi });
  }
  // Firması seçilmeden giden parçanın dönüşü bir siparişe yazılıyorsa firma o siparişin tedarikçisidir: adım, sipariş ve belge birbirini tutar.
  const firmaYazildi = satir !== undefined && satir.firmaId !== null && await fasonFirmasiniSiparistenYaz(db, k.id, g.isEmriId, satir.firmaId);
  let baglanir = false;
  if (satir !== undefined) {
    if (satir.uygulananMalzemeNo !== null && satir.uygulananMalzemeNo !== malzemeId) throw cakisma(DONUS_FARKLI_KART);
    const adet = BigInt(g.saglam) * 1000n;
    const t = await fasonTeslimi(db, satir.birim, malzemeId, { adet, miktar: (await siradakiDonusMiktari(db, g.isEmriId, adet)) ?? adet }, undefined, 'siparisSatirId');
    baglanir = !('eksik' in t);
    if (!('eksik' in t) && binde(t.miktar) > binde(satir.kalanMiktar)) throw cakisma(donusSiparisAsimi(satir, t.miktar));
  }
  const c = await malzemesiSorulan(g.isEmriId, () => malKabulYap(db, k, {
    tur: 'satin_alma',
    satirlar: [{
      malzemeId, miktar: bindenMetin(BigInt(g.saglam) * 1000n), parti: null, ambalaj: null, ...(satir === undefined ? {} : { siparisSatirId: satir.id }),
      fasonIsi: { isEmriId: g.isEmriId, ...(g.hasarli > 0 ? { hasarAdet: g.hasarli } : {}), ...(g.malzemeler === undefined ? {} : { malzemeler: g.malzemeler }) },
    }],
  }, () => undefined, { ...belge, donus: { an: g.an } }));
  return [
    firmaYazildi ? DONUS_FIRMASI_SIPARISTEN : null,
    satir === undefined ? DONUS_SIPARISSIZ : baglanir ? `Dönüş ${donusSiparisi(satir)} siparişine yazılır.` : null, ...(c.uyarilar ?? []),
    tesisGunu(Date.parse(g.an)) === tesisGunu(Date.now()) ? null : DONUS_BELGESI_BUGUN,
  ].filter((x) => x !== null);
}

// Mal kabulün malzeme sorusu tabloda kontrol penceresinin seçimi olarak gelir.
async function malzemesiSorulan<T>(isEmriId: number, is: () => Promise<T>): Promise<T> {
  try { return await is(); } catch (hata) {
    const kalem = hata instanceof UygulamaHatasi ? fasonMalzemesiAyrintisi.safeParse(hata.ayrinti).data?.fasonMalzemesi[0] : undefined;
    if (kalem === undefined) throw hata;
    throw dogrulama((hata as UygulamaHatasi).message, 'malzemeler', { secim: { tur: 'malzeme', isEmriId, kalem } satisfies UretimGirisiSecimi });
  }
}
// İşe bağlı malzeme alımı da olabilir; mal kabul dönüşü yalnız hizmet satırına bağlar.
async function hizmetSatirlari(db: Db, isEmriId: number): Promise<Awaited<ReturnType<typeof siparisSatirlari>>> {
  const satirlar = (await siparisSatirlari(db)).filter((x) => x.isEmriId === isEmriId && x.malzemeNo !== null);
  const kartlar = await malzemeOzetleri(db, satirlar.map((x) => x.malzemeNo!));
  return satirlar.filter((x) => { const k = kartlar.get(x.malzemeNo!); return k !== undefined && !stoklanirMi(k.tur); });
}

export async function donulenYer(db: Db, g: { oncekiIsEmriId: number | null; hedefKonumId: number | null }): Promise<string> {
  const k = await sorgular.konumBul(db, await gidisHedefi(db, g));
  return k === null ? '' : k.ad ?? k.kod;
}
