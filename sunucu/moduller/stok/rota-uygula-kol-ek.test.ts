import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import { AYNI, rotaUygulaOrtami, type RotaAdimi, SURE } from './rota-uygula-ortak.test.ts';

// 5540: rota, katılmış kolu olan emre uygulanır (Test bakışının ekleri). Ölçü: iş biter, 9 ürün girer, eksi satır ve ayrılan kalmaz.
const GOCLER = fileURLToPath(new URL('../../gocler/', import.meta.url));
const DORT: RotaAdimi[] = [{ ad: 'Adım 10', ham: 5 }, { ad: 'Adım 20' }, { ad: 'Adım 30' }, { ad: 'Adım 40' }];
const YENI: RotaAdimi = { ad: 'Yeni' };
for (const lot of [false, true]) describe(`5540: katılmış kolu olan emre rota uygulanır (lot akışı ${lot ? 'açık' : 'kapalı'}, gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  const t = rotaUygulaOrtami(fasonOrtami(lot ? 'rotakolekilot' : 'rotakoleki'));
  const { adimRevizyonlari, bitir, denkMi, guncelle, haller, istek, kolAyir, kur, makineVer, o, say, sayimYaz, sonunaKadar, surum, uygula, yeniRota } = t;
  before(async () => { if (lot) await t.lotAkisiAc(t.yonetici()); });
  const bitti = async (k: Dizi): Promise<void> => {
    await sonunaKadar(k.id);
    await denkMi(k);
    assert.equal(await t.emirDurumu(k.id), 'bitti');
    assert.equal(await t.urunStogu(k.id), 9);
  };
  const ret = async (k: Dizi, rota: RotaAdimi[], op: number, sonraki: number): Promise<void> => {
    await yeniRota(k, rota);
    const c = await uygula(k.id);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.equal(c.govde.mesaj, `OP ${op}: katılmış kolun 3 parçası sonraki adımı (OP ${sonraki}) bekliyor; yeni rota bu sırayı değiştiriyor. Emri bu rotayla bitirin.`);
  };
  // Kol OP 20 ve OP 30'u sayıp OP 40'ta katılmıştır; emrin ikisi de bekler.
  const ikiAdimli = async (): Promise<Dizi> => {
    const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] });
    await say(k.id, 9);
    const kol = await kolAyir(k.id, 2, 3, 40);
    await say(kol, 3);
    await say(kol, 3);
    return k;
  };

  test('kol iki adım ilerlemişse geçtiği adımın ardına adım girebilir; durduğu adımın ardına giremez', async () => {
    const k = await ikiAdimli();
    await guncelle(k, [DORT[0]!, DORT[1]!, YENI, DORT[2]!, DORT[3]!]);
    for (let i = 0; i < 3; i += 1) await say(k.id, 6);
    assert.deepEqual(await haller(k.ham), { 'Adım 30/A': 45 });
    await bitti(k);
    const m = await ikiAdimli();
    await ret(m, [DORT[0]!, DORT[1]!, DORT[2]!, YENI, DORT[3]!], 30, 40);
    for (let i = 0; i < 2; i += 1) await say(m.id, 6);
    await bitti(m);
  });

  test('kolun parçası fasondan döndüyse de sayılmıştır', async () => {
    for (const arada of [false, true]) {
      const x = await t.isKur();
      await say(x.k.id, 9);
      const y = { ...x, isEmriId: await t.adimi(await kolAyir(x.k.id, 2, 3), 20) };
      await t.gidis(y, 3);
      await t.donusYazildi(y, 3);
      assert.equal(await t.tamamla(y), 200);
      const rota: RotaAdimi[] = [AYNI[0]!, { ad: 'Adım 20', fason: x.firma }, { ad: 'Adım 30', sure: 2 }];
      if (arada) await ret(x.k, [rota[0]!, rota[1]!, YENI, rota[2]!], 20, 30);
      else await guncelle(x.k, rota);
      await t.gidis(x, 6);
      await t.donusYazildi(x, 6);
      assert.equal(await t.tamamla(x), 200);
      assert.deepEqual(await haller(x.k.ham), { 'Adım 20/A': 45 });
      await t.istasyonaAl(x);
      await bitti(x.k);
    }
  });

  test('kol, sayımdan sonra rework görüp katıldıysa parçası son rota adımında bekler', async () => {
    const tip = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'EP-T'"))!.id;
    for (const arada of [false, true]) {
      const k = await kur();
      await say(k.id, 9);
      const makine = (await o().sahip.tek<{ m: number }>('SELECT min(makine_id) AS m FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [k.id]))!.m;
      const c = await istek<{ altEmirId: number }>('planlama', 'POST', `/adimli-emirler/${k.id}/bol`, {
        adimSira: 2, adet: 3, birlesmeOpNo: 30, surum: await surum(k.id),
        ekAdimlar: [{ oncekiOpNo: 20, opNo: 22, tur: 'rework', ad: 'Rework', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: null }],
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await makineVer(c.govde.altEmirId);
      for (let i = 0; i < 2; i += 1) await say(c.govde.altEmirId, 3);
      if (arada) await ret(k, [AYNI[0]!, AYNI[1]!, YENI, AYNI[2]!], 20, 30);
      else await guncelle(k, SURE);
      await say(k.id, 6);
      await bitti(k);
    }
  });

  test('kolun durduğu adım da ardı da bitmişse rota değişebilir', async () => {
    for (const rota of [[DORT[0]!, DORT[2]!, { ...DORT[3]!, sure: 3 }], [DORT[0]!, DORT[1]!, DORT[2]!, YENI, DORT[3]!]]) {
      const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] });
      await say(k.id, 9);
      await say(await kolAyir(k.id, 2, 3), 3);
      await say(k.id, 6);
      await say(k.id, 9);
      await guncelle(k, rota);
      await bitti(k);
    }
  });

  if (!lot) test('dolum: kol katılmış, emrin aynı adımı başlamış ama sayılmamışsa da dolar', async () => {
    const k = await kur();
    await say(k.id, 9);
    await say(await kolAyir(k.id, 2, 3), 3);
    await guncelle(k);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), k.id));
    const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-kol-eki-'));
    try {
      const hepsi = (await readdir(GOCLER)).filter((ad) => ad.endsWith('.sql')).sort();
      const sira = hepsi.findIndex((ad) => ad.endsWith('_uretim_emirleri_statu_revizyonu.sql'));
      for (const ad of hepsi.slice(0, sira + 1)) await copyFile(join(GOCLER, ad), join(klasor, ad));
      await o().sahip.sorgu('ALTER TABLE uretim_emirleri_is_emri DROP COLUMN statu_revizyonu_id');
      await o().sahip.sorgu('DELETE FROM goc_kaydi WHERE ad >= $1', [hepsi[sira]]);
      await gocleriUygula(o().ayar, klasor, { sema: o().sema });
    } finally { await rm(klasor, { recursive: true, force: true }); }
    assert.deepEqual(await adimRevizyonlari(k.id), { 10: 'A', 20: 'A', 30: null });
    await sayimYaz(k.id, 6);
    await bitir(k.id);
    await bitti(k);
  });
});
