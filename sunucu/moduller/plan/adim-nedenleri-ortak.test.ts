import type { AdimNedenleriCevabi, MotorYerlesimiCevabi, PlanlanabilirlikCevabi, PlanlanamamaNedeni } from '#paylasilan/sozlesme/plan.ts';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import type { planTestOrtami } from './plan-ortak.test.ts';

// 5525: adımın kendi nedeni motor yerleşiminde, canlı planda, planlanamayan listesinde ve yeni okumada aynıdır. Veriler uydurmadır.
interface Neden { neden: string; nedenKodu?: PlanlanamamaNedeni | undefined; hedef?: { tur: string; id: number; ad: string } | null | undefined }
export type Vardiya = 'merkezde' | 'baska' | null;

export function atolye(o: ReturnType<typeof planTestOrtami>) {
  let n = 0;
  const sahip = () => o.durum().ortam!.sahip;
  const id = async (sql: string, p: unknown[] = []) => (await sahip().tek<{ id: number }>(sql, p))!.id;
  const merkez = async (acik: boolean): Promise<{ id: number; ad: string }> => {
    const ad = `Merkez ${String(++n)}`;
    const m = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/is-merkezleri', { kod: `AN-M${String(n)}`, ad, aciklama: null })).id;
    if (acik) await o.tamGunVer(m);
    return { id: m, ad };
  };
  const istasyon = async (merkezId: number, insanli = false): Promise<{ id: number; ad: string }> => {
    const ad = `İstasyon ${String(++n)}`;
    const i = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/istasyonlar', { kod: `AN-I${String(n)}`, ad, isMerkeziId: merkezId })).id;
    if (insanli) await sahip().sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [i]);
    return { id: i, ad };
  };
  const makine = async (istasyonId: number, aktif = true): Promise<{ id: number; ad: string }> => {
    const ad = `Tezgâh ${String(++n)}`;
    const m = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/makineler', { kod: `AN-T${String(n)}`, ad, istasyonId })).id;
    if (!aktif) await sahip().sorgu("UPDATE makine SET aktif = false WHERE id = $1", [m]);
    return { id: m, ad };
  };
  let baska = 0;
  const kisi = async (istasyonIdleri: readonly number[], vardiya: Vardiya, aktif = true): Promise<{ id: number; ad: string }> => {
    const ad = `Çalışan ${String(++n)}`;
    const k = await id('INSERT INTO kisi (ad, aktif) VALUES ($1, $2) RETURNING id', [ad, aktif]);
    for (const i of istasyonIdleri) await sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [k, i]);
    if (vardiya === 'baska' && baska === 0) baska = await id("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('AN başka', '08:00', '16:00') RETURNING id");
    if (vardiya !== null) await vardiyaVer(k, vardiya === 'baska' ? baska : o.durum().tamGun[0]!);
    return { id: k, ad };
  };
  const vardiyaVer = (kisiId: number, vardiyaId: number) => sahip().sorgu(
    'INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2) ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id', [kisiId, vardiyaId]);
  const is = async (kaynak: AdimGirdisi['kaynak'], ek: Partial<AdimGirdisi> = {}): Promise<number> =>
    (await o.isEmirleriAc([o.yeniAdim({ kaynak, ayarSuresiDk: 0, birimSureDk: 2, ...ek })]))[0]!;
  // Rota onayı süreyi ister; süresi boş adım eski emirlerde ve emre özel düzeltmede vardır.
  const suresiz = async (isEmriId: number): Promise<void> => {
    await sahip().sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
    await sahip().sorgu(`WITH i AS (UPDATE uretim_emirleri_is_emri SET birim_sure_dk = NULL WHERE id = $1 RETURNING uretim_emri_id, op_no)
    UPDATE rota_adimi a SET birim_sure_dk = NULL FROM i, uretim_emri e WHERE e.id = i.uretim_emri_id AND a.revizyon_id = e.kaynak_rota_revizyonu_id AND a.op_no = i.op_no`, [isEmriId]);
    await sahip().sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
  };
  // Dört okuma birden; adımı yerleştiren yerde neden null'dır.
  const oku = async (cerez = o.c.planlama) => {
    const m = await o.tamam<MotorYerlesimiCevabi>(cerez, 'GET', '/plan/motor-yerlesimi');
    const p = await o.planOku(undefined, cerez);
    const l = await o.tamam<PlanlanabilirlikCevabi>(cerez, 'GET', '/plan/planlanabilirlik');
    const a = await o.tamam<AdimNedenleriCevabi>(cerez, 'GET', '/plan/adim-nedenleri');
    const sade = (x: Neden | undefined) => (x === undefined ? null : { kod: x.nedenKodu, metin: x.neden, hedef: x.hedef ?? null });
    return (isEmriId: number) => {
      const y = [...p.yerlesmemis, ...p.yerlesimler].find((x) => x.isEmriId === isEmriId)!;
      const adim = l.emirler.find((e) => e.emirNo === y.emirNo)?.adimlar.find((x) => x.opNo === y.opNo);
      const eksik = adim?.kontroller.find((k) => k.durum === 'eksik');
      return {
        motor: sade(m.yerlesmeyen.find((x) => x.isEmriId === isEmriId)),
        plan: sade(p.yerlesmemis.find((x) => x.isEmriId === isEmriId)),
        liste: eksik === undefined ? null : { kod: eksik.kod, metin: eksik.metin, hedef: eksik.hedef },
        yeni: sade(a.adimlar.find((x) => x.emirNo === y.emirNo && x.opNo === y.opNo)),
      };
    };
  };
  return { sahip, id, merkez, istasyon, makine, kisi, vardiyaVer, is, suresiz, oku };
}
export const dortYerde = (x: unknown) => ({ motor: x, plan: x, liste: x, yeni: x });
// Kendi eksiği kalmayan adımı motor yerleştirir; canlıya alınana kadar canlı plan onu yalnız "henüz yazılmadı" diye söyler.
export const YERLESIR = { motor: null, plan: { kod: 'bilinmiyor', metin: 'Bu plana henüz yazılmadı; planı güncelleyip canlıya alın.', hedef: null }, liste: null, yeni: null };
