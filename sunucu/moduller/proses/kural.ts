import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, eskiSurum } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type {
  OperasyonKurali, OperasyonKurallariCevabi, operasyonKuraliEkleGovdesi, operasyonKuraliKaydetGovdesi, OperasyonKuraliYazmaCevabi,
} from '#paylasilan/sozlesme/proses-kural.ts';
import { operasyonTipleri } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { prosesListeIzleri } from './iz.ts';
import { kuralParametreReddi, kuralTipReddi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// Operasyon kuralları (4406, CAPP K2): atölyenin "özellik -> operasyon" tablosu. Tip katalogda pasifse kural listede kalır, operasyonTipi.aktif false
// döner (öneri vermez, ekran "kullanımdan kalktı" yazar). Pasif tipler de okunur ki eski kuralın tipi adıyla görünsün.
export async function operasyonKurallariListesi(db: Db): Promise<OperasyonKurallariCevabi> {
  const satirlar = await sorgular.operasyonKurallari(db);
  if (satirlar.length === 0) return { kurallar: [] };
  const tipler = new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((t) => [t.id, t]));
  const adlar = await kisiAdlari(db, satirlar.map((s) => s.guncelleyenId));
  const izler = await prosesListeIzleri(db, 'kural');
  return {
    kurallar: satirlar.flatMap((s): OperasyonKurali[] => {
      const t = tipler.get(s.operasyonTipiId);
      // Yabancı anahtar tipin silinmesini engeller; tip bulunmazsa (olmamalı) satır uydurulmaz, atlanır.
      if (t === undefined) return [];
      return [{
        id: s.id, sira: s.sira, kosul: s.kosul, esik: s.esik === null ? null : Number(s.esik), deger: s.deger,
        operasyonTipi: { id: t.id, kod: t.kod, ad: t.ad, grup: t.grup, aktif: t.aktif }, tanim: s.tanim, aktif: s.aktif, surum: s.surum,
        guncelleme: s.guncelleme, guncelleyen: adlar.get(s.guncelleyenId) ?? null, iz: izler.get(s.id),
      }];
    }),
  };
}

type EkleGovdesi = ReturnType<typeof operasyonKuraliEkleGovdesi.parse>;
type KaydetGovdesi = ReturnType<typeof operasyonKuraliKaydetGovdesi.parse>;

const KURAL_KISITLARI = {
  proses_operasyon_kurali_tip: { ileti: 'Operasyon tipi bulunamadı.', alan: 'operasyonTipiId' },
  proses_operasyon_kurali_parametre: { ileti: 'Koşulun eşik ve değeri uyuşmuyor.', alan: 'kosul' },
} as const;

// Parametre (PRS-K2-1) ve tip (PRS-K2-2) denetimi; kişi ve zaman gövdeden değil oturumdan ve sunucu saatinden yazılır.
async function kuralDenetle(db: Db, mevcut: { operasyonTipiId: number } | null, g: EkleGovdesi & { aktif: boolean }): Promise<void> {
  const p = kuralParametreReddi(g);
  if (p !== null) throw dogrulama(p.ileti, p.alan);
  const tip = (await operasyonTipleri(db, { pasiflerDahil: true })).find((t) => t.id === g.operasyonTipiId);
  const red = kuralTipReddi(tip === undefined ? null : tip.aktif, mevcut, g);
  if (red !== null) throw dogrulama(red, 'operasyonTipiId');
}

export async function operasyonKuraliEkle(db: Db, kisiId: number, g: EkleGovdesi): Promise<OperasyonKuraliYazmaCevabi> {
  await kuralDenetle(db, null, { ...g, aktif: true });
  return kisitKorumali(KURAL_KISITLARI, () => sorgular.operasyonKuraliEkle(db, g, kisiId));
}

// Aktif/pasif de buradan yazılır; kural silinmez (geri dönüş pasif yapmaktır).
export async function operasyonKuraliKaydet(db: Db, kisiId: number, id: number, g: KaydetGovdesi): Promise<OperasyonKuraliYazmaCevabi> {
  const mevcut = await sorgular.operasyonKuraliBul(db, id);
  if (mevcut === null) throw bulunamadi('Operasyon kuralı bulunamadı.');
  if (mevcut.surum !== g.surum) throw eskiSurum();
  await kuralDenetle(db, mevcut, g);
  return kisitKorumali(KURAL_KISITLARI, async () => {
    const s = await sorgular.operasyonKuraliGuncelle(db, id, g.surum, g, kisiId);
    if (s === null) throw eskiSurum();
    return s;
  });
}
