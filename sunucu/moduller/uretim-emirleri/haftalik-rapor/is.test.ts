import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { haftalikHedef } from '../../arkon/disari.ts';
import { haftalikHedefCozucusuKaydet } from './hedef.ts';
import { haftalikRaporuBildir } from './is.ts';

// 4318 D3: Pazartesi 07:00'den (tesis saati) sonra geçen haftanın raporu bir kez bildirilir; alıcı türü alan ve raporu okuyabilen kişidir.
// An dışarıdan verilir (saat yok). Kişiler ve emirler uydurmadır.
const TUR = 'uretim-emirleri.haftalik-rapor';
const an = (gun: string, saat: number, dakika = 0) => new Date(tesisGunBasi(gun) + saat * 3_600_000 + dakika * 60_000);

describe('haftalık rapor bildirimi (4318 D3, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  const kisi = new Map<string, number>();
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const bildir = (gun: string, saat: number, dakika = 0) => vt().vt.tx((db) => haftalikRaporuBildir(db, an(gun, saat, dakika)));
  const satirlar = (hafta: string) => vt().sahip.sorgu<{ kisi_id: number; baslik: string; metin: string; yol: string }>(
    'SELECT kisi_id, baslik, metin, yol FROM bildirim_kaydi WHERE tur = $1 AND tekil_anahtar = $2 ORDER BY kisi_id', [TUR, `${TUR}:hafta:${hafta}`]);
  const alanlar = async (hafta: string) => (await satirlar(hafta)).map((r) => r.kisi_id).filter((k) => k !== yoneticiId);
  const olay = (acik: boolean) => vt().sahip.sorgu(
    'INSERT INTO bildirim_olay_acik (tur, acik) VALUES ($1, $2) ON CONFLICT (tur) DO UPDATE SET acik = EXCLUDED.acik', [TUR, acik]);

  before(async () => {
    ortam = await testVeritabaniKur('haftalik_rapor_is');
    const rol = new Map((await ortam.vt.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')).map((r) => [r.kod, r.id]));
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    const ekle = async (ad: string, rolKodu: string, islem: string | null) => {
      const rolId = rol.get(rolKodu) ?? 0;
      if (islem !== null) await ortam!.sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [rolId, islem]);
      kisi.set(ad, await ortam!.vt.tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: `hr-${ad}`, parola: 'dogru-parola-1' });
        await rolAta(db, yoneticiId, id, rolId);
        await rolAl(db, yoneticiId, id, rol.get('yonetici') ?? 0);
        return id;
      }));
    };
    await ekle('arkon', 'depo', 'arkon.yonetici');
    await ekle('plan', 'sevkiyat', 'uretim-emirleri.plana-al');
    await ekle('operator', 'operator', null);
  });
  after(async () => { await ortam?.kaldir(); });

  test('Pazartesi 07:00 öncesi gitmez; sonra Arkon yöneticisine bir kez gider, okunduktan sonra ikinci tur yeni satır açmaz', async () => {
    await olay(true);
    assert.equal(await bildir('2030-01-14', 6, 59), null, 'Pazartesi 06:59 tesis saati');
    assert.deepEqual(await satirlar('2030-W02'), []);
    const ilk = await bildir('2030-01-14', 7);
    assert.equal(ilk?.hafta, '2030-W02');
    assert.deepEqual(await alanlar('2030-W02'), [kisi.get('arkon')], 'türü alan Arkon yöneticisi; planlama seçilmeden almaz, operatör almaz');
    const [s] = await satirlar('2030-W02');
    assert.deepEqual([s?.baslik, s?.metin, s?.yol], ['Haftalık üretim raporu: 2030-W02', 'Tamamlanan emir yok, 0 adım bitti.', '/uretim-emirleri/haftalik-rapor?hafta=2030-W02']);
    await vt().sahip.sorgu('UPDATE bildirim_kaydi SET okundu = now() WHERE tur = $1', [TUR]);
    assert.equal(await bildir('2030-01-15', 9), null, 'aynı hafta ikinci tur');
    assert.equal((await satirlar('2030-W02')).length, (await alanlar('2030-W02')).length + 1, 'okunmuş satır yinelenmez');
  });

  test('Kim alır seçimi: seçilen ve raporu okuyabilen alır; seçilen ama okuyamayan almaz (Risk h1)', async () => {
    await vt().sahip.sorgu('INSERT INTO bildirim_tur_ayari (tur) VALUES ($1) ON CONFLICT DO NOTHING', [TUR]);
    for (const k of ['plan', 'operator']) await vt().sahip.sorgu('INSERT INTO bildirim_tur_kisisi (tur, kisi_id) VALUES ($1, $2)', [TUR, kisi.get(k)]);
    await bildir('2030-01-21', 8);
    assert.deepEqual(await alanlar('2030-W03'), [kisi.get('plan')]);
    await vt().sahip.sorgu('DELETE FROM bildirim_tur_ayari WHERE tur = $1', [TUR]);
  });

  test('olay kapalıyken yazılmaz; hafta içinde açılınca o haftanın raporu gider', async () => {
    await olay(false);
    assert.deepEqual(await bildir('2030-01-28', 7, 15), { hafta: '2030-W04', alici: 0 });
    assert.deepEqual(await satirlar('2030-W04'), []);
    await olay(true);
    assert.equal((await bildir('2030-01-30', 10))?.hafta, '2030-W04', 'Çarşamba telafi');
    assert.deepEqual(await alanlar('2030-W04'), [kisi.get('arkon')]);
  });

  test('sayılar rapordan: tamamlanan emir ve termininde oranı metne girer', async () => {
    const sahip = vt().sahip;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HB-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip.tek<{ no: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('hb-1', 'mamul', 'HB-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'hb-1', com: { ad: 'ORN-Mamul' } }), yoneticiId]))!.no;
    for (const [no, teslim, bitis] of [['HB-1', '2030-02-06', an('2030-02-06', 10)], ['HB-2', '2030-02-05', an('2030-02-07', 10)]] as const) {
      await sahip.sorgu(
        `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, durum, teslim, baslama, bitis, saglam_adet)
         VALUES ($1, 'ORN-P', 'ORN-Parça', 10, $2, $3, 'bitti', $4, $5, $6, 10)`, [no, yoneticiId, kart, teslim, an('2030-02-04', 8), bitis]);
    }
    await bildir('2030-02-11', 7);
    const [s] = await satirlar('2030-W06');
    assert.equal(s?.metin, '2 emir tamamlandı, %50 termininde, 0 adım bitti.');
  });

  // 4712: hedef oranı metne yalnız Günlük hedef'i okuyabilene girer. Hedef arkon'un kaydındandır; burada çözücü yerine sabit verilir.
  test('hedef oranı: Arkon yöneticisinin metninde var, yalnız planlama yetkisi olanınkinde yok; bildirim yine bir kez', async () => {
    await vt().sahip.sorgu('INSERT INTO bildirim_tur_ayari (tur) VALUES ($1) ON CONFLICT DO NOTHING', [TUR]);
    for (const k of ['arkon', 'plan']) await vt().sahip.sorgu('INSERT INTO bildirim_tur_kisisi (tur, kisi_id) VALUES ($1, $2)', [TUR, kisi.get(k)]);
    haftalikHedefCozucusuKaydet((_db, aralik) => Promise.resolve({
      ilkKayit: null, hedef: 200, yapilan: aralik.baslangic === '2030-02-11' ? 195 : 0, hedefsiz: 0, devreden: 0, gunler: [], kaynaklar: [], eksikler: [],
    }));
    try {
      await bildir('2030-02-18', 7);
      assert.equal(await bildir('2030-02-18', 8), null);
    } finally {
      haftalikHedefCozucusuKaydet(haftalikHedef);
    }
    const metin = new Map((await satirlar('2030-W07')).map((x) => [x.kisi_id, x.metin]));
    assert.equal(metin.get(kisi.get('arkon') ?? 0), 'Tamamlanan emir yok, 0 adım bitti, üretim hedefine ulaşma %98.');
    assert.equal(metin.get(kisi.get('plan') ?? 0), 'Tamamlanan emir yok, 0 adım bitti.');
  });
});
