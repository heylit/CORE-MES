import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { KuralGecisi, KuralGecisiEngeli, KuralGecisiKurali, TerminalEtkiAyari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import {
  type AlismaKurali, type AyarliElleEngeli, ELLE_ENGEL_KILITLI, elleEngelAyari, ELLE_ENGELLERI, type ElleEngeli, type ElleEngelKipi, type GecisDefteriKurali, KURAL_GECISI_KURALLARI,
  type TerminalEtkisi,
} from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { alismaIziVarMi, type KuralGecisiEylemi, type KuralGecisiKipi, kuralGecisiEkle } from './sorgular.ts';

// 4213-2 (karar 4213 madde 1 ve 5; Direkt geç kullanıcının ek isteği), 4273 (karar 07.12 madde 1-6): Üretim Terminali'nde satır etkili sunucu
// engelleri. Etki Durdurur iken engel bugünkü hatasını atar. Öteki etkilerde engeller ilk engelde durmadan toplanır; komut bütün geçilemez
// denetimlerden sonra `sonlandir` çağırır: Gerekçeyle geç'li bir engelin gerekçesi verilmemişse tek 409 `kuralGecisi` ayrıntısıyla döner
// (operatör tek pencerede bütün listeyi görür), yoksa her aşılan engel için iz yazılır (Uyarır gerekçesiz). Toplanırken araya giren
// geçilemez engel kendi hatasını atar; işlem geri alındığından ara yazımlar kalmaz.
type AyarliKural = Exclude<KuralGecisiKurali, 'cnc-kurulumu' | 'hazirlik-maddesi'> | AlismaKurali;
const ETKI_AYARI = {
  'makine-ayrimi': 'uretim-emirleri.terminal-makine-ayrimi',
  'atama-disi': 'uretim-emirleri.terminal-atama-disi',
  'kapsam-disi': 'uretim-emirleri.terminal-kapsam-disi',
  'yetkinlik-yok': 'uretim-emirleri.terminal-yetkinlik',
  'makine-yetkinligi-yok': 'uretim-emirleri.terminal-makine-yetkinligi',
  'makine-secilmeli': 'uretim-emirleri.terminal-makine-secilmeli',
  'durusta-sayim': 'uretim-emirleri.terminal-durusta-sayim',
  'muayene-belgesi': 'uretim-emirleri.terminal-muayene-belgesi',
  'kisi-karti': 'uretim-emirleri.terminal-kisi-karti',
  'bekleme-bitmedi': 'uretim-emirleri.terminal-bekleme-bitmedi',
  'emir-beklemede': 'uretim-emirleri.terminal-emir-beklemede',
  'ilk-parca-bitirme': 'uretim-emirleri.terminal-ilk-parca-bitirme',
  'smartes-calisiyor': 'uretim-emirleri.terminal-smartes-calisiyor',
  'lotta-hurda': 'uretim-emirleri.terminal-lotta-hurda',
  'emir-makinesi-disi': 'uretim-emirleri.terminal-emir-makinesi-disi',
  'kartsiz-baslatma': 'uretim-emirleri.terminal-kartsiz-baslatma',
} as const satisfies Record<AyarliKural, TerminalEtkiAyari>;

// Okunamayan değer Durdurur sayılır: satır kendiliğinden gevşemez.
export async function kuralEtkisi(db: Db, kural: AyarliKural): Promise<TerminalEtkisi> {
  const deger = await sistemAyariOku(db, ETKI_AYARI[kural]);
  return deger === 'sor' || deger === 'gec' ? deger : 'durdur';
}

interface Engel extends KuralGecisiEngeli { kip: KuralGecisiKipi; makineler: readonly number[]; hazirlikMaddesi: string | null }
export interface EngelSecenegi { etki?: TerminalEtkisi; hata?: Error; hazirlikMaddesi?: string }

export class KuralGecisiDenetimi {
  private readonly engeller: Engel[] = [];
  private readonly gecis: KuralGecisi | undefined;
  private readonly eylem: KuralGecisiEylemi;
  constructor(gecis: KuralGecisi | undefined, eylem: KuralGecisiEylemi) {
    this.gecis = gecis;
    this.eylem = eylem;
  }

  // Etki verilmezse kuralın satırından okunur (CNC ve hazırlık maddesinin etkisi madde tablosundan gelir, çağıran verir).
  async engel(db: Db, kural: KuralGecisiKurali, metin: string, makineler: readonly number[], o: EngelSecenegi = {}): Promise<void> {
    if (elleKanalindaMi(db)) {
      await elleKuralEngeli(db, kural, metin, o.hata ?? cakisma(metin), makineler, o.hazirlikMaddesi ?? null);
      return;
    }
    const kip = o.etki ?? (kural === 'cnc-kurulumu' || kural === 'hazirlik-maddesi' ? 'durdur' : await kuralEtkisi(db, kural));
    if (kip === 'durdur') throw o.hata ?? cakisma(metin);
    if (!this.engeller.some((e) => e.kural === kural && e.metin === metin)) this.engeller.push({ kural, metin, kip, makineler, hazirlikMaddesi: o.hazirlikMaddesi ?? null });
  }

  // Gerekçesi verilmemiş Gerekçeyle geç'li engel varsa tek 409; iz yazmaz (ön denetim için ayrı çağrılır).
  gerekceyiDenetle(): void {
    const sorulan = this.engeller.filter((e) => e.kip === 'sor');
    const eksik = sorulan.find((e) => !(this.gecis?.kurallar ?? []).includes(e.kural));
    if (eksik !== undefined) throw cakisma(eksik.metin, { kuralGecisi: sorulan.map(({ kural, metin }) => ({ kural, metin })) });
  }

  async sonlandir(db: Db, iz: { uretimEmriId: number; isEmriId: number | null; kisiId: number }): Promise<void> {
    this.gerekceyiDenetle();
    for (const e of this.engeller) {
      await kuralGecisiEkle(db, {
        ...iz, kural: e.kural, kip: e.kip, eylem: this.eylem, gerekce: e.kip === 'sor' ? this.gecis!.gerekce.trim() : null,
        ayrinti: e.metin.slice(0, 1000), makineIdleri: e.makineler, hazirlikMaddesi: e.hazirlikMaddesi,
      });
    }
  }
}

// 4271 (karar 07.12 madde 1 ve 2) ve 4273: 4271'in yedi engeli satır etkisiyle geçilir. Uyarır'da iz aynı işlemde 'gec' kipiyle yazılır
// (izsiz geçiş yok, Risk m). Gerekçeyle geç yalnız gerekçe penceresi olan girişlerde (başlat, devam, makine devral) geçer; öteki komutta
// engel kendi hatasını atar. Durdurur'da ya da iz yazılacak emir yoksa engel kendi hatasını atar. `onDenetim` iz yazmaz: aynı engeli
// iz yazarak yeniden soracak komuttan önce erken red içindir (makine devral, öteki işi durdurmadan önce).
export interface AlismaIzi {
  uretimEmriId: number; isEmriId: number | null; kisiId: number; eylem: KuralGecisiEylemi; makineIdleri?: readonly number[]; gecis?: KuralGecisiDenetimi;
  onDenetim?: true;
}

const gerekceliMi = (k: AlismaKurali): k is AlismaKurali & KuralGecisiKurali => (KURAL_GECISI_KURALLARI as readonly string[]).includes(k);

export async function kuralEtkisiyleGec(db: Db, kural: AlismaKurali, metin: string, hata: Error, iz: AlismaIzi | null): Promise<void> {
  if (elleKanalindaMi(db)) {
    await elleKuralEngeli(db, kural, metin, hata, iz?.makineIdleri ?? [], null);
    return;
  }
  const etki = await kuralEtkisi(db, kural);
  if (iz === null || etki === 'durdur') throw hata;
  if (etki === 'sor') {
    if (iz.gecis === undefined || !gerekceliMi(kural)) throw hata;
    await iz.gecis.engel(db, kural, metin, iz.makineIdleri ?? [], { etki: 'sor', hata });
    return;
  }
  if (iz.onDenetim) return;
  await kuralGecisiEkle(db, {
    uretimEmriId: iz.uretimEmriId, isEmriId: iz.isEmriId, kisiId: iz.kisiId, kural, kip: 'gec', eylem: iz.eylem, gerekce: null,
    ayrinti: metin.slice(0, 1000), makineIdleri: iz.makineIdleri ?? [],
  });
}

// Girişte (başlat, devam, ayar, katıl, devral) geçilen engel sonraki komutlarda (sayım, bitir, duruş) aynı kişi ve emirde yeniden yazılmaz.
export async function alismaIzindenGec(db: Db, kural: AlismaKurali, hata: Error, kisiId: number, uretimEmriId: number | null): Promise<void> {
  if (elleKanalindaMi(db)) {
    await elleKuralEngeli(db, kural, hata.message, hata, [], null);
    return;
  }
  if (uretimEmriId === null || (await kuralEtkisi(db, kural)) === 'durdur' || !(await alismaIziVarMi(db, kisiId, uretimEmriId, kural))) throw hata;
}

// 4275 (kart madde 6; karar 07.12 SM3 "c"; Risk e1-e6): Üretim akışından elle üretim girişi. Giriş komutu bağlamı açar; bağlam içinde
// engel noktaları terminal etkisini değil elle kipini okur (iki kaynak aynı anda geçirmez). Durdur'da (ya da kipi olmayan engelde:
// istasyon kapsamı, makine seçimi, duruşta sayım, muayene belgesi) engel bugünkü hatasını atar. Uyarıyla geç'te engel toplanır, iş
// sürer; giriş komutu sonunda listeyi onaysız istekte tek 409 olarak döner ya da onaylıysa her engel için iz yazar (kip 'elle').
export interface ElleEngelKaydi {
  kod: ElleEngeli; kural: GecisDefteriKurali; metin: string; eylem: KuralGecisiEylemi; makineler: readonly number[]; hazirlikMaddesi: string | null;
}
interface ElleBaglami { kipler: ReadonlyMap<ElleEngeli, ElleEngelKipi>; engeller: ElleEngelKaydi[]; eylem: KuralGecisiEylemi }
const elleBaglamlari = new WeakMap<Db, ElleBaglami>();
export const elleKanalindaMi = (db: Db): boolean => elleBaglamlari.has(db);

const ayarliMi = (k: ElleEngeli): k is AyarliElleEngeli => !ELLE_ENGEL_KILITLI.includes(k);

// Okunamayan değer Durdur sayılır (kuralEtkisi gibi): satır kendiliğinden gevşemez.
export async function elleEngelKipleri(db: Db): Promise<Map<ElleEngeli, ElleEngelKipi>> {
  const kipler = new Map<ElleEngeli, ElleEngelKipi>();
  for (const kod of ELLE_ENGELLERI) {
    kipler.set(kod, ayarliMi(kod) && (await sistemAyariOku(db, elleEngelAyari(kod))) === 'uyar' ? 'uyar' : 'durdur');
  }
  return kipler;
}

export async function elleEngelleriyle<T>(db: Db, is: () => Promise<T>): Promise<{ deger: T; engeller: readonly ElleEngelKaydi[] }> {
  if (elleBaglamlari.has(db)) throw new Error('Elle engel bağlamı iç içe açılamaz.');
  const b: ElleBaglami = { kipler: await elleEngelKipleri(db), engeller: [], eylem: 'baslat' };
  elleBaglamlari.set(db, b);
  try {
    return { deger: await is(), engeller: b.engeller };
  } finally {
    elleBaglamlari.delete(db);
  }
}

// Girişin aşaması (başlatma, sayım, bitiş): iz hangi komutta geçildiğini taşır.
export function elleEylemi(db: Db, eylem: KuralGecisiEylemi): void {
  const b = elleBaglamlari.get(db);
  if (b !== undefined) b.eylem = eylem;
}

// Kayıt noktasına dönülen kısım (kendiliğinden bitiş kapısı tutmadı) engel listesinde kalmaz.
export function elleEngelNoktasi(db: Db): () => void {
  const b = elleBaglamlari.get(db);
  const n = b?.engeller.length ?? 0;
  return () => { if (b !== undefined) b.engeller.length = n; };
}

// Bağlam dışında ya da Durdur'da hata atılır: terminal ve öteki yollar bugünkü gibi durur.
export async function elleEngel(
  db: Db, kod: ElleEngeli, kural: GecisDefteriKurali, metin: string, hata: Error, o: { makineler?: readonly number[]; hazirlikMaddesi?: string | null } = {},
): Promise<void> {
  const b = elleBaglamlari.get(db);
  if (b === undefined || b.kipler.get(kod) !== 'uyar') throw hata;
  if (b.engeller.some((e) => e.kod === kod && e.metin === metin)) return;
  b.engeller.push({ kod, kural, metin, eylem: b.eylem, makineler: o.makineler ?? [], hazirlikMaddesi: o.hazirlikMaddesi ?? null });
}

// Kart "a" (08.12, Risk D2c m1): stok, istasyonda yetmeyen statüsüz girdiyi eksiye düşmeden önce sorar. Yalnız elle bağlamında ve
// Uyarıyla geç'te true döner (engel toplanır; onaysız istekte giriş sonunda tek 409 ile geri alınır); terminal, SmartES ve öteki yollar
// bağlamsızdır, false alır ve bugünkü reddi (karar 3340) sürer.
export const elleMalzemeYokGecer = (db: Db): boolean => elleBaglamlari.get(db)?.kipler.get('malzeme-yok') === 'uyar';
export function elleMalzemeYokGec(db: Db, metin: string): boolean {
  const b = elleBaglamlari.get(db);
  if (b === undefined || !elleMalzemeYokGecer(db)) return false;
  if (!b.engeller.some((e) => e.kod === 'malzeme-yok' && e.metin === metin)) {
    b.engeller.push({ kod: 'malzeme-yok', kural: 'malzeme-yok', metin, eylem: b.eylem, makineler: [], hazirlikMaddesi: null });
  }
  return true;
}

// Terminal kuralının elle karşılığı; karşılığı olmayan (makine seçimi, duruşta sayım, muayene belgesi, kişi kartı) geçilmez. Kilitli
// hazırlık maddesi çizim terminalde hiç geçilmez; elle girişte kendi ayarıyla geçilir (kullanıcı 08.12). Yayın başlatmada sorulmaz.
function elleKodu(kural: KuralGecisiKurali | AlismaKurali, hazirlikMaddesi: string | null): ElleEngeli | null {
  if (kural === 'makine-ayrimi' || kural === 'atama-disi') return kural;
  if (kural === 'yetkinlik-yok' || kural === 'makine-yetkinligi-yok') return 'yetkinlik';
  if (kural === 'kapsam-disi') return 'kapsam';
  if (kural === 'cnc-kurulumu') return 'hazirlik';
  if (kural === 'hazirlik-maddesi') return hazirlikMaddesi === 'cizim' ? 'cizim' : 'hazirlik';
  return null;
}

async function elleKuralEngeli(
  db: Db, kural: KuralGecisiKurali | AlismaKurali, metin: string, hata: Error, makineler: readonly number[], hazirlikMaddesi: string | null,
): Promise<void> {
  const kod = elleKodu(kural, hazirlikMaddesi);
  if (kod === null) throw hata;
  await elleEngel(db, kod, kural, metin, hata, { makineler, hazirlikMaddesi });
}

// Onaylı girişin izleri: kişi girişi yapandır (onaylayan); üreten ayrıntıda ayrıca yazılır (Risk e6).
export async function elleEngelIzleri(
  db: Db, engeller: readonly ElleEngelKaydi[], iz: { uretimEmriId: number; isEmriId: number; girenId: number; ureten: string },
): Promise<void> {
  for (const e of engeller) {
    await kuralGecisiEkle(db, {
      uretimEmriId: iz.uretimEmriId, isEmriId: iz.isEmriId, kisiId: iz.girenId, kural: e.kural, kip: 'elle', eylem: e.eylem, gerekce: null,
      ayrinti: `${e.metin} Üreten: ${iz.ureten}.`.slice(0, 1000), makineIdleri: e.makineler, hazirlikMaddesi: e.kural === 'hazirlik-maddesi' ? e.hazirlikMaddesi : null,
    });
  }
}
