import { gondermeMaddesiMi } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
// 3688: hazırlık şablonunun saf kuralları (SQL yok). Servis ve test aynı kuralı kullanır.
export const TUR_VARSAYILAN = 'varsayilan';
export const SABLON_MADDE_TEKRARI = 'Aynı madde şablonda iki kez yazılamaz.';
export const SABLON_MADDE_KAPALI = 'Hazırlık maddesi bulunamadı ya da kapalı.';
export const SABLON_ROL_YOK = 'Rol bulunamadı.';
export const SABLON_TIP_YOK = 'Operasyon türü bulunamadı.';
export const SABLON_DEGISTI = 'Şablon başkası tarafından değiştirildi; sayfayı yenileyip tekrar deneyin.';
export const OZEL_DURDURAN = 'Başlatmayı durduran madde bu emirde kapatılamaz.';
export const SABLON_DURDURAN_YETKI = 'Başlatmayı durduran maddeyi şablonda yalnız müdür kapatabilir.';
export const SABLON_DURDURAN_GEREKCE = 'Başlatmayı durduran maddeyi kapatmak için gerekçe yazın.';
export const OP_MADDE_TEKRARI = 'Bu operasyonda aynı adlı madde zaten var.';
export const OP_FARKI_YOK = 'Bu operasyonda şablondan fark yok.';
export const SABLON_DEGISIKLIK_YOK = 'Şablonda değişiklik yok.';

// Tür parametresi: "varsayilan" ya da operasyon tipi kimliği.
export const turTipi = (tur: string): number | null => (tur === TUR_VARSAYILAN ? null : Number(tur));

interface Satir { madde: string; gerekli: boolean; rolId: number | null; gun: number }

// 4471: gönderirken eksik bilgi maddeleri (madde tablosunda değil, ortak listede) şablonda tür başına gerekli/gerekmez yazılır.
// Maddeler açık ve tekrarsız olmalı; roller var olmalı. Kapanan madde (gerekli=false) tür şablonunda serbesttir; durduran madde şablonda varsayılan olarak
// gerekli ve kilitlidir (3740: yalnız müdür gerekçeyle kapatır, bkz. durduranKapatmaIhlali); emirde hiçbir zaman kapatılamaz (3642).
export function sablonIhlali(satirlar: readonly Satir[], acikMaddeler: ReadonlySet<string>, varOlanRoller: ReadonlySet<number>): string | null {
  const gorulen = new Set<string>();
  for (const s of satirlar) {
    if (!acikMaddeler.has(s.madde) && !gondermeMaddesiMi(s.madde)) return SABLON_MADDE_KAPALI;
    if (gorulen.has(s.madde)) return SABLON_MADDE_TEKRARI;
    gorulen.add(s.madde);
    if (s.rolId !== null && !varOlanRoller.has(s.rolId)) return SABLON_ROL_YOK;
  }
  return null;
}

// Kayıt öncesi kıyas: sıralı, kanonik. Aynı içerikli kayıt yeni sürüm üretmez.
export const sablonKanonik = (satirlar: readonly Satir[]): string =>
  JSON.stringify([...satirlar].sort((a, b) => a.madde.localeCompare(b.madde)).map((s) => [s.madde, s.gerekli, s.rolId, s.gun]));

// Şablon satırında olmayan madde gerekli sayılır (yeni eklenen madde şablonu bozmaz).
export const maddeGerekli = (satirlar: readonly Satir[], madde: string): boolean => satirlar.find((s) => s.madde === madde)?.gerekli ?? true;

// 3740 (kullanıcı kararı, Soru Merkezi 26.11): "Kilit kalsın, müdür açsın". Şablon sürümünde yeni kapanan durduran madde (önceki sürümde kapalı olmayan)
// yalnız müdürün (uretim-emirleri.hazirlik-muaf) ve gerekçeyle kapanır. Önceki sürümde zaten kapalı olan madde taşınırken kimse yeniden sorulmaz;
// yeniden açmak herkese serbesttir (gevşetme değil, sıkılaştırmadır).
export function durduranKapatmaIhlali(a: {
  yeni: readonly Satir[]; onceki: readonly Satir[]; durduran: ReadonlySet<string>; mudurMu: boolean; gerekce: string | null;
}): string | null {
  const yeniKapanan = a.yeni.filter((x) => !x.gerekli && a.durduran.has(x.madde) && maddeGerekli(a.onceki, x.madde));
  if (yeniKapanan.length === 0) return null;
  if (!a.mudurMu) return SABLON_DURDURAN_YETKI;
  if (a.gerekce === null || a.gerekce.trim() === '') return SABLON_DURDURAN_GEREKCE;
  return null;
}

// 3741: geçerli "gerekmez" kümesi. Öncelik OP farkı > emir farkı > tür şablonu: önce emir, sonra OP farkı uygulanır (son yazan kazanır).
// Durduran madde emirde ve OP'de kapatılamaz (kayıt olsa bile okunurken yok sayılır); "gerekli" fark şablonun kapattığını (3740) yeniden açar.
export interface FarkMaddesi { madde: string; gerekli: boolean }
export function gecerliKapaliMaddeler(
  sablonKapali: ReadonlySet<string>, emirFarklari: readonly FarkMaddesi[], opFarklari: readonly FarkMaddesi[], durduran: ReadonlySet<string>,
): Set<string> {
  const m = new Set(sablonKapali);
  for (const f of [...emirFarklari, ...opFarklari]) {
    if (f.gerekli) m.delete(f.madde); else if (!durduran.has(f.madde)) m.add(f.madde);
  }
  return m;
}

// 3741: aynı ad aynı OP'ye ikinci kez eklenmez (büyük küçük harf ve baştaki sondaki boşluk önemsiz).
export const maddeAdiAnahtari = (ad: string): string => ad.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');
export const maddeAdiVarMi = (mevcut: readonly string[], ad: string): boolean => mevcut.some((m) => maddeAdiAnahtari(m) === maddeAdiAnahtari(ad));

// 3948: operasyon türüne göre önerilen hazırlık listesi. Öneri yalnız "gerekmez" maddeleri söyler; listede olmayan (yeni eklenen ya da özel) madde gerekli kalır.
// Öneri kendiliğinden yazılmaz: kişi Şablon ekranında yükler ve kendi adıyla kaydeder (3688 kuralı). Durduran madde öneride kapalı olsa da
// yalnız müdür kapatır (3740); müdür olmayanın kaydında gerekli kalır. Tür koduna özel satır grubu geçer; grubu bilinmeyen tür için öneri yoktur.
export interface HazirlikOnerisi { anahtar: string; ad: string; gerekmez: readonly string[] }
const TAKIMSIZ = ['takim-omru', 'takim-hazirla'] as const;
const ONERILER: Readonly<Record<string, HazirlikOnerisi>> = {
  'talasli-cnc': { anahtar: 'talasli-cnc', ad: 'Talaşlı CNC', gerekmez: [] },
  'talasli-konvansiyonel': { anahtar: 'talasli-konvansiyonel', ad: 'Talaşlı konvansiyonel', gerekmez: ['cnc', 'takim-omru'] },
  'kesim-programli': { anahtar: 'kesim-programli', ad: 'Programlı kesim', gerekmez: [...TAKIMSIZ, 'aparat'] },
  'kesim-sekillendirme': { anahtar: 'kesim-sekillendirme', ad: 'Elle kesim ve şekillendirme', gerekmez: ['cnc', ...TAKIMSIZ] },
  'kaynak': { anahtar: 'kaynak', ad: 'Kaynak', gerekmez: ['cnc', ...TAKIMSIZ] },
  'kaynak-robot': { anahtar: 'kaynak-robot', ad: 'Robot kaynak', gerekmez: [...TAKIMSIZ] },
  'yuzey': { anahtar: 'yuzey', ad: 'Isıl işlem, yüzey, kaplama ve boya', gerekmez: ['cnc', ...TAKIMSIZ, 'aparat'] },
  'markalama': { anahtar: 'markalama', ad: 'Markalama', gerekmez: ['cnc', 'malzeme', ...TAKIMSIZ, 'olcu-aleti'] },
  'markalama-lazer': { anahtar: 'markalama-lazer', ad: 'Lazer markalama', gerekmez: ['malzeme', ...TAKIMSIZ, 'olcu-aleti'] },
  'montaj': { anahtar: 'montaj', ad: 'Montaj', gerekmez: ['cnc', ...TAKIMSIZ, 'makine'] },
  'kalite': { anahtar: 'kalite', ad: 'Kalite', gerekmez: ['cnc', 'malzeme', ...TAKIMSIZ, 'makine', 'aparat'] },
  'kalite-cmm': { anahtar: 'kalite-cmm', ad: 'Koordinat ölçüm (CMM)', gerekmez: ['malzeme', ...TAKIMSIZ, 'aparat'] },
  'paketleme': { anahtar: 'paketleme', ad: 'Paketleme', gerekmez: ['cnc', ...TAKIMSIZ, 'makine', 'aparat', 'olcu-aleti'] },
  'fason': { anahtar: 'fason', ad: 'Fason', gerekmez: ['cnc', 'yayin', ...TAKIMSIZ, 'makine', 'aparat', 'olcu-aleti'] },
};
const KOD_ONERISI: Readonly<Record<string, string>> = {
  TRN: 'talasli-cnc', FRZ: 'talasli-cnc', IMM: 'talasli-cnc', TSL: 'talasli-cnc', TEL: 'talasli-cnc', DLE: 'talasli-cnc',
  LZR: 'kesim-programli', PLZ: 'kesim-programli', SJT: 'kesim-programli', ZMB: 'kesim-programli',
  RBK: 'kaynak-robot', LMK: 'markalama-lazer', KMM: 'kalite-cmm',
};
const GRUP_ONERISI: Readonly<Record<string, string>> = {
  TAL: 'talasli-konvansiyonel', KES: 'kesim-sekillendirme', SKL: 'kesim-sekillendirme', KYN: 'kaynak',
  ISL: 'yuzey', YZY: 'yuzey', KAP: 'yuzey', BOY: 'yuzey', MRK: 'markalama', MON: 'montaj', KAL: 'kalite', PAK: 'paketleme', FAS: 'fason',
};
export function hazirlikOnerisi(tip: { kod: string; grup: string } | null): HazirlikOnerisi | null {
  if (tip === null) return null;
  const anahtar = KOD_ONERISI[tip.kod] ?? GRUP_ONERISI[tip.grup];
  return anahtar === undefined ? null : ONERILER[anahtar] ?? null;
}
export const hazirlikOnerisiAnahtarla = (anahtar: string): HazirlikOnerisi | null => ONERILER[anahtar] ?? null;
export const ONERI_YOK = 'Bu öneri bulunamadı.';
export const ONERI_HEPSI_DOLU = 'Bu öneriyi alan türlerin hepsinin şablonu zaten var.';

// 3948: operasyona özgü madde yalnız tanımdaki gruplarda gerekli; grup listesi yoksa her türde. Türü olmayan adım (grup null) grup dışıdır.
export const grupIcindeMi = (operasyonGruplari: readonly string[] | null, grup: string | null): boolean =>
  operasyonGruplari === null || (grup !== null && operasyonGruplari.includes(grup));

// Öneriden şablon satırları: açık her madde yazılır; öneride gerekmez olan ya da grubu dışındaki madde kapanır; durduran madde müdür değilse gerekli kalır.
export function oneriSatirlari(
  oneri: HazirlikOnerisi, acikMaddeler: readonly { kod: string; operasyonGruplari?: readonly string[] | null }[], grup: string | null, durduran: ReadonlySet<string>, mudurMu: boolean,
): Satir[] {
  const kapali = new Set(oneri.gerekmez);
  return acikMaddeler.map((m) => ({
    madde: m.kod, gerekli: (!kapali.has(m.kod) && grupIcindeMi(m.operasyonGruplari ?? null, grup)) || (durduran.has(m.kod) && !mudurMu), rolId: null, gun: 0,
  }));
}
