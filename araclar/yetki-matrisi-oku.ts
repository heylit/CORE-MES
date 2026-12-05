import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ayarOku, gocKimligiOku } from '#cekirdek/ayar.ts';
import { gocBaglantisiAc } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import { AYAR_TANIMLARI } from '#paylasilan/ayarlar.ts';
import type { AyarAnahtari } from '#paylasilan/ayarlar.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import type { Islem } from '#paylasilan/islemler.ts';

// Kullanım: npm run yetki-matrisi [-- --islem <işlem> | --kisi <kullanıcı adı> | --rol <rol kodu> | --dort-goz]
// Bugünkü yetki matrisini çalışan veritabanından tek yerde gösterir: rol x işlem, kişinin rolleri ve kendisine verilen ek
// işlemler (kart #1233) ve kendisinden alınan işlemler (kart 3166), bir işlemin kimde olduğu. Belge (`kurulum/yetki-matrisi.md`) yalnız rolleri taşır; kişiye verilen ek
// ve alınan işlem yalnız veritabanındadır. Yalnız okur; bilgi makineden çıkmaz. `--dort-goz` (4232): dört göz ayarlarının bugünkü değeri ve
// aynı işi hem açıp hem onaylayabilen kişiler; ayar ya da yetki değiştirmez, okuma salt okunur transaction'dadır.

export interface RolYetkisi {
  kod: string;
  ad: string;
  yonetici: boolean;
  islemler: string[];
}

export interface KisiYetkisi {
  kullaniciAdi: string;
  ad: string;
  roller: string[];
  ekIslemler: string[];
  alinanIslemler: string[];
}

export interface YetkiMatrisi {
  roller: RolYetkisi[];
  kisiler: KisiYetkisi[];
}

export type Secim =
  | { tur: 'hepsi' } | { tur: 'islem'; deger: string } | { tur: 'kisi'; deger: string } | { tur: 'rol'; deger: string } | { tur: 'dort-goz' };

const KULLANIM = 'Kullanım: npm run yetki-matrisi [-- --islem <işlem> | --kisi <kullanıcı adı> | --rol <rol kodu> | --dort-goz]';

// Kapsam oturumla aynıdır (kisiler/sorgular.ts yetkiKaydiBul): pasif ya da girişsiz kişi kullanıcı değildir.
export async function yetkiMatrisiOku(db: Db): Promise<YetkiMatrisi> {
  const roller = await db.sorgu<RolYetkisi>(
    `SELECT r.kod, r.ad, r.yonetici,
            COALESCE(array_agg(ri.islem ORDER BY ri.islem) FILTER (WHERE ri.islem IS NOT NULL), '{}') AS islemler
       FROM rol r LEFT JOIN rol_islemi ri ON ri.rol_id = r.id
      GROUP BY r.id ORDER BY r.yonetici DESC, r.kod`,
  );
  const kisiler = await db.sorgu<KisiYetkisi>(
    `SELECT k.kullanici_adi AS "kullaniciAdi", k.ad,
            COALESCE((SELECT array_agg(r.kod ORDER BY r.kod) FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id WHERE kr.kisi_id = k.id), '{}') AS roller,
            COALESCE((SELECT array_agg(ki.islem ORDER BY ki.islem) FROM kisi_islemi ki WHERE ki.kisi_id = k.id), '{}') AS "ekIslemler",
            COALESCE((SELECT array_agg(kk.islem ORDER BY kk.islem) FROM kisi_islem_kisiti kk WHERE kk.kisi_id = k.id), '{}') AS "alinanIslemler"
       FROM kisi k
      WHERE k.aktif AND k.kullanici_adi IS NOT NULL
      ORDER BY k.kullanici_adi`,
  );
  return { roller, kisiler };
}

// Bayraklı yönetici rolü satır taşımaz, kayıtlı her işlemi alır.
const rolIslemleri = (rol: RolYetkisi): readonly string[] => (rol.yonetici ? ISLEMLER : rol.islemler);

const kisininRolleri = (matris: YetkiMatrisi, kisi: KisiYetkisi): RolYetkisi[] => matris.roller.filter((r) => kisi.roller.includes(r.kod));
// Oturumla aynı hesap (kisiler/sorgular.ts yetkiKaydiBul): bayraklı rolde kısıt etkisizdir; öteki kişide alınan işlem hem rolden
// hem ekten gelse de düşer.
const kisitliMi = (matris: YetkiMatrisi, kisi: KisiYetkisi, islem: string): boolean =>
  kisi.alinanIslemler.includes(islem) && !kisininRolleri(matris, kisi).some((r) => r.yonetici);

export function kisininIslemleri(matris: YetkiMatrisi, kisi: KisiYetkisi): string[] {
  return [...new Set([...kisininRolleri(matris, kisi).flatMap(rolIslemleri), ...kisi.ekIslemler])]
    .filter((i) => !kisitliMi(matris, kisi, i)).sort();
}

export function secimOku(argumanlar: readonly string[]): Secim | null {
  if (argumanlar.length === 0) return { tur: 'hepsi' };
  if (argumanlar.length === 1 && argumanlar[0] === '--dort-goz') return { tur: 'dort-goz' };
  const [bayrak, deger, ...fazla] = argumanlar;
  if (deger === undefined || deger === '' || fazla.length > 0) return null;
  if (bayrak === '--islem') return { tur: 'islem', deger };
  if (bayrak === '--kisi') return { tur: 'kisi', deger };
  if (bayrak === '--rol') return { tur: 'rol', deger };
  return null;
}

const liste = (ogeler: readonly string[]): string => (ogeler.length === 0 ? '-' : ogeler.join(' '));
const ayir = (islemler: readonly string[]): { sayfalar: string[]; islemler: string[] } => ({
  sayfalar: islemler.filter((i) => i.startsWith('sayfa.')),
  islemler: islemler.filter((i) => !i.startsWith('sayfa.')),
});

function rolMetni(rol: RolYetkisi): string {
  if (rol.yonetici) return `${rol.kod} (${rol.ad}): bütün sayfa ve işlemler (bayraklı rol)`;
  const { sayfalar, islemler } = ayir(rol.islemler);
  return `${rol.kod} (${rol.ad})\n  sayfalar: ${liste(sayfalar)}\n  işlemler: ${liste(islemler)}`;
}

function kisiMetni(matris: YetkiMatrisi, kisi: KisiYetkisi): string {
  const { sayfalar, islemler } = ayir(kisininIslemleri(matris, kisi));
  return [
    `${kisi.kullaniciAdi} (${kisi.ad})`,
    `  roller: ${liste(kisi.roller)}`,
    `  ek işlemler: ${liste(kisi.ekIslemler)}`,
    `  alınan işlemler: ${liste(kisi.alinanIslemler)}`,
    `  sayfalar: ${liste(sayfalar)}`,
    `  işlemler: ${liste(islemler)}`,
  ].join('\n');
}

function islemMetni(matris: YetkiMatrisi, islem: string): string {
  if (!(ISLEMLER as readonly string[]).includes(islem)) return `"${islem}" kayıtlı bir işlem değil (paylasilan/islemler.ts).`;
  const roller = matris.roller.filter((r) => rolIslemleri(r).includes(islem)).map((r) => r.kod);
  const alinan = matris.kisiler.filter((k) => kisitliMi(matris, k, islem)).map((k) => `  ${k.kullaniciAdi} (${k.ad}): bu kişiden alındı`);
  const kisiler = matris.kisiler.flatMap((k) => {
    if (kisitliMi(matris, k, islem)) return [];
    const rolden = matris.roller.filter((r) => k.roller.includes(r.kod) && rolIslemleri(r).includes(islem)).map((r) => r.kod);
    if (rolden.length > 0) return [`  ${k.kullaniciAdi} (${k.ad}): rolden ${rolden.join(' ')}`];
    return k.ekIslemler.includes(islem) ? [`  ${k.kullaniciAdi} (${k.ad}): ek işlem`] : [];
  });
  return [
    `${islem}`, `roller: ${liste(roller)}`, `kişiler (${String(kisiler.length)}):`, ...(kisiler.length === 0 ? ['  -'] : kisiler),
    ...(alinan.length === 0 ? [] : [`rolde var, kişiden alındı (${String(alinan.length)}):`, ...alinan]),
  ].join('\n');
}

// Dört göz kuralları: işi açan ve onaylayan işlemler, sunucudaki denetimin okuduğu ayar. ayar null: kodda her zaman açık
// (finans onay talebi finans/servis.ts onayKararVer, sayım farkı stok/kurallar.ts). Ortak Dosyalar silmesi klasör düzeyiyle
// yürür (ADR 0030): işlem çifti yoktur, kişi listesi verilmez.
export interface DortGozKurali {
  ad: string;
  ayar: AyarAnahtari | null;
  acan: readonly Islem[];
  onaylayan: readonly Islem[];
}

export const DORT_GOZ_KURALLARI: readonly DortGozKurali[] = [
  { ad: 'Malzeme kartı onayı', ayar: 'malzemeler.dort-goz', acan: ['malzemeler.yaz'], onaylayan: ['malzemeler.onayla'] },
  { ad: 'Rota onayı', ayar: 'rota.dort-goz', acan: ['rota.revizyon-yaz', 'rota.onaya-gonder'], onaylayan: ['rota.onayla'] },
  { ad: 'Satın alma onayı', ayar: 'satin-alma.dort-goz', acan: ['satin-alma.talep-ac', 'satin-alma.yaz'], onaylayan: ['satin-alma.onayla'] },
  { ad: 'Plan canlıya alma', ayar: 'plan.dort-goz', acan: ['plan.yaz'], onaylayan: ['plan.canliya-al'] },
  { ad: 'Kadro talebi (İK)', ayar: 'ik.dort-goz', acan: ['ik.ise-alim-yaz'], onaylayan: ['ik.pozisyon-onay'] },
  { ad: 'Teklif iskontosu', ayar: 'siparisler.iskonto-dort-goz', acan: ['siparisler.yaz'], onaylayan: ['siparisler.iskonto-onayla'] },
  { ad: 'Teklif termini', ayar: 'siparisler.termin-dort-goz', acan: ['siparisler.yaz'], onaylayan: ['siparisler.termin-onayla'] },
  { ad: 'Finans onay talebi', ayar: null, acan: ['finans.yaz'], onaylayan: ['finans.onay'] },
  { ad: 'Sayım farkı', ayar: null, acan: ['stok.sayim'], onaylayan: ['stok.sayim-onayla'] },
  { ad: 'Ortak Dosyalar kalıcı silme', ayar: 'ortak-dosyalar.silme-dort-goz', acan: [], onaylayan: [] },
];

// Kayıtlı değer yoksa tanımın varsayılanı; açık-kapalı olmayan kayıt "okunamadı" olur (sunucu o ayarda hata verir).
export async function dortGozAyarlariOku(db: Db): Promise<Map<string, unknown>> {
  const anahtarlar = DORT_GOZ_KURALLARI.flatMap((k) => (k.ayar === null ? [] : [k.ayar]));
  const satirlar = await db.sorgu<{ anahtar: string; deger: unknown }>('SELECT anahtar, deger FROM ayar WHERE anahtar = ANY($1::text[])', [anahtarlar]);
  return new Map(satirlar.map((s) => [s.anahtar, s.deger]));
}

type AyarDurumu = 'acik' | 'kapali' | 'okunamadi';

function ayarDurumu(ayar: AyarAnahtari, kayitli: ReadonlyMap<string, unknown>): { durum: AyarDurumu; metin: string } {
  const deger = kayitli.has(ayar) ? kayitli.get(ayar) : AYAR_TANIMLARI[ayar].varsayilan;
  const kaynak = kayitli.has(ayar) ? 'ayarlanmış' : 'varsayılan';
  if (typeof deger !== 'boolean') return { durum: 'okunamadi', metin: `okunamadı (kayıtlı değer açık-kapalı değil)` };
  return { durum: deger ? 'acik' : 'kapali', metin: `${deger ? 'açık' : 'kapalı'} (${kaynak})` };
}

function tarafKaynagi(matris: YetkiMatrisi, kisi: KisiYetkisi, islemler: readonly string[]): string {
  const roller = kisininRolleri(matris, kisi).filter((r) => islemler.some((i) => rolIslemleri(r).includes(i) && !kisitliMi(matris, kisi, i)));
  if (roller.length > 0) return `rolden ${roller.map((r) => r.kod).join(' ')}`;
  return 'ek işlem';
}

// Rol ataması sırasında görülmeyen çakışma: rolün kendisi işi hem açtırıp hem onaylatıyor. Bayraklı rol her işlemi verir;
// her kuralda çıkacağı için listeye girmez, kişide ayrıca işaretlenir.
const ikiTarafliRoller = (matris: YetkiMatrisi, kural: DortGozKurali): string[] => matris.roller
  .filter((r) => !r.yonetici && kural.acan.some((i) => rolIslemleri(r).includes(i)) && kural.onaylayan.some((i) => rolIslemleri(r).includes(i)))
  .map((r) => r.kod);

export interface DortGozSatiri {
  kural: DortGozKurali;
  durum: AyarDurumu | 'kodda';
  ayarMetni: string;
  // İşi hem açan hem onaylayan işlemi taşıyan etkin kullanıcılar.
  ikiTaraf: Array<{ kisi: KisiYetkisi; yonetici: boolean; acan: string; onay: string }>;
}

export function dortGozSatirlari(matris: YetkiMatrisi, kayitli: ReadonlyMap<string, unknown>): DortGozSatiri[] {
  return DORT_GOZ_KURALLARI.map((kural) => {
    const ayar = kural.ayar === null ? { durum: 'kodda' as const, metin: 'ayarı yok, kodda her zaman açık' } : ayarDurumu(kural.ayar, kayitli);
    const ikiTaraf = kural.acan.length === 0 ? [] : matris.kisiler.flatMap((kisi) => {
      const islemler = kisininIslemleri(matris, kisi);
      if (!kural.acan.some((i) => islemler.includes(i)) || !kural.onaylayan.some((i) => islemler.includes(i))) return [];
      const yonetici = kisininRolleri(matris, kisi).some((r) => r.yonetici);
      return [{ kisi, yonetici, acan: tarafKaynagi(matris, kisi, kural.acan), onay: tarafKaynagi(matris, kisi, kural.onaylayan) }];
    });
    return { kural, durum: ayar.durum, ayarMetni: ayar.metin, ikiTaraf };
  });
}

const SONUC_METNI: Record<DortGozSatiri['durum'], string> = {
  acik: 'sunucu aynı kişinin kendi açtığını onaylamasını reddeder',
  kodda: 'sunucu aynı kişinin kendi açtığını onaylamasını reddeder',
  kapali: 'DİKKAT: bu kişiler kendi açtıklarını onaylayabilir',
  okunamadi: 'ayar okunamadı; sunucu bu ayarda hata verir',
};

export function dortGozMetni(matris: YetkiMatrisi, kayitli: ReadonlyMap<string, unknown>): string {
  const satirlar = dortGozSatirlari(matris, kayitli);
  const bolumler = satirlar.map(({ kural, durum, ayarMetni, ikiTaraf }) => {
    const baslik = `${kural.ad}: ${kural.ayar ?? '-'} ${ayarMetni}`;
    if (kural.acan.length === 0) return `${baslik}
  işlem çifti yok (klasör Yönetir düzeyiyle); kişi listesi bu raporda yok`;
    return [
      baslik,
      `  açan: ${kural.acan.join(' ')} · onaylayan: ${kural.onaylayan.join(' ')}`,
      `  iki tarafı birlikte veren rol (bayraklı yönetici hariç): ${liste(ikiTarafliRoller(matris, kural))}`,
      `  iki tarafı taşıyan kişi (${String(ikiTaraf.length)})${ikiTaraf.length > 0 ? `: ${SONUC_METNI[durum]}` : ''}`,
      ...ikiTaraf.map((t) => `    ${t.kisi.kullaniciAdi} (${t.kisi.ad}): ${t.yonetici ? 'bayraklı yönetici rolü' : `açan ${t.acan}; onay ${t.onay}`}`),
    ].join('\n');
  });
  const kapali = satirlar.filter((s) => s.durum === 'kapali');
  const acikta = new Set(kapali.flatMap((s) => s.ikiTaraf.filter((t) => !t.yonetici).map((t) => t.kisi.kullaniciAdi)));
  return [
    '# Dört göz (salt okuma; ayar ve yetki değişmez)',
    ...bolumler,
    '',
    `# Kapalı dört göz ayarı: ${String(kapali.length)}${kapali.length > 0 ? ` (${kapali.map((s) => s.kural.ayar ?? '').join(' ')})` : ''}`,
    `# Kapalı ayarda kendi açtığını onaylayabilen kişi (bayraklı yönetici hariç): ${String(acikta.size)}`,
    `# Okunamayan ayar: ${String(satirlar.filter((s) => s.durum === 'okunamadi').length)}`,
  ].join('\n');
}

export function matrisMetni(matris: YetkiMatrisi, secim: Secim, dortGozAyarlari: ReadonlyMap<string, unknown> = new Map()): string {
  if (secim.tur === 'dort-goz') return dortGozMetni(matris, dortGozAyarlari);
  if (secim.tur === 'islem') return islemMetni(matris, secim.deger);
  if (secim.tur === 'rol') {
    const rol = matris.roller.find((r) => r.kod === secim.deger);
    return rol === undefined ? `"${secim.deger}" rolü yok. Roller: ${matris.roller.map((r) => r.kod).join(' ')}` : rolMetni(rol);
  }
  if (secim.tur === 'kisi') {
    const kisi = matris.kisiler.find((k) => k.kullaniciAdi === secim.deger);
    return kisi === undefined ? `"${secim.deger}" adlı etkin kullanıcı yok.` : kisiMetni(matris, kisi);
  }
  const verilen = new Set(matris.roller.filter((r) => !r.yonetici).flatMap((r) => r.islemler));
  const yalnizYonetici = ISLEMLER.filter((i) => !verilen.has(i));
  const ekli = matris.kisiler.filter((k) => k.ekIslemler.length > 0);
  const kisitli = matris.kisiler.filter((k) => k.alinanIslemler.length > 0);
  return [
    '# Rol x işlem',
    ...matris.roller.map(rolMetni),
    '',
    `# Yalnız yöneticide: ${liste(yalnizYonetici)}`,
    '',
    `# Kişiler (${String(matris.kisiler.length)} etkin kullanıcı)`,
    ...matris.kisiler.map((k) => `${k.kullaniciAdi} (${k.ad}): ${liste(k.roller)}${k.ekIslemler.length > 0 ? ` + ek: ${k.ekIslemler.join(' ')}` : ''}${k.alinanIslemler.length > 0 ? ` - alınan: ${k.alinanIslemler.join(' ')}` : ''}`),
    '',
    `# Rolünün üstüne ek işlem verilmiş kişi: ${String(ekli.length)}`,
    `# Rolünden işlem alınmış kişi: ${String(kisitli.length)}`,
  ].join('\n');
}

const dogrudanKosuyor = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (dogrudanKosuyor) {
  const secim = secimOku(process.argv.slice(2));
  if (secim === null) {
    console.error(KULLANIM);
    process.exitCode = 1;
  } else {
    const vt = gocBaglantisiAc({ ...ayarOku(), goc: gocKimligiOku() });
    try {
      // Tek tutarlı görüntü; yazma denemesini veritabanı reddeder (komut canlıda yönetici tarafından koşulur).
      const { matris, ayarlar } = await vt.okumaTx(async (db) => ({
        matris: await yetkiMatrisiOku(db),
        ayarlar: secim.tur === 'dort-goz' ? await dortGozAyarlariOku(db) : new Map<string, unknown>(),
      }));
      console.log(matrisMetni(matris, secim, ayarlar));
    } catch (hata) {
      console.error(`Okunamadı: ${hata instanceof Error ? hata.message : String(hata)}`);
      process.exitCode = 1;
    } finally {
      await vt.kapat();
    }
  }
}
