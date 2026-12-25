import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Emir, Teslim } from './karar-eksisi-ortak.test.ts';
import { ortakLotsuzOrtami } from './ortak-lotsuz-satir-ortak.test.ts';
import { emrinStatuPayi } from './servis/rezerv-emri.ts';
import { statuTasi } from './servis/uretim.ts';

// 5048: frezede C'nin 3 lotsuz parçası durur; B kendi 3 parçasını teslim almadan orada saymıştır, satır 0 görünür. B tornadaki parçasını
// frezeye, C frezedekini depoya gönderir. Parçanın C'ye nasıl geldiği beş ayrı hâldir. Veriler uydurmadır (ORN-).
// Testleri gizli-parca (gönderme) ve gizli-parca-yollar (liste, okutma, fason, kalite) dosyalarındadır; describe içinde bir kez çağrılır.
export function gizliParcaOrtami(onek: string) {
  const t = ortakLotsuzOrtami(onek);
  const { yer, ayriMakine, basla, denge, emirAc, emirsiz, istek, kisiler, lotsuzParcali, o, olur, op10, say, statu, tx, yeniFreze } = t;
  type Cevap = { durum: number; govde: Partial<TeslimCevabi> & { mesaj?: string } };
  const yolla = (emir: number | null, miktar: number, y: { parti: number | null; ist: number; hedef: number }): Promise<Cevap> => istek('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: yer.hm, miktar: String(miktar), statuId: statu.get(10), partiId: y.parti, kaynak: { istasyonId: y.ist }, hedef: { istasyonId: y.hedef },
    uretimEmriId: emir, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
  });
  const bYolla = (b: Emir, miktar = 3): Promise<Cevap> => yolla(b.id, miktar, { parti: b.parti, ist: b.ist.id, hedef: yer.freze.id });
  const cYolla = (c: number | null, miktar = 3): Promise<Cevap> => yolla(c, miktar, { parti: null, ist: yer.freze.id, hedef: yer.depo.id });
  const oldu = async (c: Promise<Cevap>): Promise<Teslim> => { const r = await c; assert.equal(r.durum, 200, r.govde.mesaj); return r.govde.teslim!; };
  const ret = async (c: Promise<Cevap>): Promise<void> => { const r = await c; assert.ok(r.durum === 400 || r.durum === 409, `${String(r.durum)} ${r.govde.mesaj ?? ''}`); };
  const pay = async (id: number): Promise<[number, number]> => { const p = await emrinStatuPayi(o().vt, yer.hm, statu.get(10)!, id); return [Number(p.pay) / 1000, Number(p.eksi) / 1000]; };
  const eksiliB = async (adet = 3): Promise<Emir> => { const b = await emirAc(adet); await op10(b, adet); await ayriMakine(b.id); await basla(b.id); await say(b.id, adet); return b; };
  const ayir = (id: number, miktar: number) => olur(istek('yonetici', 'POST', '/stok/rezerve-et', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: id, miktar: String(miktar) }));
  const depoda = async (): Promise<number> => Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [yer.hm, yer.depo.konum, statu.get(10)]))!.m);
  // Ortak denge defter farkını ve lotlu eksiyi kendisi denetler.
  const saglam = async (): Promise<void> => { await denge(); };
  const bitir = (id: number): Promise<void> => o().sahip.tx(async (db) => {
    await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await db.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = adet WHERE id = $1", [id]);
    await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    await db.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [id]);
  });
  const ver = (eski: number, yeni: number) => olur(istek('planlama_proje', 'POST', '/stok/artan-parcalar/ver', {
    malzemeId: yer.hm, konumId: yer.freze.konum, partiId: null, statuId: statu.get(10), kaliteDurumu: 'serbest', eskiEmirId: eski, uretimEmriId: yeni, miktar: '3' }));

  const HALLER: Record<string, () => Promise<{ b: Emir; c: number }>> = {
    'V1 kendi ürettiği': async () => { const c = (await lotsuzParcali(3)).e.id; return { c, b: await eksiliB() }; },
    'V2 ayrılmış, sahibi yazılmamış': async () => { await emirsiz(3); const c = (await emirAc(3)).id; await ayir(c, 3); return { c, b: await eksiliB() }; },
    'V3 bitmiş işin, ayrılmış': async () => {
      const a = (await lotsuzParcali(3)).e.id, c = (await emirAc(3)).id;
      await bitir(a);
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 3)', [yer.hm, statu.get(10), c]);
      return { c, b: await eksiliB() };
    },
    'V4 bitmiş işin, onayla verilmiş': async () => {
      const a = (await lotsuzParcali(3)).e.id, c = (await emirAc(3)).id;
      await bitir(a);
      const b = await eksiliB();
      await ver(a, c);
      return { c, b };
    },
    'V5 V4 gibi, iş yazılmadan taşınmış': async () => {
      const a = await emirAc(3, { hamYeri: yer.depo }), c = (await emirAc(3)).id;
      await t.gonder(a, 3, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: a.ist.id } });
      await op10(a, 3);
      const lot = (await o().vt.tek<{ p: number | null }>('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar > 0', [yer.hm, a.ist.konum, statu.get(10)]))!.p;
      assert.equal(lot, null, 'A lotsuz olmalı');
      await tx((db) => statuTasi(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, partiId: null, kaynakKonumId: a.ist.konum, hedefKonumId: yer.freze.konum, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(10)!, miktar: 3000n, aciklama: 'ORN' }));
      await bitir(a.id);
      const b = await eksiliB();
      await ver(a.id, c);
      return { c, b };
    },
  };
  const kur = async (hal: string) => { await yeniFreze(); return { ...(await HALLER[hal]!()), depo: await depoda() }; };
  return { ...t, yolla, bYolla, cYolla, oldu, ret, pay, eksiliB, ayir, depoda, saglam, bitir, HALLER, kur };
}
