// Üretim akışından düzeltme.
import type { KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { TAKIM_YERI_TURLERI } from './depo.ts';
import { binde, bindenMetin } from './ortak.ts';

// ---- 4500: üretim akışından düzeltme -----------------------------------------------------------------------------------------------
// Satırda açılabilen düzeltmeler ve düzeltilemeyen satırın nedeni. Taşıma (alınmış teslimin taşıması dahil): Nereye, Nereden, Miktar,
// Geri al; üretime sarf: Nereden, Miktar, Geri al; yoldaki teslim: Hedefi düzelt, Geri çek. Öteki hareketler akıştan düzeltilmez.
export const AKIS_DUZELT_GERI_ALMA = 'Geri alma hareketi düzeltilmez.';
export const AKIS_DUZELT_GERI_ALINDI = 'Bu hareket geri alındı; düzeltilmez.';
export const AKIS_DUZELT_MAL_KABUL = 'Mal kabul hareketi tek başına düzeltilmez; mal kabul belgesini düzeltin.';
export const AKIS_DUZELT_KALITE = 'Kalite kararı hareketi akıştan düzeltilmez; Kalite Merkezi kararını değiştirin.';
export const AKIS_DUZELT_SEVK = 'Sevk çıkışı akıştan düzeltilmez; sevkiyattan düzeltin.';
export const AKIS_DUZELT_SAYIM = 'Sayım düzeltmesi akıştan düzeltilmez; yeni sayım girin.';
export const AKIS_DUZELT_URETIM_GIRISI = 'Üretim girişi sayım satırından düzeltilir (Düzelt).';
export const AKIS_DUZELT_EKSI = 'Bu hareketi eksi kapatma yazdı, geri alınmaz ve düzeltilmez; sayım yanlışsa sayım satırını düzeltin.';
export const AKIS_DUZELT_STATU = 'Statü değişimi akıştan düzeltilmez.';
export const AKIS_DUZELT_TUR = 'Bu hareket akıştan düzeltilmez; Stok Merkezi\'nden geri alın.';
export type AkisDuzeltEylemi = 'nereye' | 'nereden' | 'miktar' | 'geri_al' | 'geri_cek';
export interface AkisDuzeltGirdisi {
  hareketId: number | null; teslimId: number | null; teslimDurumu: string | null;
  // Hareketin kendisi: tür (giris, cikis, transfer, sayim_*, geri_alma), neden ve izler.
  hareketTuru: string | null; cikisNedeni: string | null; girisKaynagi: string | null; statuDegisti: boolean;
  geriAlindi: boolean; malKabulSatiriMi: boolean; kaliteKarari: boolean; eksiKapanisi: boolean;
}
export interface AkisDuzeltBilgisi { tur: 'hareket' | 'teslim'; id: number; eylemler: AkisDuzeltEylemi[]; engel: string | null }
const TASIMA_EYLEMLERI: AkisDuzeltEylemi[] = ['nereye', 'nereden', 'miktar', 'geri_al'];
const SARF_EYLEMLERI: AkisDuzeltEylemi[] = ['nereden', 'miktar', 'geri_al'];
export function akisDuzeltBilgisi(g: AkisDuzeltGirdisi): AkisDuzeltBilgisi | null {
  if (g.teslimId !== null && g.teslimDurumu === 'yolda') return { tur: 'teslim', id: g.teslimId, eylemler: ['nereye', 'geri_cek'], engel: null };
  if (g.hareketId === null) return null;
  const h = (eylemler: AkisDuzeltEylemi[], engel: string | null): AkisDuzeltBilgisi => ({ tur: 'hareket', id: g.hareketId!, eylemler, engel });
  if (g.hareketTuru === 'geri_alma') return h([], AKIS_DUZELT_GERI_ALMA);
  if (g.geriAlindi) return h([], AKIS_DUZELT_GERI_ALINDI);
  if (g.malKabulSatiriMi) return h([], AKIS_DUZELT_MAL_KABUL);
  if (g.kaliteKarari) return h([], AKIS_DUZELT_KALITE);
  if (g.hareketTuru === 'sayim_fazla' || g.hareketTuru === 'sayim_eksik') return h([], AKIS_DUZELT_SAYIM);
  if (g.eksiKapanisi) return h([], AKIS_DUZELT_EKSI);
  if (g.hareketTuru === 'transfer') return g.statuDegisti ? h([], AKIS_DUZELT_STATU) : h(TASIMA_EYLEMLERI, null);
  if (g.hareketTuru === 'cikis') {
    if (g.cikisNedeni === 'uretime_sarf') return h(SARF_EYLEMLERI, null);
    return h([], g.cikisNedeni === 'sevk' ? AKIS_DUZELT_SEVK : AKIS_DUZELT_TUR);
  }
  if (g.hareketTuru === 'giris' && g.girisKaynagi === 'uretim') return h([], AKIS_DUZELT_URETIM_GIRISI);
  return h([], AKIS_DUZELT_TUR);
}

// 4596 Logo farkı (M9: yalnız sayım onaylayan görür). Anahtar CORE stok kodudur: Logo satırı eşlemesi varsa eşlenen koda, yoksa kendi koduna
// bağlanır. Sayılan = oturumun stoktaki ve kart onayı bekleyen paletleri (iptal hariç). Okunamayan miktar satırı farksız bırakır.
export type AcilisFarkDurumu = 'esit' | 'fark' | 'sayilmadi' | 'logoda-yok';
export interface AcilisFarkSatiri {
  malzemeId: number | null; kod: string; ad: string | null; birim: string | null;
  logo: string | null; sayilan: string | null; fark: string | null; durum: AcilisFarkDurumu;
}
const bindeOlabilir = (m: string): bigint | null => { try { return binde(m); } catch { return null; } };
export function acilisLogoFarki(
  sayilanlar: readonly { malzemeId: number; kod: string; ad: string | null; birim: string | null; miktar: string }[],
  logo: readonly { logoKodu: string; ad: string | null; stokKodu: string | null; miktar: string }[],
): AcilisFarkSatiri[] {
  const logoKodla = new Map<string, { ad: string | null; toplam: bigint | null; metin: string }>();
  for (const l of logo) {
    const kod = (l.stokKodu ?? l.logoKodu).trim().toUpperCase();
    const v = bindeOlabilir(l.miktar);
    const o = logoKodla.get(kod);
    if (o) { o.toplam = o.toplam === null || v === null ? null : o.toplam + v; o.metin = o.toplam === null ? l.miktar : bindenMetin(o.toplam); }
    else logoKodla.set(kod, { ad: l.ad, toplam: v, metin: v === null ? l.miktar : bindenMetin(v) });
  }
  const satirlar: AcilisFarkSatiri[] = [];
  for (const x of sayilanlar) {
    const kod = x.kod.trim().toUpperCase();
    const l = logoKodla.get(kod);
    logoKodla.delete(kod);
    const sayilan = binde(x.miktar);
    const temel = { malzemeId: x.malzemeId, kod: x.kod, ad: x.ad, birim: x.birim, sayilan: bindenMetin(sayilan) };
    if (!l) { satirlar.push({ ...temel, logo: null, fark: null, durum: 'logoda-yok' }); continue; }
    const fark = l.toplam === null ? null : sayilan - l.toplam;
    satirlar.push({ ...temel, logo: l.metin, fark: fark === null ? null : bindenMetin(fark), durum: fark === 0n ? 'esit' : 'fark' });
  }
  for (const [kod, l] of logoKodla) satirlar.push({ malzemeId: null, kod, ad: l.ad, birim: null, logo: l.metin, sayilan: null, fark: null, durum: 'sayilmadi' });
  const sira: Record<AcilisFarkDurumu, number> = { sayilmadi: 0, fark: 1, 'logoda-yok': 2, esit: 3 };
  return satirlar.sort((a, b) => sira[a.durum] - sira[b.durum] || a.kod.localeCompare(b.kod, 'tr'));
}

// 4596 D5 (Risk R-1): bitirde açılış görüntüsündeki eski bakiye anahtar başına min(şimdiki, açılıştaki) kadar sıfırlanır; açılıştan sonra giren
// (ve sayılan paletler, kendi yeni lotlarıyla) korunur. Eksi ya da sıfır olan anahtar dokunulmaz. Akıştaki gözde, emre ayrılmış (statülü), kalitede bekleyen
// ya da serbest stoğu emre ayrılmış/ayırma isteği olan kartın satırı sıfırlanmaz: ayrılan ve karar bekleyen stok kaybolurdu (Uyarıyla geç).
// Akıştaki gözdeki stok (makinede, fasonda, yolda, kişide, sevkte) depo sayımında sayılmaz; sıfırlanırsa üretimdeki malzeme kaybolurdu.
export const ACILIS_SAYIM_DISI_KONUMLAR: readonly KonumTuru[] = ['istasyon', 'uretim_cikisi', 'fason', 'yolda', 'kisi', 'sevkiyat', 'hurda', ...TAKIM_YERI_TURLERI];
// 4614: tek göz sayım yeri olmayan konumlar: akıştakiler ve başlangıç stoğu almayan karantina (sayılan palet oraya yazılamaz).
export const ACILIS_YERI_OLMAYAN_KONUMLAR: readonly KonumTuru[] = [...ACILIS_SAYIM_DISI_KONUMLAR, 'karantina'];
export type AcilisSifirEngeli = 'akista' | 'statude' | 'kalite' | 'ayrilmis';
export interface AcilisGoruntuAnahtari {
  malzemeId: number; konumId: number; konumTuru: KonumTuru; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; acilis: string; simdiki: string;
}
export function acilisSifirlamasi(a: AcilisGoruntuAnahtari, kartAyrilmis: boolean): { sifirlanacak: string; engel: AcilisSifirEngeli | null } {
  const acilis = binde(a.acilis);
  const simdiki = binde(a.simdiki);
  const miktar = acilis > 0n && simdiki > 0n ? (acilis < simdiki ? acilis : simdiki) : 0n;
  if (miktar === 0n) return { sifirlanacak: '0', engel: null };
  const engel = ACILIS_SAYIM_DISI_KONUMLAR.includes(a.konumTuru) ? 'akista'
    : a.statuId !== null ? 'statude' : a.kaliteDurumu !== 'serbest' ? 'kalite' : kartAyrilmis ? 'ayrilmis' : null;
  return { sifirlanacak: bindenMetin(miktar), engel };
}

// 4596 M7 (Risk plan tur 3): sayımdan gelen onay bekleyen kart var olan aktif kartla birleştirilir. Birim aynıysa miktar aynen geçer; farklıysa
// hedef kartın alış birimi taslak kartın birimiyse (hedefin stok birimine) katsayıyla çevrilir. Dönüşüm yoksa birleştirme durur: miktarı
// yanlış birimle stoğa yazmaktansa paletler iptal edilip hedef kartla yeniden sayılır. Logo'dan gelen kart birleştirilmez (Logo kaydı pasife
// alınmak zorunda kalırdı); stoğa yazılmış paleti olan kart da (taslak kartın stoğu olmaz, olduysa kart onaydan geri dönmüştür).
export interface AcilisBirlestirmeKarti { id: number; kod: string; birim: string | null; onayDurumu: string; logoda: boolean }
export function acilisBirlestirmesi(a: {
  taslak: AcilisBirlestirmeKarti | null; hedef: AcilisBirlestirmeKarti | null; yazilmisPalet: number;
  donusum: { stokBirimi: string | null; alisBirimi: string; katsayi: string } | null;
}): { engel: string } | { carpan: string } {
  const { taslak, hedef } = a;
  if (taslak === null || (taslak.onayDurumu !== 'taslak' && taslak.onayDurumu !== 'onayda')) return { engel: 'Kart artık onay beklemiyor; birleştirilmez.' };
  if (hedef === null || hedef.id === taslak.id) return { engel: 'Birleştirilecek başka bir kart seçin.' };
  if (hedef.onayDurumu !== 'aktif') return { engel: `${hedef.kod} aktif değil; yalnız aktif kartla birleştirilir.` };
  if (taslak.logoda) return { engel: 'Logo\'dan gelen kart birleştirilmez; kartı Malzemeler\'de onaylayın ya da Logo eşlemesini orada düzeltin.' };
  if (a.yazilmisPalet > 0) return { engel: 'Kartın stoğa yazılmış paleti var; birleştirilmez.' };
  const tb = (taslak.birim ?? '').trim();
  const hb = (hedef.birim ?? '').trim();
  if (tb === hb) return { carpan: '1' };
  const d = a.donusum;
  if (d !== null && d.alisBirimi.trim() === tb && (d.stokBirimi ?? '').trim() === hb && Number(d.katsayi) > 0) return { carpan: d.katsayi };
  return { engel: `Birimler farklı (${tb || 'birimsiz'}, ${hb || 'birimsiz'}) ve ${hedef.kod} kartında bu birimden dönüşüm yok; paletleri iptal edip ${hedef.kod} ile yeniden sayın.` };
}

// 4596 M8 (Risk plan tur 3-4): tekrar sayım. İstek açık oturumda, iptal edilmemiş palette; sayan ilk sayan olamaz (kör ikinci göz). Kararda fark
// = seçilen - satırın o ana kadarki miktarı (ilk sayım + önceki tekrar kararları); stoğa yazılmış palette fark o lota hareketle yazılır,
// bekleyen palette yalnız satırın miktarı değişir.
export const ACILIS_TEKRAR_ILK_SAYAN = 'Paleti ilk sayan tekrar sayamaz; başka biri saymalı.';
export function acilisTekrarIstekEngeli(a: { oturumAcik: boolean; satirDurumu: string }): string | null {
  if (!a.oturumAcik) return 'Bu açılış sayımı bitti; tekrar sayım istenmez.';
  if (a.satirDurumu === 'iptal') return 'İptal edilen palet tekrar sayılmaz.';
  return null;
}
export function acilisTekrarSayimEngeli(a: { oturumAcik: boolean; gorevDurumu: string; sayanId: number; ilkSayanId: number; miktar: string }): string | null {
  if (!a.oturumAcik) return 'Bu açılış sayımı bitti; tekrar sayım yazılmaz.';
  if (a.gorevDurumu !== 'bekliyor') return 'Bu palet tekrar sayıldı ya da görev kapandı.';
  if (a.sayanId === a.ilkSayanId) return ACILIS_TEKRAR_ILK_SAYAN;
  if (binde(a.miktar) <= 0n) return 'Miktar sıfırdan büyük olmalı; palet yoksa onaylayan paleti iptal eder.';
  return null;
}
export function acilisTekrarKarari(a: { secim: 'ilk' | 'ikinci'; taban: string; ikinci: string }): { secilen: string; fark: bigint } {
  const secilen = a.secim === 'ilk' ? a.taban : a.ikinci;
  return { secilen: bindenMetin(binde(secilen)), fark: binde(secilen) - binde(a.taban) };
}
