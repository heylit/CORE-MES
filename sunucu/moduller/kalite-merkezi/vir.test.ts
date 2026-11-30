import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KALITE_MERKEZI_KOLEKSIYONLARI, KM_VIR_DURUMLARI, KM_VIR_KARARLARI, KM_VIR_TALEPLERI } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { VIR_DURUMLARI, VIR_KARARLARI, VIR_TALEPLERI } from '../../../istemci/src/moduller/kalite-merkezi/yeni/vir/vir-kurallari.ts';
import { ILETILER, icerikReddi, kapanmisKayitMi, numaraDenetlenirMi, onayDegeriGecerliMi, onayDegisiklikleri } from './kurallar.ts';

// 4024: VIR kayıtları sentetiktir (ORN- veri).
const TASLAK = { no: 'VIR-2026-0001', durum: 'Taslak', talep: 'Olduğu gibi kullan', gerekce: 'ORN gerekçe' };

describe('VIR (4024)', () => {
  test('kayıt türü listede; istemcinin değerleri sunucununkiyle aynı', () => {
    assert.ok((KALITE_MERKEZI_KOLEKSIYONLARI as readonly string[]).includes('vir'));
    assert.deepEqual([...VIR_DURUMLARI], [...KM_VIR_DURUMLARI]);
    assert.deepEqual([...VIR_KARARLARI], [...KM_VIR_KARARLARI]);
    assert.deepEqual([...VIR_TALEPLERI], [...KM_VIR_TALEPLERI]);
  });

  test('M2: taslak yazma işlemiyle yürür; gönderme ve müşteri alanları onay işlemi ister', () => {
    assert.deepEqual(onayDegisiklikleri('vir', null, { ...TASLAK }), []);
    assert.deepEqual(onayDegisiklikleri('vir', null, { ...TASLAK, durum: '', musteriKarari: '', musteriYetkili: '' }), []);
    assert.deepEqual(onayDegisiklikleri('vir', TASLAK, { ...TASLAK, gerekce: 'değişti' }), []);
    assert.deepEqual(onayDegisiklikleri('vir', TASLAK, { ...TASLAK, durum: 'Müşteride' }), ['durum']);
    assert.deepEqual(onayDegisiklikleri('vir', { ...TASLAK, durum: 'Müşteride' }, { ...TASLAK, durum: 'Taslak' }), ['durum']);
    assert.deepEqual(onayDegisiklikleri('vir', TASLAK, { ...TASLAK, musteriKarari: 'Tamir onaylandı', musteriYetkili: 'ORN Kişi' }), ['musteriKarari', 'musteriYetkili']);
    assert.equal(onayDegeriGecerliMi('vir', { durum: 'Müşteride', musteriKarari: 'Tamir onaylandı' }), true);
    assert.equal(onayDegeriGecerliMi('vir', { durum: 'Gönderildi' }), false);
    assert.equal(onayDegeriGecerliMi('vir', { musteriKarari: 'Belki' }), false);
  });

  test('gönderilen VIR talep ve gerekçe taşır; tamirde adımlar zorunlu', () => {
    assert.equal(icerikReddi('vir', null, TASLAK, '2026-11-30'), null);
    assert.equal(icerikReddi('vir', null, { no: 'VIR-1', durum: 'Taslak' }, '2026-11-30'), null);
    assert.deepEqual(icerikReddi('vir', TASLAK, { ...TASLAK, durum: 'Müşteride', gerekce: '' }, '2026-11-30'), { ileti: 'virTalebi', alan: 'gerekce' });
    assert.deepEqual(icerikReddi('vir', TASLAK, { ...TASLAK, durum: 'Müşteride', talep: 'Tamir' }, '2026-11-30'), { ileti: 'virTalebi', alan: 'tamirAdimlari' });
    assert.equal(icerikReddi('vir', TASLAK, { ...TASLAK, durum: 'Müşteride' }, '2026-11-30'), null);
  });

  test('müşteri kararı kim ve ne zaman onayladığıyla işlenir; karar olmadan kapanmaz', () => {
    const gonderildi = { ...TASLAK, durum: 'Müşteride' };
    assert.deepEqual(icerikReddi('vir', gonderildi, { ...gonderildi, durum: 'Kapalı' }, '2026-11-30'), { ileti: 'virKarari', alan: 'musteriKarari' });
    assert.deepEqual(icerikReddi('vir', gonderildi, { ...gonderildi, musteriKarari: 'Tamir onaylandı' }, '2026-11-30'), { ileti: 'virMusteriBilgisi', alan: 'musteriYetkili' });
    assert.deepEqual(icerikReddi('vir', gonderildi, { ...gonderildi, musteriKarari: 'Tamir onaylandı', musteriYetkili: 'ORN Kişi' }, '2026-11-30'), { ileti: 'virMusteriBilgisi', alan: 'musteriOnayTarihi' });
    assert.equal(icerikReddi('vir', gonderildi, { ...gonderildi, durum: 'Kapalı', musteriKarari: 'Tamir onaylandı', musteriYetkili: 'ORN Kişi', musteriOnayTarihi: '2026-11-30' }, '2026-11-30'), null);
  });

  test('Risk N1: gönderilmiş VIR\'in içeriği değişmez; müşteri dönüşü ve Taslak\'a dönüş yazılır', () => {
    const gonderildi = { ...TASLAK, durum: 'Müşteride', gonderim: '2026-11-28', olcumler: [{ seri: 'ORN-SN-1', olcum: '25.02' }] };
    assert.deepEqual(icerikReddi('vir', gonderildi, { ...gonderildi, gerekce: 'değişti' }, '2026-11-30'), { ileti: 'virGonderildi', alan: 'durum' });
    assert.deepEqual(icerikReddi('vir', gonderildi, { ...gonderildi, olcumler: [{ seri: 'ORN-SN-1', olcum: '25.01' }] }, '2026-11-30'), { ileti: 'virGonderildi', alan: 'durum' });
    assert.equal(icerikReddi('vir', gonderildi, { ...gonderildi, gerekce: 'değişti', durum: 'Taslak' }, '2026-11-30'), null);
    assert.equal(icerikReddi('vir', gonderildi, { ...gonderildi, heat: '', seriler: null }, '2026-11-30'), null);
    assert.equal(icerikReddi('vir', gonderildi, { ...gonderildi, ekler: [] }, '2026-11-30'), null, 'boş liste alan yokluğuyla aynıdır (doluMu: String([]) boştur)');
    assert.equal(icerikReddi('vir', { ...gonderildi, ekler: [] }, gonderildi, '2026-11-30'), null, 'boş listenin düşmesi içerik değişmesi değildir');
    assert.deepEqual(icerikReddi('vir', gonderildi, { ...gonderildi, olcumler: [] }, '2026-11-30'), { ileti: 'virGonderildi', alan: 'durum' }, 'dolu listeyi boşaltmak içerik değişmesidir');
    const karar = { ...gonderildi, durum: 'Karar geldi', musteriKarari: 'Tamir onaylandı', musteriYetkili: 'ORN Kişi', musteriOnayTarihi: '2026-11-30', ozelSartlar: 'ORN şart' };
    assert.equal(icerikReddi('vir', gonderildi, karar, '2026-11-30'), null);
    assert.equal(icerikReddi('vir', TASLAK, { ...TASLAK, gerekce: 'taslakta serbest' }, '2026-11-30'), null);
  });

  test('ileri tarih, tek numara ve kapalı kilit NCR ile aynı', () => {
    assert.deepEqual(icerikReddi('vir', null, { ...TASLAK, tarih: '2026-12-31' }, '2026-11-30'), { ileti: 'ileriTarih', alan: 'tarih' });
    assert.equal(numaraDenetlenirMi('vir', null, TASLAK), true);
    assert.equal(kapanmisKayitMi('vir', { durum: 'Kapalı' }), true);
    assert.equal(kapanmisKayitMi('vir', { durum: 'Karar geldi' }), false);
    assert.match(ILETILER.kapanmisKayit, /VIR/, 'kapalı VIR reddi VIR\'i anar');
  });
});
