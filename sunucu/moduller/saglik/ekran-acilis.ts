import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { EkranAcilisGovdesi, OlculerCevabi } from '#paylasilan/sozlesme/saglik.ts';
import { EKRAN_HATASI_HIZ_PENCERESI_MS, ekranHatasiHizAsildiMi } from './kurallar.ts';
import { ekranAcilisOzetiOku, ekranAcilislariYaz, suresiGecenEkranAcilislariniSil } from './sorgular.ts';

// Ekran açılış ölçüsü (4625): istemcinin kendi sunucusuna yolladığı rota geçiş süreleri; dış servise gitmez, kişi tutulmaz.
export const EKRAN_ACILIS_SAKLAMA_GUN = 90;
const OZET_GUN = 7;
const GUN_MS = 86_400_000;
const ROTA_EN_COK = 100;

// Kişi başına istek anları yalnız bellekte; hız sınırı ekran hatasıyla aynı pencere ve sayıda (istemci dakikada bir toplu yollar).
const istekAnlari = new Map<number, number[]>();

export function ekranAcilisHiziniDene(kisiId: number, simdi: number): void {
  const yeni = (istekAnlari.get(kisiId) ?? []).filter((a) => simdi - a < EKRAN_HATASI_HIZ_PENCERESI_MS);
  if (ekranHatasiHizAsildiMi(yeni, simdi)) {
    istekAnlari.set(kisiId, yeni);
    throw new UygulamaHatasi('COK_ISTEK', 'Çok sık ekran ölçüsü; biraz sonra yeniden denenir.');
  }
  yeni.push(simdi);
  istekAnlari.set(kisiId, yeni);
  if (istekAnlari.size > 1000) for (const [k, v] of istekAnlari) if (v.every((a) => simdi - a >= EKRAN_HATASI_HIZ_PENCERESI_MS)) istekAnlari.delete(k);
}

export const ekranAcilisHiziniSifirla = (): void => istekAnlari.clear();

export function ekranAcilislariKaydet(db: Db, kisiId: number, g: EkranAcilisGovdesi): Promise<number> {
  ekranAcilisHiziniDene(kisiId, Date.now());
  return ekranAcilislariYaz(db, g.olculer.map((o) => ({ ...o, rota: o.rota.split(/[?#]/, 1)[0] ?? o.rota })), g.commit ?? null);
}

export async function olculerOzeti(db: Db, simdi: Date): Promise<OlculerCevabi> {
  const satirlar = await ekranAcilisOzetiOku(db, new Date(simdi.getTime() - OZET_GUN * GUN_MS), ROTA_EN_COK);
  const yuvarla = (x: number | null): number | null => (x === null ? null : Math.round(x));
  return { ekranAcilis: satirlar.map((s) => ({ ...s, ortancaMs: yuvarla(s.ortancaMs), p75Ms: yuvarla(s.p75Ms) })) };
}

export const ekranAcilisTemizligi = (db: Db, simdi: Date): Promise<number> => suresiGecenEkranAcilislariniSil(db, simdi, EKRAN_ACILIS_SAKLAMA_GUN);
