import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { kesmeDegeriEkleGovdesi, kesmeDegeriKaydetGovdesi, KesmeDegeriYazmaCevabi, KesmeDegerleriCevabi } from '#paylasilan/sozlesme/proses-kesme.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { prosesListeIzleri } from './iz.ts';
import { cakisanKesmeSatiri, kesmeKapsamReddi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// Kesme değerleri (4409, CAPP K5): satır silinmez, pasif yapılır.
export async function kesmeDegerleriListesi(db: Db): Promise<KesmeDegerleriCevabi> {
  const satirlar = await sorgular.kesmeDegerleri(db);
  const adlar = await kisiAdlari(db, satirlar.map((s) => s.guncelleyenId));
  const izler = await prosesListeIzleri(db, 'kesme');
  return {
    degerler: satirlar.map(({ guncelleyenId, capAlt, capUst, vc, ilerleme, ...s }) => ({
      ...s, capAlt: capAlt === null ? null : Number(capAlt), capUst: capUst === null ? null : Number(capUst), vc: Number(vc), ilerleme: Number(ilerleme),
      guncelleyen: adlar.get(guncelleyenId) ?? null, iz: izler.get(s.id),
    })),
  };
}

type EkleGovdesi = ReturnType<typeof kesmeDegeriEkleGovdesi.parse>;
type KaydetGovdesi = ReturnType<typeof kesmeDegeriKaydetGovdesi.parse>;

const KISITLAR = {
  proses_kesme_degeri_kapsam_tek:
    'Bu malzeme, takım, çap aralığı, takım malzemesi ve işleme için aktif bir satır var. O satırı düzenleyin ya da pasif yapın.',
} as const;

function kapsamDenetle(g: EkleGovdesi): void {
  const red = kesmeKapsamReddi(g);
  if (red !== null) throw dogrulama(red.ileti, red.alan);
}

const mm = (d: string | number | null): string => String(Number(d)).replace('.', ',');

// Kesişen iki aktif aralıkta aynı çapa iki ayrı hız çıkar, hangisinin geçerli olduğu belli olmaz. Kilit, iki kişinin aynı anda
// kesişen iki aralık açmasını önler: aralık kesişimi kısıtla (tekillik) yakalanmaz.
async function cakismaDenetle(db: Db, g: EkleGovdesi, kendiId: number | null): Promise<void> {
  await sorgular.kesmeDegerleriniKilitle(db);
  const satirlar = (await sorgular.kesmeDegerleri(db)).map((s) => ({
    ...s, capAlt: s.capAlt === null ? null : Number(s.capAlt), capUst: s.capUst === null ? null : Number(s.capUst),
  }));
  const s = cakisanKesmeSatiri(g, kendiId, satirlar);
  if (s === null) return;
  if (s.capAlt === null || (s.capAlt === g.capAlt && s.capUst === g.capUst)) throw cakisma(KISITLAR.proses_kesme_degeri_kapsam_tek);
  throw dogrulama(
    `Bu çap aralığı aktif ${mm(s.capAlt)}-${mm(s.capUst)} mm satırıyla (Vc ${mm(s.vc)} m/dk) kesişiyor; uç değerler aralığa dahildir. Aralığı daraltın ya da o satırı pasif yapın.`,
    g.capAlt !== null && g.capAlt < s.capAlt ? 'capUst' : 'capAlt');
}

export async function kesmeDegeriEkle(db: Db, kisiId: number, g: EkleGovdesi): Promise<KesmeDegeriYazmaCevabi> {
  kapsamDenetle(g);
  await cakismaDenetle(db, g, null);
  return kisitKorumali(KISITLAR, () => sorgular.kesmeDegeriEkle(db, g, kisiId));
}

export async function kesmeDegeriKaydet(db: Db, kisiId: number, id: number, g: KaydetGovdesi): Promise<KesmeDegeriYazmaCevabi> {
  kapsamDenetle(g);
  const surum = await sorgular.kesmeDegeriSurumu(db, id);
  if (surum === null) throw bulunamadi('Kesme değeri bulunamadı.');
  if (g.aktif) await cakismaDenetle(db, g, id);
  return kisitKorumali(KISITLAR, async () => {
    const s = await sorgular.kesmeDegeriGuncelle(db, id, g.surum, g, kisiId);
    if (s === null) throw eskiSurum();
    return s;
  });
}
