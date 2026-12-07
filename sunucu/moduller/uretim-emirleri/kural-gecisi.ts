import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { KuralGecisi, KuralGecisiEngeli, KuralGecisiKurali } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import type { AlismaKurali } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { alismaIziVarMi, type KuralGecisiEylemi, type KuralGecisiKipi, kuralGecisiEkle } from './sorgular.ts';

// 4213-2 (karar 4213 madde 1 ve 5; Direkt geç kullanıcının ek isteği): Üretim Terminali'nde kipli sunucu engelleri. Kip Durdur iken engel
// bugünkü 409'u atar. Öteki kiplerde engeller ilk engelde durmadan toplanır; komut bütün geçilemez denetimlerden sonra `sonlandir` çağırır:
// Sorarak geç kipli bir engelin gerekçesi verilmemişse tek 409 `kuralGecisi` ayrıntısıyla döner (operatör tek pencerede bütün listeyi
// görür), yoksa her aşılan engel için iz yazılır (Direkt geç gerekçesiz). Toplanırken araya giren geçilemez engel kendi hatasını atar;
// işlem geri alındığından ara yazımlar kalmaz.
const KIP_AYARI = {
  'makine-ayrimi': 'uretim-emirleri.terminal-makine-ayrimi',
  'atama-disi': 'uretim-emirleri.terminal-atama-disi',
  'cnc-kurulumu': 'uretim-emirleri.terminal-cnc-kurulumu',
} as const satisfies Record<KuralGecisiKurali, string>;

async function kipOku(db: Db, kural: KuralGecisiKurali): Promise<'durdur' | KuralGecisiKipi> {
  const deger = await sistemAyariOku(db, KIP_AYARI[kural]);
  return deger === 'sor' || deger === 'gec' ? deger : 'durdur';
}

interface Engel extends KuralGecisiEngeli { kip: KuralGecisiKipi; makineler: readonly number[] }

export class KuralGecisiDenetimi {
  private readonly engeller: Engel[] = [];
  private readonly gecis: KuralGecisi | undefined;
  private readonly eylem: KuralGecisiEylemi;
  constructor(gecis: KuralGecisi | undefined, eylem: KuralGecisiEylemi) {
    this.gecis = gecis;
    this.eylem = eylem;
  }

  async engel(db: Db, kural: KuralGecisiKurali, metin: string, makineler: readonly number[]): Promise<void> {
    const kip = await kipOku(db, kural);
    if (kip === 'durdur') throw cakisma(metin);
    if (!this.engeller.some((e) => e.kural === kural && e.metin === metin)) this.engeller.push({ kural, metin, kip, makineler });
  }

  async sonlandir(db: Db, iz: { uretimEmriId: number; isEmriId: number | null; kisiId: number }): Promise<void> {
    const sorulan = this.engeller.filter((e) => e.kip === 'sor');
    const eksik = sorulan.find((e) => !(this.gecis?.kurallar ?? []).includes(e.kural));
    if (eksik !== undefined) throw cakisma(eksik.metin, { kuralGecisi: sorulan.map(({ kural, metin }) => ({ kural, metin })) });
    for (const e of this.engeller) {
      await kuralGecisiEkle(db, {
        ...iz, kural: e.kural, kip: e.kip, eylem: this.eylem, gerekce: e.kip === 'sor' ? this.gecis!.gerekce.trim() : null,
        ayrinti: e.metin.slice(0, 1000), makineIdleri: e.makineler,
      });
    }
  }
}

// 4271 (karar 07.12 madde 1 ve 2): alışma kipi açıkken veri bozmayan engeller geçilir; her geçiş aynı işlemde 'alisma' kipiyle iz yazar
// (izsiz geçiş yok, Risk m). Kip kapalıysa ya da iz yazılacak emir yoksa engel kendi hatasını atar.
export const ALISMA_AYARI = 'uretim-emirleri.terminal-alisma-kipi';
export async function alismaKipiAcik(db: Db): Promise<boolean> {
  return (await sistemAyariOku(db, ALISMA_AYARI)) === true;
}

export interface AlismaIzi { uretimEmriId: number; isEmriId: number | null; kisiId: number; eylem: KuralGecisiEylemi; makineIdleri?: readonly number[] }

export async function alismaylaGec(db: Db, kural: AlismaKurali, metin: string, hata: Error, iz: AlismaIzi | null): Promise<void> {
  if (iz === null || !(await alismaKipiAcik(db))) throw hata;
  await kuralGecisiEkle(db, {
    uretimEmriId: iz.uretimEmriId, isEmriId: iz.isEmriId, kisiId: iz.kisiId, kural, kip: 'alisma', eylem: iz.eylem, gerekce: null,
    ayrinti: metin.slice(0, 1000), makineIdleri: iz.makineIdleri ?? [],
  });
}

// Girişte (başlat, devam, ayar, katıl, devral) geçilen engel sonraki komutlarda (sayım, bitir, duruş) aynı kişi ve emirde yeniden yazılmaz.
export async function alismaIzindenGec(db: Db, kural: AlismaKurali, hata: Error, kisiId: number, uretimEmriId: number | null): Promise<void> {
  if (uretimEmriId === null || !(await alismaKipiAcik(db)) || !(await alismaIziVarMi(db, kisiId, uretimEmriId, kural))) throw hata;
}
