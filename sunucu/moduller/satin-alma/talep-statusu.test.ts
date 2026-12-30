import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TALEP_STATULERI, TALEP_STATU_ADLARI } from '#paylasilan/sozlesme/satin-alma.ts';
import { kalemKapanislari, talepOnayiReddi, talepStatusu, tamTalepStatusu } from './kurallar.ts';

// 4420 E2 (4416 a): görünen talep statüsü saklanan durumdan ve sipariş satırlarından hesaplanır; ayrı akış yoktur.
type Girdi = Parameters<typeof talepStatusu>[0];
const kalem = (id: string, miktar: string | null, birim = 'adet') => ({ id, miktar, birim }) as unknown as Girdi['kalemler'][number];
const satir = (kalemId: string, miktar: string, teslimAlinan: string | null = null, birim = 'adet'): { kalemId: string; miktar: string; birim: string; teslimAlinan: string | null; iadeEdilen?: string } =>
  ({ kalemId, miktar, birim, teslimAlinan });
const siparis = (satirlar: ReturnType<typeof satir>[], teslimDurumu: 'bekleniyor' | 'kismi' | 'tamam' = 'bekleniyor', kapanis: 'gelmeden' | 'kalani' | null = null) =>
  ({ teslimDurumu, kapanis, satirlar }) as unknown as NonNullable<Girdi['karar']>['siparisler'][number];
const t = (durum: Girdi['durum'], kalemler: Girdi['kalemler'] = [], siparisler: NonNullable<Girdi['karar']>['siparisler'] | null = null): Girdi =>
  ({ durum, kalemler, karar: siparisler === null ? null : { siparisler }, onaylar: [] });

test('saklanan durumdan gelen statüler: onay bekliyor, satın almada, teklifte, seçim onayında, iptal', () => {
  assert.equal(talepStatusu(t('talep_onayda')), 'onay_bekliyor');
  assert.equal(talepStatusu(t('taslak')), 'satin_almada');
  assert.equal(talepStatusu(t('teklif_isteniyor')), 'teklifte');
  assert.equal(talepStatusu(t('degerlendirme')), 'teklifte');
  assert.equal(talepStatusu(t('onayda')), 'secim_onayinda');
  // 4642: onaylı karar siparişe çevrilene kadar Teklif onaylandı; son kayıt ret ise yine Teklif onayında.
  const onay = (sonuc: 'onay' | 'ret', zaman = '2026-12-20T10:00:00.000Z') => ({ sonuc, zaman });
  assert.equal(talepStatusu({ ...t('onayda'), onaylar: [onay('onay')] }), 'teklif_onaylandi');
  assert.equal(talepStatusu({ ...t('onayda'), onaylar: [onay('onay'), onay('ret')] }), 'secim_onayinda');
  // Sipariş kapısıyla aynı ölçü: kur kilidinden önceki onay sayılmaz, sonraki sayılır.
  const kilitli = (zaman: string): Girdi => ({ ...t('onayda'), karar: { kurKilidi: '2026-12-20T12:00:00.000Z', siparisler: [] }, onaylar: [onay('onay', zaman)] });
  assert.equal(talepStatusu(kilitli('2026-12-20T11:00:00.000Z')), 'secim_onayinda');
  assert.equal(talepStatusu(kilitli('2026-12-20T13:00:00.000Z')), 'teklif_onaylandi');
  assert.equal(TALEP_STATU_ADLARI.onay_bekliyor, '2. onay bekliyor');
  assert.equal(TALEP_STATU_ADLARI.secim_onayinda, 'Teklif onayında');
  assert.equal(TALEP_STATU_ADLARI.teklif_onaylandi, 'Teklif onaylandı');
  assert.equal(talepStatusu(t('iptal', [kalem('k1', '10')], [siparis([satir('k1', '10', '10')], 'tamam')])), 'iptal');
});

test('siparişteki talep: kalem miktarı karşılanınca siparişte, eksikse kısmi siparişte', () => {
  const ks = [kalem('k1', '10'), kalem('k2', '5')];
  assert.equal(talepStatusu(t('siparis_verildi', ks, [siparis([satir('k1', '10'), satir('k2', '5')])])), 'sipariste');
  assert.equal(talepStatusu(t('siparis_verildi', ks, [siparis([satir('k1', '10')])])), 'kismi_sipariste');
  assert.equal(talepStatusu(t('siparis_verildi', ks, [siparis([satir('k1', '6'), satir('k2', '5')])])), 'kismi_sipariste');
  // Bölünmüş karar: aynı kalem iki tedarikçide.
  assert.equal(talepStatusu(t('siparis_verildi', ks, [siparis([satir('k1', '6'), satir('k2', '5')]), siparis([satir('k1', '4')])])), 'sipariste');
});

test('teslim: bir kalemde teslim varsa kısmi geldi, hepsi gelince karşılandı', () => {
  const ks = [kalem('k1', '10'), kalem('k2', '5')];
  assert.equal(talepStatusu(t('siparis_verildi', ks, [siparis([satir('k1', '10', '3'), satir('k2', '5')], 'kismi')])), 'kismi_geldi');
  assert.equal(talepStatusu(t('siparis_verildi', ks, [siparis([satir('k1', '10', '10'), satir('k2', '5', '5')], 'tamam')])), 'karsilandi');
  assert.equal(talepStatusu(t('siparis_verildi', ks, [siparis([satir('k1', '10', '10')], 'tamam'), siparis([satir('k2', '5')])])), 'kismi_geldi');
});

test('5692: kalanı kapatılan talep karşılanmış görünmez; beklenecek mal kaldıkça açık talep gibi yazar', () => {
  const ks = [kalem('k1', '10'), kalem('k2', '5')];
  const hal = (durum: Girdi['durum'], ...siparisler: NonNullable<Girdi['karar']>['siparisler'][number][]) => talepStatusu(t(durum, ks, siparisler));
  assert.equal(hal('teslim_alindi', siparis([satir('k1', '10'), satir('k2', '5')], 'bekleniyor', 'gelmeden')), 'gelmeden_kapatildi');
  assert.equal(hal('teslim_alindi', siparis([satir('k1', '10', '9'), satir('k2', '5')], 'kismi', 'kalani')), 'kalani_kapatildi');
  // Biri tam geldi, öteki hiç gelmeden kapandı.
  assert.equal(hal('teslim_alindi', siparis([satir('k1', '10', '10')], 'tamam'), siparis([satir('k2', '5')], 'bekleniyor', 'gelmeden')), 'kalani_kapatildi');
  // Geleni iade edilmiş: net sıfır, ama hiç gelmedi denmez.
  assert.equal(hal('teslim_alindi', siparis([{ ...satir('k1', '10', '0'), iadeEdilen: '10' }, satir('k2', '5')], 'bekleniyor', 'kalani')), 'kalani_kapatildi');
  // Öteki sipariş açık: gelmediyse Siparişte, geldiyse Kısmi geldi.
  assert.equal(hal('siparis_verildi', siparis([satir('k1', '10')], 'bekleniyor', 'gelmeden'), siparis([satir('k2', '5')])), 'sipariste');
  assert.equal(hal('siparis_verildi', siparis([satir('k1', '10', '4')], 'kismi', 'kalani'), siparis([satir('k2', '5')])), 'kismi_geldi');
  // Kalem iki siparişte: biri kapandı, öteki açıkken kalem hâlâ beklenir.
  assert.equal(talepStatusu(t('siparis_verildi', [ks[0]!], [siparis([satir('k1', '6')], 'bekleniyor', 'gelmeden'), siparis([satir('k1', '4')])])), 'sipariste');
  assert.deepEqual([...kalemKapanislari([siparis([satir('k1', '6')], 'bekleniyor', 'gelmeden'), siparis([satir('k1', '4')])])], []);
  assert.deepEqual([...kalemKapanislari([siparis([satir('k1', '6')], 'bekleniyor', 'gelmeden'), siparis([satir('k1', '4', '4'), satir('k2', '5', '5')], 'tamam')])], [['k1', 'kalani']]);
});

test('5692: birleştirilmiş kaynak talep yalnız kendi kaleminin kapanışını yazar', () => {
  const kaynak = { ...t('taslak'), id: 'kaynak' };
  const birlesik = { ...t('siparis_verildi', [kalem('k1', '10'), kalem('k2', '5')], [siparis([satir('k1', '10')], 'bekleniyor', 'gelmeden'), siparis([satir('k2', '5')])]),
    kaynaklar: [{ talepId: 'kaynak', kalemIdleri: ['k1'] }, { talepId: 'diger', kalemIdleri: ['k2'] }] } as unknown as Parameters<typeof tamTalepStatusu>[1];
  assert.equal(tamTalepStatusu(kaynak, birlesik), 'gelmeden_kapatildi');
  assert.equal(tamTalepStatusu({ ...kaynak, id: 'diger' }, birlesik), 'sipariste');
});

test('birim farkı: sipariş birimi kalemden farklıysa miktar karşılaştırılmaz, satırın varlığı sipariş sayılır', () => {
  const ks = [kalem('k1', '10', 'adet')];
  assert.equal(talepStatusu(t('siparis_verildi', ks, [siparis([satir('k1', '2', null, 'kg')])])), 'sipariste');
  assert.equal(talepStatusu(t('siparis_verildi', [kalem('k1', null)], [siparis([satir('k1', '1')])])), 'sipariste');
});

test('kalemsiz siparişteki talep siparişte, teslim alınmış kalemsiz talep karşılandı', () => {
  assert.equal(talepStatusu(t('siparis_verildi')), 'sipariste');
  assert.equal(talepStatusu(t('teslim_alindi')), 'karsilandi');
});

test('4582: talep eden görünümü kararı boşaltır; statü tam talepten hesaplanır (görünümde siparişi tam talep kısmi görünmez)', () => {
  const ks = [kalem('k1', '399')];
  const tam = { ...t('siparis_verildi', ks, [siparis([satir('k1', '399')])]), id: 'a' };
  assert.equal(talepStatusu({ ...tam, karar: null }), 'kismi_sipariste');
  assert.equal(tamTalepStatusu(tam), 'sipariste');
  assert.equal(tamTalepStatusu({ ...t('siparis_verildi', ks, [siparis([satir('k1', '200')])]), id: 'a' }), 'kismi_sipariste');
  assert.equal(tamTalepStatusu({ ...t('siparis_verildi', ks, [siparis([satir('k1', '399', '100')], 'kismi')]), id: 'a' }), 'kismi_geldi');
  assert.equal(tamTalepStatusu({ ...t('siparis_verildi', ks, [siparis([satir('k1', '399', '399')], 'tamam')]), id: 'a' }), 'karsilandi');
});

test('4582: birleştirilmiş kaynak talep statüsünü birleşik talebin durumu ve siparişlerinden, yalnız kendi kalemleriyle alır', () => {
  const kaynak = { ...t('taslak'), id: 'kaynak' };
  const birlesik = { ...t('siparis_verildi', [kalem('k1', '10'), kalem('k2', '5')], [siparis([satir('k1', '10')])]),
    kaynaklar: [{ talepId: 'kaynak', kalemIdleri: ['k1'] }, { talepId: 'diger', kalemIdleri: ['k2'] }] } as unknown as Parameters<typeof tamTalepStatusu>[1];
  assert.equal(tamTalepStatusu(kaynak, birlesik), 'sipariste');
  assert.equal(tamTalepStatusu({ ...kaynak, id: 'diger' }, birlesik), 'kismi_sipariste');
  assert.equal(tamTalepStatusu({ ...t('iptal'), id: 'kaynak' }, birlesik), 'iptal');
  // 4642: birleştirilmiş kaynak talep birleşik talebin onayını okur.
  const birlesikOnayda = (sonuclar: readonly ('onay' | 'ret')[]) => ({ ...birlesik, durum: 'onayda', karar: null,
    onaylar: sonuclar.map((sonuc, i) => ({ sonuc, zaman: `2026-12-20T1${i}:00:00.000Z` })) }) as unknown as Parameters<typeof tamTalepStatusu>[1];
  assert.equal(tamTalepStatusu(kaynak, birlesikOnayda(['onay'])), 'teklif_onaylandi');
  assert.equal(tamTalepStatusu(kaynak, birlesikOnayda(['onay', 'ret'])), 'secim_onayinda');
});

test('1. onayı bekleyen ve 1. onayda reddedilen talep planlamadadır; 1. onay verilince 2. onayı bekler', () => {
  const defter = (...l: ['gonder' | 'ret', ('planlama_bekliyor' | 'planlama')?][]): Girdi => ({
    ...t('talep_onayda'), talepOnaylari: l.map(([tur, asama], i) => ({ id: i + 1, tur, kisiId: 1, kisiAdi: null, zaman: '2026-12-01T08:00:00.000Z', notlar: '', vekaletenAdi: null, ...(asama === undefined ? {} : { asama }) })),
  } as Girdi);
  assert.equal(talepStatusu(defter(['gonder', 'planlama_bekliyor'])), 'planlama_onayinda');
  assert.equal(talepStatusu(defter(['gonder', 'planlama_bekliyor'], ['ret', 'planlama'])), 'planlama_onayinda');
  assert.equal(talepStatusu(defter(['gonder', 'planlama_bekliyor'], ['gonder', 'planlama'])), 'onay_bekliyor');
  assert.equal(talepStatusu(defter(['gonder'])), 'onay_bekliyor');
});

test('statü listesi ve adları: her birinin Türkçe adı var', () => {
  for (const s of TALEP_STATULERI) assert.ok(TALEP_STATU_ADLARI[s].length > 0, s);
  assert.equal(TALEP_STATU_ADLARI.on_talep, 'Ön talep');
  assert.deepEqual([TALEP_STATU_ADLARI.gelmeden_kapatildi, TALEP_STATU_ADLARI.kalani_kapatildi], ['Gelmeden kapatıldı', 'Kısmi geldi, kalanı kapatıldı']);
  assert.equal(TALEP_STATU_ADLARI.kismi_sipariste, 'Kısmi siparişte');
});

test('talep onayı reddi: son kayıt ret ise notuyla döner, yeniden gönderimden sonra boşalır', () => {
  const ret = { id: 2, tur: 'ret' as const, zaman: '2026-12-01T08:00:00.000Z', kisiId: 3, kisiAdi: 'ORN Müdür', notlar: 'ORN miktar fazla', vekaletenAdi: null };
  const gonder = { id: 1, tur: 'gonder' as const, zaman: '2026-11-30T08:00:00.000Z', kisiId: 4, kisiAdi: null, notlar: '', vekaletenAdi: null };
  assert.equal(talepOnayiReddi([]), null);
  assert.equal(talepOnayiReddi([gonder, ret]), 'ORN miktar fazla');
  assert.equal(talepOnayiReddi([gonder, ret, { ...gonder, id: 3 }]), null);
});
