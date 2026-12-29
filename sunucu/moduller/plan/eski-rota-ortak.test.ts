import assert from 'node:assert/strict';
import type { MotorYerlesimiCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { AdimGirdisi, KomutCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { planTestOrtami } from './plan-ortak.test.ts';

type Ortam = ReturnType<typeof planTestOrtami>;
export type Yer = { is: string; makine: string; bas: number; dk: number };
export type Degisim = 'ortaya' | 'basa' | 'ilk-cikti' | 'orta-cikti' | 'sira' | 'malzeme';
export const DEGISIMLER: readonly Degisim[] = ['ortaya', 'basa', 'ilk-cikti', 'orta-cikti', 'sira', 'malzeme'];

// Rotası sonradan değişen emrin testleri (5528). Kendi testi yoktur. Ürünün rotası gerçek uçlarla değişir (taslak, onay, yürürlük); emrin planı
// değişiklikten önce ve sonra okunur. A makinesinde üç adım: adet başına 6, 12, 18 dakika; süre farkı adımın karışmasını gösterir.
export function eskiRotaAraci(o: Ortam) {
  const { c, tamam, istek } = o;
  const sahip = () => o.durum().ortam!.sahip;
  const adim = (makine: 'A' | 'B', dk: number, ek: Partial<AdimGirdisi> = {}): AdimGirdisi =>
    o.yeniAdim({ kaynak: { tur: 'makine', id: makine === 'A' ? o.durum().makineA : o.durum().makineB }, ayarSuresiDk: 0, birimSureDk: dk, ...ek });
  const ucAdim = (): AdimGirdisi[] => [adim('A', 6), adim('A', 12, { bilesenler: [] }), adim('A', 18, { bilesenler: [] })];
  const urunAc = async (adimlar = ucAdim(), tur: 'mamul' | 'yarimamul' = 'mamul') => {
    const urun = await o.kartAc(tur);
    return { urun, rev: await o.yururlugeAlinmisRota(urun, adimlar) };
  };
  const emirAc = async (rev: number, ek: Record<string, unknown> = {}): Promise<{ emir: number; isler: number[] }> => {
    const { isEmriIdleri } = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${String(rev)}/emre-kopyala`, { projeId: o.durum().denemeProjeId, adet: 10, teslim: null, ...ek });
    const { id } = (await sahip().tek<{ id: number }>('SELECT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriIdleri[0]]))!;
    return { emir: id, isler: isEmriIdleri };
  };
  const revizyonAc = async (urun: number, rev: number, kur: (eski: AdimGirdisi[]) => AdimGirdisi[]): Promise<number> => {
    const { id } = (await o.taslakAc(urun, { tur: 'revizyon', revizyonId: rev })).json<KomutCevabi>();
    const a = await o.ayrinti(id);
    const k = await o.kaydet(id, a.revizyon.surum, kur(a.adimlar.map(o.govdeye)));
    assert.equal(k.statusCode, 200, k.body);
    const g = await o.komut(id, 'onaya-gonder', { surum: k.json<KomutCevabi>().surum }, c.planlama);
    const y = await o.komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
    assert.equal(y.statusCode, 200, y.body);
    return id;
  };
  // Yeni adım numarasız gelir; ham malzeme her rotada ilk adımdadır. Yeni rotanın süreleri de başkadır.
  const degistir = (urun: number, rev: number, d: Degisim): Promise<number> => revizyonAc(urun, rev, (e) => {
    const ham = e[0]!.bilesenler, yeni = { ...adim('B', 30, { bilesenler: [] }), opNo: null } as AdimGirdisi;
    const [a, b, s] = e as [AdimGirdisi, AdimGirdisi, AdimGirdisi];
    const l = { ortaya: [a, yeni, b, s], basa: [yeni, a, b, s], 'ilk-cikti': [b, s], 'orta-cikti': [a, s], sira: [b, a, s], malzeme: [a, b, s] }[d];
    return l.map((x, n) => ({ ...x, birimSureDk: d === 'malzeme' ? x.birimSureDk : Number(x.birimSureDk) + 1, bilesenler: n === 0 ? ham.map((h) => ({ ...h, miktar: d === 'malzeme' ? 2 : h.miktar })) : [] }));
  });
  const guncelle = async (emir: number) => {
    const r = await istek(c.planlama, 'POST', `/rota/emirler/${String(emir)}/yururlukteki-rotayi-uygula`, {});
    assert.equal(r.statusCode, 200, r.body);
    return r.json<{ degisenler: string[] }>().degisenler;
  };
  const surum = async (emir: number) => (await sahip().tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [emir]))!.s;
  const emreYaz = async (emir: number, yol: string, govde: Record<string, unknown>) => {
    const r = await istek(c.planlama, 'POST', `/adimli-emirler/${String(emir)}/${yol}`, { ...govde, surum: await surum(emir) });
    assert.equal(r.statusCode, 200, r.body);
  };
  const bitir = (emir: number, op: number) => sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 10, baslama = now() - interval '2 hours', bitis = now() - interval '1 hour' WHERE uretim_emri_id = $1 AND op_no = $2", [emir, op]);
  const baslat = (emir: number, op: number) => sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE uretim_emri_id = $1 AND op_no = $2", [emir, op]);
  const kapat = () => sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 10, baslama = coalesce(baslama, now()), bitis = now() WHERE durum <> 'tamam'");
  // Motorun yerleşimi: verilen emirlerin işleri "emir sırası.op"; saat ilk işin başından dakika.
  const oku = async (emirler: readonly number[]): Promise<{ yerler: Yer[]; yersiz: string[] }> => {
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    const l = await sahip().sorgu<{ id: number; op_no: number; e: number }>('SELECT id, op_no, uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE uretim_emri_id = ANY($1::int[])', [emirler]);
    const ad = new Map(l.map((x) => [x.id, `${String(emirler.indexOf(x.e))}.${String(x.op_no)}`]));
    const yer = m.yerlesimler.filter((y) => ad.has(y.isEmriId));
    const t0 = Math.min(...yer.map((y) => Date.parse(y.baslangic)));
    const yerler = yer.map((y) => ({
      is: ad.get(y.isEmriId)!, makine: y.kaynak.id === o.durum().makineA ? 'A' : 'B', bas: Math.round((Date.parse(y.baslangic) - t0) / 60_000), dk: Math.round((Date.parse(y.bitis) - Date.parse(y.baslangic)) / 60_000),
    })).sort((x, y) => x.bas - y.bas || x.is.localeCompare(y.is));
    return { yerler, yersiz: m.yerlesmeyen.filter((y) => ad.has(y.isEmriId)).map((y) => `${ad.get(y.isEmriId)!}: ${y.neden}`) };
  };
  const kisa = (l: readonly Yer[]) => l.map((y) => `${y.is} ${y.makine} ${String(y.bas)}+${String(y.dk)}`);
  return { sahip, adim, ucAdim, urunAc, emirAc, revizyonAc, degistir, guncelle, emreYaz, bitir, baslat, kapat, oku, kisa };
}
