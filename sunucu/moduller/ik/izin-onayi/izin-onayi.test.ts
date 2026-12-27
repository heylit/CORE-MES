import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { IkIzinOnayi, IkVeriCevabi, IkYazCevabi } from '#paylasilan/sozlesme/ik.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../../bildirim/disari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { izinliKisiler } from '../disari.ts';
import { onayKarari } from '../../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
type Govde = Record<string, unknown>;
type Kisi = 'yon' | 'cal' | 'cal2' | 'sor' | 'mud2' | 'gmy' | 'gm' | 'ik1' | 'ik2';
const ROLLER: Record<Exclude<Kisi, 'yon'>, string> = {
  cal: 'operator', cal2: 'operator', sor: 'mudur', mud2: 'mudur', gmy: 'genel_mudur_yardimcisi', gm: 'genel_mudur', ik1: 'insan_kaynaklari', ik2: 'insan_kaynaklari',
};

describe('izin talebinin üç onayı (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const c = {} as Record<Kisi, string>;
  const kim = {} as Record<Kisi, number>;
  const vt = (): TestVeritabani['vt'] => ortam!.vt;
  const istek = (kisi: Kisi, yontem: 'GET' | 'POST', url: string, govde?: unknown) =>
    app.inject({ method: yontem, url: `/api${url}`, headers: { cookie: c[kisi] }, ...(govde === undefined ? {} : { payload: govde as object }) });
  async function tamam<T>(kisi: Kisi, yontem: 'GET' | 'POST', url: string, govde?: unknown): Promise<T> {
    const r = await istek(kisi, yontem, url, govde);
    assert.equal(r.statusCode, 200, `${kisi} ${yontem} ${url}: ${r.body}`);
    return r.json() as T;
  }
  async function ret(durum: number, kisi: Kisi, url: string, govde: unknown): Promise<string> {
    const r = await istek(kisi, 'POST', url, govde);
    assert.equal(r.statusCode, durum, `${kisi} ${url}: ${r.body}`);
    return (r.json() as { mesaj?: string }).mesaj ?? r.body;
  }
  const surum = new Map<string, number>();
  const tut = (r: IkYazCevabi): IkYazCevabi => { surum.set(r.kayit.kimlik, r.kayit.surum); return r; };
  const kaydet = async (kisi: Kisi, alan: string, govde: Govde): Promise<IkYazCevabi> =>
    tut(await tamam<IkYazCevabi>(kisi, 'POST', `/ik/${alan}/${String(govde['id'])}/kaydet`, { govde, surum: surum.get(String(govde['id'])) ?? null }));

  // İzinler çakışmasın diye her talep kendi haftasının salı gününü alır (sabit resmî tatillere denk gelmez).
  let hafta = 0;
  const gunEkle = (t: string, n: number): string => new Date(Date.parse(`${t}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const yeniGun = (): string => gunEkle('2031-01-07', 7 * hafta++);
  const izin = (id: string, empId: string, ek: Govde = {}): Govde => { const g = yeniGun(); return { id, kind: 'leave', empId, tur: 'Mazeret izni', baslangic: g, bitis: g, gun: 1, durum: 'Beklemede', ...ek }; };
  const talep = async (kisi: Kisi, govde: Govde): Promise<IkYazCevabi> =>
    tut(await tamam<IkYazCevabi>(kisi, 'POST', `/ik/izinler/${String(govde['id'])}/talep`, { govde, surum: surum.get(String(govde['id'])) ?? null }));
  const kararGovdesi = (id: string, basamak: number, durum = 'Onaylandı') => ({ durum, surum: surum.get(id), basamak });
  const karar = async (kisi: Kisi, id: string, basamak: number, durum = 'Onaylandı'): Promise<IkYazCevabi> =>
    tut(await tamam<IkYazCevabi>(kisi, 'POST', `/ik/izinler/${id}/karar`, kararGovdesi(id, basamak, durum)));
  const veri = (kisi: Kisi): Promise<IkVeriCevabi> => tamam<IkVeriCevabi>(kisi, 'GET', '/ik/veri');
  const onayi = async (kisi: Kisi, id: string): Promise<IkIzinOnayi | undefined> => (await veri(kisi)).izinOnaylari.find((o) => o.izin === id);
  const acikBildirim = async (id: string): Promise<number[]> => (await vt().sorgu<{ k: number }>(
    'SELECT kisi_id AS k FROM bildirim_kaydi WHERE tekil_anahtar = $1 AND okundu IS NULL ORDER BY kisi_id', [`ik.izin-onay-bekliyor:${id}`])).map((r) => r.k);

  before(async () => {
    ortam = await testVeritabaniKur('ikonay');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    const rolId = async (kod: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const yonetici = await rolId('yonetici');
    for (const k of ['yon', ...Object.keys(ROLLER)] as Kisi[]) {
      const hedef = k === 'yon' ? yonetici : await rolId(ROLLER[k]);
      kim[k] = await vt().tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `Deneme ${k}`, kullaniciAdi: `onay-${k}`, parola: PAROLA });
        if (hedef !== yonetici) { await rolAta(db, kim.yon, id, hedef); await rolAl(db, kim.yon, id, yonetici); }
        return id;
      });
      const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `onay-${k}`, parola: PAROLA } });
      assert.equal(r.statusCode, 200, r.body);
      c[k] = String(r.headers['set-cookie']).split(';')[0] ?? '';
    }
    const merkez = (await vt().tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ONY1', 'Onay merkezi') RETURNING id"))!.id;
    const kart = (k: Kisi, ek: Govde = {}): Govde => ({ id: `emp_${k}`, kind: 'emp', ad: `Ad ${k}`, soyad: 'Deneme', iseGiris: '2020-01-06', isMerkeziId: merkez, kisiId: kim[k], ...ek });
    await kaydet('yon', 'personel', kart('gm'));
    for (const k of ['gmy', 'sor', 'mud2'] as const) await kaydet('yon', 'personel', kart(k, { yoneticiId: 'emp_gm' }));
    for (const k of ['cal', 'cal2', 'ik1', 'ik2'] as const) await kaydet('yon', 'personel', kart(k, { yoneticiId: 'emp_sor', telefon: '0500 000 00 01' }));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('madde 1, 2, 15, 37, 38: üç onay sırayla; ancak üçüncüsünde "Onaylandı" olur ve kişi izinli sayılır', async () => {
    const t = await talep('cal', izin('l_akis', 'emp_cal'));
    const gun = String(t.kayit.govde['baslangic']);
    assert.deepEqual(await acikBildirim('l_akis'), [kim.sor]);
    await ret(403, 'gmy', '/ik/izinler/l_akis/karar', kararGovdesi('l_akis', 1));
    await ret(403, 'mud2', '/ik/izinler/l_akis/karar', kararGovdesi('l_akis', 1));
    assert.equal((await karar('sor', 'l_akis', 1)).kayit.govde['durum'], 'Beklemede');
    assert.deepEqual(await acikBildirim('l_akis'), [kim.gmy], 'öncekininki kapanır, sıradaki alır');
    assert.equal((await karar('gmy', 'l_akis', 2)).kayit.govde['durum'], 'Beklemede');
    assert.deepEqual(await acikBildirim('l_akis'), [kim.ik1, kim.ik2]);
    assert.deepEqual(await izinliKisiler(vt(), gun), [], 'iki onaylı talep izinli saymaz');
    assert.equal((await karar('ik2', 'l_akis', 3)).kayit.govde['durum'], 'Onaylandı', 'rolde birinin onayı yeter');
    assert.deepEqual(await acikBildirim('l_akis'), []);
    assert.deepEqual(await izinliKisiler(vt(), gun), [kim.cal]);
    const satirlar = await vt().sorgu<Record<string, unknown>>(
      `SELECT o.basamak, o.sonuc, o.kisi_id, o.tur, to_char(o.baslangic, 'YYYY-MM-DD') AS baslangic, o.gun::float AS gun
         FROM ik_izin_onayi o JOIN ik_izin i ON i.no = o.izin_no WHERE i.kimlik = 'l_akis' ORDER BY o.id`);
    assert.deepEqual(satirlar.map((s) => ({ ...s })), [[1, 'sor'], [2, 'gmy'], [3, 'ik2']].map(([basamak, k]) => ({ basamak, sonuc: 'onay', kisi_id: kim[k as Kisi], tur: 'Mazeret izni', baslangic: gun, gun: 1 })));
  });

  test('madde 16, 17, 29, 44: isteyen kimde beklediğini, İK hepsini görür; ekip dışındaki onaycı talebi yalnız sırası gelince ve kişinin öteki bilgisi olmadan görür', async () => {
    await talep('cal', izin('l_gor', 'emp_cal', { tur: 'Hastalık / rapor', aciklama: 'ORN-NOT' }));
    assert.equal(await onayi('gmy', 'l_gor'), undefined, 'sırası gelmeden görmez');
    await karar('sor', 'l_gor', 1);
    const kendi = (await onayi('cal', 'l_gor'))!;
    assert.deepEqual([kendi.sirada, kendi.benim, kendi.onaycilar, kendi.basamaklar.map((b) => [b.durum, b.kisi])],
      [2, false, ['Ad gmy Deneme'], [['onay', 'Ad sor Deneme'], ['sirada', null], ['bekliyor', null]]]);
    assert.equal((await onayi('ik1', 'l_gor'))?.benim, false);
    const g = await veri('gmy');
    assert.equal(g.izinOnaylari.find((o) => o.izin === 'l_gor')?.benim, true);
    assert.deepEqual(g.kayitlar.find((k) => k.kimlik === 'l_gor')?.govde['tur'], 'İzinli');
    const kisi = g.kayitlar.find((k) => k.kimlik === 'emp_cal')!.govde;
    assert.deepEqual([kisi['ad'], 'telefon' in kisi, 'iseGiris' in kisi], ['Ad cal', false, false]);
    const s = async (k: Kisi) => (await tamam<Record<string, number | null>>(k, 'GET', '/ik/menu-sayaclari'));
    assert.deepEqual([(await s('gmy'))['onay'], (await s('sor'))['onay'], (await s('ik1'))['izin']], [1, 0, 0]);
    const son = await karar('gmy', 'l_gor', 2);
    assert.equal(JSON.stringify(son).includes('Hastalık') || JSON.stringify(son).includes('ORN-NOT'), false, 'karar cevabı');
    assert.equal(await onayi('gmy', 'l_gor'), undefined, 'kararından sonra yeniden göremez');
    assert.equal((await s('ik1'))['izin'], 1);
    await karar('ik1', 'l_gor', 3, 'Reddedildi');
    assert.deepEqual(await onayKarari(vt(), 'ik.izin-onay-bekliyor', 'l_gor'), ['reddedildi', kim.ik1, null]);
  });

  test('madde 5, 30, 34, 46: eski sürüm, eski basamak ve basamaksız istek reddedilir; aynı anda iki karardan biri geçer', async () => {
    await talep('cal', izin('l_yaris', 'emp_cal'));
    assert.match(await ret(422, 'sor', '/ik/izinler/l_yaris/karar', { durum: 'Onaylandı', surum: surum.get('l_yaris') }), /sayfayı yenileyip/);
    const eski = kararGovdesi('l_yaris', 1);
    await karar('sor', 'l_yaris', 1);
    await ret(409, 'sor', '/ik/izinler/l_yaris/karar', eski);
    await ret(409, 'gmy', '/ik/izinler/l_yaris/karar', kararGovdesi('l_yaris', 1));
    await karar('gmy', 'l_yaris', 2);
    const g = kararGovdesi('l_yaris', 3);
    const iki = await Promise.all([istek('ik1', 'POST', '/ik/izinler/l_yaris/karar', g), istek('ik2', 'POST', '/ik/izinler/l_yaris/karar', { ...g, durum: 'Reddedildi' })]);
    assert.deepEqual(iki.map((r) => r.statusCode).sort(), [200, 409]);
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM ik_izin_onayi o JOIN ik_izin i ON i.no = o.izin_no WHERE i.kimlik = 'l_yaris'"))?.n, 3);
  });

  test('madde 4, 6, 24, 43: bekleyen talebin içeriği değişince onaylar düşer; İK değiştirdiyse çalışana haber gider; talep her basamakta geri çekilir', async () => {
    const g = izin('l_degis', 'emp_cal');
    await talep('cal', g);
    await karar('sor', 'l_degis', 1);
    await kaydet('ik1', 'izinler', { ...g, aciklama: 'yalnız not' });
    assert.equal((await onayi('ik1', 'l_degis'))?.sirada, 2, 'açıklama düşürmez');
    const yeniTarih = yeniGun();
    await kaydet('ik1', 'izinler', { ...g, baslangic: yeniTarih, bitis: yeniTarih });
    assert.equal((await onayi('ik1', 'l_degis'))?.sirada, 1);
    assert.deepEqual(await acikBildirim('l_degis'), [kim.sor]);
    // Sıradaki imzacı karar vermedi: kapanan görevinde onay yazmaz.
    assert.deepEqual(await vt().sorgu("SELECT karar_sonucu AS sonuc, karar_veren_kisi_id AS veren FROM bildirim_kaydi WHERE tekil_anahtar = 'ik.izin-onay-bekliyor:l_degis' AND kisi_id = $1", [kim.gmy]),
      [{ sonuc: null, veren: null }]);
    const haber = await vt().sorgu<{ kisi_id: number }>("SELECT kisi_id FROM bildirim_kaydi WHERE tekil_anahtar = 'ik.izin-degisti:l_degis'");
    assert.deepEqual(haber.map((h) => h.kisi_id), [kim.cal]);
    await kaydet('ik1', 'izinler', g);
    assert.equal((await onayi('ik1', 'l_degis'))?.sirada, 1, 'eski tarihe dönünce eski onay geri gelmez');
    await karar('sor', 'l_degis', 1);
    const cekilen = await talep('cal', { ...g, durum: 'İptal' });
    assert.equal(cekilen.kayit.govde['durum'], 'İptal');
    assert.deepEqual(await acikBildirim('l_degis'), []);
  });

  test('madde 22, 23, 42, 49; 4879-4: İK üç onayı kaydet, toplu kaydet ya da geri getirmeyle atlayamaz; raporu doğrudan yazar; onaylı izni tek başına iptal eder', async () => {
    const g = izin('l_ik', 'emp_cal2');
    await ret(422, 'ik1', '/ik/izinler/l_ik/kaydet', { govde: { ...g, durum: 'Onaylandı' }, surum: null });
    await kaydet('ik1', 'izinler', g);
    for (const durum of ['Onaylandı', 'Reddedildi']) {
      await ret(422, 'ik1', '/ik/izinler/l_ik/kaydet', { govde: { ...g, durum }, surum: surum.get('l_ik') });
      await ret(422, 'ik1', '/ik/izinler/toplu-kaydet', { kayitlar: [{ kimlik: 'l_ik', govde: { ...g, durum }, surum: surum.get('l_ik') }] });
    }
    const silinen = tut(await tamam<IkYazCevabi>('ik1', 'POST', '/ik/izinler/l_ik/iptal', { surum: surum.get('l_ik') }));
    await ret(422, 'ik1', '/ik/izinler/l_ik/kaydet', { govde: { ...g, durum: 'Onaylandı' }, surum: silinen.kayit.surum });
    await kaydet('ik1', 'izinler', g);
    for (const [k, b] of [['sor', 1], ['gmy', 2], ['ik1', 3]] as const) await karar(k, 'l_ik', b);
    await ret(422, 'ik1', '/ik/izinler/l_ik/kaydet', { govde: { ...g, durum: 'Onaylandı', tur: 'Yıllık izin' }, surum: surum.get('l_ik') });
    assert.equal((await kaydet('ik1', 'izinler', { ...g, durum: 'İptal' })).kayit.govde['durum'], 'İptal');
    assert.equal((await onayi('ik1', 'l_ik'))?.basamaklar.every((b) => b.durum === 'onay'), true, 'onaylar geçmişte görünür');
    // Onaylı talep silinip başka tarihle geri gelirse onaylar düşer; ilk tarihe dönmek onları geri getirmez.
    const s = izin('l_silinen', 'emp_cal2');
    await kaydet('ik1', 'izinler', s);
    await karar('sor', 'l_silinen', 1);
    tut(await tamam<IkYazCevabi>('ik1', 'POST', '/ik/izinler/l_silinen/iptal', { surum: surum.get('l_silinen') }));
    const baska = yeniGun();
    await kaydet('ik1', 'izinler', { ...s, baslangic: baska, bitis: baska });
    await kaydet('ik1', 'izinler', s);
    assert.equal((await onayi('ik1', 'l_silinen'))?.sirada, 1);
    const rapor = await kaydet('ik1', 'izinler', izin('l_rapor', 'emp_cal2', { tur: 'Hastalık / rapor', durum: 'Onaylandı' }));
    assert.equal(rapor.kayit.govde['durum'], 'Onaylandı');
    assert.deepEqual(rapor.izinOnaylari, [], 'basamak uydurulmaz');
  });

  test('madde 24, 33, 43: talebin personeli değişince haber yeni onaycıya geçer; kişi kendi talebini değiştirince kendine haber gitmez', async () => {
    const g = izin('l_kisi', 'emp_cal');
    await talep('cal', g);
    const gun = yeniGun();
    await talep('cal', { ...g, baslangic: gun, bitis: gun });
    assert.deepEqual(await vt().sorgu("SELECT kisi_id FROM bildirim_kaydi WHERE tekil_anahtar = 'ik.izin-degisti:l_kisi'"), []);
    assert.deepEqual(await acikBildirim('l_kisi'), [kim.sor]);
    await kaydet('ik1', 'izinler', { ...g, empId: 'emp_mud2' });
    assert.deepEqual(await acikBildirim('l_kisi'), [kim.gm]);
    await kaydet('ik1', 'izinler', { ...g, empId: 'emp_mud2', durum: 'İptal' });
  });

  test('madde 9, 29, 44: iş merkezi kapsamı dar onaycı sırası gelen talebi yine onaylar; üçüncü onayı yalnız kapsamı izin sahibini içeren İK verir', async () => {
    const baska = (await vt().tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ONY2', 'Başka merkez') RETURNING id"))!.id;
    await vt().sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $3), ($2, $3)', [kim.gmy, kim.ik2, baska]);
    try {
      await talep('cal', izin('l_kapsam', 'emp_cal'));
      await karar('sor', 'l_kapsam', 1);
      const son = await karar('gmy', 'l_kapsam', 2);
      assert.deepEqual(son.izinOnaylari?.find((o) => o.izin === 'l_kapsam')?.onaycilar ?? (await onayi('ik1', 'l_kapsam'))?.onaycilar, ['Ad ik1 Deneme']);
      assert.deepEqual(await acikBildirim('l_kapsam'), [kim.ik1]);
      await karar('ik1', 'l_kapsam', 3);
    } finally { await vt().sorgu('DELETE FROM kisi_is_merkezi WHERE is_merkezi_id = $1', [baska]); }
  });

  test('madde 7, 8, 9, 14; 4879-3: kendi iznini kimse onaylamaz, her roldeki kişinin talebi üç basamağı onaycıyla geçer', async () => {
    for (const k of Object.keys(ROLLER) as Exclude<Kisi, 'yon'>[]) {
      const id = `l_rol_${k}`;
      await talep(k, izin(id, `emp_${k}`));
      for (let i = 0; i < 3; i++) {
        const o = (await onayi('ik1', id))!;
        if (o.sirada === null) break;
        const adlar = o.onaycilar;
        assert.ok(adlar.length > 0, `${k} ${String(o.sirada)}. basamakta onaycısız`);
        assert.equal(adlar.includes(`Ad ${k} Deneme`), false, `${k} kendi iznini onaylıyor`);
        await karar(adlar[0]!.split(' ')[1] as Kisi, id, o.sirada);
      }
      const son = (await veri('ik1')).kayitlar.find((x) => x.kimlik === id)!;
      assert.equal(son.govde['durum'], 'Onaylandı', k);
    }
    await talep('ik1', izin('l_kendi', 'emp_ik1'));
    await ret(403, 'ik1', '/ik/izinler/l_kendi/karar', kararGovdesi('l_kendi', 1));
  });

  test('madde 13, 28, 33; 4456 a: vekil verenin sırasını "vekaleten" onaylar; vekalet satın alma yetkisi vermez; bitince sıra kalkar', async () => {
    const bugun = tesisGunu(Date.now()); // saat-serbest: vekalet sunucunun bugününde etkin olmalı; izin günleri sabittir
    const vekalet = (vekil: Kisi) => ({ verenKisiId: kim.gmy, vekilKisiId: kim[vekil], islemler: ['ik.izin-onay'], baslangic: bugun, bitis: gunEkle(bugun, 7), aciklama: '' });
    await ret(400, 'gmy', '/kisiler/vekaletler/ekle', vekalet('cal'));
    const v = (await tamam<{ vekaletler: { id: number; surum: number }[] }>('gmy', 'POST', '/kisiler/vekaletler/ekle', vekalet('mud2'))).vekaletler[0]!;
    const ben = await tamam<{ kullanici: { islemler: string[] } }>('mud2', 'GET', '/oturum');
    const kendi = await vt().sorgu<{ islem: string }>("SELECT ri.islem FROM rol_islemi ri JOIN rol r ON r.id = ri.rol_id WHERE r.kod = 'mudur'");
    assert.deepEqual([...ben.kullanici.islemler].sort(), kendi.map((x) => x.islem).sort(), 'izin vekaleti işlem eklemez');
    // Satın alma işlemi olmayan vekil de geçerlidir: koşul, devralınan onayın kendi okuma işlemidir.
    await vt().sorgu("INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, 'satin-alma.talep-ac', $2)", [kim.mud2, kim.yon]);
    await talep('cal', izin('l_vek', 'emp_cal'));
    await karar('sor', 'l_vek', 1);
    assert.deepEqual(await onayKarari(vt(), 'ik.izin-onay-bekliyor', 'l_vek'), ['onaylandi', kim.sor, null]);
    assert.deepEqual(await acikBildirim('l_vek'), [kim.mud2, kim.gmy].sort((a, b) => a - b));
    assert.deepEqual([(await onayi('mud2', 'l_vek'))?.benim, (await onayi('mud2', 'l_vek'))?.adina], [true, 'Ad gmy Deneme']);
    await karar('mud2', 'l_vek', 2);
    assert.deepEqual(await onayKarari(vt(), 'ik.izin-onay-bekliyor', 'l_vek'), ['onaylandi', kim.mud2, kim.gmy]);
    await talep('mud2', izin('l_vekil', 'emp_mud2'));
    assert.deepEqual((await onayi('ik1', 'l_vekil'))?.onaycilar.includes('Ad mud2 Deneme'), false);
    await tamam('gmy', 'POST', `/kisiler/vekaletler/${String(v.id)}/iptal`, { surum: v.surum, not: '' });
    await talep('cal', izin('l_vek2', 'emp_cal'));
    await karar('sor', 'l_vek2', 1);
    assert.equal(await onayi('mud2', 'l_vek2'), undefined);
    const b = (await onayi('ik1', 'l_vek'))!.basamaklar[1]!;
    assert.deepEqual([b.kisi, b.adina], ['Ad mud2 Deneme', 'Ad gmy Deneme'], 'biten vekaletin kaydı değişmez');
  });

  test('madde 10, 31: birim sorumlusu olmayan kişinin talebi ikinci basamaktan başlar ve İK eksikliği görür; onaycı kalan günü ve çakışan izni görür', async () => {
    const g = yeniGun();
    await talep('cal2', izin('l_cakis', 'emp_cal2', { baslangic: g, bitis: g }));
    await talep('cal', izin('l_yil', 'emp_cal', { tur: 'Yıllık izin', baslangic: g, bitis: g }));
    const o = (await onayi('sor', 'l_yil'))!;
    assert.deepEqual([typeof o.kalan, o.cakisan], ['number', [{ ad: 'Ad cal2 Deneme', bekliyor: true }]]);
    const isteyen = (await onayi('cal', 'l_yil'))!;
    assert.deepEqual([isteyen.kalan, isteyen.cakisan, isteyen.eksik], [null, [], null], 'karar bilgisi yalnız onaycıya');
    const kart = (await veri('yon')).kayitlar.find((k) => k.kimlik === 'emp_cal2')!;
    await kaydet('yon', 'personel', { ...kart.govde, yoneticiId: undefined });
    const e = (await onayi('ik1', 'l_cakis'))!;
    assert.deepEqual([e.sirada, e.eksik, e.basamaklar[0]!.durum], [2, 'sorumlu', 'gecildi']);
    assert.equal((await onayi('cal2', 'l_cakis'))?.eksik, null, 'tanım eksiği yalnız İK\'ya');
    await karar('gmy', 'l_cakis', 2);
    await kaydet('yon', 'personel', { ...kart.govde, yoneticiId: 'emp_sor' });
    assert.equal((await onayi('ik1', 'l_cakis'))?.sirada, 3, 'geçilen basamak sonradan açılmaz');
  });

  test('madde 19, 34, 45: basamak satırı olmayan eski kayıtlar; tek kararla kapanmış yarım talep', async () => {
    const g = yeniGun();
    await vt().sorgu(`INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, gun, durum, olusturan_kisi_id, guncelleyen_kisi_id)
      SELECT x.k, p.no, 'Mazeret izni', x.g::date, x.g::date, 1, x.d, $1, $1 FROM ik_personel p, (VALUES ('l_eski1', $2, 'Beklemede'), ('l_eski2', $3, 'Onaylandı')) x (k, g, d) WHERE p.kimlik = 'emp_cal'`,
    [kim.yon, g, yeniGun()]);
    assert.equal((await onayi('ik1', 'l_eski1'))?.sirada, 1);
    assert.equal(await onayi('ik1', 'l_eski2'), undefined, 'geçmişe onay uydurulmaz');
    surum.set('l_eski1', 1);
    await karar('sor', 'l_eski1', 1);
    await vt().sorgu("UPDATE ik_izin SET durum = 'Onaylandı', surum = surum + 1 WHERE kimlik = 'l_eski1'");
    assert.deepEqual((await onayi('ik1', 'l_eski1'))?.basamaklar.map((b) => b.durum), ['onay', 'beklemiyor', 'beklemiyor']);
  });

  test('IK-96 (5047) onaylayan: yalnız İK cevabında ve onaylanmış izinde; basamakların onayları yeniden eskiye, vekaletiyle; geçilen basamak ve bekleyen, reddedilen izin yok; tek kararla kapananda karar veren', async () => {
    const onaylar = async (id: string) => (await veri('ik1')).kayitlar.find((k) => k.kimlik === id)?.onaylar?.map((o) => [o.ad, o.vekaleten, o.ne, o.zaman !== null]);
    assert.deepEqual(await onaylar('l_vek'), [], 'iki basamağı onaylı, üçüncüyü bekleyen');
    const son = await karar('ik1', 'l_vek', 3);
    const uc = [['Ad ik1 Deneme', null, 'İnsan Kaynakları', true], ['Ad mud2 Deneme', 'Ad gmy Deneme', 'Genel Müdür Yardımcısı', true], ['Ad sor Deneme', null, 'Birim sorumlusu', true]];
    assert.deepEqual(son.kayit.onaylar?.map((o) => [o.ad, o.vekaleten, o.ne, o.zaman !== null]), uc, 'yazma cevabı da taşır');
    assert.deepEqual(await onaylar('l_vek'), uc);
    assert.equal((await veri('cal')).kayitlar.some((k) => 'onaylar' in k), false, 'izin sahibine gitmez');
    assert.equal((await veri('sor')).kayitlar.some((k) => 'onaylar' in k), false, 'onaycıya gitmez');
    await karar('ik1', 'l_cakis', 3);
    assert.deepEqual((await onaylar('l_cakis'))?.map((o) => o[2]), ['İnsan Kaynakları', 'Genel Müdür Yardımcısı'], 'geçilen birinci basamak onay değildir');
    await talep('cal', izin('l_retli', 'emp_cal'));
    await karar('sor', 'l_retli', 1);
    await karar('gmy', 'l_retli', 2, 'Reddedildi');
    assert.deepEqual(await onaylar('l_retli'), []);
    // Basamağı eksik onaylı kayıtlar: karar vereni yazılmamışsa kişi uydurulmaz.
    assert.deepEqual([await onaylar('l_eski1'), await onaylar('l_eski2')], [[], []]);
    await vt().sorgu("UPDATE ik_izin SET karar_veren_kisi_id = $1, surum = surum + 1 WHERE kimlik IN ('l_eski1', 'l_eski2')", [kim.gm]);
    const tek = [['Ad gm Deneme', null, null, false]];
    assert.deepEqual([await onaylar('l_eski1'), await onaylar('l_eski2')], [tek, tek]);
    const v = (await veri('ik1')).kayitlar.find((k) => k.kimlik === 'l_vek')!;
    surum.set('l_vek', v.surum);
    await kaydet('ik1', 'izinler', { ...v.govde, durum: 'İptal' });
    assert.deepEqual(await onaylar('l_vek'), uc, 'onaylandıktan sonra iptal edilende ad kalır');
  });

  test('madde 36, 47: onay satırı değişmez, silinmez, boşaltılmaz; izin silinince kalır', async () => {
    await assert.rejects(vt().sorgu('UPDATE ik_izin_onayi SET basamak = 2'));
    await assert.rejects(vt().sorgu('DELETE FROM ik_izin_onayi'));
    await assert.rejects(vt().sorgu('TRUNCATE ik_izin_onayi'));
    const once = (await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM ik_izin_onayi o JOIN ik_izin i ON i.no = o.izin_no WHERE i.kimlik = 'l_akis'"))!.n;
    await tamam('ik1', 'POST', '/ik/izinler/l_akis/iptal', { surum: surum.get('l_akis') });
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM ik_izin_onayi o JOIN ik_izin i ON i.no = o.izin_no WHERE i.kimlik = 'l_akis'"))!.n, once);
  });
});
