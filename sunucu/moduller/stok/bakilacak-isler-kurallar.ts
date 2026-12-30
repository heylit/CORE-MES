import type { BakilacakIs, BakilacakIsNedeni } from '#paylasilan/sozlesme/stok.ts';
import type { EksikDal } from '../uretim-emirleri/disari.ts';
import type { DonusAkisi, DonusHareketi, EksikTeslim, GecenIs, GecenIsYeri, GirmeyenUrun, IslemeyenLot, KarisanIs } from './sorgular/bakilacak-isler/sorgular.ts';

// 5515: hesabın satırlarından ekranın satırları. Miktar her zaman "en çok"tur; bilinmiyorsa null kalır.
type Satir = Omit<BakilacakIs, 'emirNo' | 'birim' | 'once'>;
// Reddedilmiş parça serbest görünüyor olabilir: beklemez. Ötekilerde parça tutuluyor ya da yalnız sayısı yanlıştır.
const ONCE: readonly BakilacakIsNedeni[] = ['karismis', 'hurda', 'gecmis', 'erken', 'alis-lotu'];
export const onceMi = (neden: BakilacakIsNedeni): boolean => ONCE.includes(neden);
const op = (no: number): string => `OP ${String(no)}`;
const sade = (m: string): string => String(Number(m)).replace('.', ',');
const KALITE_ADI: Readonly<Record<string, string>> = { serbest: 'serbest', sartli: 'şartlı', karar_bekliyor: 'karar bekliyor', red: 'kırmızı' };

export function yerMetni(y: GecenIsYeri, emirNolari: ReadonlyMap<number, string>): string {
  const adet = `${sade(y.adet)} adet`, lot = y.lot === null ? '' : `, lot ${y.lot}`;
  if (y.cikis === 'sevk') return `Sevk edildi: ${adet}${lot}${y.yer === null ? '' : `, son sevk ${y.yer}`}`;
  if (y.cikis === 'yolda') return `Sevk için yolda: ${adet}${lot}`;
  if (y.cikis === 'uretime_sarf') {
    const isler = (y.isler ?? []).map((id) => emirNolari.get(id) ?? `İş ${String(id)}`), [ilk] = isler;
    return `Başka işte kullanıldı: ${adet}${lot}${ilk === undefined ? '' : `, ${ilk}${isler.length > 1 ? ` ve ${String(isler.length - 1)} iş daha` : ''}`}`;
  }
  const nerede = y.opNo === null ? 'Ürün' : `Üretimde, ${op(y.opNo)} sonrası`;
  return `${nerede}: ${adet} ${KALITE_ADI[y.kalite] ?? y.kalite}${lot}${y.yer === null ? '' : `, ${y.yer}`}`;
}

export const karisanSatiri = (k: KarisanIs): Satir => ({
  anahtar: `${k.neden}-${String(k.kok)}-${String(k.opNo)}`, neden: k.neden, emirId: k.kok, opNo: k.opNo, miktar: k.adet, malzemeId: null, sevkEdildi: false, elde: true,
  ayrinti: [`${op(k.opNo)} sonrasında serbest görünen ${sade(k.serbest)}, kırmızı ${sade(k.kirmizi)}; üründe kırmızı ${sade(k.urunde)}`],
});

export function gecenSatiri(g: GecenIs, emirNolari: ReadonlyMap<number, string>): Satir {
  const yerler = g.yerler.map((y) => yerMetni(y, emirNolari)), sayilan = `${String(g.saglam)} sağlam`;
  const ortak = {
    anahtar: `${g.neden}-${String(g.kok)}-${String(g.opNo)}-${g.kol ?? ''}`, neden: g.neden, emirId: g.kok, opNo: g.opNo, miktar: g.adet, malzemeId: null,
    sevkEdildi: g.yerler.some((y) => y.cikis === 'sevk'), elde: g.yerler.length === 0 || g.yerler.some((y) => y.cikis !== 'sevk'),
  };
  switch (g.neden) {
    case 'gecmis': return { ...ortak, ayrinti: [
      `${String(g.red)} ret, ${sayilan} sayılmış`, ...(g.yeniden > 0 ? [`Bu işte ${String(g.yeniden)} adet yeniden işlenmiş, geçenler onlar olabilir`] : []),
      ...(yerler.length === 0 ? ['Üretimde; yeri stokta izlenmiyor'] : yerler)] };
    case 'erken': return { ...ortak, ayrinti: [`${String(g.bekleyen)} karar bekliyor, ${sayilan} sayılmış`, ...(yerler.length === 0 ? ['Üretimde; yeri stokta izlenmiyor'] : yerler)] };
    // Bakılacak operasyon reddedilen değil, kararı bekleyendir.
    case 'kararda': return { ...ortak, opNo: g.bekleyenOp ?? g.opNo, ayrinti: g.opNo === null ? [] : [`${op(g.opNo)} reddedildi: ${String(g.red)} adet`] };
    case 'takili': return { ...ortak, elde: true, ayrinti: [
      g.kol !== null ? `${g.kol} ana işe katıldı, kararı yazılamıyor` : g.oncekiAcik ? 'Önceki operasyonun kararı verilmedi; vermeden önce bu operasyonun sayısını geri alın' : 'Karar verilmiş, parçaya işlenmemiş',
      ...yerler.filter(() => g.kol === null)] };
  }
}

export const islemeyenLotSatiri = (l: IslemeyenLot): Satir => ({
  anahtar: `alis-lotu-${l.uretimLotu}`, neden: 'alis-lotu', emirId: l.emirId, opNo: null, miktar: l.miktar, malzemeId: l.malzemeId, sevkEdildi: false, elde: true,
  ayrinti: [`Üretim lotu ${l.uretimLotu}`, `Alış lotu ${l.alisLotu}, uygunsuzluk ${l.uygunsuzluk}`],
});

const binde = (miktar: number): number => Math.round(miktar * 1000);
export const eksikTeslimSatiri = (t: EksikTeslim): Satir => ({
  anahtar: `eksik-teslim-${String(t.emirId)}-${t.lot}-${t.yer}`, neden: 'eksik-teslim', emirId: t.emirId, opNo: null, miktar: t.miktar, malzemeId: t.malzemeId, sevkEdildi: false, elde: true,
  ayrinti: [
    `Lot ${t.lot}, malzemenin durduğu yer ${t.yer} (stokta ${sade(t.orada)} görünüyor), gittiği sanılan yer ${t.hedef}`, `Teslim ${t.teslimler.join(', ')}`,
    ...(Number(t.orada) === 0 ? ["Sayım listesinde çıkmaz: 'Sistemde olmayan malzeme ekle' ile girin"] : []),
    ...(t.miktar === null ? ['Bu lot oraya sonradan geri de dönmüş: fark kendiliğinden yazılmaz, yerinde sayılır'] : [])],
});

// Dönen malzemeden kapanması gerekirken kapanmayan (5586): teslim alınırken, gönderilmeden önce açılmış eksi önce işin geri döndürdüğünden, sonra gelenden
// kapanır. Dönenden kapansaydı istasyonda artacak malzeme (artan) sonraki sayımın eksisini de azaltırdı. O yer sayılınca fark sıfırlanır.
export function donenKapanmayan(hareketler: readonly DonusHareketi[]): { miktar: number; teslimler: string[] } {
  let [birakilan, artan, fark] = [0, 0, 0], teslimler: string[] = [];
  const eksiler: { sira: number; miktar: number }[] = [];
  const dus = (miktar: number, uygun: (sira: number) => boolean): number => {
    let kalan = miktar;
    for (const e of eksiler) if (uygun(e.sira)) { const m = Math.min(e.miktar, kalan); e.miktar -= m; kalan -= m; }
    return miktar - kalan;
  };
  for (const h of hareketler) {
    const [miktar, sira] = [binde(Number(h.miktar)), Number(h.sira)];
    if (h.tur === 'don') birakilan += miktar;
    else if (h.tur === 'cik') birakilan = Math.max(0, birakilan - miktar);
    else if (h.tur === 'eksi') { const artandan = Math.min(artan, miktar); artan -= artandan; eksiler.push({ sira, miktar: miktar - artandan }); }
    else if (h.tur === 'azalt') dus(miktar, () => true);
    else if (h.tur === 'sayim') [fark, artan, teslimler] = [0, 0, []];
    else if (h.tur === 'kapat') { fark -= miktar; artan = Math.max(0, artan - miktar); }
    else {
      birakilan = Math.max(0, birakilan - miktar);
      const donenden = dus(birakilan, (s) => h.gonderim === null || s <= Number(h.gonderim));
      birakilan -= donenden; fark += donenden; artan += donenden;
      dus(miktar, () => true);
      if (donenden > 0 && h.no !== null) teslimler.push(h.no);
    }
  }
  return { miktar: fark / 1000, teslimler };
}
// yanlisDusulen: aynı işte, aynı yerlerde eksik teslimden yanlış düşülen (5576); dönenden kapanmış sayılmaz.
export function donenMalzemeSatiri(d: DonusAkisi, yanlisDusulen: number): Satir | null {
  const k = donenKapanmayan(d.hareketler), miktar = Math.min(k.miktar + yanlisDusulen, Number(d.orada));
  if (miktar <= 0 || k.teslimler.length === 0) return null;
  return {
    anahtar: `donen-malzeme-${String(d.emirId)}-${d.lotlar[0] ?? ''}-${d.yer}-${d.hedef}`, neden: 'donen-malzeme', emirId: d.emirId, opNo: null, miktar: String(miktar), malzemeId: d.malzemeId, sevkEdildi: false, elde: true,
    ayrinti: [`Dönen lot ${d.lotlar.join(', ')}, durduğu yer ${d.yer} (stokta ${sade(d.orada)} görünüyor), eksinin olduğu yer ${d.hedef}`, `Teslim ${k.teslimler.join(', ')}`, 'Fark yazılandan büyük olabilir; iki yer sayılınca kesinleşir'],
  };
}

export function girmeyenSatiri(u: GirmeyenUrun): Satir {
  const eksik = u.sayilan === null ? null : u.sayilan - Number(u.giren);
  return {
    anahtar: `girmeyen-${String(u.emirId)}-${String(u.malzemeId)}`, neden: 'girmeyen', emirId: u.emirId, opNo: null, miktar: eksik === null || eksik <= 0 ? null : String(eksik), malzemeId: null, sevkEdildi: false, elde: true,
    ayrinti: [`Sayılan ${u.sayilan === null ? 'bilinmiyor' : String(u.sayilan)}, ürüne giren ${sade(u.giren)}`, `İstasyonda (${u.konumKod}) ${sade(u.kalan)} ham malzeme gibi duruyor`],
  };
}

export const eksikDalSatiri = (d: EksikDal & { engel: string | null }): Satir => ({
  anahtar: `eksik-dal-${String(d.isEmriId)}`, neden: 'eksik-dal', emirId: d.emirId, opNo: d.opNo, miktar: String(d.eksik), malzemeId: null, sevkEdildi: false, elde: true,
  ayrinti: [
    `Sayılan ${String(d.sayilan)}, gereken ${String(d.gereken)}`, `Ayrı ilerleyen parti: ${d.partiler.join(', ')}`,
    ...(d.engel === null ? [] : [d.engel]),
  ],
});

export const satirSirasi = (a: BakilacakIs, b: BakilacakIs): number =>
  Number(b.once) - Number(a.once) || (a.emirNo ?? '').localeCompare(b.emirNo ?? '', 'tr') || (a.opNo ?? 0) - (b.opNo ?? 0) || a.anahtar.localeCompare(b.anahtar);
