import { setImmediate as siraBirak } from 'node:timers/promises';
import { vtHataIzi, type Db, type Veritabani } from '#cekirdek/db.ts';
import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import type { IsStokFarki, IsStokKarsilastirmasi, IsStokNedeni } from '#paylasilan/sozlesme/stok.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { aileKayitlari, karsilastirilacakKokler, type AileAdimi, type AileEmri, type AileHatalisi } from '../uretim-emirleri/disari.ts';
import { adimAsillari, adimToplamlari, aileFarklari, gerekenleriTopla, hesapEngeli, type AileFarki, type StokYeri } from './gece-karsilastirma-kurallar.ts';
import { binde, bindenMetin, parcaliAdim, stoklanirMi } from './kurallar.ts';
import { adimaGelenParcalar, adimBilgileri, adimPlaniKur, adimStatusu, oncekiParcalilar, type AdimBilgisi } from './servis/uretim.ts';
import * as sorgular from './sorgular.ts';

export interface AileSonucu { kokId: number; emirNo: string; urunId: number | null; farklar: (AileFarki & { sonradanSayildi: boolean })[]; neden: IsStokNedeni | null }
interface Aile { kokId: number; emirler: AileEmri[]; adimlar: AileAdimi[]; hatalilar: AileHatalisi[]; hareketler: sorgular.NetHareketHam[] }

async function aileyiKarsilastir(db: Db, aile: Aile): Promise<AileSonucu> {
  const { kokId, emirler, adimlar } = aile;
  const aciklamalar = [...new Set(aile.hareketler.flatMap((h) => h.aciklamalar ?? []))];
  const kok = emirler.find((e) => e.id === kokId)!, urunId = kok.malzemeNo;
  const sonuc = (neden: IsStokNedeni | null, farklar: AileSonucu['farklar'] = []): AileSonucu => ({ kokId, emirNo: kok.no, urunId, farklar, neden });
  if (urunId === null) return sonuc('malzemesiz');
  if (adimlar.some((a) => a.altParca)) return sonuc('alt-parca');
  if (emirler.some((e) => e.parcaKolu)) return sonuc('carpanli');
  if (adimlar.some((a) => a.sinirli)) return sonuc('sinirli-sayim');
  // Dönüş adedi reddedileni de sayar, stok onu ürüne çevirmez; kaçının reddedildiği hareketten adede çevrilemez.
  if (aile.hareketler.some((h) => h.fasonRed)) return sonuc('fason-red');
  // İptal edilen partinin elle malzemeden yapılmış parçası, malzeme geri alınınca yeniden hammadde sayılır; kaç parça olduğu bilinmez.
  if (emirler.some((e) => e.durum === 'iptal') && aile.hareketler.some((h) => h.elleGeri)) return sonuc('taninmayan-hareket');
  const asillar = adimAsillari(aile);
  const toplamlar = adimToplamlari(adimlar, asillar);
  if (toplamlar === null) return sonuc('adim-yok');
  // Planı kökün adımı verir; kökten silinmişse kopyası. İşe sonradan eklenen adım da rotadadır, hatalı parçanın adımları değildir.
  const rotaAdimlari = adimlar.filter((a) => (a.tur === 'rota' || a.tur === 'ek') && asillar.get(a.id)?.opNo === a.opNo && !a.kontrolDisi).sort((a, b) => Number(b.emirId === kokId) - Number(a.emirId === kokId) || a.sira - b.sira);
  const rota = [...new Map(rotaAdimlari.map((a) => [a.opNo, a] as const).reverse()).values()].sort((a, b) => a.sira - b.sira || a.opNo - b.opNo);
  // Bütün parçası hatalı ayrılan işte sonraki adımın öncülü tekrar adımıdır; parça rotada aslından gelir.
  const onculler = new Map(rota.map((a) => [a.opNo, a.onculler === null ? null : [...new Set(a.onculler.flatMap((id) => asillar.get(id)?.opNo ?? []))].sort((x, y) => x - y)]));
  const bilgiler = await adimBilgileri(db, rota.map((a) => a.id));
  // Ürün, bütün parçası rework'e giden adımın yerine zincirde tekrar adımını gösterir; plan adımın kendi numarasıyla kurulur.
  const emirAdimlari = (emirId: number, b: AdimBilgisi): AdimBilgisi['emirAdimlari'] => rota.flatMap((r) => {
    const yerindeki = b.emirAdimlari.find((a) => a.opNo === r.opNo) ?? b.emirAdimlari.find((a) => adimlar.some((x) => x.emirId === emirId && x.opNo === a.opNo && asillar.get(x.id)?.opNo === r.opNo));
    return yerindeki === undefined ? [] : [{ ...yerindeki, opNo: r.opNo, onculOpNolari: onculler.get(r.opNo) ?? null, girdiler: yerindeki.opNo === r.opNo ? yerindeki.girdiler : bilgiler.get(r.id)?.girdiler ?? [] }];
  });
  const planlar: Parameters<typeof gerekenleriTopla>[0]['adimlar'][number][] = [];
  for (const [op, t] of toplamlar) {
    if (t.saglam === 0n && t.hurda === 0n) continue;
    const adim = rota.find((a) => a.opNo === op), kaynak = adim === undefined ? undefined : bilgiler.get(adim.id);
    if (adim === undefined || kaynak === undefined) return sonuc('adim-yok');
    const oncekiler = onculler.get(op) ?? null;
    const onundekiler = rota.slice(0, rota.indexOf(adim));
    const yol = { oncekiOpNolari: onundekiler.map((a) => a.opNo), oncekiMalzemeli: onundekiler.map((a) => (bilgiler.get(a.id)?.girdiler.length ?? 0) > 0), onculOpNolari: oncekiler };
    const bilgi: AdimBilgisi = {
      ...kaynak, ...yol, oncekiParcali: await oncekiParcalilar(db, { ...kaynak, ...yol }),
      emirAdimlari: emirAdimlari(adim.emirId, kaynak),
      sonAdim: oncekiler === null ? rota.at(-1) === adim : ![...onculler.values()].some((o) => o?.includes(op)),
    };
    const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: urunId, opNo: op, uretimEmriId: kokId });
    // Malzemesiz dal başının sağlamı stok yazmaz.
    const plan = await adimPlaniKur(db, adim.emirId, urunId, statuId, bilgi, t.saglam)
      ?? (oncekiler === null || bilgi.sonAdim || parcaliAdim(bilgi.emirAdimlari, op) ? null : { sarflar: [], cevirme: null, giris: null });
    if (plan === null) return sonuc('girdisiz');
    planlar.push({ opNo: op, toplam: t, plan, gelenler: (await adimaGelenParcalar(db, urunId, bilgi, adim.emirId, statuId)).parcalar });
  }
  const gereken = gerekenleriTopla({ urunId, adimlar: planlar });
  const yazilan = new Map<string, { malzemeId: number; statuId: number | null; net: bigint; elle: bigint }>();
  for (const h of aile.hareketler) {
    const k = `${String(h.malzemeId)}|${String(h.statuId)}`, x = yazilan.get(k) ?? { malzemeId: h.malzemeId, statuId: h.statuId, net: 0n, elle: 0n };
    yazilan.set(k, { ...x, net: x.net + binde(h.net), elle: x.elle + binde(h.elle) });
  }
  // Hiç sayılmamış adımın malzemesi de bilinir: sayımsız yazılmış hareket "olması gereken 0" ile fark verir.
  const malzemeler = new Set([urunId, ...gereken.map((g) => g.malzemeId), ...[...bilgiler.values()].flatMap((b) => [...b.girdiler.map((x) => x.malzemeNo), ...(b.tasinan === null ? [] : [b.tasinan.malzemeNo])])]);
  const engel = hesapEngeli({
    malzemeler,
    aciklamalar, toplamlar, yazilan: [...yazilan.values()],
    adimlar: rota.map((a, i) => ({ opNo: a.opNo, onculler: onculler.get(a.opNo) ?? (i === 0 ? [] : [rota[i - 1]!.opNo]) })),
  });
  if (engel !== null) return sonuc(engel);
  const kartlar = await malzemeOzetleri(db, [...new Set([...gereken, ...yazilan.values()].map((y) => y.malzemeId))]);
  const stoklu = (y: StokYeri): boolean => stoklanirMi(kartlar.get(y.malzemeId)?.tur ?? '');
  const farklar = aileFarklari({
    gereken: gereken.filter(stoklu), yazilan: [...yazilan.values()].filter(stoklu),
    sayimlar: adimlar.reduce((n, a) => n + a.sayimlar, 0), kapali: emirler.every((e) => e.durum === 'bitti' || e.durum === 'iptal'),
  });
  const sayilan = farklar.length === 0 ? [] : await sorgular.sonradanSayilanHaller(db, emirler.map((e) => e.id), farklar.map((f) => f.malzemeId));
  return sonuc(null, farklar.map((f) => ({ ...f, sonradanSayildi: sayilan.some((y) => y.malzemeId === f.malzemeId && y.statuId === f.statuId) })));
}

export async function aileleriKarsilastir(db: Db, kokIdler: readonly number[]): Promise<AileSonucu[]> {
  const { emirler, adimlar, hatalilar } = await aileKayitlari(db, kokIdler);
  const hareketler = await sorgular.emirlerinNetHareketi(db, emirler.map((e) => e.id));
  const kok = new Map(emirler.map((e) => [e.id, e.kokId]));
  const grupla = <T>(l: readonly T[], emirId: (x: T) => number): Map<number, T[]> => { const m = new Map<number, T[]>(); for (const x of l) { const k = kok.get(emirId(x)); if (k !== undefined) m.set(k, [...(m.get(k) ?? []), x]); } return m; };
  const a = grupla(adimlar, (x) => x.emirId), adimEmri = new Map(adimlar.map((x) => [x.id, x.emirId])), h = grupla(hatalilar, (x) => adimEmri.get(x.isEmriId) ?? 0), s = grupla(hareketler, (x) => x.emirId), e = grupla(emirler, (x) => x.id);
  const sonuclar: AileSonucu[] = [];
  for (const kokId of kokIdler) {
    const aile: Aile = { kokId, emirler: e.get(kokId) ?? [], adimlar: a.get(kokId) ?? [], hatalilar: h.get(kokId) ?? [], hareketler: s.get(kokId) ?? [] };
    try {
      sonuclar.push(await aileyiKarsilastir(db, aile));
    } catch (hata) {
      // Sorgu hatası okuma işlemini düşürür, sonrası hesaplanamaz; tur hata verir. Hesap hatası yalnız bu işindir.
      if (vtHataIzi(hata) !== null) throw hata;
      const kok = aile.emirler.find((x) => x.id === kokId);
      sonuclar.push({ kokId, emirNo: kok?.no ?? String(kokId), urunId: kok?.malzemeNo ?? null, farklar: [], neden: 'hata' });
    }
  }
  return sonuclar;
}

// ---- Gece turu ---------------------------------------------------------------------------------------------------------
export const GECE_IS_KARSILASTIRMA_SAATI = 2;
// Biten işin farkı bu kadar gün listede kalır.
export const GECE_IS_KAPSAMI_GUN = 30;
export const IS_STOK_LISTE_SINIRI = 500;
const OBEK = 25;
// Sonuç bellektedir: hesap kayıt yazmaz, sunucu yeniden başlayınca ilk tur yeniden hesaplar.
interface GeceSonucu { gun: string; zaman: string; bakilan: number; farklar: IsStokFarki[]; hesaplanamayanlar: IsStokKarsilastirmasi['hesaplanamayanlar'] }
let sonuc: GeceSonucu | null = null;
const ayarAcikMi = async (db: Db): Promise<boolean> => (await sistemAyariOku(db, 'stok.gece-is-karsilastirmasi')) === true;

// Bütün turun okumaları tek anlık görüntüdendir ve salt okunurdur (okumaTx). Öbekler arasında sıra bırakılır ki istekler beklemesin.
export async function geceIsKarsilastirmasi(vt: Pick<Veritabani, 'okumaTx'>, saat = GECE_IS_KARSILASTIRMA_SAATI): Promise<IsBekliyor | undefined> {
  const yeni = await vt.okumaTx(async (db) => {
    if (!(await ayarAcikMi(db))) return null;
    const { gun, zaman } = await sorgular.geceGunu(db, saat);
    if (sonuc?.gun === gun) return sonuc;
    const kokler = (await karsilastirilacakKokler(db, GECE_IS_KAPSAMI_GUN)).map((k) => k.id);
    const aileler: AileSonucu[] = [];
    for (let i = 0; i < kokler.length; i += OBEK) { aileler.push(...await aileleriKarsilastir(db, kokler.slice(i, i + OBEK))); await siraBirak(); }
    return { gun, zaman, bakilan: aileler.length, farklar: await farkSatirlari(db, aileler), hesaplanamayanlar: aileler.flatMap((x) => (x.neden === null ? [] : [{ emirId: x.kokId, emirNo: x.emirNo, neden: x.neden }])) };
  });
  sonuc = yeni;
  return yeni === null ? isBekliyor('Gece iş ve stok karşılaştırması ayarı kapalı') : undefined;
}
async function farkSatirlari(db: Db, aileler: readonly AileSonucu[]): Promise<IsStokFarki[]> {
  const kartlar = await malzemeOzetleri(db, [...new Set(aileler.flatMap((x) => x.farklar.map((f) => f.malzemeId)))]);
  return aileler.flatMap((x) => x.farklar.map((f) => {
    const kart = kartlar.get(f.malzemeId);
    return {
      emirId: x.kokId, emirNo: x.emirNo, malzemeId: f.malzemeId, malzemeKod: kart?.kod ?? null, malzemeAd: kart?.ad ?? null, birim: kart?.birim ?? null,
      yer: f.statuId !== null ? 'hal' as const : f.malzemeId === x.urunId ? 'urun' as const : 'girdi' as const, statuId: f.statuId,
      gereken: bindenMetin(f.gereken), yazilan: bindenMetin(f.yazilan), fark: bindenMetin(f.fark), sonradanSayildi: f.sonradanSayildi,
    };
  }));
}
// Ayar her istekte okunur: kapatılınca bellekteki eski sonuç da gösterilmez.
export async function isStokKarsilastirmasi(db: Db, saat = GECE_IS_KARSILASTIRMA_SAATI): Promise<IsStokKarsilastirmasi | null> {
  if (!(await ayarAcikMi(db))) return null;
  if (sonuc === null) return { zaman: null, guncel: false, bakilan: 0, farkSayisi: 0, farklar: [], hesaplanamayanSayisi: 0, hesaplanamayanlar: [] };
  const s = sonuc;
  return {
    zaman: s.zaman, guncel: s.gun === (await sorgular.geceGunu(db, saat)).gun, bakilan: s.bakilan, farkSayisi: s.farklar.length, farklar: s.farklar.slice(0, IS_STOK_LISTE_SINIRI),
    hesaplanamayanSayisi: s.hesaplanamayanlar.length, hesaplanamayanlar: s.hesaplanamayanlar.slice(0, IS_STOK_LISTE_SINIRI),
  };
}
// İş kutusu: sayımla düzeltilmiş hâlin farkı bekleyen iş değildir.
export async function isStokFarkSayisi(db: Db): Promise<number | null> {
  return sonuc === null || !(await ayarAcikMi(db)) ? null : sonuc.farklar.filter((f) => !f.sonradanSayildi).length;
}
