import type { AlanGovdesi, BirimDurumu, DurumKomutu, HurdaYazilmamaNedeni, HurdaYazmaYolu, SayacKapsami, SeriSiniri } from '#paylasilan/sozlesme/markalama.ts';

// MRK-01: şablonun parçaları bilinir, sıra numarası tek kez geçer. Sayaç malzeme başına olduğundan (806 2a) parça kodu
// zorunludur; emir ya da yıl kapsamında o kapsamın parçası da şablonda olmalıdır, yoksa iki kapsam aynı numarayı üretir.
// Sabit karakterler markalanabilir ASCII ile sınırlıdır.
const PARCA_DESENI = /\{([A-Z]+)(?::(\d))?\}/g;
const SABIT_DESENI = /^[A-Za-z0-9._/-]*$/;
// Sabit marka metni de markalanabilir ASCII'dir; okunaklık için tek boşluk da girer (ör. "REV C").
const SABIT_METIN_DESENI = /^[A-Za-z0-9._/ -]+$/;
const BILINEN = new Set(['PARCA', 'EMIR', 'YY', 'YYYY', 'WW', 'MM', 'DD', 'SEQ']);

export function sablonHatasi(sablon: string, kapsam: SayacKapsami): string | null {
  const parcalar = [...sablon.matchAll(PARCA_DESENI)];
  const bilinmeyen = parcalar.find((p) => !BILINEN.has(p[1] ?? '') || (p[2] !== undefined && p[1] !== 'SEQ'));
  if (bilinmeyen) return `Şablonda bilinmeyen parça var: ${bilinmeyen[0]}.`;
  if (!SABIT_DESENI.test(sablon.replace(PARCA_DESENI, ''))) return 'Şablonda yalnız harf, rakam ve - _ . / kullanılır.';
  const adlar = parcalar.map((p) => p[1]);
  const seq = adlar.filter((a) => a === 'SEQ').length;
  if (seq !== 1) return 'Şablonda sıra numarası ({SEQ} ya da {SEQ:5}) tam bir kez geçer.';
  if (!adlar.includes('PARCA')) return 'Şablonda parça kodu ({PARCA}) olmalı; sayaç malzeme başınadır.';
  if (kapsam === 'emir' && !adlar.includes('EMIR')) return 'Sayaç emir başınaysa şablonda {EMIR} olmalı.';
  if (kapsam === 'yil' && !adlar.includes('YY') && !adlar.includes('YYYY')) return 'Sayaç yıl başınaysa şablonda {YY} ya da {YYYY} olmalı.';
  return null;
}

// MRK-02: sabit içerikli markanın metni vardır, seri içerikli markanınki yoktur; en az bir marka seri no taşımıyorsa
// tanım birim izlemez ve seri verilmez (MRK-07).
export function alanHatasi(alanlar: readonly AlanGovdesi[]): string | null {
  for (const [i, a] of alanlar.entries()) {
    if (a.icerik === 'sabit' && a.sabitMetin === null) return `${i + 1}. markanın sabit metni boş.`;
    if (a.icerik === 'seri' && a.sabitMetin !== null) return `${i + 1}. marka seri no taşır; sabit metin yazılmaz.`;
    if (a.sabitMetin !== null && !SABIT_METIN_DESENI.test(a.sabitMetin)) {
      return `${i + 1}. markanın sabit metninde yalnız İngilizce harf, rakam, boşluk ve - _ . / kullanılır.`;
    }
  }
  return null;
}

// MRK-10: ölçüler veritabanında sabit ondalıkla saklanır (yükseklik, en, boy, açı 2; derinlik ve merkez 3 hane): yuvarlanınca 0'a
// ya da sınırın dışına düşen değer kısıtta genel hatayla reddedilmesin, markanın sırası ve alan adıyla burada reddedilsin.
const yuvarla = (d: number, hane: number): number => Math.round(d * 10 ** hane) / 10 ** hane;

export function olcuHatasi(alanlar: readonly AlanGovdesi[]): { ileti: string; alan: string } | null {
  for (const [i, a] of alanlar.entries()) {
    const yol = `alanlar.${i}`;
    const no = `${i + 1}. marka`;
    if (a.yaziYuksekligiMm !== null && yuvarla(a.yaziYuksekligiMm, 2) <= 0) {
      return { ileti: `${no}: yazı yüksekliği en az 0,01 mm olmalı.`, alan: `${yol}.yaziYuksekligiMm` };
    }
    if (a.yaziDerinligiMm !== null && yuvarla(a.yaziDerinligiMm, 3) <= 0) {
      return { ileti: `${no}: yazı derinliği en az 0,001 mm olmalı.`, alan: `${yol}.yaziDerinligiMm` };
    }
    const y = a.yer;
    if (y === null) continue;
    if (y.merkez.some((d) => Math.abs(yuvarla(d, 3)) >= 1e7)) return { ileti: `${no}: yer koordinatı modelin dışında.`, alan: `${yol}.yer.merkez` };
    if (yuvarla(y.enMm, 2) <= 0) return { ileti: `${no}: en en az 0,01 mm olmalı.`, alan: `${yol}.yer.enMm` };
    if (yuvarla(y.boyMm, 2) <= 0) return { ileti: `${no}: boy en az 0,01 mm olmalı.`, alan: `${yol}.yer.boyMm` };
    if (Math.abs(yuvarla(y.aciDerece, 2)) >= 360) return { ileti: `${no}: açı -360 ile 360 arasında olmalı.`, alan: `${yol}.yer.aciDerece` };
  }
  return null;
}

// MRK-11: seri no sütunu en çok 80 karakterdir; şablon parça kodu ve emir no ile uzar, sıra taşınca da uzar.
export const AZAMI_SERI_UZUNLUGU = 80;

export function seriUzunlukHatasi(seriNo: string): string | null {
  if (seriNo.length <= AZAMI_SERI_UZUNLUGU) return null;
  return `Seri no ${AZAMI_SERI_UZUNLUGU} karakteri aşıyor (${seriNo.length} karakter); şablonu kısaltın.`;
}

// MRK-09: başlangıç sırası sayacın ilerisine alınabilir; sayacın verdiği numaraya ya da gerisine alınırsa numara yinelenir.
export function baslangicHatasi(yeni: number, sonSira: number | null): string | null {
  if (sonSira === null || yeni > sonSira) return null;
  return `Sayaç ${sonSira} numarasına ulaştı; başlangıç sırası en az ${sonSira + 1} olabilir.`;
}

// MRK-12: işaretlenen yerin yüzey yönü sıfır olamaz; yönü olmayan marka 3B sahnede yere oturmaz.
export function normalHatasi(alanlar: readonly AlanGovdesi[]): { ileti: string; alan: string } | null {
  for (const [i, a] of alanlar.entries()) {
    if (a.yer !== null && Math.hypot(...a.yer.normal) < 1e-3) {
      return { ileti: `${i + 1}. marka: yüzey yönü (normal) sıfır olamaz.`, alan: `alanlar.${i}.yer.normal` };
    }
  }
  return null;
}

export const seriAlaniVarMi = (alanlar: readonly { icerik: string }[]): boolean => alanlar.some((a) => a.icerik === 'seri');

export interface SeriBaglami {
  parca: string;
  emir: string;
  // Tesis günü, YYYY-AA-GG.
  gun: string;
}

// ISO 8601 hafta numarası.
export function isoHafta(gun: string): number {
  const [y, a, g] = gun.split('-').map(Number);
  const t = new Date(Date.UTC(y ?? 1970, (a ?? 1) - 1, g ?? 1));
  const haftaGunu = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - haftaGunu);
  const yilBasi = Date.UTC(t.getUTCFullYear(), 0, 1);
  return Math.ceil(((t.getTime() - yilBasi) / 86400000 + 1) / 7);
}

// MRK-03: numara sunucuda, şablon ve sayaçtan üretilir; sıra şablondaki genişliğe sıfırla doldurulur, taşarsa kısalmaz.
export function seriNoUret(sablon: string, b: SeriBaglami, sira: number): string {
  const [yil = '', ay = '', gun = ''] = b.gun.split('-');
  const iki = (n: number) => String(n).padStart(2, '0');
  return sablon.replace(PARCA_DESENI, (_t, ad: string, genislik?: string) => {
    if (ad === 'SEQ') return String(sira).padStart(Number(genislik ?? 4), '0');
    if (ad === 'PARCA') return b.parca;
    if (ad === 'EMIR') return b.emir;
    if (ad === 'YYYY') return yil;
    if (ad === 'YY') return yil.slice(2);
    if (ad === 'MM') return ay;
    if (ad === 'DD') return gun;
    return iki(isoHafta(b.gun));
  });
}

// MRK-22: aralıktan sonraki numara. Son numara bugünkü şablondan çıkmıyorsa (şablon ya da parça kodu değişmiş) bilinmez, uydurulmaz.
export const sonrakiSeri = (sablon: string, b: SeriBaglami, sonSira: number, sonSeri: string): string | null =>
  seriNoUret(sablon, b, sonSira) === sonSeri ? seriNoUret(sablon, b, sonSira + 1) : null;

export function kapsamAnahtari(kapsam: SayacKapsami, uretimEmriId: number, gun: string): string {
  if (kapsam === 'emir') return `E${uretimEmriId}`;
  if (kapsam === 'yil') return `Y${gun.slice(0, 4)}`;
  return '';
}

// MRK-04: birim durum geçişi. Red önce gelir; rework ancak red birime verilir; kabul red ya da rework birimi sağlama döndürür;
// hurda her açık durumdan verilir ve son durumdur.
const GECISLER: Readonly<Record<BirimDurumu, Partial<Record<DurumKomutu, BirimDurumu>>>> = {
  saglam: { red: 'red', hurda: 'hurda' },
  red: { rework: 'rework', kabul: 'saglam', hurda: 'hurda' },
  rework: { red: 'red', kabul: 'saglam', hurda: 'hurda' },
  hurda: {},
};

export function durumGecisi(durum: BirimDurumu, komut: DurumKomutu): BirimDurumu | null {
  return GECISLER[durum][komut] ?? null;
}

// MRK-19: parçanın o operasyonda sağlam sayılıp sayılmadığı kayıtta yoktur. Yalnız sayılardan kesin çıkan hâl önerilir; seriye bağlanmamış
// hurda varsa bu parçanınki olabilir, öneri çıkmaz.
export function hurdaOnSecimi(a: { saglam: number | null; kalan: number | null; bagsizHurda: number }): HurdaYazmaYolu | null {
  if (a.bagsizHurda > 0) return null;
  if ((a.saglam ?? 0) === 0) return 'sayilmadi';
  return a.kalan !== null && a.kalan <= 0 ? 'saglam' : null;
}

// MRK-20: tanımın emirdeki operasyonu kalıcı kimliğiyle bulunur; numara yalnız ikisinden birinin kimliği yokken karşılaştırılır.
export function tanimAdimi<T extends { opNo: number; operasyonId: number | null }>(adimlar: readonly T[], tanim: { opNo: number; operasyonId: number | null }): T | null {
  const kimlikli = tanim.operasyonId === null ? undefined : adimlar.find((a) => a.operasyonId === tanim.operasyonId);
  return kimlikli ?? adimlar.find((a) => a.opNo === tanim.opNo && (a.operasyonId === null || tanim.operasyonId === null)) ?? null;
}

// MRK-21: seri kaydı yalnız emrin hiçbir operasyonuna yazılamıyorsa tek başına hurda olur. Açık emirde seriye bağlanmamış hurda varsa
// ona bağlanır; kapalı emirdeki hurda başka parçanın olabilir, kişi ikisinden birini seçer. İstasyonu seçilince ya da onay verilince
// yazılabilecek operasyon bu yolu açmaz. dene: önce yazma denenir.
export type YalnizSeriKarari = { karar: 'kapali' } | { karar: 'acik'; neden: HurdaYazilmamaNedeni } | { karar: 'dene' };
export function yalnizSeriKarari(e: {
  kapali: HurdaYazilmamaNedeni | null; adimlar: readonly { kilit: string | null; smartes: boolean; istasyonsuz: boolean; bagsizHurda: number; kararBekleyen: number }[];
}): YalnizSeriKarari {
  if (e.kapali !== null) return { karar: 'acik', neden: e.kapali };
  if (e.adimlar.some((a) => a.bagsizHurda > 0)) return { karar: 'kapali' };
  if (e.adimlar.some((a) => a.istasyonsuz || (a.kilit === null && a.kararBekleyen > 0))) return { karar: 'kapali' };
  if (e.adimlar.some((a) => a.kilit === null)) return { karar: 'dene' };
  return { karar: 'acik', neden: e.adimlar.some((a) => a.smartes) ? 'smartes' : 'kilitli' };
}

// MRK-13 (3788): teknik resim revizyon kodu boşluk ve büyük-küçük harf ayırmadan karşılaştırılır ("c" ile "C" aynı revizyondur).
// Kod servise Üretim Emirleri'nin gösterim kuralıyla ("Rev C" -> "C") gelir; burada yalnız harf büyüklüğü eşitlenir.
// Veritabanındaki tekillik dizini upper(btrim()) ile karşılaştırır; aynı sonucu vermesi için dil kuralsız büyük harf (i -> I, ı ve İ ayrı kalır).
export const revizyonAnahtari = (kod: string | null): string | null => (kod === null ? null : kod.trim().toUpperCase());

export interface TanimAdayi { id: number; aktif: boolean; uretimEmriId: number | null; cizimRevizyonKodu: string | null }
export type TanimSecimi = { durum: 'bulundu'; id: number } | { durum: 'tanim-yok' | 'revizyon-tanimi-yok' };

// MRK-14 (3788): işin tanımı, aynı malzeme ve operasyonun aktif tanımlarından şu sırayla: bu emre özel, emrin teknik resim
// revizyonuna ait (emre özel olmayan), revizyonsuz genel. Başka revizyonun tanımı kullanılmaz: biçim revizyonla değişebilir.
// Emrin revizyonu sabitlenmemişse yalnız revizyonsuz genel tanım geçer. Başka revizyona ait aktif tanım varsa neden ayrıdır.
export function tanimSec(adaylar: readonly TanimAdayi[], emirId: number, emirRevizyonu: string | null): TanimSecimi {
  const aktif = adaylar.filter((a) => a.aktif && (a.uretimEmriId === null || a.uretimEmriId === emirId));
  const rev = revizyonAnahtari(emirRevizyonu);
  // Emre özel tanım emrin bugünkü revizyonuyla eşleşmeli: emrin revizyonu sonradan değişirse eski biçim kullanılmaz, genele düşülür.
  const emreOzel = aktif.find((a) => a.uretimEmriId === emirId && revizyonAnahtari(a.cizimRevizyonKodu) === rev);
  if (emreOzel !== undefined) return { durum: 'bulundu', id: emreOzel.id };
  const genel = aktif.filter((a) => a.uretimEmriId === null);
  const revizyonlu = rev === null ? undefined : genel.find((a) => revizyonAnahtari(a.cizimRevizyonKodu) === rev);
  if (revizyonlu !== undefined) return { durum: 'bulundu', id: revizyonlu.id };
  const revizyonsuz = genel.find((a) => a.cizimRevizyonKodu === null);
  if (revizyonsuz !== undefined) return { durum: 'bulundu', id: revizyonsuz.id };
  return { durum: genel.length > 0 ? 'revizyon-tanimi-yok' : 'tanim-yok' };
}

// MRK-15 (3788): emre özel tanım o emrin malzemesinde açılır ve revizyonu emrin sabitlenmiş revizyonudur; başka revizyon yazılamaz.
export function emreOzelRevizyonHatasi(govdedeki: string | null, emrinki: string | null): string | null {
  if (govdedeki === null || revizyonAnahtari(govdedeki) === revizyonAnahtari(emrinki)) return null;
  return emrinki === null
    ? 'Bu emre teknik resim revizyonu sabitlenmemiş; emre özel tanım revizyonsuz yazılır.'
    : `Emrin teknik resim revizyonu ${emrinki}; emre özel tanım başka revizyonla yazılamaz.`;
}

export interface SablonAdayi { id: number | null; opNo: number; operasyonId: number | null; seriSablonu: string; sayacKapsami: SayacKapsami }
export type SablonCakismasi = { tur: 'baska-operasyon' | 'baska-sayac'; onceki: SablonAdayi } | null;

// MRK-2 (karar a, 3788 "Daralt"): aynı malzemede aynı şablonlu iki tanım farklı sayaçla aynı numarayı üretir. Aynı operasyonun revizyon
// ya da emir varyantı aynı şablonu ancak aynı sayaç kapsamıyla kullanır: sayaç malzeme ve kapsamla tutulduğundan paylaşılır, numara
// tekrar etmez. Başka operasyonda aynı şablon reddedilir. Operasyon kimliği varsa numaradan önce o karşılaştırılır.
export function sablonCakismasi(mevcut: readonly SablonAdayi[], yeni: SablonAdayi): SablonCakismasi {
  const ayniOp = (a: SablonAdayi) => (a.operasyonId !== null && yeni.operasyonId !== null ? a.operasyonId === yeni.operasyonId : a.opNo === yeni.opNo);
  for (const a of mevcut) {
    if (a.id === yeni.id || a.seriSablonu !== yeni.seriSablonu) continue;
    if (!ayniOp(a)) return { tur: 'baska-operasyon', onceki: a };
    if (a.sayacKapsami !== yeni.sayacKapsami) return { tur: 'baska-sayac', onceki: a };
  }
  return null;
}

// 4527: aralık ilk ve son sıra arasındaki her numarayı bu emir taşıyorsa kesintisizdir. Sayaç malzeme ya da yıl başınaysa iki emir aynı
// anda markaladığında numaralar iç içe geçer; hatalı markalanan numara yandığı halde birimde kalır, kesinti yapmaz.
export function aralikKesintiliMi(ilkSira: number, sonSira: number, adet: number): boolean {
  return sonSira - ilkSira + 1 !== adet;
}

// Sevk süzgeci: iptal edilmemiş bir işe çevrilen emir "sevk edildi"dir (havuzda bekleyen dahil); bölünmüş sevkte bir işin olması yeter.
export function sevkSuzgecindenGecer(suzgec: 'hepsi' | 'edilmedi' | 'edildi', sevkSayisi: number): boolean {
  if (suzgec === 'hepsi') return true;
  return suzgec === 'edildi' ? sevkSayisi > 0 : sevkSayisi === 0;
}

export const DONEM_GUNLERI: Readonly<Record<'7' | '30' | '90' | 'hepsi', number | null>> = { 7: 7, 30: 30, 90: 90, hepsi: null };

// Sevkiyat adedi numeric(18,4) metnidir ("3.0000"); listede sondaki sıfırlar atılır, değer yuvarlanmaz.
export function adetMetni(adet: string | null): string | null {
  if (adet === null || !adet.includes('.')) return adet;
  return adet.replace(/0+$/, '').replace(/\.$/, '');
}

// MRK-17: seri sayısı operasyona giren parçayla ve emrin adediyle sınırlıdır. Hatalı markalanan da giren parçayı tüketir; emrin adedine sayılmaz.
// hedef: emrin bu operasyondan beklediği adet (dal adımında çarpanlı). Emirde operasyon yoksa giren bilinmez, yalnız emrin adedi sınırdır.
export function seriSiniri(g: { hedef: number; giren: number | null; ilkAdim: boolean; onayBekleyen: number; verilen: number; iyi: number }): SeriSiniri {
  const kalan = Math.min(g.hedef - g.iyi, g.giren === null ? Infinity : g.giren - g.verilen);
  return { emirAdedi: g.hedef, giren: g.giren, ilkAdim: g.ilkAdim, onayBekleyen: g.onayBekleyen, verilen: g.verilen, iyi: g.iyi, kalan };
}

export function seriAsimi(x: SeriSiniri, sonuc: 'iyi' | 'hatali'): string | null {
  if (x.giren !== null && x.verilen >= x.giren) {
    if (x.ilkAdim) return `Emrin adedi ${x.giren}, ${x.verilen} numara verildi.`;
    const bekleyen = x.onayBekleyen > 0 ? ` İlk parça onayı bekleyen ${x.onayBekleyen} adet var.` : '';
    return `Önceki adımdan ${x.giren} parça geldi, ${x.verilen} numara verildi.${bekleyen}`;
  }
  return sonuc === 'iyi' && x.iyi >= x.emirAdedi ? `Emrin adedi ${x.emirAdedi}, ${x.iyi} sağlam numara verildi.` : null;
}

// MRK-23: yeniden yazım numarayı sağlam parçaya verir; hatalı sonuçla birlikte gelmez, parçadaki numara sıradaki numara olmalıdır.
export const yenidenYazimHatasi = (sonuc: 'iyi' | 'hatali', yenidenYazim: object | null): string | null =>
  sonuc === 'hatali' && yenidenYazim !== null ? 'Parça ya yeniden yazılmıştır ya da hurdadır; ikisi birlikte girilmez.' : null;
export const numaraDegistiHatasi = (parcadaki: string, siradaki: string): string | null =>
  parcadaki === siradaki ? null : `Sıradaki numara değişti: parçada ${parcadaki}, şimdi ${siradaki}. Numara verilmedi; vazgeçin ve parçayı ${siradaki} numarasıyla yeniden yazın.`;

export const asimNotu = (x: SeriSiniri, gerekce: string): string =>
  `Sınır aşıldı (emir ${x.emirAdedi}, gelen ${x.giren ?? 'bilinmiyor'}, verilen ${x.verilen}): ${gerekce}`;

// MRK-18: hatalı markalama hurdadır ve nedensiz hurda olmaz; sağlam numarada neden verilmez.
export const HATALI_NEDEN_GEREKLI = 'Hurda nedeni seçin; hatalı markalanan parça emrin hurdasına yazılır.';
export function hataliNedeniHatasi(sonuc: 'iyi' | 'hatali', hurdaNedeniId: number | null): string | null {
  if (sonuc === 'hatali') return hurdaNedeniId === null ? HATALI_NEDEN_GEREKLI : null;
  return hurdaNedeniId === null ? null : 'Sağlam numarada hurda nedeni verilmez.';
}
