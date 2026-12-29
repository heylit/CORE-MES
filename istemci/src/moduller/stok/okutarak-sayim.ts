import { karisirMi, yiginAnahtari, type SayimYigini } from '#paylasilan/sayim-yigini.ts';
import type { KodCozCevabi, SayimGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import { sayilacakGoz, sayimGovdesiKur, type SayilacakGoz, type SistemYigini } from './sayim-satirlari.ts';

// Okutarak sayım (1905): göz okutulur, sonra o gözün lot ya da malzeme etiketleri. Kör sayımdır (1279 a): gözün sistem satırları
// yalnız hangi satırın okutulmadığını ve lotun hangi durumda durduğunu bulmak için tutulur, miktarları ekrana çıkmaz. Saf: okutmanın
// çözümünü duruma uygular.

export interface SayimSatiri extends SayimYigini { malzemeAd: string | null; partiEtiketi: string | null; birim: string | null; miktar: string; elle: boolean }
// aktarildi: okutmalar okuyucunun hafızasından geldiyse göz, sayıldıktan sonra okunmuştur; okunan son hareket sayımın başını göstermez.
export interface SayilanGoz { konumId: number; kod: string; sistem: SayilacakGoz; aktarildi: boolean; satirlar: SayimSatiri[] }
export interface SayimDurumu { gozler: SayilanGoz[]; acik: number | null }
export const SAYIM_BASI: SayimDurumu = { gozler: [], acik: null };
export type SonucTonu = 'tamam' | 'uyari' | 'hata';
export interface OkutmaSonucu { ton: SonucTonu; baslik: string; alt: string }

// Adet birimli malzemede her okutma bir sayılır; kg, metre gibi birimde okutma satırı açar, miktar elle yazılır (1905 onayı).
export function adetMi(birim: string | null): boolean {
  return birim !== null && ['adet', 'ad', 'ad.'].includes(birim.trim().toLocaleLowerCase('tr'));
}

// Etiket parçanın durumunu söylemez (4997): gözde lotla karışabilen başka satır yoksa okutma o satıra yazılır; varsa hepsi birden açılır ve
// adedi kişi yazar.
export function okutulanSatirlar(sistem: SayilacakGoz, malzemeId: number, partiId: number | null): SayimYigini[] {
  const yerler: SayimYigini[] = sistem.satirlar.filter((s) => s.malzemeId === malzemeId && s.partiId === partiId);
  const okutulan = yerler.length > 0 ? yerler : [{ malzemeId, partiId, statuId: null, kaliteDurumu: 'serbest' as const }];
  const gorulen = new Set(okutulan.map(yiginAnahtari));
  return [...okutulan, ...sistem.satirlar.filter((s) => !gorulen.has(yiginAnahtari(s)) && okutulan.some((o) => karisirMi(o, s)))];
}

// Adetle izlenen çubuğun artanı ya da çubuktan kesilmiş parça çubuğun payı kadar durur (0,25 adet): okutma bir çubuk saymaz, miktar elle yazılır.
const butunDegil = (sistem: SayilacakGoz, acilan: readonly SayimYigini[]): boolean =>
  acilan.some((a) => sistem.satirlar.some((s) => yiginAnahtari(s) === yiginAnahtari(a) && !Number.isInteger(Number(s.miktar))));

function satirlariEkle(goz: SayilanGoz, acilan: readonly SayimYigini[], bilgi: Pick<SayimSatiri, 'malzemeAd' | 'partiEtiketi' | 'birim'>): { goz: SayilanGoz; satir: SayimSatiri } {
  const elle = acilan.length > 1 || !adetMi(bilgi.birim) || butunDegil(goz.sistem, acilan);
  let satirlar = goz.satirlar;
  for (const a of acilan) {
    const k = yiginAnahtari(a);
    const sistemde = goz.sistem.satirlar.find((x) => yiginAnahtari(x) === k);
    const var_ = satirlar.find((x) => yiginAnahtari(x) === k);
    if (var_ && !elle) satirlar = satirlar.map((x) => (x === var_ ? { ...var_, miktar: String(Number(var_.miktar || '0') + 1) } : x));
    else if (!var_) {
      const partiEtiketi = sistemde?.partiEtiketi ?? (a.partiId === acilan[0]!.partiId ? bilgi.partiEtiketi : null);
      satirlar = [...satirlar, { malzemeId: a.malzemeId, partiId: a.partiId, statuId: a.statuId, kaliteDurumu: a.kaliteDurumu, malzemeAd: bilgi.malzemeAd, partiEtiketi, birim: bilgi.birim, elle, miktar: elle ? '' : '1' }];
    }
  }
  return { goz: { ...goz, satirlar }, satir: satirlar.find((x) => yiginAnahtari(x) === yiginAnahtari(acilan[0]!))! };
}

const sonuc = (ton: SonucTonu, baslik: string, alt: string): OkutmaSonucu => ({ ton, baslik, alt });

export interface Uygulama { durum: SayimDurumu; sonuc: OkutmaSonucu; acilan: SayimYigini[] }
export function okutmaUygula(d: SayimDurumu, kod: string, c: KodCozCevabi, aktarim = false): Uygulama {
  const degismedi = (s: OkutmaSonucu): Uygulama => ({ durum: d, sonuc: s, acilan: [] });
  if (c.tur === 'konum') {
    const var_ = d.gozler.find((g) => g.konumId === c.konum.id);
    const sistem = var_?.sistem ?? sayilacakGoz(c);
    const gozler = var_ ? d.gozler : [...d.gozler, { konumId: c.konum.id, kod: c.konum.kod, sistem, aktarildi: aktarim, satirlar: [] }];
    return { durum: { gozler, acik: c.konum.id }, acilan: [], sonuc: sonuc('tamam', `Göz ${c.konum.kod}`, sistem.firmadakiler.length > 0 ? 'Firmadaki işlem görmüş ve kararı bekleyen parça sayılmaz; yalnız serbest parçaları okut.' : 'Şimdi bu gözdeki lot ya da malzeme etiketlerini okut.') };
  }
  // Raf etiketi stok yeri değildir ve bu çözücüde tanınmaz; sayım gözün etiketiyle yapılır.
  if (c.tur === 'bilinmiyor') {
    const t = kodTuru(kod);
    if (t.tur === 'raf') return degismedi(sonuc('uyari', `Raf ${t.deger}`, 'Raf etiketi; sayım gözün etiketiyle yapılır, rafın gözündeki etiketi okut.'));
  }
  if (c.tur === 'bilinmiyor') return degismedi(sonuc('hata', 'Tanınmayan kod', `${kod}: sayımda göz, lot ya da malzeme etiketi okutulur.`));
  const goz = d.gozler.find((g) => g.konumId === d.acik);
  if (!goz) return degismedi(sonuc('hata', 'Önce göz etiketini okut', `${kod} hangi göze yazılacağı bilinmediği için eklenmedi.`));
  let partiId: number | null;
  let partiEtiketi: string | null;
  if (c.tur === 'lot') {
    partiId = c.parti.id;
    partiEtiketi = c.parti.etiket;
  } else {
    // Malzeme etiketi partiyi söylemez: gözde o malzemenin tek partisi varsa ona sayılır; birden çoksa hangisi olduğu bilinmez.
    const partiler = [...new Set(goz.sistem.satirlar.filter((s) => s.malzemeId === c.ozet.id).map((s) => s.partiId))];
    if (partiler.length > 1) return degismedi(sonuc('hata', 'Lot etiketini okut', `${c.ozet.ad ?? c.ozet.kod}: bu gözde birden çok partisi var; hangisi olduğu malzeme etiketinden bilinmez.`));
    partiId = partiler[0] ?? null;
    partiEtiketi = null;
  }
  // Firmada malzeme etiketi lotu da söylemez: malzemenin sayılmayan her parçası engeldir.
  const firmada = goz.sistem.firmadakiler.some((s) => s.malzemeId === c.ozet.id && (c.tur === 'malzeme' || s.partiId === null || s.partiId === partiId));
  if (firmada && !goz.sistem.satirlar.some((s) => s.malzemeId === c.ozet.id && s.partiId === partiId)) {
    return degismedi(sonuc('hata', `${c.ozet.ad ?? c.ozet.kod}: bu sayıma girmez`, 'Firmada yalnız işlem görmüş ya da kararı bekleyen parçası var; adedi gidiş ve dönüş fişleri belirler.'));
  }
  const acilan = okutulanSatirlar(goz.sistem, c.ozet.id, partiId);
  const { goz: yeni, satir } = satirlariEkle({ ...goz, aktarildi: goz.aktarildi || aktarim }, acilan, { malzemeAd: c.ozet.ad ?? c.ozet.kod, partiEtiketi, birim: c.ozet.birim });
  const durum = { ...d, gozler: d.gozler.map((g) => (g === goz ? yeni : g)) };
  const ad = satir.malzemeAd ?? `Kart ${satir.malzemeId}`;
  const yer = `Göz ${goz.kod}${partiEtiketi ? ` · parti ${partiEtiketi}` : ''}${firmada ? ' · işlem görmüş ya da kararı bekleyen parçayı katma' : ''}`;
  if (acilan.length > 1) return { durum, acilan, sonuc: sonuc('uyari', `${ad}: ${acilan.length} durumu ayrı yaz`, `${yer} · etiket parçanın durumunu söylemez; her satıra sayılanı, yoksa 0 yaz.`) };
  const neden = adetMi(satir.birim) ? 'bütün olmayan var; çubuğun payını yaz (yarım çubuk 0,5).' : `${satir.birim ?? 'birimsiz'} birimde okutma sayılmaz.`;
  return { durum, acilan, sonuc: satir.elle ? sonuc('uyari', `${ad}: miktarı yaz`, `${yer} · ${neden}`) : sonuc('tamam', `${ad}: ${satir.miktar} ${satir.birim ?? ''}`.trim(), yer) };
}
// Stok sayılırken değiştiyse göz bırakılır; etiketi yeniden okutulunca güncel satırlarla açılır.
export const gozuBirak = (d: SayimDurumu, konumId: number): SayimDurumu => ({ gozler: d.gozler.filter((g) => g.konumId !== konumId), acik: d.acik === konumId ? null : d.acik });

export function miktarDegistir(d: SayimDurumu, konumId: number, sira: number, miktar: string): SayimDurumu {
  return { ...d, gozler: d.gozler.map((g) => (g.konumId !== konumId ? g : { ...g, satirlar: g.satirlar.map((s, i) => (i === sira ? { ...s, miktar } : s)) })) };
}

// Sayılan gözde sistemde olup okutulmayan satır 0 sayılır (1905 onayı); kayıttan önce sayısı gösterilir.
export function okutulmayanlar(g: SayilanGoz): SistemYigini[] {
  const sayilan = new Set(g.satirlar.map(yiginAnahtari));
  return g.sistem.satirlar.filter((s) => !sayilan.has(yiginAnahtari(s)));
}

const MIKTAR = /^\d{1,11}([.,]\d{1,3})?$/;
export const eksikMiktar = (g: SayilanGoz): SayimSatiri[] => g.satirlar.filter((s) => !MIKTAR.test(s.miktar.trim()));

// `haric`: seri listede adedi yazılamayan satırlar; okutulmadı diye 0 yazılmaz, gövdeye hiç girmez.
export function sayimGovdesi(g: SayilanGoz, haric: readonly SayimYigini[] = []): SayimGovdesi {
  const haricMi = (s: SayimYigini) => haric.some((h) => yiginAnahtari(h) === yiginAnahtari(s) || karisirMi(h, s));
  return sayimGovdesiKur(g.sistem, [
    ...g.satirlar.map((s) => ({ ...s, sayilanMiktar: s.miktar.trim().replace(',', '.') })),
    ...okutulmayanlar(g).filter((s) => !haricMi(s)).map((s) => ({ ...s, sayilanMiktar: '0' })),
  ], !g.aktarildi);
}

// Okuyucunun hafızasından aktarılan metin: her okutma bir satırdır (okuyucu her kodun sonunda Enter basar).
export const aktarimKodlari = (metin: string): string[] => metin.split(/\r?\n|\r/).map((x) => x.trim()).filter((x) => x !== '');
