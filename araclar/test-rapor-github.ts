import { renameSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// CI günlüğünün başı (kırmızı testin adı) GitHub dışından okunamıyor; uyarı satırı (annotation) ise API'den okunur.
// Bu raporcu yalnız kırmızı yaprak testi `::error` satırı olarak basar; asıl çıktı spec raporcusunda kalır.

interface Hata { message?: unknown; code?: unknown; cause?: unknown; stack?: unknown }
interface KirmiziVeri { name: string; file?: string; line?: number; details: { error?: Hata; type?: string } }
type Olay = { type: string; data: unknown };

const KOK = fileURLToPath(new URL('../', import.meta.url));

// GitHub iş akışı komutu kuralı: veri içindeki %, \r, \n kodlanır; özellik değerinde ayrıca : ve , kodlanır.
export function veriKodla(metin: string): string {
  return metin.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}
function ozellikKodla(metin: string): string {
  return veriKodla(metin).replaceAll(':', '%3A').replaceAll(',', '%2C');
}

// node:test asıl hatayı ERR_TEST_FAILURE içinde `cause` olarak taşır.
function asilHata(hata: Hata | undefined): Hata | undefined {
  if (hata !== undefined && hata.code === 'ERR_TEST_FAILURE' && typeof hata.cause === 'object' && hata.cause !== null) return hata.cause as Hata;
  return hata;
}

export function hataSatiri(veri: KirmiziVeri): string | null {
  // Takım kırmızısı altındaki testin tekrarıdır; adı yaprakta görünür.
  if (veri.details.type === 'suite') return null;
  const hata = asilHata(veri.details.error);
  const ileti = typeof hata?.message === 'string' ? hata.message : String(hata?.message ?? 'bilinmeyen hata');
  const yigin = typeof hata?.stack === 'string' ? hata.stack.split('\n').slice(1, 6).join('\n') : '';
  const dosya = veri.file === undefined ? undefined : relative(KOK, veri.file.startsWith('file:') ? fileURLToPath(veri.file) : veri.file);
  const ozellikler = [
    ...(dosya === undefined ? [] : [`file=${ozellikKodla(dosya)}`]),
    ...(veri.line === undefined ? [] : [`line=${veri.line}`]),
    `title=${ozellikKodla(veri.name.slice(0, 200))}`,
  ];
  const govde = `${veri.name}\n${ileti.slice(0, 2000)}${yigin === '' ? '' : `\n${yigin}`}`;
  return `::error ${ozellikler.join(',')}::${veriKodla(govde)}\n`;
}

interface BitenVeri { nesting?: number; name?: string; file?: string; details?: { duration_ms?: number; passed?: boolean } }

const dosyaAdi = (dosya: string): string =>
  relative(KOK, dosya.startsWith('file:') ? fileURLToPath(dosya) : dosya).replaceAll('\\', '/');

// Dosyadaki en üst düzey test ve takımların süreleri toplamı: dosya olayı gelmezse kullanılır. Dosya kurulumu takımın süresine
// girer; sürecin açılışı, ithal ve en üst düzeydeki bekleme girmez.
export function sureEkle(sureler: Map<string, number>, veri: BitenVeri): void {
  if (veri.nesting !== 0 || veri.file === undefined || typeof veri.details?.duration_ms !== 'number') return;
  const dosya = dosyaAdi(veri.file);
  sureler.set(dosya, (sureler.get(dosya) ?? 0) + veri.details.duration_ms);
}

// Süreç yalıtımında node her dosya için adı dosyanın yolu olan en üst düzey `test:complete` olayı verir; süresi dosyanın bütün
// sürecidir (açılış, ithal, üst düzey bekleme). Parçaları süreye göre bölmek içindir (araclar/ci-plan.ts, 4339): yalnız testleri
// sayan toplam, ithali ağır kısa dosyaları hafif gösterip çok küçük dosyalı parçayı uzatıyordu.
export function dosyaOlayiMi(veri: BitenVeri, cwd = process.cwd()): boolean {
  if (veri.nesting !== 0 || veri.file === undefined || veri.name === undefined) return false;
  return resolve(cwd, veri.name) === resolve(veri.file.startsWith('file:') ? fileURLToPath(veri.file) : veri.file);
}

export function dosyaSuresiYaz(sureler: Map<string, number>, veri: BitenVeri): void {
  if (veri.file === undefined || typeof veri.details?.duration_ms !== 'number') return;
  sureler.set(dosyaAdi(veri.file), veri.details.duration_ms);
}

// Dosya olayının süresi önceliklidir; olayı gelmeyen dosyada testlerin toplamı kalır.
export function sureleriSec(toplamlar: ReadonlyMap<string, number>, dosyaSureleri: ReadonlyMap<string, number>): Record<string, number> {
  const birlesik = new Map([...toplamlar, ...dosyaSureleri]);
  return Object.fromEntries([...birlesik].map(([d, ms]) => [d, Math.round(ms)]));
}

// Yazarken kesilen süreç yarım JSON bırakmasın: yarım dosya bütün parçaların süre birleşimini düşürürdü.
function sureDosyasiYaz(hedef: string, sureler: Record<string, number>): void {
  writeFileSync(`${hedef}.yazilan`, `${JSON.stringify(sureler)}\n`);
  renameSync(`${hedef}.yazilan`, hedef);
}

export default async function* raporla(olaylar: AsyncIterable<Olay>): AsyncGenerator<string> {
  const toplamlar = new Map<string, number>();
  const dosyaSureleri = new Map<string, number>();
  const dusenler = new Set<string>();
  const hedef = process.env['TMIV2_TEST_SURE_DOSYASI']?.trim();
  for await (const olay of olaylar) {
    if (olay.type === 'test:pass' || olay.type === 'test:fail') sureEkle(toplamlar, olay.data as BitenVeri);
    if (olay.type === 'test:complete' && dosyaOlayiMi(olay.data as BitenVeri)) {
      const veri = olay.data as BitenVeri;
      // Düşen dosya erken bitmiş olabilir; kısa süresi önceki gerçek ölçüyü ezmesin.
      if (veri.details?.passed === false) dusenler.add(dosyaAdi(veri.file!));
      else dosyaSuresiYaz(dosyaSureleri, veri);
      // Parça süre sınırında kesilirse biten dosyaların ölçüsü kalsın; süren dosya yazılmaz, yarım toplam onu hafif gösterirdi (5308).
      // Ara yazma testleri düşürmez: Windows'ta hedefi başka program açık tutarsa ad değiştirme hata verir, sonraki dosyada yinelenir.
      try { if (hedef) sureDosyasiYaz(hedef, sureleriSec(new Map(), dosyaSureleri)); } catch { /* ölçü yalnız dağıtım içindir */ }
    }
    if (olay.type !== 'test:fail') continue;
    const satir = hataSatiri(olay.data as KirmiziVeri);
    if (satir !== null) yield satir;
  }
  for (const d of dusenler) toplamlar.delete(d);
  if (hedef) sureDosyasiYaz(hedef, sureleriSec(toplamlar, dosyaSureleri));
}
