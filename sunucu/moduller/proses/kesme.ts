import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, eskiSurum } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { kesmeDegeriEkleGovdesi, kesmeDegeriKaydetGovdesi, KesmeDegeriYazmaCevabi, KesmeDegerleriCevabi } from '#paylasilan/sozlesme/proses-kesme.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { kesmeKapsamReddi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// Kesme değerleri (4409, CAPP K5): satır silinmez, pasif yapılır.
export async function kesmeDegerleriListesi(db: Db): Promise<KesmeDegerleriCevabi> {
  const satirlar = await sorgular.kesmeDegerleri(db);
  const adlar = await kisiAdlari(db, satirlar.map((s) => s.guncelleyenId));
  return {
    degerler: satirlar.map(({ guncelleyenId, capAlt, capUst, vc, ilerleme, ...s }) => ({
      ...s, capAlt: capAlt === null ? null : Number(capAlt), capUst: capUst === null ? null : Number(capUst), vc: Number(vc), ilerleme: Number(ilerleme),
      guncelleyen: adlar.get(guncelleyenId) ?? null,
    })),
  };
}

type EkleGovdesi = ReturnType<typeof kesmeDegeriEkleGovdesi.parse>;
type KaydetGovdesi = ReturnType<typeof kesmeDegeriKaydetGovdesi.parse>;

// Tekillik kısıtta: aynı anda iki kayıt önce bakıp sonra yazmakla ayrılamaz.
const KISITLAR = {
  proses_kesme_degeri_kapsam_tek:
    'Bu malzeme, takım, çap aralığı, takım malzemesi ve işleme için aktif bir satır var. O satırı düzenleyin ya da pasif yapın.',
} as const;

function kapsamDenetle(g: EkleGovdesi): void {
  const red = kesmeKapsamReddi(g);
  if (red !== null) throw dogrulama(red.ileti, red.alan);
}

export async function kesmeDegeriEkle(db: Db, kisiId: number, g: EkleGovdesi): Promise<KesmeDegeriYazmaCevabi> {
  kapsamDenetle(g);
  return kisitKorumali(KISITLAR, () => sorgular.kesmeDegeriEkle(db, g, kisiId));
}

export async function kesmeDegeriKaydet(db: Db, kisiId: number, id: number, g: KaydetGovdesi): Promise<KesmeDegeriYazmaCevabi> {
  kapsamDenetle(g);
  const surum = await sorgular.kesmeDegeriSurumu(db, id);
  if (surum === null) throw bulunamadi('Kesme değeri bulunamadı.');
  return kisitKorumali(KISITLAR, async () => {
    const s = await sorgular.kesmeDegeriGuncelle(db, id, g.surum, g, kisiId);
    if (s === null) throw eskiSurum();
    return s;
  });
}
