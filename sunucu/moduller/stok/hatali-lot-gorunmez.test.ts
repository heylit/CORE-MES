import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { hataliLotOrtami, type Kurulum, type Lot } from './hatali-lot-ortak.test.ts';
import { ayrilabilirParca, kaliteyeTeslimEt, teslimAl, teslimReddet } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 5349: -H'nin stoğu emrin kullanılacak, gidecek ya da gelecek parçası sayılmaz. Her okuma üç hâlde koşar: olduğu gibi, -H'nin satırı hiç yokken ve
// -H işaretsizken. İlk ikisi aynı olmalıdır; üçüncüsü farklı çıkmıyorsa sahne o okumayı ölçmüyordur.
describe('stok: hatalı lotun stoğu öteki okumalarda görünmez (gerçek PostgreSQL)', () => {
  const { basla, bitir, ekle, hatali, istasyon, karar, kisi, kur, o, say, tasi } = hataliLotOrtami('stok_hatali_gorunmez');

  type Yer = 'istasyon' | 'karantina' | 'raf';
  interface Sahne { x: Kurulum; konum: number; statu: number | null; kayit: number }
  type Okuma = (db: Db, s: Sahne) => Promise<unknown>;
  const KB = 'karar_bekliyor' as const;
  const depo = { turler: ['karantina', 'raf_gozu'] as const, istasyonlar: [], konumlar: [] };
  const OKUMALAR: Record<string, { yer: Yer; oku: Okuma }> = {
    'sayım düzeltmesinin emir satırları': { yer: 'istasyon', oku: (db, s) => sorgular.istasyondakiEmirBakiyeleri(db, s.konum, s.x.hm, s.x.e) },
    'fazla sağlam ve hurdanın girdisi (kalite sormadan)': { yer: 'istasyon', oku: (db, s) => sorgular.uretimGirdiKaynaklari(db, s.x.hm, s.statu, s.konum, s.x.e, false, true) },
    'dönen parçanın ve reddin satırları': { yer: 'istasyon', oku: (db, s) => sorgular.konumdakiParcaBakiyeleri(db, s.konum, s.x.hm, s.statu, ['serbest', KB, 'red']) },
    'ölçümle ayrılacak karar bekleyen parça': { yer: 'istasyon', oku: async (db, s) => ayrilabilirParca(db, {
      uretimEmriId: s.x.e, isEmriId: (await db.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [s.x.e]))!.id, kartlar: [{ refakatPartisiId: null, adet: 10 }], enCok: 10,
    }, KB) },
    'girdi uyarısı: karar bekleyen istasyon': { yer: 'istasyon', oku: (db, s) => sorgular.kaliteBekleyenIstasyonKonumu(db, s.x.ist[1]!.id) },
    'girdi uyarısı: karar bekleyen toplam': { yer: 'istasyon', oku: (db, s) => sorgular.konumKaliteToplamlari(db, s.konum, s.x.hm, s.statu) },
    'ilk parça kararının çevireceği satırlar': { yer: 'istasyon', oku: (db, s) => sorgular.kaliteBakiyeleri(db, s.x.hm, s.statu, [KB, 'red'], s.x.e) },
    'gönderilecek işin istasyondaki hâli': { yer: 'istasyon', oku: (db, s) => sorgular.statulerinIstasyonlari(db, s.statu === null ? [] : [s.statu]) },
    'işin istasyondaki satırları (sepet, gelen)': { yer: 'istasyon', oku: (db, s) => sorgular.konumunIsBakiyeleri(db, s.konum) },
    'gönderilecek parti': { yer: 'istasyon', oku: (db, s) => sorgular.konumdakiPartiler(db, s.x.hm, s.konum, s.statu, KB) },
    'gönderilecek parti miktarı': { yer: 'istasyon', oku: (db, s) => sorgular.konumdakiPartiMiktarlari(db, s.x.hm, s.konum, s.statu, KB) },
    'istasyondaki lot kartları': { yer: 'istasyon', oku: (db, s) => sorgular.istasyonLotKartlari(db, s.konum, [s.x.e], 50) },
    'istasyondaki emir lotları': { yer: 'istasyon', oku: (db, s) => sorgular.konumdakiEmirLotlari(db, [s.x.e], s.konum) },
    'sahipsiz lot adayı': { yer: 'istasyon', oku: (db) => sorgular.sahipsizAdayLotlar(db, 500) },
    'fason dönüşünün karar bekleyeni': { yer: 'karantina', oku: (db, s) => sorgular.emrinKararBekleyeni(db, s.x.hm, [s.x.e]) },
    'emrin fasondaki parçası': { yer: 'karantina', oku: (db, s) => sorgular.emirlerinFasonParcalari(db, [s.x.e]) },
    'fasona gidecek yer': { yer: 'karantina', oku: (db, s) => sorgular.emrinDepodakiKonumlari(db, s.x.hm, s.statu, s.x.e, depo, KB) },
    'depoda kararda bekleyen': { yer: 'karantina', oku: (db, s) => sorgular.depodakiKararBekleyen(db, [s.x.hm]) },
    'emrin sevk satırları': { yer: 'raf', oku: (db, s) => sorgular.emrinSevkBakiyeleri(db, s.x.hm, s.x.e) },
    'emirlerin sevk satırları': { yer: 'raf', oku: (db, s) => sorgular.emirlerinSevkBakiyeleri(db, [{ uretimEmriId: s.x.e, malzemeId: s.x.hm }]) },
    'malzemenin sevk satırları': { yer: 'raf', oku: (db, s) => sorgular.malzemeninSevkBakiyeleri(db, s.x.hm) },
    'işin duran parçası': { yer: 'raf', oku: (db, s) => sorgular.emirlerinDuranParcalari(db, s.x.hm, [s.x.e], []) },
  };
  // Hareketten okuyanlar: -H'nin partisini hiç vermez, işaretsizken verirler.
  const HAREKETLER: Record<string, (db: Db, s: Sahne) => Promise<{ partiId: number | null }[]>> = {
    'işlerin istasyondaki neti': (db, s) => sorgular.emirlerinIstasyonNetleri(db, [s.x.e]),
    'kalitenin neti': (db, s) => sorgular.kaliteNetleri(db, s.x.hm, s.statu, KB),
  };

  // Teslimden okuyanlar: -H'nin kaliteye giden teslimi emrin gelen, giden ya da beklenen malzemesi değildir. Sahne, okumanın teslimsiz hâlini
  // teslimi başka bir teslim gibi (kimliği değişmiş) gösteren hâliyle karşılaştırır.
  const TESLIMLER: Record<string, (db: Db, s: Sahne & { hedef: number; hedefIst: number }) => Promise<unknown>> = {
    'istasyondan giden, hâl başına': (db, s) => sorgular.konumdanEmirTeslimleri(db, s.konum, s.x.e),
    'istasyondan giden listesi': async (db, s) => (await sorgular.konumdanEmirTeslimListesi(db, s.konum, s.x.e, 50)).map((t) => t.id),
    'istasyona yoldaki': (db, s) => sorgular.istasyonlaraYoldaki(db, [s.hedefIst]),
    'istasyonlardan çıkan': (db, s) => sorgular.istasyonlardanEmirTeslimleri(db, [s.x.e]),
    'basılacak malzeme etiketi': (db) => sorgular.etiketTeslimleri(db, '2000-01-01T00:00:00Z', 'ORN'),
    'istasyondan teslim edilen toplam': (db, s) => sorgular.konumdanTeslimEdilen(db, s.konum, s.x.e),
    'gelecek hammadde': (db, s) => sorgular.emrinGelecekHammaddesi(db, { malzemeId: s.x.hm, konumId: s.hedef, uretimEmriId: s.x.e }),
    'net teslim': (db, s) => sorgular.emrinNetTeslimi(db, s.x.e, [s.x.hm]),
    'teslim alınan': (db, s) => sorgular.emirlerinTeslimAlinani(db, [s.x.e]),
    'emrin teslimleri': (db, s) => sorgular.emirTeslimleri(db, [s.x.e], []),
    'kaynağında kalan': (db) => sorgular.kaynagindaKalanTeslimler(db, 10),
    'eksi satırın beklediği teslim': (db, s) => sorgular.parcaninBekleyenTeslimiVarMi(db, { malzemeId: s.x.hm, konumId: s.konum, partiId: null, statuId: s.statu, kaliteDurumu: 'serbest', emirler: [s.x.e] }),
  };

  const geriAl = Symbol('geri al');
  async function denemede<T>(is: (db: Db) => Promise<T>): Promise<T> {
    let sonuc: T;
    await o().vt.tx(async (db) => { sonuc = await is(db); throw geriAl; }).catch((h: unknown) => { if (h !== geriAl) throw h; });
    return sonuc!;
  }
  // Parça OP20'de bulundu; 3 sayılmış, 6 bekliyor, 1 hatalı.
  async function sahneKur(statulu: boolean, red: boolean): Promise<Sahne & { hLot: Lot }> {
    const x = await kur({ statulu, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, x.lot.id);
    await say(x.e, 3, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    if (red) await karar(h.kayit, 'red');
    return { x, konum: x.ist[1]!.konum, statu: x.statu(10), kayit: h.kayit, hLot: h.hLot! };
  }

  for (const statulu of [false, true]) {
    test(`H2, H9, H10, E5, E6 ${statulu ? 'hâl veren' : 'hâl vermeyen'} rota: her okuma -H'siz hâliyle aynı`, async () => {
      const s = await sahneKur(statulu, false);
      const parti = await ekle('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1', [s.hLot.id]);
      const yerler: Record<Yer, number> = {
        istasyon: s.konum,
        karantina: await ekle("SELECT id FROM stok_konum WHERE tur = 'karantina' ORDER BY id LIMIT 1").catch(() => ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id")),
        raf: await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'depo_zemini' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`ORN-ZMN${statulu ? 2 : 1}`]),
      };
      const olcmeyen: string[] = [];
      for (const [ad, { yer, oku }] of Object.entries(OKUMALAR)) {
        const uc = (hazirla: (db: Db) => Promise<unknown>) => denemede(async (db) => {
          await db.sorgu('UPDATE stok_bakiye SET konum_id = $1 WHERE parti_id = $2', [yerler[yer], parti]);
          await hazirla(db);
          return oku(db, { ...s, konum: yerler.istasyon });
        });
        const olan = await uc(() => Promise.resolve());
        const yokken = await uc((db) => db.sorgu('DELETE FROM stok_bakiye WHERE parti_id = $1', [parti]));
        const isaretsiz = await uc((db) => db.sorgu('UPDATE stok_refakat_partisi SET hatali_kaydi_id = NULL WHERE id = $1', [s.hLot.id]));
        assert.deepEqual(olan, yokken, ad);
        try { assert.notDeepEqual(isaretsiz, yokken); } catch { olcmeyen.push(ad); }
      }
      for (const [ad, oku] of Object.entries(HAREKETLER)) {
        assert.equal((await denemede((db) => oku(db, s))).some((r) => r.partiId === parti), false, ad);
        const isaretsiz = await denemede(async (db) => { await db.sorgu('UPDATE stok_refakat_partisi SET hatali_kaydi_id = NULL WHERE id = $1', [s.hLot.id]); return oku(db, s); });
        if (!isaretsiz.some((r) => r.partiId === parti)) olcmeyen.push(ad);
      }
      // Sevk satırı yalnız son hâldeki (statüsüz) parçayı, istasyon hâli yalnız hâl veren rotayı okur.
      assert.deepEqual(olcmeyen, statulu ? ['malzemenin sevk satırları'] : ['gönderilecek işin istasyondaki hâli']);
    });
  }

  for (const statulu of [false, true]) {
    test(`H9 ${statulu ? 'hâl veren' : 'hâl vermeyen'} rota: kaliteye giden teslim yoldayken, alınınca ve reddedilince teslim okumalarında görünmez`, async () => {
      const s = await sahneKur(statulu, false);
      const y = await kisi('yonetici');
      const parti = await ekle('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1', [s.hLot.id]);
      const kalite = await istasyon();
      await o().sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [kalite.id]);
      const olculen = new Set<string>();
      for (const durum of ['yolda', 'teslim', 'red'] as const) {
        for (const [ad, oku] of Object.entries(TESLIMLER)) {
          const uc = (hazirla: (db: Db) => Promise<unknown>) => denemede(async (db) => { await hazirla(db); return oku(db, { ...s, hedef: kalite.konum, hedefIst: kalite.id }); });
          const gonder = async (db: Db): Promise<void> => {
            const [t] = (await kaliteyeTeslimEt(db, y, s.kayit, { hedefIstasyonId: kalite.id })).teslimler;
            if (durum === 'teslim') await teslimAl(db, y, t!.id, { surum: t!.surum, alinan: t!.miktar });
            if (durum === 'red') await teslimReddet(db, y, t!.id, { surum: t!.surum, neden: 'ORN' });
          };
          const yokken = await uc(() => Promise.resolve());
          assert.deepEqual(await uc(gonder), yokken, `${ad} (${durum})`);
          const baska = await uc(async (db) => { await gonder(db); await db.sorgu("UPDATE stok_teslim SET kaynak_kimligi = 'kisi:0:' || id WHERE parti_id = $1", [parti]); });
          try { assert.notDeepEqual(baska, yokken); } catch { continue; }
          olculen.add(ad);
        }
      }
      // Hammadde beklentisi yalnız hâlsiz parçayı okur; hâlsiz parça lotun kartıyla gittiği için etiketi zaten beklemez.
      assert.deepEqual(Object.keys(TESLIMLER).filter((ad) => !olculen.has(ad)), statulu ? ['gelecek hammadde'] : ['basılacak malzeme etiketi']);
    });
  }
});
