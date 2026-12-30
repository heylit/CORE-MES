import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { BitisEksigi, SayarakBitirCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5479: önceki operasyon, sonrakinin aldığından az sayımla bitirilirken terminal eksik adedi sorar; "Evet" sayımı ve bitişi birlikte yazar.
// İş 9 parçadır (parça başına 5 kg). Veriler uydurmadır.
export function sayarakBitirOrtami(sema: string, lotlu: boolean) {
  const t = bolunenKararOrtami(sema, lotlu);
  const s = () => t.o().sahip;
  const adimId = async (e: number, op: number): Promise<number> => (await s().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
  const isAc = async (r: Rota): Promise<Is> => { const x = await t.isAc(r, 'terminal'); return x; };
  // op operasyonu fasonda olan düz iş.
  const fasonluAc = async (op: number): Promise<{ id: number; ham: number }> => {
    const firma = (await s().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason', 'tedarikci', $1, true) RETURNING id", [t.yonetici()]))!.id;
    await s().sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Nokta', 'fason', 40.1, 29.1, $1)", [firma]);
    t.kanalSec('ret');
    const x = await t.kur({ stok: '45', adimlar: DUZ.adimlar, fasonFirma: firma, fasonOp: op });
    t.kanalSec('terminal');
    return x;
  };
  // Operasyon planda, aynı istasyondaki iki makineye bölünür; payların terminal kaydındaki yeri döner.
  const ikiPay = async (e: number, op: number, adetler: readonly number[]): Promise<{ machine: string; mc: string }[]> => {
    const a = (await s().tek<{ id: number; ist: number; kod: string }>('SELECT i.id, i.istasyon_id AS ist, k.kod FROM uretim_emirleri_is_emri i JOIN istasyon k ON k.id = i.istasyon_id WHERE i.uretim_emri_id = $1 AND i.op_no = $2', [e, op]))!;
    const yerler: { machine: string; mc: string }[] = [];
    for (const [i, adet] of adetler.entries()) {
      const mc = `EP-PAY-${String(a.id)}-${String(i + 1)}`;
      const m = (await s().tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Deneme tezgah', $2) RETURNING id", [mc, a.ist]))!.id;
      if (i === 0) await s().sorgu("INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '1 hour', $3)", [a.id, m, t.yonetici()]);
      await s().sorgu("INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, $3, $4, now(), now() + interval '1 hour')", [a.id, i + 1, adet, m]);
      await belge(`tmi-ie-${String(a.id)}-p${String(i + 1)}`);
      yerler.push({ machine: a.kod, mc });
    }
    return yerler;
  };
  const baslat = async (e: number, op: number): Promise<void> => {
    const id = await adimId(e, op);
    await s().sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = NULL WHERE id = $1 AND durum = 'bekliyor'", [id]);
    await t.makineVer(e);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, id));
  };
  const neden = async (): Promise<number> => (await s().tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'EP-H'"))!.id;
  const say = async (e: number, op: number, adet: number, tur: 'saglam' | 'hurda' = 'saglam'): Promise<void> => {
    const id = await adimId(e, op);
    await t.yolla(async (db) => emirSayim(db, t.kim('operator'), e, { tur, adet, ...(tur === 'hurda' ? { hurdaNedeniId: await neden() } : {}) }, { isEmriId: id, ilkParca: 'gerekmez' }));
  };
  // Adet sıfırsa operasyon yalnız başlar.
  const baslaSay = async (e: number, op: number, adet: number): Promise<void> => { await baslat(e, op); if (adet > 0) await say(e, op, adet); };
  const bitir = async (e: number, op: number): Promise<string | null> => { const id = await adimId(e, op); return (await t.yolla((db) => emirBitir(db, t.kim('operator'), e, undefined, undefined, id))).uyari; };
  const geriAl = async (e: number, op: number) =>
    t.istek<{ mesaj?: string }>('operator', 'POST', `/adimli-emirler/${String(e)}/is-emirleri/${String(await adimId(e, op))}/bitisi-geri-al`, {});
  const yenidenAc = async (e: number, op: number): Promise<void> => {
    const c = await geriAl(e, op);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const belge = async (kimlik: string): Promise<string> => {
    await s().sorgu("INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) VALUES ('pkgs', $1, $2::jsonb, 1, $3) ON CONFLICT DO NOTHING",
      [kimlik, JSON.stringify({ id: kimlik, status: 'published', version: 1, publishedAt: 1764500000000 }), t.kim('operator').id]);
    return kimlik;
  };
  const paket = async (e: number, op: number): Promise<string> => belge(`tmi-ie-${String(await adimId(e, op))}`);
  const eksik = async (e: number, op: number): Promise<BitisEksigi | null> => {
    const c = await t.istek<{ eksik: BitisEksigi | null }>('operator', 'GET', `/arkon/bitis-eksigi?paket=${await paket(e, op)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.eksik;
  };
  const kayitlar = async (e: number, op: number, adet: number) => {
    const pkgId = await paket(e, op);
    const machine = (await s().tek<{ kod: string }>('SELECT k.kod FROM istasyon k JOIN uretim_emirleri_is_emri i ON i.istasyon_id = k.id WHERE i.id = $1', [await adimId(e, op)]))!.kod;
    const ortak = { at: Date.now(), pkgId, machine };
    return { sayim: { cid: randomUUID(), kind: 'good', delta: adet, toplu: true, state: 'running', ...ortak }, bitis: { cid: randomUUID(), state: 'done', ...ortak }, adet, kaynak: 'orn' };
  };
  const yolla = (g: { sayim: object; bitis: object; adet: number; kaynak: string }) => t.istek<SayarakBitirCevabi & { mesaj?: string }>('operator', 'POST', '/arkon/sayarak-bitir', g);
  const sayarakBitir = async (e: number, op: number, adet: number) => yolla(await kayitlar(e, op, adet));
  const evet = async (e: number, op: number, adet: number): Promise<void> => {
    const c = await sayarakBitir(e, op, adet);
    assert.deepEqual([c.durum, c.govde.sonuc], [200, 'yazildi'], JSON.stringify(c.govde));
  };
  const hal = async (e: number, op: number): Promise<{ durum: string; saglam: number }> => (await s().tek<{ durum: string; saglam: number }>(
    `SELECT i.durum, COALESCE((SELECT sum(adet) FROM uretim_sayimi WHERE is_emri_id = i.id AND tur = 'saglam'), 0)::int AS saglam FROM uretim_emirleri_is_emri i WHERE i.id = $1`, [await adimId(e, op)]))!;
  const eksiler = async (x: Is): Promise<number> => (await s().tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.ham]))!.n;
  return { ...t, terminalden: t.yolla, s, adimId, isAc, fasonluAc, ikiPay, baslat, say, baslaSay, bitir, geriAl, yenidenAc, eksik, paket, kayitlar, yolla, sayarakBitir, evet, hal, eksiler };
}
