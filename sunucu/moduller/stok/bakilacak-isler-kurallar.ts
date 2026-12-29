import type { BakilacakIs, BakilacakIsNedeni } from '#paylasilan/sozlesme/stok.ts';
import type { GecenIs, GecenIsYeri, GirmeyenUrun, IslemeyenLot, KarisanIs } from './sorgular/bakilacak-isler/sorgular.ts';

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

export function girmeyenSatiri(u: GirmeyenUrun): Satir {
  const eksik = u.sayilan === null ? null : u.sayilan - Number(u.giren);
  return {
    anahtar: `girmeyen-${String(u.emirId)}-${String(u.malzemeId)}`, neden: 'girmeyen', emirId: u.emirId, opNo: null, miktar: eksik === null || eksik <= 0 ? null : String(eksik), malzemeId: null, sevkEdildi: false, elde: true,
    ayrinti: [`Sayılan ${u.sayilan === null ? 'bilinmiyor' : String(u.sayilan)}, ürüne giren ${sade(u.giren)}`, `İstasyonda (${u.konumKod}) ${sade(u.kalan)} ham malzeme gibi duruyor`],
  };
}

export const satirSirasi = (a: BakilacakIs, b: BakilacakIs): number =>
  Number(b.once) - Number(a.once) || (a.emirNo ?? '').localeCompare(b.emirNo ?? '', 'tr') || (a.opNo ?? 0) - (b.opNo ?? 0) || a.anahtar.localeCompare(b.anahtar);
