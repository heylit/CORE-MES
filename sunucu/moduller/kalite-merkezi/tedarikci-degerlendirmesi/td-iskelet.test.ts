import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4513 D1: tablolar boş açılır, kısıtlar dört gözü ve gerekçeyi tutar; liste ucu yalnız görme işlemiyle açılır (madde 5).
describe('Tedarikçi değerlendirme iskeleti (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  const cerez: Record<string, { id: number; cerez: string }> = {};
  let firma = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisYap(kullaniciAdi: string, rolKodu: string): Promise<{ id: number; cerez: string }> {
    const rol = async (kod: string) => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonId, yeni, await rol(rolKodu));
      await rolAl(db, yonId, yeni, await rol('yonetici'));
      return yeni;
    });
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return { id, cerez: String(r.headers['set-cookie']).split(';')[0] ?? '' };
  }
  const reddedilir = async (sql: string, degerler: unknown[], kisit: string) => {
    await assert.rejects(vt().sorgu(sql, degerler), (e: { constraint?: string }) => e.constraint === kisit);
  };

  before(async () => {
    ortam = await testVeritabaniKur('km_td_iskelet');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tdi-yon', parola: PAROLA }));
    for (const rol of ['satin_alma', 'kalite', 'planlama_proje', 'uretim_muduru']) cerez[rol] = await girisYap(`tdi-${rol.replace('_', '-')}`, rol);
    firma = (await vt().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Tedarik', 'tedarikci', $1) RETURNING id", [yonId]))!.id;
  });
  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  test('madde 5: satın alma, Kalite ve planlama listeyi görür; işlemi olmayan 403', async () => {
    for (const rol of ['satin_alma', 'kalite', 'planlama_proje']) {
      const r = await app.inject({ method: 'GET', url: '/api/kalite-merkezi/tedarikci-degerlendirmeleri', headers: { cookie: cerez[rol]!.cerez } });
      assert.equal(r.statusCode, 200, `${rol}: ${r.body}`);
      const satir = (r.json() as TdListeCevabi).firmalar.find((f) => f.id === firma);
      assert.deepEqual(satir && [satir.durum, satir.ilkPuan, satir.anlikPuan, satir.sonrakiDegerlendirme], [null, null, null, null]);
    }
    const r = await app.inject({ method: 'GET', url: '/api/kalite-merkezi/tedarikci-degerlendirmeleri', headers: { cookie: cerez.uretim_muduru!.cerez } });
    assert.equal(r.statusCode, 403);
  });

  test('madde 5: Kalite satın alma talep ve sipariş verisini görmez (sayfa.satin-alma verilmez)', async () => {
    const islemler = (await vt().sorgu<{ islem: string }>(
      "SELECT ri.islem FROM rol_islemi ri JOIN rol r ON r.id = ri.rol_id WHERE r.kod = 'kalite' AND (ri.islem LIKE 'satin-alma.%' OR ri.islem LIKE 'sayfa.%')",
    )).map((s) => s.islem).sort();
    assert.equal(islemler.includes('sayfa.satin-alma'), false);
    assert.equal(islemler.includes('satin-alma.oku'), false);
    assert.equal(islemler.includes('sayfa.tedarikci-degerlendirme'), true);
  });

  test('göç: tablolar boş; elle durum gerekçesiz, muaf ama onaylı değil, dört göz ve U/D gerekçesiz reddedilir', async () => {
    for (const t of ['kalite_merkezi_td_durum', 'kalite_merkezi_td_degerlendirme', 'kalite_merkezi_td_cevap', 'kalite_merkezi_td_muafiyet']) {
      assert.equal((await vt().tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`))!.n, 0, t);
    }
    await reddedilir("INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, kisi_id) VALUES ($1, 'askida', 'elle', $2)", [firma, yonId],
      'kalite_merkezi_td_durum_elle_gerekceli');
    await reddedilir("INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, muafiyet_turu, kisi_id) VALUES ($1, 'aday', 'degerlendirme', 'kurum', $2)",
      [firma, yonId], 'kalite_merkezi_td_durum_muaf_onayli');
    const g = cerez.satin_alma!.id;
    await reddedilir(
      "INSERT INTO kalite_merkezi_td_degerlendirme (firma_id, tur, asama, puan, sonuc, olusturan_id, gonderen_id, onaylayan_id) VALUES ($1, 'ilk', 'onaylandi', 80, 'onayli', $2, $2, $2)",
      [firma, g], 'kalite_merkezi_td_degerlendirme_dort_goz');
    const d = (await vt().tek<{ id: number }>("INSERT INTO kalite_merkezi_td_degerlendirme (firma_id, tur, olusturan_id) VALUES ($1, 'ilk', $2) RETURNING id", [firma, g]))!.id;
    await reddedilir("INSERT INTO kalite_merkezi_td_degerlendirme (firma_id, tur, olusturan_id) VALUES ($1, 'yeniden', $2)", [firma, g],
      'kalite_merkezi_td_degerlendirme_tek_acik');
    await reddedilir("INSERT INTO kalite_merkezi_td_cevap (degerlendirme_id, soru_no, cevap, kisi_id) VALUES ($1, '5.1', 'ud', $2)", [d, g],
      'kalite_merkezi_td_cevap_ud_gerekceli');
    await vt().sorgu("INSERT INTO kalite_merkezi_td_cevap (degerlendirme_id, soru_no, cevap, gerekce, kisi_id) VALUES ($1, '5.1', 'ud', 'Tasarım yapmaz', $2)", [d, g]);
    await reddedilir("INSERT INTO kalite_merkezi_td_muafiyet (firma_id, tur, kanit_kimligi, asama, oneren_id, karar_veren_id) VALUES ($1, 'kurum', 'k1', 'onaylandi', $2, $2)",
      [firma, g], 'kalite_merkezi_td_muafiyet_dort_goz');
  });
});
