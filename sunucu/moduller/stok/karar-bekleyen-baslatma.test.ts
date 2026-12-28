import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { calismaDevral, emirAyar, emirBaslat, emirBitir, emirDevam, emirDuraklat, katil, katilimDuraklat, makineDevral, partiKomutuReddi } from '../uretim-emirleri/disari.ts';
import * as arkon from '../arkon/sorgular.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';

const PARCA = /2 parça kalite kararı bekliyor; karar gelmeden OP \d+ başlamaz/;
const HEPSI = /9 parça kalite kararı bekliyor; karar gelmeden OP \d+ başlamaz/;
const SONRAKI = /Bütün parça kalite kararı bekliyor; karar gelmeden OP 30 başlamaz/;

describe('5458 kalite kararı bekleyen parçanın adımı başlamaz (gerçek PostgreSQL)', () => {
  const t = kararBekleyenOrtami('stok_karar_bekleyen_baslatma');
  const { o, kim, tx, yolla } = t;
  // Terminalin ekranı işi HTTP'den başlatır; paket yayınlı olmalıdır.
  const terminaldenBaslat = async (isEmriId: number) => {
    const ist = (await o().sahip.tek<{ kod: string }>('SELECT s.kod FROM istasyon s JOIN uretim_emirleri_is_emri i ON i.istasyon_id = s.id WHERE i.id = $1', [isEmriId]))!.kod;
    const paket = `tmi-ie-${String(isEmriId)}`;
    if ((await o().sahip.sorgu('SELECT 1 FROM arkon_belge WHERE depo = $1 AND kimlik = $2', ['pkgs', paket])).length === 0) {
      await tx((db) => arkon.belgeYaz(db, 'pkgs', paket, { id: paket, status: 'published', version: 1, publishedAt: 1764500000000 }, 1, kim('operator').id));
    }
    return t.istek<{ mesaj?: string }>('operator', 'POST', '/arkon/kayitlar/events/ekle', { satirlar: [{ cid: randomUUID(), at: Date.now(), pkgId: paket, state: 'running', machine: ist }], kaynak: 'orn' });
  };

  test('K1: bir kısmı hatalı: rework ve tekrar adımı terminalden, komuttan, hazırlıktan başlamaz; kararla başlar', async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.reddeder(k, () => terminaldenBaslat(tekrar.id), PARCA);
    for (const a of [tekrar, await t.rework(h)]) {
      await t.reddeder(k, () => t.baslat(h.kol, a.id), PARCA);
      await t.reddeder(k, () => yolla((db) => emirAyar(db, kim('operator'), h.kol, undefined, a.id)), PARCA);
      assert.match((await tx((db) => partiKomutuReddi(db, a.id, 'baslat'))) ?? '', PARCA);
    }
    await t.karar(h, 'rework');
    await t.sonunaKadar(h.kol, 2);
    await t.sonunaKadar(k.id, 9);
    await t.bitti(k, 9);
  });

  test('K1: başka işin çalıştığı makinede devralma öteki işi durdurmadan reddedilir', async () => {
    const { k, h, tekrar } = await t.kismi();
    const baska = await t.kur();
    await t.makineVer(baska.id);
    const op10 = await t.adim(baska.id, (a) => a.op === 10);
    await t.baslat(baska.id, op10.id);
    const kullanim = (await o().sahip.tek<{ id: number; m: number }>('SELECT id, makine_id AS m FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND bitis IS NULL', [op10.id]))!;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri t SET makine_id = b.makine_id, istasyon_id = b.istasyon_id FROM uretim_emirleri_is_emri b WHERE t.id = $1 AND b.id = $2', [tekrar.id, op10.id]);
    await t.reddeder(k, () => yolla((db) => makineDevral(db, kim('operator'), h.kol, kullanim.id, undefined, tekrar.id)), PARCA);
    assert.equal((await t.adimlar(baska.id)).find((a) => a.op === 10)!.durum, 'calisiyor');
  });

  test('K2, K14: hepsi hatalı: rework, tekrar ve sonraki operasyon başlamaz; kabulde sonraki başlar, hurdada ürün girmez', async () => {
    const { k, h, tekrar, sonraki } = await t.hepsi();
    await t.reddeder(k, () => t.baslat(k.id, tekrar.id), HEPSI);
    await t.reddeder(k, async () => t.baslat(k.id, (await t.rework(h)).id), HEPSI);
    await t.reddeder(k, () => t.baslat(k.id, sonraki.id), SONRAKI);
    await t.reddeder(k, () => terminaldenBaslat(sonraki.id), SONRAKI);
    await t.karar(h, 'kabul');
    await t.sonunaKadar(k.id, 9);
    await t.bitti(k, 9);

    const b = await t.hepsi();
    await t.karar(b.h, 'hurda');
    await assert.rejects(t.baslat(b.k.id, b.sonraki.id), /Emir durdu/);
    assert.equal(await t.urun(b.k), 0);
    assert.equal(await t.toplam(b.k.ham), 0);
  });

  test('K9: bir kısmı hatalıyken ana işin sonraki operasyonu bu kuralla durmaz', async () => {
    const { k } = await t.kismi();
    const op30 = await t.adim(k.id, (a) => a.op === 30);
    await t.makineVer(k.id);
    const c = await tx(async (db) => { try { await emirBaslat(db, kim('operator'), k.id, undefined, undefined, op30.id); return 'başladı'; } catch (e) { return (e as Error).message; } });
    assert.doesNotMatch(c, /karar gelmeden OP 30/);
  });

  test('K4: önceden başlamış adımda devam, katılma, devralma ve artı sayım durur; duraklatma ve eksi sayım geçer', async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.eskiden(h, async () => { await t.baslat(h.kol, tekrar.id); await t.sayAdim(h.kol, tekrar.id, 1); });
    await t.reddeder(k, () => t.sayAdim(h.kol, tekrar.id, 1), /OP 20 sayılmaz/);
    await t.reddeder(k, () => t.sayAdim(h.kol, tekrar.id, 1, 'hurda'), /OP 20 sayılmaz/);
    await t.reddeder(k, () => yolla((db) => emirBitir(db, kim('yonetici'), h.kol, 2, undefined, tekrar.id)), /sayılmaz|bitmeden|bitmedi/);
    await yolla((db) => katilimDuraklat(db, kim('operator'), h.kol, undefined, tekrar.id));
    await t.reddeder(k, () => yolla((db) => katil(db, kim('operator'), h.kol, undefined, tekrar.id)), PARCA);
    await t.eskiden(h, () => yolla((db) => katil(db, kim('operator'), h.kol, undefined, tekrar.id)));
    await t.reddeder(k, () => yolla((db) => calismaDevral(db, kim('yonetici'), h.kol, undefined, tekrar.id)), PARCA);
    await t.reddeder(k, () => t.istek('operator', 'POST', `/uretim-emirleri/${h.kol}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1, isEmriId: tekrar.id }), /OP 20 sayılmaz/);
    // Vardiya değişimi: başlatmayan kişi de işi toplar, makine boşalır.
    await yolla((db) => emirDuraklat(db, kim('yonetici'), h.kol, undefined, tekrar.id));
    await t.reddeder(k, () => yolla((db) => emirDevam(db, kim('operator'), h.kol, undefined, undefined, tekrar.id)), PARCA);
    await t.sayAdim(h.kol, tekrar.id, -1);
    await t.karar(h, 'hurda');
    await t.bitirAdim(h.kol, tekrar.id);
    await t.sonunaKadar(k.id, 7);
    await t.bitti(k, 7);
  });

  test('K11: iptal edilen kaydın adımı bu kuralla durmaz', async () => {
    const { h, tekrar } = await t.kismi();
    await t.eskiden(h, async () => assert.equal(await tx((db) => partiKomutuReddi(db, tekrar.id, 'baslat')), null));
  });

  test('K20: karar beklerken tekrar operasyonunun makinesi değişir, yine başlamaz', async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.baskaIstasyona(h.kol);
    await t.reddeder(k, () => t.baslat(h.kol, tekrar.id), PARCA);
  });

  test('K23: karar ile başlatma aynı anda gelir: başlatma ya karardan sonra yazılır ya reddedilir', async () => {
    for (const karar of ['rework', 'hurda', 'rework', 'hurda', 'rework', 'hurda'] as const) {
      const { k, h, tekrar } = await t.kismi();
      const [, b] = await Promise.allSettled([t.karar(h, karar), t.baslat(h.kol, tekrar.id)]);
      if (karar === 'hurda') assert.equal(b.status, 'rejected');
      const durum = (await t.adimlar(h.kol)).find((a) => a.id === tekrar.id)?.durum;
      assert.equal(durum === 'calisiyor', b.status === 'fulfilled', JSON.stringify([durum, b.status]));
      if (b.status === 'rejected' && karar === 'rework') assert.match((b.reason as Error).message, PARCA);
      if (karar === 'hurda') { await t.sonunaKadar(k.id, 7); await t.bitti(k, 7); }
    }
  });
});
