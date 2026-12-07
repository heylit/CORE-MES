import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { KuralGecisi, KuralGecisiEngeli, KuralGecisiKurali, TerminalEtkiAyari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { type AlismaKurali, KURAL_GECISI_KURALLARI, type TerminalEtkisi } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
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
  if (uretimEmriId === null || (await kuralEtkisi(db, kural)) === 'durdur' || !(await alismaIziVarMi(db, kisiId, uretimEmriId, kural))) throw hata;
}
