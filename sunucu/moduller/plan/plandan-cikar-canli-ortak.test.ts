import { before } from 'node:test';
import type { CalismaGonderCevabi, GondermeOnizlemesiSonucu, TaslakCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { kokpitCanliOrtami } from './kokpit-canli-ortak.test.ts';

// Plandan çıkarılan emri canlıya alan test dosyalarının ortağı (kendi testi yoktur). describe içinde çağrılır; kancaları kaydeder.
export interface Emir { is: number[]; no: string; k: string }

export function plandanCikarOrtami() {
  const o = kokpitCanliOrtami();
  const { c, tamam, yeniAdim, isEmirleriAc, temizle, planla, calismaOku, CANLIYA, govde, yayinla, taslagim, diz, gorulen, ortamAl, vt, gun, ist } = o;
  const s = () => ortamAl().sahip;
  before(async () => {
    // CAM rolü planı yazar ve canlıya alır ama kilit kaldıramaz.
    await s().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT (SELECT id FROM rol WHERE kod = 'cam'), i FROM unnest(ARRAY['plan.oku', 'plan.planlama-oku', 'plan.yaz', 'plan.studyo', 'plan.canliya-al']) i ON CONFLICT DO NOTHING");
  });

  const emir = async (is: number[]): Promise<Emir> => {
    const { no } = (await vt().tek<{ no: string }>('SELECT e.emir_no AS no FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = $1', [is[0]!]))!;
    const D = (await calismaOku()).calisma['D'] as { siparisler: { id: string; ad: string }[] };
    return { is, no, k: String(D.siparisler.find((x) => x.ad === no)!.id) };
  };
  // Önceki testlerin bitmiş işlerinin canlı satırı durur; yalnız açık işlere bakılır.
  const canli = async (): Promise<number[]> => (await vt().tx((db) => db.sorgu<{ id: number }>("SELECT y.is_emri_id AS id FROM plan_yerlesimi y JOIN uretim_emirleri_is_emri i ON i.id = y.is_emri_id WHERE i.durum <> 'tamam' ORDER BY 1"))).map((x) => x.id);
  const satir = (id: number) => vt().tek<{ m: number; bas: Date; bit: Date; kilitli: boolean }>('SELECT makine_id AS m, baslangic AS bas, bitis AS bit, kilitli FROM plan_yerlesimi WHERE is_emri_id = $1', [id]);
  const cikarKomutu = async (emirler: string[], kim = c.planlama) =>
    tamam<TaslakCevabi>(kim, 'POST', '/plan/taslagim/komut', { taslakSurumu: (await taslagim(kim)).taslak?.surum ?? null, komut: { tur: 'plandan-cikar', emirler } });
  const cikar = async (emirler: string[], kim = c.planlama) => { const y = await cikarKomutu(emirler, kim); await diz(kim); return y; };
  const onizle = async (kim = c.planlama) => tamam<GondermeOnizlemesiSonucu & { uyarilar?: string[]; yazilmayanlar?: unknown[] }>(kim, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Deneme', ...await gorulen(kim) });
  const canliyaAl = async (kim = c.planlama) => tamam<CalismaGonderCevabi>(kim, 'POST', CANLIYA, govde(await gorulen(kim)));
  // İki adımlı üç emir, ayrı tezgâhlarda; plan kurulu ve canlıda.
  const ucEmir = async (): Promise<[Emir, Emir, Emir]> => {
    await temizle();
    const l: number[][] = [];
    for (let i = 0; i < 3; i += 1) l.push(await isEmirleriAc([yeniAdim({ kaynak: ist('C') }), yeniAdim({ ad: 'ORN ikinci', kaynak: ist('E'), bilesenler: [] })], 10, gun(20)));
    await yayinla({ calismaSurumu: await planla() });
    return [await emir(l[0]!), await emir(l[1]!), await emir(l[2]!)];
  };
  const baslat = (id: number, once = '0') => s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() - $2::interval WHERE id = $1", [id, once]);
  return { ...o, s, emir, canli, satir, cikarKomutu, cikar, onizle, canliyaAl, ucEmir, baslat };
}
