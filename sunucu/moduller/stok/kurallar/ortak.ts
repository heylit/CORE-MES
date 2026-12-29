// Miktar, raf adresi, yeterlilik ve onaylı eksi, son kullanma, tür ve parti zorunluluğu, taşıma, ambalaj, parti etiketi.
import type { KatalogTuru } from '#paylasilan/sozlesme/malzemeler.ts';
import type {
  KaliteDurumu,
  KonumTuru,
  YapilanGorunumu,
  YapilanIs,
} from '#paylasilan/sozlesme/stok.ts';

// ---- Miktar: numeric(14,3) metni binde tam sayıya çevrilir; ondalık hata payı olmaz ------------------------------
const MIKTAR = /^(-)?(\d+)(?:\.(\d{1,3}))?$/;
export function binde(metin: string): bigint {
  const p = MIKTAR.exec(metin.trim());
  if (!p) throw new Error(`Miktar biçimi geçersiz: ${metin}`);
  const deger = BigInt(p[2] ?? '0') * 1000n + BigInt((p[3] ?? '').padEnd(3, '0'));
  return p[1] ? -deger : deger;
}
export function bindenMetin(b: bigint): string {
  const eksi = b < 0n;
  const m = eksi ? -b : b;
  const tam = m / 1000n;
  const kalan = (m % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return `${eksi ? '-' : ''}${tam}${kalan ? `.${kalan}` : ''}`;
}

// ---- Raf adresi (DEP-14) ------------------------------------------------------------------------------------------
export type Numaralama = 'sirali' | 'tek' | 'cift';
// k: 0'dan başlayan bölme sırası. Tek ve çift numaralama aynı koridorun iki yüzüdür.
export function bolmeNo(numaralama: Numaralama, ilkBolme: number, k: number): number {
  if (numaralama === 'tek') return 2 * k + 1;
  if (numaralama === 'cift') return 2 * k + 2;
  return ilkBolme + k;
}
const iki = (n: number): string => String(n).padStart(2, '0');
export const gozKodu = (rafKod: string, bolme: number, kat: number): string => `${rafKod}-${iki(bolme)}-${iki(kat)}`;
export interface RafOlcusu { kod: string; numaralama: Numaralama; ilkBolme: number; bolmeSayisi: number; katSayisi: number }
export function rafGozleri(r: RafOlcusu): { bolmeNo: number; katNo: number; kod: string }[] {
  const gozler: { bolmeNo: number; katNo: number; kod: string }[] = [];
  for (let k = 0; k < r.bolmeSayisi; k++) {
    const b = bolmeNo(r.numaralama, r.ilkBolme, k);
    for (let kat = 1; kat <= r.katSayisi; kat++) gozler.push({ bolmeNo: b, katNo: kat, kod: gozKodu(r.kod, b, kat) });
  }
  return gozler;
}

// ---- Yeterlilik ve onaylı eksi (DEP-02, DEP-03, DEP-04) ------------------------------------------------------------
export type DusumKarari = { tur: 'yaz'; onayliEksi: false } | { tur: 'yaz'; onayliEksi: true } | { tur: 'onay-gerekli'; mevcut: string };
export function dusumKarari(mevcut: string, istenen: string, eksiOnay: boolean): DusumKarari {
  if (binde(mevcut) >= binde(istenen)) return { tur: 'yaz', onayliEksi: false };
  return eksiOnay ? { tur: 'yaz', onayliEksi: true } : { tur: 'onay-gerekli', mevcut };
}
// 16.1: eksi onayı kalite kararını aşmaz. Gözde istenen parça red ya da karar bekliyorsa eksik serbest bakiyede değil kalitededir;
// "Yine de yaz" onu serbest olarak taşır ya da düşer ve karantinayı deler.
export function eksiKaliteEngeli(kalite: readonly { kaliteDurumu: KaliteDurumu; miktar: string }[]): string | null {
  const toplam = (q: KaliteDurumu): bigint => kalite.filter((x) => x.kaliteDurumu === q).reduce((t, x) => t + binde(x.miktar), 0n);
  const red = toplam('red'), bekleyen = toplam('karar_bekliyor');
  if (red <= 0n && bekleyen <= 0n) return null;
  const neden = [red > 0n ? `${bindenMetin(red)} red (karantinada)` : null, bekleyen > 0n ? `${bindenMetin(bekleyen)} kalite kararı bekliyor` : null].filter(Boolean).join(', ');
  return `Bu gözdeki parça serbest değil: ${neden}. Eksi onayı kalite kararını aşmaz; serbest bırakma Kalite Merkezi kararıyla olur.`;
}
// 21.4: üretim girişi emrin sağlam adedini (bitmemiş emirde adedini) aşmaz. Girilen, emrin bütün üretim girişleridir: terminal sayımı,
// tamamlama ve elle giriş; geri alınanlar düşülmüştür. girmeyen: devreye alırken "girme" denen parça (4760); o da kalandan düşer.
export function uretimGirisiEngeli(hedefAdet: number, girilen: string, miktar: string, girmeyen = 0): string | null {
  const kalan = BigInt(hedefAdet - girmeyen) * 1000n - binde(girilen);
  if (binde(miktar) <= kalan) return null;
  const neden = girmeyen === 0 ? '' : `; devreye alırken ${String(girmeyen)} parça için “girme” denmiş`;
  return `Üretim girişi emrin girilmemiş adedini (${bindenMetin(kalan > 0n ? kalan : 0n)}) aşamaz${neden}.`;
}

// K14 a: başlamamış emirde üretim yoktur; giriş yalnız kayıtlı sağlam adet kadar olur. Başlamış emirde sağlam adet yazılana kadar
// sınır emrin adedidir (21.4).
export function uretimGirisiHedefi(durum: string, saglamAdet: number | null, adet: number): number {
  return durum === 'planli' ? saglamAdet ?? 0 : saglamAdet ?? adet;
}
// Emre yalnız onun ürünü ya da çok katmanlı emrin düğüm kartları girer; emrin ağacında olmayan mamul başka emrin işidir. Yarı mamulün
// emirdeki miktarı adetten çıkmaz, sınırsız kalır (21.4).
export function uretimGirisiKartEngeli(tur: string, malzemeId: number, emrinKartlari: ReadonlySet<number>): string | null {
  if (tur !== 'mamul' || emrinKartlari.has(malzemeId)) return null;
  return 'Bu mamul bu emrin ürünü değil; üretim girişi kendi emrine yazılır.';
}
// Adetle sayılan parça bölünmez: adet birimli kart ya da emrin kendi ürünü (emir adedi tam sayıdır) tam sayıyla girer.
export function uretimGirisiKesirEngeli(miktar: string, tamSayili: boolean): string | null {
  if (!tamSayili || binde(miktar) % 1000n === 0n) return null;
  return 'Bu kart adetle sayılır; miktar tam sayı olmalı.';
}
export const adetleSayilirMi = (birim: string | null | undefined): boolean => (birim ?? 'adet').toLocaleLowerCase('tr') === 'adet';
// STK-8: üretim çıkışı, hurda, yolda ve sevkiyat konumları kendi akışlarıyla dolar; mal kabul onlara yazılmaz. İstasyona doğrudan kabul
// (hazırlık) ve fason firmasına doğrudan teslim açık kalır; karantina giriş kontrolünündür.
// STK-9 a: sayim vadesi stoklu her konumu kapsar (zemin, karantina, kabul...). Fason firmadaki ve yoldaki mal atolyede fiziksel
// olarak sayilamaz; vadeye girmez.
export const SAYIM_DISI_KONUMLAR = ['fason', 'yolda'] as const satisfies readonly KonumTuru[];
// Parçanın firmada ya da firmaya giderken durduğu konum.
export const firmaKonumuMu = (tur: KonumTuru): boolean => tur === 'fason' || tur === 'yolda';
// 4604 D4 (kart S3 a): mal kabul yalnız Fabrika Haritası'ndaki mal kabul alanına yazılır; alan yoksa durur (lot kimliksiz yerde kalmasın).
export const MAL_KABUL_ALANI_YOK = 'Mal kabul alanı tanımlanmamış; Fabrika Haritası\'nda mal kabul alanı çizin.';
export const HARITADA_KABUL_YOK_UYARISI = 'Fabrika Haritası\'nda mal kabul alanı yok; mal kabul duracak.';
export const MAL_KABUL_DISI_KONUMLAR = ['uretim_cikisi', 'hurda', 'yolda', 'sevkiyat', 'bileme_bekler', 'bilemede'] as const satisfies readonly KonumTuru[];
export function malKabulKonumuEngeli(tur: KonumTuru): string | null {
  return (MAL_KABUL_DISI_KONUMLAR as readonly string[]).includes(tur) ? 'Mal kabul bu konuma yazılmaz; üretim çıkışı, hurda, yolda ve sevkiyat konumları kendi akışlarıyla dolar.' : null;
}

// 1080 a, 1886: onaylı kapanışı tamamlanmış emre sarf yazılmaz; emrin kayıtları değişmez, müdür geri açınca yeniden yazılır.
export const sarfKapanisEngeli = (kapanisTamam: boolean): string | null =>
  kapanisTamam ? 'Emrin kapanışı onaylanmış; bu emre sarf yazılmaz.' : null;

// Elle üretim girişi yalnız açık ya da üretimi bitmiş emre yazılır: iptal, taslak ve onaylı kapanışı tamamlanmış emrin (1080 a:
// kayıtları değişmez) stoğu üretimden gelmez. Bitmiş emir tamamlama ve kapanış öncesi düzeltme için açık kalır.
export const URETIM_GIRISI_EMIR_DURUMLARI = ['planli', 'basladi', 'bitti'] as const;
export function uretimGirisiDurumEngeli(durum: string, kapanisTamam: boolean): string | null {
  if (kapanisTamam) return 'Emrin kapanışı onaylanmış; üretim girişi yazılmaz.';
  if (durum === 'iptal') return 'İptal edilmiş emre üretim girişi yazılmaz.';
  if (!(URETIM_GIRISI_EMIR_DURUMLARI as readonly string[]).includes(durum)) return 'Emir henüz planlanmadı; üretim girişi yazılmaz.';
  return null;
}

// ---- Son kullanma tarihi (2099-2 c, 2099-3 b, 2099-4 a, 2099-5 a) -----------------------------------------------------
// Tarihler YYYY-AA-GG metnidir; metin sırası tarih sırasıdır.
export const sktGecmisMi = (sonKullanma: string | null, bugun: string): boolean => sonKullanma !== null && sonKullanma < bugun;
export const SKT_GECMIS_ONAY_GEREKLI = 'Bu lotun son kullanma tarihi geçmiş; çıkış için müdür onayı gerekir.';
// Mal kabul satırı: takipli kartta tarih zorunludur (tarihi olan var olan lota eklenen satır hariç); var olan lota eklenen satırın tarihi lotunkiyle aynı olmalıdır (lot başına tek tarih).
export function sktGirisEngeli(g: { takipli: boolean; sonKullanma: string | null; lotunki: string | null }): string | null {
  if (g.takipli && g.sonKullanma === null && g.lotunki === null) return 'Bu kart son kullanma takipli; lotun son kullanma tarihini girin.';
  if (g.sonKullanma !== null && g.lotunki !== null && g.sonKullanma !== g.lotunki) {
    return `Bu lotun son kullanma tarihi ${g.lotunki}; farklı tarihli mal yeni lotla girer, yanlış tarihi müdür düzeltir.`;
  }
  return null;
}

// ---- Parti zorunluluğu karttaki türe göre (DEP-20, DEP-48, DEP-49) --------------------------------------------------
export type MalzemeTuru = KatalogTuru;
// Hizmet stoklanmaz (kullanıcı kararı MH1 a): depoya giriş, bakiye ve parti yazılmaz.
export const stoklanirMi = (tur: string): boolean => tur !== 'hizmet';
export type GirisKaynagi = 'mal_kabul' | 'uretim';
// 'lot': tedarikçi parti/döküm no isteğe bağlıdır; girilmezse yeni lot açılır (kullanıcı kararı 13.10.2026, #1018).
// Sarf da lot alır; gözde birden çok lot varsa çıkışta lot seçilir (kullanıcı kararı 13.10.2026, #1018).
export type PartiGereksinimi = 'lot' | 'yok' | 'emir';
export function partiGereksinimi(tur: MalzemeTuru, kaynak: GirisKaynagi): PartiGereksinimi {
  if (tur === 'demirbas') return 'yok';
  if (kaynak === 'uretim') return 'emir';
  return 'lot';
}
export interface PartiBilgisi { tedarikciPartiNo?: string | null | undefined; dokumNo?: string | null | undefined; sertifikaNo?: string | null | undefined }
export const partiDolu = (p: PartiBilgisi | null | undefined): boolean => Boolean(p && (p.tedarikciPartiNo || p.dokumNo));
// Hata iletisi ya da null (geçer).
export function partiDenetimi(tur: MalzemeTuru, kaynak: GirisKaynagi, verilen: { parti?: PartiBilgisi | null | undefined; partiId?: number | undefined }): string | null {
  const g = partiGereksinimi(tur, kaynak);
  const var_ = partiDolu(verilen.parti) || verilen.partiId !== undefined;
  const sadeceSertifika = !partiDolu(verilen.parti) && Boolean(verilen.parti?.sertifikaNo) && verilen.partiId === undefined;
  if (sadeceSertifika && g !== 'lot') return 'Sertifika no tek başına parti açmaz; tedarikçi parti no ya da döküm no girin.';
  if (g === 'yok' && (var_ || sadeceSertifika)) return 'Demirbaş parti almaz.';
  return null;
}

// ---- Taşıma: ilk giriş ikisinin eskisi (DEP-09) ------------------------------------------------------------------------
export const ilkGirisBirlesik = (a: string, b: string): string => (Date.parse(a) <= Date.parse(b) ? a : b);

// ---- Ambalaj adedi miktarla orantılı azalır, kesir yukarı yuvarlanır (DEP-27) ----------------------------------------
export function kalanAmbalajAdedi(adet: number | null, eskiMiktar: string, yeniMiktar: string): number | null {
  if (adet === null) return null;
  const eski = binde(eskiMiktar);
  const yeni = binde(yeniMiktar);
  if (eski <= 0n || yeni <= 0n) return null;
  if (yeni >= eski) return adet;
  const pay = BigInt(adet) * yeni;
  return Number((pay + eski - 1n) / eski);
}

// ---- Parti etiketi (ekranda) --------------------------------------------------------------------------------------------
// Lot numarası önce gelir (#1018); tedarikçi parti, döküm no ya da emir yanında okunur.
// Emir numarası bilinmiyorsa kimlik gösterilir (numara uydurulmaz).
// 4600: Yapılanlar hazır görünümlerinin kapsadığı işler. Başlangıç stoğu mal kabul belgesidir; iade sevk alanından çıkar; terminal, sarf,
// üretimden giriş ve fason istasyonla depo arasındaki malzeme akışıdır.
export const YAPILAN_GORUNUM_ISLERI: Readonly<Record<YapilanGorunumu, readonly YapilanIs[]>> = {
  mal_kabul: ['mal_kabul', 'baslangic'], sevk: ['sevk', 'iade'], transfer: ['transfer'], akis: ['akis', 'sarf', 'uretim', 'fason'], sayim: ['sayim'],
};
export function partiEtiketi(p: { lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; uretimEmriId: number | null } | null, emirNo: string | null = null): string | null {
  if (!p) return null;
  const kaynak = p.uretimEmriId !== null ? [emirNo !== null ? `Emir ${emirNo}` : `Emir #${p.uretimEmriId}`] : [p.tedarikciPartiNo, p.dokumNo ? `döküm ${p.dokumNo}` : null];
  return [p.lotNo, ...kaynak].filter(Boolean).join(' · ') || null;
}

// ---- 4666: teslimin adımı parçanın rotadaki yerinden ------------------------------------------------------------------------------
// statuId adımın çıktı statüsüdür (son adımda ve statü açmayan adımda null). onculOpNolari dallı rotanın öncül bağıdır; null ise rotada
// sırayla önceki adım öncüldür.
export interface TeslimRotaAdimi { id: number; sira: number; opNo: number; ad: string; istasyonId: number | null; durum: string; statuId: number | null; onculOpNolari: number[] | null; fason?: boolean; kontrol?: boolean }
