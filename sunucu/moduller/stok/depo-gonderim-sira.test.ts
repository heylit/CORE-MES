import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Cevap } from './fason-iki-adim-ortak.test.ts';
import { depoGonderimOrtami } from './depo-gonderim-ortak.test.ts';

// 5416: gönderim, plan, taşıma ve geri alma rastgele sırayla karışır. Kendi dosyasındadır: tek başına öteki gönderim testlerinden uzun sürer. Veriler uydurmadır.
describe('depodan gönderim, rastgele sıra (gerçek PostgreSQL)', () => {
  const { o, istek, bakiye, fasonYuku, urunYuku, bugun, gonder, geriAl, bosIs, planOku, planKomutu, yeniArac, degerler } = depoGonderimOrtami();
  let sofor = 0;
  before(() => { ({ sofor } = degerler()); });

  test('30 rastgele sıra: bırak, plana al, onayla, onayı kaldır, taşıma değiştir, gönder, araçla gönder, geri al; parça ne kaybolur ne çoğalır, tek Gönder satırındadır, boş iş kalmaz', async () => {
    let tohum = 5416, araclaGiden = 0;
    const zar = (n: number): number => { tohum = (tohum * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor(tohum / 65_536) % n; };
    for (const kur of [fasonYuku, urunYuku]) {
      const y = await kur(8);
      const kendi = await yeniArac();
      const yolda = () => (y.isEmriId === null ? bakiye('k.tur', 'yolda', y.emirId!) : Promise.resolve(0));
      const kalemler = () => o().sahip.sorgu<{ id: number; is: number | null; cikti: boolean; gun: string | null; birakildi: boolean }>(
        `SELECT b.id, b.is_id AS "is", b.depo_zamani IS NOT NULL AS cikti, i.tarih::text AS gun, b.serbest_zamani IS NOT NULL AS birakildi
           FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id WHERE b.uretim_emri_id = $1 AND b.yon = 'gidis' AND b.kaldirildi IS NULL ORDER BY b.id`, [y.emirId]);
      const iz: string[] = [];
      for (let adim = 0; adim < 45; adim += 1) {
        const l = await kalemler();
        const k = l[zar(Math.max(l.length, 1))];
        const tasima = zar(2) === 0 ? 'biz' as const : 'firma' as const;
        const acik = (await y.satirlar()).find((s) => s.eylemler.some((e) => e.anahtar === 'fasona-gonder' || e.anahtar === 'sevkiyata-birak'));
        const eylem = zar(10);
        let c: Cevap = { durum: 0, govde: null };
        if (eylem <= 1 && acik !== undefined) c = await gonder({ birak: acik.birak!, tasima, ...(eylem === 0 ? { eylem: 'plana-birak', tasima: 'biz' } : { adet: 1 + zar(Number(acik.miktar)) }) });
        else if (k === undefined) continue;
        else if (eylem === 2) c = await istek('yonetici', 'POST', '/sevkiyat/tum-isler/plana-al', { anahtarlar: [`kalem:${String(k.id)}`], tarih: bugun() });
        else if (eylem === 3 && k.is !== null) c = await istek('yonetici', 'POST', `/sevkiyat/planlar/${bugun()}/araca-ver`, { anahtarlar: [], isIdleri: [k.is], aracId: kendi, amac: 'sure', surum: (await planOku(bugun())).surum });
        else if (eylem === 4) {
          await o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET sofor_kisi_id = $1 WHERE arac_id = $2 AND onaylandi IS NULL', [sofor, kendi]);
          c = await planKomutu(bugun(), zar(2) === 0 ? 'onayla' : 'onayi-kaldir', kendi);
        } else if (eylem === 5) c = await istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(k.id)}/tasima`, { tasima });
        else if (eylem === 6 || (eylem === 9 && k.cikti)) c = await geriAl(k.id);
        else if (eylem === 8) c = await istek('yonetici', 'POST', '/stok/depo-gonderim/aracla', {
          tarih: bugun(), aracId: kendi, soforKisiId: sofor, cikisSaati: null, surum: (await planOku(bugun())).surum, yeniSefer: false,
          satirlar: [acik !== undefined && zar(2) === 0 ? { birak: acik.birak, gorulenIsId: null, adet: 1 + zar(Number(acik.miktar)) } : { kalemId: k.id, gorulenIsId: k.is, adet: 1 + zar(4) }],
        });
        else c = await gonder({ kalemId: k.id, gorulenIsId: k.is, tasima, adet: 1 + zar(4) });
        iz.push(`${String(eylem)}/${tasima}/${String(k?.id)}:${String(c.durum)}`);
        const not = `${iz.slice(-6).join(' ')} ${JSON.stringify(c.govde)}`;
        assert.ok(c.durum < 500, not);
        const depoda = await y.depoda();
        assert.equal(depoda + await y.giden() + await yolda(), 8, not);
        const satirlar = await y.satirlar();
        assert.deepEqual(satirlar.filter((s) => s.eylemler.length === 0 && (s.neden ?? '') === '').map((s) => s.anahtar), [], `düğmesiz satır nedenini yazar: ${not}`);
        const gidecek = satirlar.filter((s) => s.eylemler.some((e) => ['sevk-et', 'fasona-gonder', 'sevkiyata-birak'].includes(e.anahtar)));
        assert.equal(gidecek.reduce((t, s) => t + Number(s.miktar), 0), depoda, `${not} ${JSON.stringify(gidecek.map((s) => [s.anahtar, s.miktar]))}`);
        assert.equal(await bosIs(), 0, not);
      }
      assert.ok(iz.filter((x) => x.endsWith(':200')).length >= 10, iz.join(' '));
      araclaGiden += iz.filter((x) => /^8\/.*:200$/.test(x)).length;
    }
    assert.ok(araclaGiden >= 3, `araçla gönderim ${String(araclaGiden)} kez oldu`);
  });
});
