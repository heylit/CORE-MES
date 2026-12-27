import assert from 'node:assert/strict';
import { before } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

const FARK_DK = 1;
// Kaydı olmayan dönüş canlıda gerçek andan sayılır; Kokpit'in şimdisi çeyrek saate yuvarlıdır.
export const DONUS_FARK_DK = 16;
export const GUN_MS = 86_400_000;
export const DONUS_GEC = 'Fasondan dönüş teslim tarihinden sonra.';
export type Adim = Parameters<ReturnType<typeof taslaktanCanliyaOrtami>['isEmirleriAc']>[0][number];

export type Satir = { is: string; tezgah: string; baslangic: number; bitis: number };

// Kokpit ile canlı planı karşılaştıran test dosyalarının ortağı (kendi testi yoktur). describe içinde çağrılır; kancaları kaydeder.
export function kokpitCanliOrtami() {
  const o = taslaktanCanliyaOrtami();
  const { c, tamam, istek, planla, calismaOku, calismaKaydet, CANLIYA, govde, ortamAl } = o;
  const istasyon: Record<string, number> = {};
  const makineler: Record<string, number> = {};
  const makine = (kod: string) => ({ tur: 'makine' as const, id: makineler[kod]! });
  const fasoncu: Record<string, number> = {};
  const vardiyaNo = { gunduz: 0, gece: 0 };
  // saat-serbest: motor planın ilk gününü kendi gerçek saatinden alır; saat testin başladığı anda durur
  const gun = (n: number) => tesisGunu(Date.now() + n * GUN_MS);
  const ist = (ad: string): Adim['kaynak'] => ({ tur: 'istasyon', id: istasyon[ad]! });
  const vardiyaAc = async (ad: string, bas: string, bit: string, molaBas: string, molaBit: string) => {
    const { id } = (await ortamAl().sahip.tek<{ id: number }>('INSERT INTO vardiya (ad, baslangic, bitis) VALUES ($1, $2, $3) RETURNING id', [ad, bas, bit]))!;
    await ortamAl().sahip.sorgu('INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, $2, $3)', [id, molaBas, molaBit]);
    return id;
  };
  before(async () => {
    const s = ortamAl().sahip;
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'ES-IM', ad: 'ORN merkez', aciklama: null });
    vardiyaNo.gunduz = await vardiyaAc('ORN gündüz', '08:00', '18:00', '12:00', '13:00');
    vardiyaNo.gece = await vardiyaAc('ORN gece', '20:00', '06:00', '01:00', '01:30');
    for (const [id, son] of [[vardiyaNo.gunduz, 5], [vardiyaNo.gece, 4]]) await s.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, $3::int) g', [merkez.id, id, son]);
    for (const [ad, sayi] of [['C', 3], ['D', 1], ['E', 2]] as const) {
      istasyon[ad] = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: `ES-${ad}`, ad: `ORN ${ad}`, isMerkeziId: merkez.id })).id;
      for (let i = 1; i <= sayi; i += 1) makineler[`ES-${ad}${String(i)}`] = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: `ES-${ad}${String(i)}`, ad: `ORN ${ad}${String(i)}`, istasyonId: istasyon[ad] })).id;
    }
    for (const ad of ['Kaplama', 'Isıl işlem']) fasoncu[ad] = (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: `ORN ${ad}`, tur: 'tedarikci', fason: true })).firma.id;
    istasyon['EL'] = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'ES-EL', ad: 'ORN el istasyonu', isMerkeziId: merkez.id })).id;
    await s.sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [istasyon['EL']]);
  });
  const operatorler = async (liste: readonly { vardiya: number; istasyonlar: readonly string[] }[]) => {
    const s = ortamAl().sahip;
    await s.sorgu('DELETE FROM istasyonlar_yetkinlik');
    await s.sorgu('DELETE FROM vardiya_kisi');
    for (const [n, k] of liste.entries()) {
      const { id } = (await s.tek<{ id: number }>('INSERT INTO kisi (ad) VALUES ($1) RETURNING id', [`ORN operatör ${String(n)}`]))!;
      for (const x of k.istasyonlar) await s.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [id, istasyon[x]]);
      await s.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [id, k.vardiya]);
    }
  };
  const kisitlariAc = async (kapali: string[] = []) => {
    const { calisma, surum } = await calismaOku();
    await calismaKaydet({ ...calisma, kapali, kisitSurum: 2 }, surum);
  };
  const kokpit = async (): Promise<Satir[]> => {
    const { calisma } = await calismaOku();
    const D = calisma['D'] as { meta: { baslangic: string }; siparisler: { id: string; ad: string }[] };
    const sifir = Date.parse(`${D.meta.baslangic}T00:00:00+03:00`);
    const emirNo = new Map(D.siparisler.map((x) => [String(x.id), x.ad]));
    return Object.entries(calisma.plan!.ops).filter(([, r]) => r.C > r.S && !(r as { fas?: unknown }).fas)
      .map(([id, r]) => ({ is: `${emirNo.get(String(r.job))!}|${id.split('.')[1]!}`, tezgah: String(r.m), baslangic: sifir + r.S * 3_600_000, bitis: sifir + r.C * 3_600_000 }));
  };
  const menuGeciken = async () => (await tamam<{ plan: number }>(c.yonetici, 'GET', '/plan/menu-sayaclari')).plan;
  // Son canlıya almanın plan geçmişine yazdığı emir bitişleri; bitişi bilinmeyen terminli emir geç sayılır.
  const emirBitisleri = async () => new Map((await ortamAl().sahip.sorgu<{ no: string; bitis: Date | null; gec: boolean }>(
    `SELECT u.emir_no AS no, e.tahmini_bitis AS bitis, e.termin IS NOT NULL AND coalesce(e.tahmini_bitis > ((e.termin + 1)::timestamp AT TIME ZONE 'Europe/Istanbul') + interval '1 minute', true) AS gec
       FROM plan_olcumu_emri e JOIN uretim_emri u ON u.id = e.uretim_emri_id WHERE e.olcum_id = (SELECT max(id) FROM plan_olcumu)`)).map((x) => [x.no, { bitis: x.bitis?.getTime() ?? null, gec: x.gec }]));
  const canliAyni = async (surum: number, mesaj: string, esitBitis = true): Promise<Map<string, PlanCevabi['yerlesimler'][number]>> => {
    const beklenen = await kokpit();
    const cevap = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum }));
    assert.equal(cevap.statusCode, 200, `${mesaj}: ${cevap.body.slice(0, 400)}`);
    assert.deepEqual(cevap.json<{ itilen?: unknown[] }>().itilen ?? [], [], `${mesaj}: ileri itilen iş yok`);
    const canli = new Map((await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.map((y) => [`${y.emirNo}|${String(y.opNo)}`, y]));
    assert.ok(beklenen.length > 0);
    const ayri = beklenen.flatMap((k) => {
      const y = canli.get(k.is);
      if (y === undefined) return [`${k.is} canlıda yok`];
      const fark = Math.max(Math.abs(Date.parse(y.baslangic) - k.baslangic), Math.abs(Date.parse(y.bitis) - k.bitis)) / 60_000;
      return (y.kaynak.tur === 'kisi' ? k.tezgah.startsWith(`kisi-${String(y.kaynak.id)}`) : String(y.kaynak.id) === k.tezgah) && fark <= FARK_DK + 1e-6 ? [] : [`${k.is} tezgâh ${k.tezgah}/${String(y.kaynak.id)}, fark ${fark.toFixed(1)} dk`];
    });
    assert.deepEqual(ayri, [], mesaj);
    // Geciken emirler de iki yerde aynıdır; iki hesap da emrin son işinin bitişine bakar.
    const plan = (await calismaOku()).calisma.plan!, D = (await calismaOku()).calisma['D'] as { meta: { baslangic: string }; siparisler: { id: string; ad: string }[] };
    const gecikenler = Object.entries(plan['J'] as Record<string, { T: number }>).filter(([, x]) => x.T > FARK_DK / 60).map(([id]) => D.siparisler.find((x) => String(x.id) === id)!.ad);
    const canliGeciken = new Set([...canli.values()].filter((y) => y.uyarilar.some((u) => u === 'Teslim tarihinden sonra bitiyor.' || u === DONUS_GEC)).map((y) => y.emirNo));
    const icIsli = new Set([...canli.values()].map((y) => y.emirNo));
    assert.deepEqual([...canliGeciken].sort(), gecikenler.filter((x) => icIsli.has(x)).sort(), `${mesaj}: geciken emirler`);
    // 5217: iç işi kalmamış emir de sayılır; emrin bitişi plan geçmişine Kokpit'teki saatiyle yazılır.
    const olcum = await emirBitisleri(), sonrasi = Object.entries(plan['J'] as Record<string, { C: number }>).flatMap(([id, x]) => {
      const no = D.siparisler.find((y) => String(y.id) === id)!.ad, o = olcum.get(no), k = Date.parse(`${D.meta.baslangic}T00:00:00+03:00`) + x.C * 3_600_000;
      if (o === undefined) return [`${no} plan geçmişinde yok`];
      return o.bitis !== null && Math.abs(o.bitis - k) <= DONUS_FARK_DK * 60_000 ? [] : [`${no} Kokpit ${new Date(k).toISOString()}, canlı ${o.bitis === null ? 'bilinmiyor' : new Date(o.bitis).toISOString()}`];
    });
    if (esitBitis) assert.deepEqual(sonrasi, [], `${mesaj}: emirlerin bitişi`);
    assert.deepEqual([...olcum].filter(([, x]) => x.gec).map(([no]) => no).sort(), gecikenler.sort(), `${mesaj}: plan geçmişindeki geciken emirler`);
    assert.equal(await menuGeciken(), gecikenler.length, `${mesaj}: menüdeki sayı`);
    return canli;
  };

  const firmaAyari = async (firma: string, ayar: Record<string, unknown>) => {
    await planla();
    const { calisma, surum } = await calismaOku();
    const D = calisma['D'] as { fasoncular: { id: string }[] };
    await calismaKaydet({ ...calisma, D: { ...D, fasoncular: D.fasoncular.map((f) => (f.id === String(fasoncu[firma]) ? { ...f, ...ayar } : f)) } } as typeof calisma, surum);
  };
  const GUNLER = ['pzt', 'sal', 'car', 'per', 'cum'];
  const VARSAYILAN = { cikisGunleri: GUNLER, cikisSaat: 16, kapasite: null };
  // İç iş firmanın çıkış saatinde biterse dönüş gün sayısından da bilinir ve kaydı tutulmaz. Kayıt bekleyen testler iki vardiyanın arasındaki
  // saati kullanır: iş o saatte bitemez.
  const VARDIYA_ARASI = { ...VARSAYILAN, cikisSaat: 19 };
  return {
    ...o, istasyon, makineler, makine, fasoncu, vardiyaNo, gun, ist, operatorler, kisitlariAc, kokpit, menuGeciken, emirBitisleri, canliAyni, firmaAyari,
    VARSAYILAN, VARDIYA_ARASI,
  };
}
