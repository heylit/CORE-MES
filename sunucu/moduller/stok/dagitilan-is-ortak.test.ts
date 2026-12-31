// 5476 ve 5720'nin ortak kurulumu: OP 10'u bitmiş, bir bölümü kararını bekleyen iş partilere dağıtılır; partiler OP 20 ve OP 30'u kendileri yapar.
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { before } from 'node:test';
import { emirBitir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// describe içinde bir kez çağrılır.
export function dagitilanIsOrtami(onek: string) {
  const t = urunHesabiOrtami(onek);
  // Karar beklerken bitirme yalnız bu ayarla ve operatör terminalinden olur.
  before(() => t.ayarla('uretim-emirleri.terminal-ilk-parca-bitirme', 'gec'));
  const bitirBekleyerek = async (e: Emir, op: number): Promise<void> => {
    const kisi = await t.kisi('operator'), isEmri = await t.isEmriNo(e.id, op);
    await t.tx((db) => operatorTerminaliyle(db, () => emirBitir(db, kisi, e.id, undefined, undefined, isEmri)));
  };
  const partisi = async (e: Emir, id: number): Promise<Emir> => {
    for (const op of [20, 30]) await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $3, istasyon_id = $4 WHERE uretim_emri_id = $1 AND op_no = $2 AND fason_firma_id IS NULL', [id, op, await t.makineEkle(e.ist.id), e.ist.id]);
    return { ...e, id };
  };
  const dagit = async (e: Emir, adetler: readonly number[]): Promise<Emir[]> => {
    const c = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await t.surumu(e.id), partiler: adetler.map((adet) => ({ adet })) }));
    const l: Emir[] = [];
    for (const id of c.altEmirIdleri) l.push(await partisi(e, id));
    return l;
  };
  // OP 10'u sayılmış ve bitmiş iş.
  const sayilan = async (olaylar = '10+26 10?9', g: BasIsi = {}): Promise<Emir> => {
    const e = await t.ac({ baslat: 10, ...g });
    await t.yurut(e, olaylar);
    await bitirBekleyerek(e, 10);
    return e;
  };
  // 35 parçanın 26'sı sağlam, 9'u kararını bekler; olaylar dağıtmadan önce olur.
  const kur = async (adetler: readonly number[], g: BasIsi & { olaylar?: string } = {}): Promise<{ e: Emir; p: Emir[] }> => {
    const { olaylar, ...is } = g, e = await sayilan(`10+26 10?9${olaylar === undefined ? '' : ` ${olaylar}`}`, is);
    return { e, p: await dagit(e, adetler) };
  };
  // Kol OP 20'den ayrılır; birlesmeOpNo null: ayrı ilerler, işe katılmaz.
  const bol = async (e: Emir, adet: number, birlesmeOpNo: 30 | null): Promise<Emir> => {
    const { altEmirId } = await t.olur(t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet, birlesmeOpNo: 30, surum: await t.surumu(e.id) }));
    if (birlesmeOpNo === null) await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(altEmirId)}/birlesme-plani`, { birlesmeOpNo, surum: await t.surumu(altEmirId) }));
    await partisi(e, e.id);
    return partisi(e, altEmirId);
  };
  // Partinin sayımı; ilk sayımda operasyon başlatılır.
  const baslayan = new Set<string>();
  const say = async (p: Emir, op: number, adet: number): Promise<string> => {
    const k = `${String(p.id)}:${String(op)}`;
    if (!baslayan.has(k)) await t.adimaBasla(p, op);
    baslayan.add(k);
    return await t.adimaSay(p, op, adet) ?? '';
  };
  // İki operasyonu da sayar.
  const yap = async (p: Emir, adet: number): Promise<void> => { await say(p, 20, adet); await say(p, 30, adet); };
  const urunleri = async (l: readonly Emir[]): Promise<number[][]> => { const s: number[][] = []; for (const p of l) s.push(await t.urunu(p)); return s; };
  // Ara operasyonda partilere ayrılmış parça.
  const ayrilanlar = async (l: readonly Emir[], op = 10): Promise<number[]> => {
    const s = await t.o().vt.sorgu<{ e: number; m: number }>('SELECT uretim_emri_id::int AS e, sum(miktar)::float AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = $2 GROUP BY 1', [t.yer.hm, t.statu.get(op)!]);
    return l.map((p) => s.find((x) => x.e === p.id)?.m ?? 0);
  };
  // Partilerin ürünü toplam: [serbest, şartlı, bekleyen, red].
  const urunToplami = async (p: readonly Emir[]): Promise<number[]> => {
    const s = await t.o().vt.sorgu<{ q: string; m: number }>(
      `SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti x ON x.id = b.parti_id
        WHERE x.uretim_emri_id = ANY($1::int[]) AND b.malzeme_id <> $2 GROUP BY 1`, [p.map((x) => x.id), t.yer.hm]);
    return ['serbest', 'sartli', 'karar_bekliyor', 'red'].map((q) => s.find((x) => x.q === q)?.m ?? 0);
  };
  // Partiler dağıtıldıktan sonra 9 parça reddedilir, OP 10'dayken bir bölümü şartlı, bir bölümü şartsız kabul edilir.
  const kabulluKur = async (adetler: readonly number[], g: BasIsi & { sartli: number; serbest?: number }): Promise<{ e: Emir; p: Emir[] }> => {
    const { sartli, serbest = 0, ...is } = g, k = await kur(adetler, is);
    await t.yurut(k.e, '10ret');
    for (const [hedef, adet] of [['serbest', serbest], ['sartli', sartli]] as const) if (adet > 0) assert.equal(await t.araCevir(k.e, 10, hedef, adet, 'red'), adet);
    return k;
  };
  return { ...t, ayrilanlar, bitirBekleyerek, bol, dagit, kabulluKur, kur, partisi, say, sayilan, urunleri, urunToplami, yap };
}
