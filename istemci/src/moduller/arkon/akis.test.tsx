import { describe, expect, it } from 'vitest';
import type { IslerimCevabi } from '#paylasilan/sozlesme/arkon.ts';
import type { PanoIsi, PanoMakineDurumu, UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { HAL, gecen, terminalAkisi, uretimAkisi } from './akis.tsx';
import { DURUM } from './yeni/uretim-panosu/sutunlar.tsx';

const PANO_MAKINE_DURUMLARI = Object.keys(HAL) as PanoMakineDurumu[];

const AN = Date.parse('2026-03-04T10:00:00+03:00');
const DK = 60_000;
const z = (dk: number) => new Date(AN + dk * DK).toISOString();
const is = (isEmriId: number, ek: Partial<PanoIsi> = {}): PanoIsi => ({
  isEmriId, emirId: isEmriId, emirNo: `ORN-UE-${String(isEmriId)}`, opNo: 10, opAd: 'ORN Gizli işlem', parcaNo: 'ORN-GIZLI', parcaAd: 'ORN Gizli parça', istasyonId: 1, istasyon: 'ORN-IST',
  makineler: [1], kisiler: [{ id: 1, ad: 'ORN Gizli Kişi' }], durum: 'calisiyor', bekleme: 'ORN Gizli neden', baslatilabilir: true, acil: false, termin: null, baslar: null, biter: null, gecikecek: false,
  adet: 50, biten: 12, hatali: 0, kalan: 38, dikkat: null, ...ek,
});
type Durum = NonNullable<UretimPanosuCevabi['makine']>['durumlar'][number];
const durum = (makineId: number, d: PanoMakineDurumu, ek: Partial<Durum> = {}): Durum => ({ makineId, durum: d, isEmriId: null, neden: 'ORN Gizli neden', beri: null, hal: 'calisir', planliDurus: null, bugunHatali: 0, ...ek });
const pano = (durumlar: Durum[], isler: PanoIsi[] = [], kuyruk: Record<number, number[]> = {}): UretimPanosuCevabi => ({
  an: z(0), tarih: '2026-03-04', isler, istasyonlar: [],
  makineler: durumlar.map((d) => ({ id: d.makineId, kod: `ORN-CNC-${String(d.makineId)}`, ad: 'ORN Gizli tezgâh', istasyonId: 1, istasyon: 'ORN-IST', istasyonAd: 'ORN Gizli', kisiler: [{ id: 1, ad: 'ORN Gizli Kişi' }], isler: kuyruk[d.makineId] ?? [], dikkat: null })),
  makine: { durumlar, cagrilar: [{ acan: 'ORN Gizli Kişi', not: 'ORN Gizli neden' }] },
}) as unknown as UretimPanosuCevabi;
const adlari = (v: { satirlar: readonly { ad: string }[] }) => v.satirlar.map((s) => s.ad);

describe('üretim akışı', () => {
  it('her hâlin adı Üretim > Canlı ile aynı, simgesi ya da adı ötekinden ayrıdır (5699 K20)', () => {
    expect(Object.fromEntries(PANO_MAKINE_DURUMLARI.map((d) => [d, HAL[d].ad]))).toEqual(Object.fromEntries(PANO_MAKINE_DURUMLARI.map((d) => [d, DURUM[d]!.ad])));
    const v = uretimAkisi(pano(PANO_MAKINE_DURUMLARI.map((d, i) => durum(i + 1, d))), AN);
    expect(new Set(v.satirlar.map((s) => s.alt)).size).toBe(PANO_MAKINE_DURUMLARI.length);
  });

  it('sıra: duran, geciken, kayıtsız, biteni yakın, boş, planlı duruş, vardiya dışı (5699 K20)', () => {
    const calisan = (id: number, dk: number, gecikecek = false) => is(id, { biter: z(dk), gecikecek });
    const v = uretimAkisi(pano([
      durum(1, 'vardiya-disi'), durum(2, 'planli-durus'), durum(3, 'is-yok'), durum(4, 'calisiyor', { isEmriId: 4 }), durum(5, 'calisiyor', { isEmriId: 5 }), durum(6, 'kayitsiz'), durum(7, 'calisiyor', { isEmriId: 7 }), durum(8, 'durdu'),
    ], [calisan(4, 90), calisan(5, 30), calisan(7, 300, true)]), AN);
    expect(v.satirlar.slice(1, 2).map((s) => [s.alt, s.simge, s.ton])).toEqual([['Çalışıyor, gecikecek', 'alert', 'uyari']]);
    expect(adlari(v)).toEqual([8, 7, 6, 5, 4, 3, 2, 1].map((n) => `ORN-CNC-${String(n)}`));
  });

  it('çalışan iş: ne zamandır, yüzdesi, bitişi ve sıradaki iş; çubuklar üst üste gelmez', () => {
    const v = uretimAkisi(pano([durum(1, 'calisiyor', { isEmriId: 1, beri: z(-80) })], [
      is(1, { biter: z(150) }), is(2, { durum: 'bekliyor', baslar: z(120), biter: z(240) }), is(3, { durum: 'bekliyor', baslar: z(240), biter: z(300), gecikecek: true }), is(4, { durum: 'tamam', baslar: z(300), biter: z(330) }),
    ], { 1: [1, 2, 3, 4] }), AN);
    expect(v.satirlar[0]).toMatchObject({ alt: 'Çalışıyor, 1 sa', baslik: 'ORN-UE-1 OP 10', not: '12 / 50 parça, bitiş 12:30, sıradaki ORN-UE-2 OP 10, 12:00', oran: 24, sayi: { sayi: '%24' } });
    expect(v.satirlar[0]!.cubuklar.map((c) => [c.tur, (c.bas - AN) / DK, (c.son - AN) / DK, c.yazi])).toEqual([['suren', -80, 150, 'ORN-UE-1'], ['sirada', 150, 240, 'ORN-UE-2'], ['gec', 240, 300, 'ORN-UE-3']]);
  });

  it('planlanan başlangıcı geçmiş bekleyen iş sıradaki olarak yazılır, saati uydurulmaz; boş makinede de (Test G2)', () => {
    const isler = [is(1, { biter: z(60) }), is(2, { durum: 'bekliyor', baslar: z(-60), biter: z(60) }), is(3, { durum: 'bekliyor', baslar: z(120), biter: z(180) })];
    const v = uretimAkisi(pano([durum(1, 'calisiyor', { isEmriId: 1 }), durum(2, 'is-yok')], isler, { 1: [1, 2, 3], 2: [2, 3] }), AN);
    expect(v.satirlar.map((s) => s.not)).toEqual(['12 / 50 parça, bitiş 11:00, sıradaki ORN-UE-2 OP 10, planlanan başlangıcı geçti', 'Sıradaki ORN-UE-2 OP 10, planlanan başlangıcı geçti']);
    expect(v.satirlar.map((s) => s.cubuklar.map((c) => c.yazi))).toEqual([['ORN-UE-1', 'ORN-UE-3'], ['ORN-UE-3']]);
  });

  it('duran makinenin işi gecikecekse kart bunu yazar (Test N3)', () => {
    expect(uretimAkisi(pano([durum(1, 'durdu', { isEmriId: 1 })], [is(1, { gecikecek: true, biter: z(60) })]), AN).satirlar[0]).toMatchObject({ alt: 'Durdu', ton: 'dikkat', not: '12 / 50 parça, iş terminden sonra bitecek' });
  });

  it('bilinmeyen başlangıç, bitiş ve hedef yazılmaz, çubuk uydurulmaz (5699 K21)', () => {
    const v = uretimAkisi(pano([durum(1, 'calisiyor', { isEmriId: 1 }), durum(2, 'durdu'), durum(3, 'is-yok', { beri: z(-60) })], [is(1, { adet: 0, biten: 0 })]), AN);
    expect(v.satirlar.map((s) => [s.ad, s.alt, s.cubuklar.length, s.sayi, s.not])).toEqual([['ORN-CNC-2', 'Durdu', 0, null, null], ['ORN-CNC-1', 'Çalışıyor', 0, null, null], ['ORN-CNC-3', 'Açık iş yok', 0, null, null]]);
    expect(uretimAkisi({ ...pano([durum(1, 'durdu')]), makine: null }, AN)).toMatchObject({ satirlar: [], bos: 'Makinelerin durumunu görme yetkiniz yok.' });
  });

  it('iki makineye bölünmüş iş iki satırdır, sayının işin toplamı olduğu yazar (5699 K22)', () => {
    const v = uretimAkisi(pano([durum(1, 'calisiyor', { isEmriId: 1 }), durum(2, 'calisiyor', { isEmriId: 1 })], [is(1, { makineler: [1, 2], biter: z(60) })]), AN);
    expect(v.satirlar.map((s) => [s.ad, s.baslik, s.not])).toEqual([1, 2].map((n) => [`ORN-CNC-${String(n)}`, 'ORN-UE-1 OP 10', '12 / 50 parça (işin toplamı), işin bitişi 11:00']));
  });

  it('gece yarısını aşan işin bitişi günüyle yazılır; bitişi geçmiş iş şimdiye kadar çizilir (5699 K23)', () => {
    const gece = Date.parse('2026-03-04T23:30:00+03:00');
    const v = uretimAkisi(pano([durum(1, 'calisiyor', { isEmriId: 1, beri: z(700) }), durum(2, 'calisiyor', { isEmriId: 2, beri: z(700) })], [is(1, { biter: '2026-03-05T00:20:00+03:00' }), is(2, { biter: '2026-03-04T23:00:00+03:00' })]), gece);
    expect(v.satirlar.map((s) => s.not)).toEqual(['12 / 50 parça, planlanan bitişi geçti (23:00)', '12 / 50 parça, bitiş 05.03 00:20']);
    expect(v.satirlar[0]!.cubuklar[0]!.son).toBe(gece);
    expect(v.isaretler.map((i) => i.yazi)).toEqual(['22:00', '00:00', '02:00', '04:00', '06:00']);
  });

  it('kişi, parça adı, çağrı ve elle yazılan neden hiç yazılmaz (5699 K26)', () => {
    const v = uretimAkisi(pano(PANO_MAKINE_DURUMLARI.map((d, i) => durum(i + 1, d, { isEmriId: 1, beri: z(-10), planliDurus: { baslik: 'ORN Gizli neden', baslangic: z(-10), bitis: z(20) } })), [is(1)]), AN);
    expect(JSON.stringify(v)).not.toMatch(/gizli/i);
    expect(v.satirlar.find((s) => s.alt.startsWith('Planlı'))?.not).toBe('12 / 50 parça, 10:20 saatine kadar');
  });

  it('işin değişmesi satırın anahtarını değiştirir: seçili satır işe döner (5699 K25)', () => {
    const anahtar = (id: number) => uretimAkisi(pano([durum(1, 'calisiyor', { isEmriId: id })], [is(1), is(2)]), AN).satirlar[0]!.anahtar;
    expect(anahtar(1)).not.toBe(anahtar(2));
  });
});

it('geçen süre tek birimle yazılır, yukarı yuvarlanmaz', () => { expect([0, 59, 60, 119, 47 * 60 + 59, 48 * 60, 200 * 60].map((dk) => gecen(AN - dk * DK, AN))).toEqual(['0 dk', '59 dk', '1 sa', '1 sa', '47 sa', '2 gün', '8 gün']); });

describe('terminal akışı', () => {
  type Is = IslerimCevabi['isler'][number];
  const calisan = (ek: Partial<Is> = {}): Is => ({ emirId: 1, emirNo: 'ORN-UE-1', isEmriId: 11, opNo: 10, istasyon: 'ORN-IST', istasyonAd: 'ORN Gizli', mc: 'ORN-CNC-1', makineAd: 'ORN Gizli', giris: z(-80), hedef: 50, yapilan: 12, ...ek });
  it('her iş ayrı satır, bitmeye en yakın üstte; hedefi bilinmeyen yüzdesiz sonda (5699 K21, T18)', () => {
    const v = terminalAkisi({ isler: [calisan({ isEmriId: 12, mc: 'ORN-CNC-3', hedef: null, yapilan: null }), calisan(), calisan({ mc: 'ORN-CNC-2' }), calisan({ isEmriId: 13, mc: null, hedef: 10, yapilan: 9, bolunmus: true })] }, AN);
    expect(v.satirlar.map((s) => [s.ad, s.alt, s.not, s.sayi?.sayi])).toEqual([
      ['ORN-IST', '1 sa', '9 / 10 parça (işin toplamı)', '%90'], ['ORN-CNC-1, ORN-CNC-2', '1 sa', '12 / 50 parça', '%24'], ['ORN-CNC-3', '1 sa', '— / — parça', undefined],
    ]);
    expect(JSON.stringify(v)).not.toMatch(/gizli/i);
  });
  it('bilgisayarın saati geride olsa da geçen süre eksiye düşmez (5699 T17)', () => {
    const v = terminalAkisi({ isler: [calisan({ giris: z(5) })] }, AN);
    expect(v.satirlar[0]!.alt).toBe('0 dk');
    expect(v.satirlar[0]!.cubuklar[0]!.bas).toBeLessThanOrEqual(AN);
  });
});
