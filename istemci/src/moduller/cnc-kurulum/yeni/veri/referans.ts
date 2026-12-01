// Takım referans kütüphanesi (4073): CNC Kurulum hazır kataloğunun kesici takımları ile normlara göre üretilen ölçü serileri tek
// listede. Seriler normun tanımına göre kurulur (DIN 6527, DIN 6537, DIN 338, DIN 212, DIN 335, DIN 371/376, ISO 1832, ISO 5608);
// üretici adı ve ürün kodu yoktur, kodlar ORN- önekli ya da ISO tanımıdır. Boy ve kesme boyu normun nominal değeridir (yaklaşık).
import { D } from './cncdata.ts';
import type { Kalem } from './tipler.ts';

export interface ReferansTakim {
  // Stok kartının kütüphane kimliği (cncKutuphaneKimligi) bununla eşleşir.
  kimlik: string;
  ad: string;
  kod: string;
  cins: string;
  tur: string;
  // Takımhane kart açma önerisinin raf anahtarı (tm_ freze, tl_ torna, ins kesici uç).
  raf: string;
  takimMalzemesi: string;
  kaplama: string;
  // ISO 513 iş malzemesi grupları: P çelik, M paslanmaz, K döküm, N demir dışı, S süper alaşım, H sertleştirilmiş.
  isoGruplari: string;
  cap: number | null;
  sapCap: number | null;
  kesmeBoyu: number | null;
  toplamBoy: number | null;
  agiz: number | null;
  aci: string | null;
  koseYaricapi: number | null;
  norm: string;
  kullanim: string;
  // 'cnc': CNC Kurulum hazır kataloğundan; 'seri': normdan üretilen ölçü serisi.
  kaynak: 'cnc' | 'seri';
  kalem: Kalem;
}

const v = (x: number): string => String(x).replace('.', ',');
const yuvarla = (x: number): number => Math.round(x * 10) / 10;

interface Tur { cins: string; tur: string; raf: string }
const TURLER: Record<string, Tur> = {
  endmill: { cins: 'Freze', tur: 'Parmak freze', raf: 'tm_end' },
  rougher: { cins: 'Freze', tur: 'Kaba freze (tırtıllı)', raf: 'tm_end' },
  bullnose: { cins: 'Freze', tur: 'Köşe radyuslu freze', raf: 'tm_end' },
  longneck: { cins: 'Freze', tur: 'Uzun boyunlu freze', raf: 'tm_end' },
  ball: { cins: 'Freze', tur: 'Küresel freze', raf: 'tm_form' },
  taperball: { cins: 'Freze', tur: 'Konik küresel freze', raf: 'tm_form' },
  lollipop: { cins: 'Freze', tur: 'Lolipop freze', raf: 'tm_form' },
  engrave: { cins: 'Freze', tur: 'Gravür takımı', raf: 'tm_form' },
  barrel: { cins: 'Freze', tur: 'Fıçı freze', raf: 'tm_form' },
  chamfer: { cins: 'Freze', tur: 'Pah frezesi', raf: 'tm_form' },
  backchamfer: { cins: 'Freze', tur: 'Ters pah frezesi', raf: 'tm_form' },
  facemill: { cins: 'Freze', tur: 'Alın frezesi (uçlu)', raf: 'tm_ind' },
  facemill45: { cins: 'Freze', tur: 'Alın frezesi 45° (uçlu)', raf: 'tm_ind' },
  shoulder: { cins: 'Freze', tur: 'Köşe frezesi 90° (uçlu)', raf: 'tm_ind' },
  hfmi: { cins: 'Freze', tur: 'Yüksek ilerleme frezesi', raf: 'tm_ind' },
  roundins: { cins: 'Freze', tur: 'Yuvarlak uçlu freze', raf: 'tm_ind' },
  disc: { cins: 'Freze', tur: 'Disk freze', raf: 'tm_ind' },
  longedge: { cins: 'Freze', tur: 'Uzun kenarlı freze', raf: 'tm_ind' },
  spot: { cins: 'Delme', tur: 'NC punta matkabı', raf: 'tm_hole' },
  center: { cins: 'Delme', tur: 'Punta matkabı', raf: 'tm_hole' },
  drill: { cins: 'Delme', tur: 'Spiral matkap', raf: 'tm_hole' },
  stepdrill: { cins: 'Delme', tur: 'Kademeli matkap', raf: 'tm_hole' },
  idrill: { cins: 'Delme', tur: 'Uçlu matkap', raf: 'tm_hole' },
  csink: { cins: 'Delme', tur: 'Havşa', raf: 'tm_hole' },
  reamer: { cins: 'Delme', tur: 'Rayba', raf: 'tm_hole' },
  boring: { cins: 'Delme', tur: 'Delik büyütme', raf: 'tm_hole' },
  boring2: { cins: 'Delme', tur: 'Delik büyütme (ince)', raf: 'tm_hole' },
  tap: { cins: 'Diş', tur: 'Makine kılavuzu', raf: 'tm_thr' },
  threadmill: { cins: 'Diş', tur: 'Diş frezesi', raf: 'tm_thr' },
  tslot: { cins: 'Freze', tur: 'T-kanal frezesi', raf: 'tm_thr' },
  keyseat: { cins: 'Freze', tur: 'Kama kanalı frezesi', raf: 'tm_thr' },
  insert: { cins: 'Kesici uç', tur: 'ISO kesici uç', raf: 'ins' },
  lt_ext: { cins: 'Tornalama', tur: 'Dış tornalama kalemi', raf: 'tl_ext' },
  lt_bore: { cins: 'Tornalama', tur: 'İç çap (bara)', raf: 'tl_int' },
  lt_thread: { cins: 'Tornalama', tur: 'Dış diş kalemi', raf: 'tl_grv' },
  lt_ithread: { cins: 'Tornalama', tur: 'İç diş kalemi', raf: 'tl_int' },
  lt_groove: { cins: 'Tornalama', tur: 'Kanal kalemi', raf: 'tl_grv' },
  lt_igroove: { cins: 'Tornalama', tur: 'İç kanal kalemi', raf: 'tl_grv' },
  lt_facegroove: { cins: 'Tornalama', tur: 'Alın kanal kalemi', raf: 'tl_grv' },
  lt_part: { cins: 'Tornalama', tur: 'Kesme kalemi', raf: 'tl_grv' },
  lt_knurl: { cins: 'Tornalama', tur: 'Tırtıl', raf: 'tl_grv' },
  lt_udrill: { cins: 'Tornalama', tur: 'U matkap', raf: 'tl_hole' },
};
const TAKIM_MALZEMESI: Record<string, string> = { K: 'Karbür', H: 'HSS', I: 'Uçlu gövde' };
const KAPLAMA: Record<string, string> = { altin: 'AlTiN', tin: 'TiN', bright: 'Kaplamasız (parlak)' };

interface Ek {
  takimMalzemesi: string; kaplama: string; isoGruplari: string; cap: number | null; sapCap?: number | null; kesmeBoyu?: number | null;
  toplamBoy?: number | null; agiz?: number | null; aci?: string | null; koseYaricapi?: number | null; norm: string; kullanim: string;
}
function kayit(kimlik: string, ad: string, kod: string, kalem: Kalem, e: Ek, kaynak: ReferansTakim['kaynak']): ReferansTakim | null {
  const t = TURLER[kalem.kind];
  if (!t) return null;
  // Kimlik stok kartı açma ucunun kalıbına uyar ([A-Za-z0-9_.-]); ondalık virgül alt çizgi olur.
  return {
    kimlik: kimlik.replace(/,/g, '_'), ad, kod, cins: t.cins, tur: t.tur, raf: t.raf, takimMalzemesi: e.takimMalzemesi, kaplama: e.kaplama, isoGruplari: e.isoGruplari,
    cap: e.cap, sapCap: e.sapCap ?? null, kesmeBoyu: e.kesmeBoyu ?? null, toplamBoy: e.toplamBoy ?? null, agiz: e.agiz ?? null,
    aci: e.aci ?? null, koseYaricapi: e.koseYaricapi ?? null, norm: e.norm, kullanim: e.kullanim, kaynak, kalem,
  };
}

// CNC Kurulum hazır kataloğunun kesici kalemleri: kimlikleri aynı kalır (stok kartı bağları bozulmaz).
function cncKalemleri(): ReferansTakim[] {
  const out: ReferansTakim[] = [];
  for (const k of [...D.MILL, ...D.LATHE]) {
    if (k.kind === 'probe' || k.kind === 'empty') continue;
    const tm = TAKIM_MALZEMESI[k.tm ?? ''] ?? '—';
    const r = kayit(k.id, k.name, k.code ?? k.id, k, {
      takimMalzemesi: tm, kaplama: KAPLAMA[k.coat ?? ''] ?? (k.tm === 'I' ? 'Uca göre' : '—'),
      isoGruplari: k.coat === 'bright' ? 'N' : k.tm === 'H' ? 'PKN' : 'PMK', cap: k.d ? k.d : null, sapCap: k.s ? k.s : null,
      kesmeBoyu: k.lc ?? null, toplamBoy: k.ln ?? null, agiz: k.z ? k.z : null, norm: '—', kullanim: k.desc ?? '',
    }, 'cnc');
    if (r) out.push(r);
  }
  for (const k of D.INSERTS) {
    const r = kayit(k.id, k.name, k.code ?? k.id, k, {
      takimMalzemesi: 'Karbür', kaplama: KAPLAMA[k.coat ?? ''] ?? 'CVD', isoGruplari: 'PMK', cap: k.ic ? yuvarla(k.ic * 10) : null,
      norm: 'ISO 1832', kullanim: k.tags ?? '',
    }, 'cnc');
    if (r) out.push(r);
  }
  return out;
}

const tak = (id: string, name: string, kind: string, x: Partial<Kalem>): Kalem => ({ id, name, code: id, kind, isTool: true, tags: '', desc: '', cut: {}, ...x });

// DIN 6535 HA sap çapı serisi (karbür takım).
const sapKarbur = (d: number): number => [3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 25, 32].find((s) => s >= d) ?? Math.ceil(d);
// DIN 6527 L parmak freze nominal kesme boyu ve toplam boy.
const PF_L: Record<number, [number, number]> = {
  1: [3, 50], 1.5: [4, 50], 2: [7, 50], 2.5: [8, 50], 3: [8, 57], 4: [11, 57], 5: [13, 57], 6: [13, 57], 8: [19, 63], 10: [22, 72],
  12: [26, 83], 14: [26, 83], 16: [32, 92], 18: [32, 92], 20: [38, 104], 25: [45, 121],
};
const pfOlcu = (d: number): [number, number] => PF_L[d] ?? [Math.round(d * 2.2), Math.round(d * 4 + 40)];

function freze(): ReferansTakim[] {
  const out: (ReferansTakim | null)[] = [];
  const caplar = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 25];
  const turler = [
    { k: 'altin', ad: 'Parmak freze', z: (d: number) => (d < 3 ? 2 : 4), kap: 'AlTiN', coat: 'altin', iso: 'PMKS', kul: 'Genel amaçlı, kaba ve kontur', aci: '35°' },
    { k: 'alu', ad: 'Parmak freze, alüminyum', z: () => 3, kap: 'Kaplamasız (parlak)', coat: 'bright', iso: 'N', kul: 'Alüminyum ve demir dışı', aci: '45°' },
    { k: 'sert', ad: 'Parmak freze, sert malzeme', z: (d: number) => (d < 3 ? 2 : 4), kap: 'AlCrN', coat: 'altin', iso: 'HS', kul: '45-65 HRC sertleştirilmiş', aci: '30°' },
  ];
  for (const t of turler) for (const d of caplar) {
    const [lc, ln] = pfOlcu(d), z = t.z(d), id = `ref_pf_${t.k}_${v(d)}`;
    out.push(kayit(id, `${t.ad} Ø${v(d)}`, `ORN-PF-${t.k.toUpperCase()}-${v(d)}-Z${String(z)}`,
      tak(id, `${t.ad} Ø${v(d)}`, 'endmill', { d, z, s: sapKarbur(d), lc, ln, coat: t.coat, tm: 'K' }),
      { takimMalzemesi: 'Karbür', kaplama: t.kap, isoGruplari: t.iso, cap: d, sapCap: sapKarbur(d), kesmeBoyu: lc, toplamBoy: ln, agiz: z, aci: `Helis ${t.aci}`, norm: 'DIN 6527 L', kullanim: t.kul }, 'seri'));
  }
  for (const d of [3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20]) {
    const id = `ref_pf_hss_${v(d)}`, lc = Math.round(d * 1.6 + 4), ln = Math.round(d * 2.6 + 50);
    out.push(kayit(id, `Parmak freze HSS-Co Ø${v(d)}`, `ORN-PF-HSS-${v(d)}-Z3`, tak(id, `Parmak freze HSS-Co Ø${v(d)}`, 'endmill', { d, z: 3, s: d < 6 ? 6 : d, lc, ln, coat: 'tin', tm: 'H' }),
      { takimMalzemesi: 'HSS-Co', kaplama: 'TiN', isoGruplari: 'PKN', cap: d, sapCap: d < 6 ? 6 : d, kesmeBoyu: lc, toplamBoy: ln, agiz: 3, aci: 'Helis 30°', norm: 'DIN 844 K', kullanim: 'Konvansiyonel ve tek parça' }, 'seri'));
  }
  for (const d of [6, 8, 10, 12, 16, 20, 25]) {
    const [lc, ln] = pfOlcu(d), id = `ref_kf_${v(d)}`;
    out.push(kayit(id, `Kaba freze (tırtıllı) Ø${v(d)}`, `ORN-KF-${v(d)}-Z4`, tak(id, `Kaba freze Ø${v(d)}`, 'rougher', { d, z: 4, s: sapKarbur(d), lc, ln, coat: 'altin', tm: 'K' }),
      { takimMalzemesi: 'Karbür', kaplama: 'TiAlN', isoGruplari: 'PMK', cap: d, sapCap: sapKarbur(d), kesmeBoyu: lc, toplamBoy: ln, agiz: 4, aci: 'Helis 30°', norm: 'DIN 6527 L', kullanim: 'Yüksek talaş kaldırma' }, 'seri'));
  }
  for (const d of [4, 6, 8, 10, 12, 16, 20]) for (const r of [0.5, 1]) {
    if (r * 4 > d) continue;
    const [lc, ln] = pfOlcu(d), id = `ref_kr_${v(d)}_${v(r)}`;
    out.push(kayit(id, `Köşe radyuslu freze Ø${v(d)} R${v(r)}`, `ORN-KR-${v(d)}-R${v(r)}`, tak(id, `Köşe radyuslu Ø${v(d)}`, 'bullnose', { d, z: 4, s: sapKarbur(d), lc, ln, coat: 'altin', tm: 'K' }),
      { takimMalzemesi: 'Karbür', kaplama: 'TiAlN', isoGruplari: 'PMKH', cap: d, sapCap: sapKarbur(d), kesmeBoyu: lc, toplamBoy: ln, agiz: 4, koseYaricapi: r, aci: 'Helis 35°', norm: 'DIN 6527 L', kullanim: 'Kalıp, cep köşesi' }, 'seri'));
  }
  for (const d of [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20]) {
    const lc = Math.round(d * 1.5 + 1), ln = d <= 6 ? 57 : d <= 10 ? 72 : d <= 12 ? 83 : 100, id = `ref_kur_${v(d)}`;
    out.push(kayit(id, `Küresel freze Ø${v(d)}`, `ORN-KUR-${v(d)}-Z2`, tak(id, `Küresel freze Ø${v(d)}`, 'ball', { d, z: 2, s: sapKarbur(d), lc, ln, coat: 'altin', tm: 'K' }),
      { takimMalzemesi: 'Karbür', kaplama: 'AlCrN', isoGruplari: 'PMKH', cap: d, sapCap: sapKarbur(d), kesmeBoyu: lc, toplamBoy: ln, agiz: 2, koseYaricapi: d / 2, aci: 'Helis 30°', norm: 'DIN 6527 K', kullanim: '3B yüzey, finiş' }, 'seri'));
  }
  for (const [d, z] of [[40, 4], [50, 4], [63, 5], [80, 6], [100, 7], [125, 8]] as const) {
    const id = `ref_af45_${String(d)}`;
    out.push(kayit(id, `Alın frezesi 45° Ø${String(d)}`, `ORN-AF45-${String(d)} · SEKT 1204`, tak(id, `Alın frezesi Ø${String(d)}`, 'facemill45', { d, z, tm: 'I' }),
      { takimMalzemesi: 'Uçlu gövde', kaplama: 'Uca göre', isoGruplari: 'PMK', cap: d, agiz: z, aci: 'Yaklaşma 45°', norm: 'ISO 6462', kullanim: 'Yüzey kaba ve finiş' }, 'seri'));
  }
  for (const [d, z] of [[16, 2], [20, 3], [25, 3], [32, 4], [40, 4], [50, 5], [63, 6]] as const) {
    const id = `ref_kf90_${String(d)}`;
    out.push(kayit(id, `Köşe frezesi 90° Ø${String(d)}`, `ORN-KF90-${String(d)} · APKT 1604`, tak(id, `Köşe frezesi Ø${String(d)}`, 'shoulder', { d, z, tm: 'I' }),
      { takimMalzemesi: 'Uçlu gövde', kaplama: 'Uca göre', isoGruplari: 'PMKN', cap: d, agiz: z, aci: 'Yaklaşma 90°', norm: 'ISO 6462', kullanim: 'Omuz ve cep' }, 'seri'));
  }
  return out.filter((r): r is ReferansTakim => r !== null);
}

function delme(): ReferansTakim[] {
  const out: (ReferansTakim | null)[] = [];
  const caplar = [...new Set([...Array.from({ length: 35 }, (_, i) => 3 + i * 0.5), 2.5, 3.3, 4.2, 6.8, 8.5, 10.2, 14, 15.5, 17.5])].sort((a, b) => a - b);
  for (const boy of ['K', 'L'] as const) for (const d of caplar) {
    const s = sapKarbur(d), lc = Math.round(d * (boy === 'K' ? 3 : 5) + 4), ln = lc + (s <= 6 ? 36 : s <= 10 ? 40 : s <= 14 ? 45 : 48);
    const id = `ref_mt_${boy}_${v(d)}`;
    out.push(kayit(id, `Spiral matkap ${boy === 'K' ? '3×D' : '5×D'} Ø${v(d)}`, `ORN-MT${boy}-${v(d)}`, tak(id, `Matkap Ø${v(d)}`, 'drill', { d, z: 2, s, lc, ln, coat: 'altin', tm: 'K' }),
      { takimMalzemesi: 'Karbür', kaplama: 'TiAlN', isoGruplari: 'PMKS', cap: d, sapCap: s, kesmeBoyu: lc, toplamBoy: ln, agiz: 2, aci: 'Uç 140°', norm: `DIN 6537 ${boy}`, kullanim: boy === 'K' ? 'Kısa delik, yüksek hız' : 'Orta derinlik' }, 'seri'));
  }
  for (let i = 0; i <= 24; i++) {
    const d = 1 + i * 0.5, lc = Math.round(5.6 * d + 6), ln = Math.round(8.2 * d + 30), id = `ref_mh_${v(d)}`;
    out.push(kayit(id, `Spiral matkap HSS Ø${v(d)}`, `ORN-MH-${v(d)}`, tak(id, `Matkap HSS Ø${v(d)}`, 'drill', { d, z: 2, s: d, lc, ln, coat: 'tin', tm: 'H' }),
      { takimMalzemesi: 'HSS-E', kaplama: 'TiN', isoGruplari: 'PKN', cap: d, sapCap: d, kesmeBoyu: lc, toplamBoy: ln, agiz: 2, aci: 'Uç 118°', norm: 'DIN 338 N', kullanim: 'Genel delme' }, 'seri'));
  }
  for (const d of [3, 4, 5, 6, 8, 10, 12, 16]) {
    const id = `ref_np_${v(d)}`;
    out.push(kayit(id, `NC punta matkabı 90° Ø${v(d)}`, `ORN-NP-${v(d)}`, tak(id, `NC punta Ø${v(d)}`, 'spot', { d, z: 2, s: d, ln: Math.round(d * 4 + 40), coat: 'altin', tm: 'K' }),
      { takimMalzemesi: 'Karbür', kaplama: 'TiAlN', isoGruplari: 'PMKN', cap: d, sapCap: d, toplamBoy: Math.round(d * 4 + 40), agiz: 2, aci: 'Uç 90°', norm: 'DIN 6535 HA sap', kullanim: 'Merkezleme ve pah' }, 'seri'));
  }
  for (const d of [6.3, 8.3, 10.4, 12.4, 16.5, 20.5]) {
    const id = `ref_hv_${v(d)}`;
    out.push(kayit(id, `Havşa 90° Ø${v(d)}`, `ORN-HV-${v(d)}`, tak(id, `Havşa Ø${v(d)}`, 'csink', { d, z: 3, s: d < 10 ? 5 : d < 16 ? 8 : 10, ln: Math.round(d + 40), coat: 'tin', tm: 'H' }),
      { takimMalzemesi: 'HSS', kaplama: 'TiN', isoGruplari: 'PKN', cap: d, sapCap: d < 10 ? 5 : d < 16 ? 8 : 10, toplamBoy: Math.round(d + 40), agiz: 3, aci: 'Uç 90°', norm: 'DIN 335 C', kullanim: 'Havşa başlı vida' }, 'seri'));
  }
  for (let d = 3; d <= 20; d++) {
    const id = `ref_ry_${String(d)}`, lc = Math.round(d * 2 + 6), ln = Math.round(7 * d + 40);
    out.push(kayit(id, `Makine raybası H7 Ø${String(d)}`, `ORN-RY-${String(d)}-H7`, tak(id, `Rayba Ø${String(d)}`, 'reamer', { d, z: d < 6 ? 4 : 6, s: sapKarbur(d), lc, ln, tm: 'K' }),
      { takimMalzemesi: 'Karbür', kaplama: 'Kaplamasız', isoGruplari: 'PMKN', cap: d, sapCap: sapKarbur(d), kesmeBoyu: lc, toplamBoy: ln, agiz: d < 6 ? 4 : 6, aci: 'Tolerans H7', norm: 'DIN 212', kullanim: 'Hassas delik' }, 'seri'));
  }
  return out.filter((r): r is ReferansTakim => r !== null);
}

// Metrik kaba diş: adım, toplam boy, sap (DIN 371 M3-M10, DIN 376 M12 üstü).
const DIS: [number, number, number, number][] = [
  [3, 0.5, 56, 3.5], [4, 0.7, 63, 4.5], [5, 0.8, 70, 6], [6, 1, 80, 6], [8, 1.25, 90, 8], [10, 1.5, 100, 10],
  [12, 1.75, 110, 9], [14, 2, 110, 11], [16, 2, 110, 12], [20, 2.5, 140, 16], [24, 3, 160, 18],
];
function dis(): ReferansTakim[] {
  const out: (ReferansTakim | null)[] = [];
  for (const [d, p, ln, s] of DIS) for (const tip of ['kor', 'acik'] as const) {
    const id = `ref_kl_${tip}_m${String(d)}`, norm = d <= 10 ? 'DIN 371' : 'DIN 376';
    out.push(kayit(id, `Makine kılavuzu M${String(d)} ${tip === 'kor' ? 'kör delik' : 'açık delik'}`, `ORN-KL-M${String(d)}×${v(p)}-${tip === 'kor' ? 'C' : 'B'}`,
      tak(id, `Kılavuz M${String(d)}`, 'tap', { d, z: d < 6 ? 3 : 4, s, ln, lc: Math.round(d * 2 + 3), coat: 'tin', tm: 'H', cut: { pitch: p } }),
      { takimMalzemesi: 'HSS-E', kaplama: 'TiN', isoGruplari: 'PMK', cap: d, sapCap: s, kesmeBoyu: Math.round(d * 2 + 3), toplamBoy: ln, agiz: d < 6 ? 3 : 4,
        aci: tip === 'kor' ? 'Helis 40° (spiral oluk)' : 'Düz oluk, helis uç', norm, kullanim: `M${String(d)} × ${v(p)} ${tip === 'kor' ? 'kör delik' : 'boydan delik'}` }, 'seri'));
  }
  for (const [d, p] of [[4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [10, 1.5], [12, 1.75], [16, 2]] as const) {
    const id = `ref_df_m${String(d)}`, dt = yuvarla(d * 0.75);
    out.push(kayit(id, `Diş frezesi M${String(d)}`, `ORN-DF-M${String(d)}×${v(p)}`, tak(id, `Diş frezesi M${String(d)}`, 'threadmill', { d: dt, z: 3, s: sapKarbur(dt), coat: 'altin', tm: 'K', cut: { pitch: p } }),
      { takimMalzemesi: 'Karbür', kaplama: 'TiAlN', isoGruplari: 'PMKSH', cap: dt, sapCap: sapKarbur(dt), toplamBoy: 57 + Math.round(d * 1.5), agiz: 3, aci: 'Profil 60°', norm: 'ISO metrik', kullanim: `M${String(d)} × ${v(p)} iç ve dış diş` }, 'seri'));
  }
  return out.filter((r): r is ReferansTakim => r !== null);
}

// ISO 1832 kesici uç tanımları: şekil, iç teğet daire (mm), kalınlık ve köşe yarıçapı kodları.
const UCLAR: { ad: string; sekil: string; ic: number; aci: string; neg: boolean; r: number[] }[] = [
  { ad: 'CNMG 1204', sekil: 'C', ic: 12.7, aci: '80°', neg: true, r: [4, 8, 12] }, { ad: 'CNMG 1606', sekil: 'C', ic: 15.875, aci: '80°', neg: true, r: [8, 12] },
  { ad: 'DNMG 1104', sekil: 'D', ic: 9.525, aci: '55°', neg: true, r: [4, 8] }, { ad: 'DNMG 1506', sekil: 'D', ic: 12.7, aci: '55°', neg: true, r: [4, 8, 12] },
  { ad: 'TNMG 1604', sekil: 'T', ic: 9.525, aci: '60°', neg: true, r: [4, 8, 12] }, { ad: 'VNMG 1604', sekil: 'V', ic: 9.525, aci: '35°', neg: true, r: [4, 8] },
  { ad: 'WNMG 0804', sekil: 'W', ic: 12.7, aci: '80° trigon', neg: true, r: [4, 8, 12] }, { ad: 'SNMG 1204', sekil: 'S', ic: 12.7, aci: '90°', neg: true, r: [8, 12] },
  { ad: 'CCMT 0602', sekil: 'C', ic: 6.35, aci: '80°', neg: false, r: [4, 8] }, { ad: 'CCMT 09T3', sekil: 'C', ic: 9.525, aci: '80°', neg: false, r: [4, 8] },
  { ad: 'DCMT 0702', sekil: 'D', ic: 6.35, aci: '55°', neg: false, r: [4, 8] }, { ad: 'DCMT 11T3', sekil: 'D', ic: 9.525, aci: '55°', neg: false, r: [4, 8] },
  { ad: 'VCMT 1604', sekil: 'V', ic: 9.525, aci: '35°', neg: false, r: [4, 8] }, { ad: 'TCMT 1102', sekil: 'T', ic: 6.35, aci: '60°', neg: false, r: [4, 8] },
  { ad: 'RCMT 1204', sekil: 'R', ic: 12, aci: 'Yuvarlak', neg: false, r: [0] },
];
const KALITE = [
  { k: 'P', ad: 'çelik', kap: 'CVD', iso: 'P', coat: 'tin' }, { k: 'M', ad: 'paslanmaz', kap: 'PVD', iso: 'MS', coat: 'altin' },
  { k: 'K', ad: 'döküm', kap: 'CVD', iso: 'K', coat: 'tin' },
];
function uclar(): ReferansTakim[] {
  const out: (ReferansTakim | null)[] = [];
  for (const u of UCLAR) for (const r of u.r) for (const q of [...KALITE, ...(u.neg ? [] : [{ k: 'N', ad: 'alüminyum', kap: 'Kaplamasız (parlak)', iso: 'N', coat: 'bright' }])]) {
    const tanim = u.sekil === 'R' ? `${u.ad} MO` : `${u.ad}${String(r).padStart(2, '0')}`, id = `ref_uc_${tanim.replace(/\s/g, '').toLowerCase()}_${q.k.toLowerCase()}`;
    out.push(kayit(id, `${tanim} · ${q.ad}`, `${tanim}-ORN${q.k}`, tak(id, tanim, 'insert', { shape: u.sekil, ic: u.ic / 10, coat: q.coat, isTool: false }),
      { takimMalzemesi: 'Karbür', kaplama: q.kap, isoGruplari: q.iso, cap: u.ic, koseYaricapi: r === 0 ? null : r / 10, aci: `${u.aci} · ${u.neg ? 'negatif' : 'pozitif 7°'}`,
        norm: 'ISO 1832', kullanim: `${q.ad[0]!.toLocaleUpperCase('tr')}${q.ad.slice(1)} ${r >= 12 ? 'kaba' : r >= 8 ? 'orta' : 'finiş'}` }, 'seri'));
  }
  return out.filter((r): r is ReferansTakim => r !== null);
}

// ISO 5608 dış tornalama kalemleri ve ISO 6261 iç çap baraları (tanım kodu; üretici kodu değil).
const KALEMLER: [string, string, string, string][] = [
  ['PCLNR 2020K12', 'lt_ext', 'C', 'Dış çap ve alın, sağ'], ['PCLNL 2020K12', 'lt_ext', 'C', 'Dış çap ve alın, sol'], ['PCLNR 2525M12', 'lt_ext', 'C', 'Dış çap kaba, sağ'],
  ['PDJNR 2525M15', 'lt_ext', 'D', 'Profil, sağ'], ['PDJNL 2525M15', 'lt_ext', 'D', 'Profil, sol'], ['SVJBR 2525M16', 'lt_ext', 'V', 'Kopyalama, sağ'],
  ['PWLNR 2525M08', 'lt_ext', 'W', 'Dış çap, ekonomik'], ['MTJNR 2525M16', 'lt_ext', 'T', 'Dış çap ve profil'], ['PSSNR 2525M12', 'lt_ext', 'S', 'Alın ve pah'],
  ['S20S-SCLCR09', 'lt_bore', 'C', 'İç çap Ø25 üstü'], ['S25T-PCLNR12', 'lt_bore', 'C', 'İç çap Ø32 üstü'], ['A16R-SDUCR07', 'lt_bore', 'D', 'İç profil Ø20 üstü'],
];
function tornaKalemleri(): ReferansTakim[] {
  return KALEMLER.map(([tanim, kind, ins, kul]) => {
    const id = `ref_tk_${tanim.replace(/\s/g, '').toLowerCase()}`, sap = /(\d\d)(\d\d)/.exec(tanim), bar = /^[AS](\d\d)/.exec(tanim);
    return kayit(id, tanim, `${tanim}-ORN`, tak(id, tanim, kind, { ins, ...(bar?.[1] ? { bar: Number(bar[1]) / 10 } : {}), tm: 'I' }), {
      takimMalzemesi: kind === 'lt_bore' && tanim.startsWith('A') ? 'Karbür sap' : 'Çelik gövde', kaplama: 'Uca göre', isoGruplari: 'PMK',
      cap: bar?.[1] ? Number(bar[1]) : null, sapCap: sap?.[1] ? Number(sap[1]) : bar?.[1] ? Number(bar[1]) : null, aci: `Uç ${ins}`, norm: kind === 'lt_bore' ? 'ISO 6261' : 'ISO 5608', kullanim: kul,
    }, 'seri');
  }).filter((r): r is ReferansTakim => r !== null);
}

let onbellek: ReferansTakim[] | null = null;
// Hazır katalog önce gelir; seri aynı türde aynı çap, malzeme ve kaplamayı yinelerse seri kaydı atlanır (tek takım iki satır olmasın).
export function referansKatalogu(): ReferansTakim[] {
  if (onbellek) return onbellek;
  const cnc = cncKalemleri();
  const anahtar = (r: ReferansTakim) => `${r.tur}|${String(r.cap)}|${r.takimMalzemesi}|${r.kaplama}`;
  const var_ = new Set(cnc.map(anahtar));
  const seri = [...freze(), ...delme(), ...dis(), ...uclar(), ...tornaKalemleri()].filter((r) => !var_.has(anahtar(r)));
  const kimlikler = new Set<string>();
  onbellek = [...cnc, ...seri].filter((r) => (kimlikler.has(r.kimlik) ? false : (kimlikler.add(r.kimlik), true)));
  return onbellek;
}
