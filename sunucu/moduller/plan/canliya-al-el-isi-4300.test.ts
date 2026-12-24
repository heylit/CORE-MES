import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KuyrukYazCevabi, PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { canliOzeti, PLANLAMA_ANAHTARI } from './disari.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 4300: kişinin el işi kuyruğa (canlıya alma bu yazımla taslak kurar) işin istasyonunun iş merkezi ve kişinin vardiyasıyla yazılır; sığmayan
// işlerin hepsi tek retle döner ve hiçbiri yazılmaz. Deneme: Gündüz merkezi yalnız ilk yarı (00-12), Çift merkez iki yarı; iki insanlı
// istasyon (GA Gündüz merkezinde, CB Çift merkezde); 'Deneme operator' ikisinde yetkin, vardiyası son yarı (12-24). Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): el işi istasyonun takvimiyle yazılır (4300)', () => {
  const o = planTestOrtami();
  const sahip = () => o.durum().ortam!.sahip;
  const merkez = async (kod: string, vardiyalar: number[]) => {
    const { id } = await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/is-merkezleri', { kod, ad: `Deneme ${kod}`, aciklama: null });
    await sahip().sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, v FROM generate_series(1, 7) g, unnest($2::int[]) v', [id, vardiyalar]);
    return id;
  };
  const istasyon = async (kod: string, merkezId: number) => {
    const { id } = await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/istasyonlar', { kod, ad: `Deneme ${kod}`, isMerkeziId: merkezId });
    await sahip().sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [id]);
    await sahip().sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE ad = 'Deneme operator'", [id]);
    return id;
  };
  const operatorVardiyasi = (vardiyaId: number) => sahip().sorgu(`INSERT INTO vardiya_kisi (kisi_id, vardiya_id) SELECT id, $1 FROM kisi WHERE ad = 'Deneme operator'
    ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id`, [vardiyaId]);
  let sayac = 0;
  const kur = async () => {
    const [ilk, son] = o.durum().tamGun;
    const n = String(++sayac);
    const ga = await istasyon(`RT-GA${n}`, await merkez(`RT-GM${n}`, [ilk!]));
    const cb = await istasyon(`RT-CB${n}`, await merkez(`RT-CM${n}`, [ilk!, son!]));
    await operatorVardiyasi(son!);
    return { ga, cb };
  };
  // Her iş ayrı emrin tek adımıdır: biri sığmayınca ötekinin öncülü olmaz.
  const tekAdim = async (istasyonId: number, birimSureDk = 2) =>
    (await o.isEmirleriAc([o.yeniAdim({ kaynak: { tur: 'istasyon', id: istasyonId }, ayarSuresiDk: 0, birimSureDk })]))[0]!;
  const is = (p: PlanCevabi, id: number) => p.yerlesmemis.find((x) => x.isEmriId === id) ?? p.yerlesimler.find((x) => x.isEmriId === id)!;
  const yaz = (p0: PlanCevabi, idler: number[]) => o.istek(o.c.planlama, 'POST', '/plan/kuyruklari-yaz', {
    planSurumu: p0.surum,
    kuyruklar: [{ kaynak: { tur: 'kisi', id: o.durum().operatorId }, baslangic: ileriAn(1, 0).toISOString(),
      isler: idler.map((id) => ({ emirNo: is(p0, id).emirNo, opNo: is(p0, id).opNo, dondurulmus: false, elle: false })) }],
  });
  // Tesis Europe/Istanbul (UTC+3, yaz saati yok).
  const tesisSaati = (an: string) => (new Date(an).getUTCHours() + 3) % 24;
  const SAAT = 3_600_000;

  test('CE-01: akşamcı kişinin çift vardiyalı istasyondaki işi akşam yazılır; üç işten yalnız gündüz açık istasyonun ikisi sığmaz: tek ret, sığan da yazılmaz', async () => {
    const { ga, cb } = await kur();
    const a1 = await tekAdim(ga), a2 = await tekAdim(ga), b1 = await tekAdim(cb);
    const p0 = await o.planOku();
    const r = await yaz(p0, [a1, b1, a2]);
    assert.equal(r.statusCode, 409, r.body);
    const g = r.json<{ mesaj: string; ayrinti?: { sigmayan: { emirNo: string; opNo: number }[] } }>();
    const ileti = g.mesaj;
    assert.match(ileti, /^2 iş planlama ufkunda sığmıyor: /);
    for (const id of [a1, a2]) assert.ok(ileti.includes(`${is(p0, id).emirNo} OP ${String(is(p0, id).opNo)}`), ileti);
    assert.deepEqual(g.ayrinti?.sigmayan.map((x) => x.emirNo).sort(), [is(p0, a1).emirNo, is(p0, a2).emirNo].sort());
    assert.ok(!ileti.includes(is(p0, b1).emirNo), 'sığan iş iletide yok');
    const p1 = await o.planOku();
    assert.deepEqual(p1.yerlesimler.filter((y) => [a1, a2, b1].includes(y.isEmriId)), p0.yerlesimler.filter((y) => [a1, a2, b1].includes(y.isEmriId)), 'ret hiçbir yeri yazmaz');
    const k = await yaz(await o.planOku(), [b1]);
    assert.equal(k.statusCode, 200, k.body);
    const y = (await o.planOku(k.json<KuyrukYazCevabi>().taslak)).yerlesimler.find((x) => x.isEmriId === b1);
    assert.deepEqual(y?.kaynak, { tur: 'kisi', id: o.durum().operatorId });
    assert.ok(tesisSaati(y!.baslangic) >= 12, `akşam başlar: ${y!.baslangic}`);
  });

  // Eski kayıtlı plan: el işi kişinin tek tezgâhında (kisi-<kişi>) kurulmuştur. Canlıya alma işin istasyonunun takvimini kullanır; sığmayanlar
  // tek iletide, plan yeniden kurulsun diye söylenir.
  type Calisma = Record<string, unknown> & { dataVer: number; plan: (Record<string, unknown> & { ops: Record<string, { m: string; job?: string }> }) | null };
  const calismaOku = async () => {
    const r = await o.tamam<PlanlamaCalismasiCevabi>(o.c.planlama, 'GET', '/plan/planlama-calismasi');
    return { calisma: r.calisma as unknown as Calisma, surum: r.surum };
  };
  const calismaKaydet = async (calisma: Calisma, beklenenSurum: number | null) =>
    (await o.tamam<{ kayit: { surum: number } }>(o.c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: calisma, beklenenSurum })).kayit.surum;
  const planKur = async (surum: number) => {
    const { is } = await o.tamam<{ is: string }>(o.c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum, istek: { tur: 'plan-kur' } });
    for (let i = 0; i < 600; i++) {
      const d = await o.tamam<DegerlendirmeDurumuCevabi>(o.c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      if (d.durum === 'bitti') return d.cevap.sonuc.tur === 'plan-kur' ? d.cevap.sonuc.plan as unknown as NonNullable<Calisma['plan']> : assert.fail('plan kurulmadı');
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      await new Promise((t) => { setTimeout(t, 100); });
    }
    return assert.fail('plan kurma sonucu gelmedi');
  };
  test('CE-04: eski kimlikle (kisi-<kişi>) kurulmuş plan canlıya alınırken istasyonunda sığmayan el işi toplu iletide döner, plan yeniden kurulmalı', async () => {
    const { ga } = await kur();
    const [ilk, son] = o.durum().tamGun;
    const a = await tekAdim(ga);
    const no = is(await o.planOku(), a).emirNo;
    // Eski plan kişinin kendi takvimiyle kurulmuştu: kişi o an GA'nın açık yarısında çalışıyormuş gibi kurulur, sonra vardiyası son yarıya döner.
    await operatorVardiyasi(ilk!);
    const bos = await calismaOku();
    const kurulan = await planKur(await calismaKaydet(bos.calisma, bos.surum));
    await operatorVardiyasi(son!);
    // Motor el işini istasyonun tezgâhına (kisi-<kişi>-<istasyon>) koyabilir; eski kimlikli plan, kimlik eskiye çevrilerek kurulur.
    const eskiKimlik = `kisi-${String(o.durum().operatorId)}`;
    const ops = Object.fromEntries(Object.entries(kurulan.ops).map(([k, x]) => [k, x.m.startsWith(`${eskiKimlik}-`) ? { ...x, m: eskiKimlik } : x]));
    assert.ok(Object.values(ops).some((x) => x.m === eskiKimlik), `el işi kişinin eski kimlikli tezgâhında: ${JSON.stringify(kurulan.ops)}`);
    const { calisma, surum } = await calismaOku();
    const dataVer = calisma.dataVer + 1;
    const s2 = await calismaKaydet({ ...calisma, dataVer, plan: { ...kurulan, ops, dataVer, kaynak: 'sifir' } }, surum);
    const r = await o.istek(o.c.planlama, 'POST', '/plan/planlama-calismasi/canliya-al', { ad: 'Eski kimlik', calismaSurumu: s2, dortSaatGerekcesi: 'Deneme gerekçesi' });
    assert.equal(r.statusCode, 409, r.body);
    const ileti = r.json<{ mesaj: string }>().mesaj;
    assert.match(ileti, /Planı yeniden kurup tekrar deneyin\.$/);
    assert.ok(ileti.includes(`${no} OP `), ileti);
  });

  // Risk p2 (Test bakışı): canlıya alma gece yarısını aşan vardiyayı ve kişinin onaylı iznini işin istasyonunun takviminde kapatır.
  test('CE-02: gece yarısını aşan vardiya: el işi gecenin iki parçasına yayılır', async () => {
    const [gece] = (await sahip().sorgu<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('RT gece', '22:00', '06:00') RETURNING id")).map((x) => x.id);
    const ist = await istasyon('RT-NA', await merkez('RT-NM', [gece!]));
    await operatorVardiyasi(gece!);
    // 10 adet x 60 dk = 10 saat: yarından 00:00-06:00 (önceki gecenin vardiyası) ve 22:00-02:00.
    const id = await tekAdim(ist, 60);
    const k = await yaz(await o.planOku(), [id]);
    assert.equal(k.statusCode, 200, k.body);
    const y = (await o.planOku(k.json<KuyrukYazCevabi>().taslak)).yerlesimler.find((x) => x.isEmriId === id)!;
    const bas = Date.parse(y.baslangic), gun0 = ileriAn(1, 0).getTime();
    assert.equal(bas, gun0, `gecenin ikinci yarısından başlar: ${y.baslangic}`);
    assert.equal(Date.parse(y.bitis) - bas, 26 * SAAT, `06:00-22:00 arası boş, bitiş ertesi 02:00: ${y.bitis}`);
  });

  // Canlıya aldığı el işi kişinin canlı kuyruğunda kalır: CE-02'den sonradır (onun ilk gününü doldurmasın); CE-03'ün işi ertesi gündedir.
  test('CE-05 (4476): canlıya alınan el işi canlı plan özetinde kişinin kuyruğundadır; makine kuyruklarına girmez', async () => {
    const { cb } = await kur();
    const b1 = await tekAdim(cb);
    const p0 = await o.planOku();
    const k = await yaz(p0, [b1]);
    assert.equal(k.statusCode, 200, k.body);
    const taslak = k.json<KuyrukYazCevabi>().taslak;
    const gonderme = await o.tamam<SenaryolarCevabi>(o.c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/onaya-gonder`, { surum: (await o.planOku(taslak)).taslak!.surum });
    const surum = gonderme.senaryolar.find((x) => x.id === taslak)!.surum;
    await o.tamam(o.c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/canliya-al`, { surum, cakismalariKabul: true });
    const ozet = await o.vt().tx((db) => canliOzeti(db));
    const b1Anahtari = `${is(p0, b1).emirNo}|${String(is(p0, b1).opNo)}`;
    assert.ok(ozet.kisiKuyruklari?.find((q) => q.kisiId === o.durum().operatorId)?.isler.some((x) => x.anahtar === b1Anahtari), JSON.stringify(ozet.kisiKuyruklari));
    assert.equal(ozet.kuyruklar.some((q) => q.isler.some((x) => x.anahtar === b1Anahtari)), false, 'makine kuyruğunda yok');
  });

  test('CE-03: kişinin onaylı izinli günü işin istasyonunun takviminde de kapalıdır: iş ertesi günün vardiyasında başlar', async () => {
    const { cb } = await kur();
    const gun = tesisGunu(ileriAn(1, 0).getTime());
    await o.tamam(o.c.yonetici, 'POST', '/ik/personel/emp_4300/kaydet',
      { govde: { id: 'emp_4300', kind: 'emp', ad: 'Deneme', soyad: 'Operator', isMerkeziId: o.durum().merkezId, kisiId: o.durum().operatorId }, surum: null });
    await o.tamam(o.c.yonetici, 'POST', '/ik/izinler/leave_4300/kaydet',
      { govde: { id: 'leave_4300', kind: 'leave', empId: 'emp_4300', tur: 'Hastalık / rapor', baslangic: gun, bitis: gun, gun: 1, durum: 'Onaylandı' }, surum: null });
    // İzin bu dosyanın son testindedir: dosyanın veritabanı kendinindir, ötekiler etkilenmez.
    const id = await tekAdim(cb);
    const k = await yaz(await o.planOku(), [id]);
    assert.equal(k.statusCode, 200, k.body);
    const y = (await o.planOku(k.json<KuyrukYazCevabi>().taslak)).yerlesimler.find((x) => x.isEmriId === id)!;
    assert.equal(Date.parse(y.baslangic), ileriAn(2, 12).getTime(), `izinli gün atlanır, ertesi akşam başlar: ${y.baslangic}`);
  });
});
