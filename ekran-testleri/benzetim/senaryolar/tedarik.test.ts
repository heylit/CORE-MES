import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { gunleriKos } from '../gun-dongusu.ts';
import { KosuKaydi } from '../kayit.ts';
import { DOSYA, adimSatiriOku } from '../sozlesme.ts';
import { rastgeleUret } from '../tohum.ts';
import tedarik, {
  acikSatirBul, girisHareketiDenetle, kartSec, kayitGovdesi, onayEkle, retYoluMu, siparisEkle, siparisKomutu, siparisSatirIdsi, talepBul, talepOku, teklifKur,
} from './tedarik.ts';
import type { Cevap, RolIstemcisi } from '../senaryo.ts';
import type { AdimSatiri } from '../sozlesme.ts';
import type { Hesap } from '../../hesaplar.ts';
import type { Talep } from './tedarik.ts';

const gecici = mkdtempSync(join(tmpdir(), 'tmiv2-robot-tedarik-'));
after(() => { rmSync(gecici, { recursive: true, force: true }); });

const talep = (alan: Record<string, unknown> = {}): Talep => talepOku({
  id: 't1', no: 'T-1', durum: 'taslak', surum: 1, talepEdenAdi: 'x', acanKisiId: 3, olusturma: 'z', guncelleme: 'z',
  kalemler: [{ id: 'k1' }, { id: 'k2' }], onaylar: [], karar: null, ...alan,
});

describe('tedarik yardımcıları', () => {
  it('kayıt gövdesi sunucu alanlarını atar, sürümü ve değişeni taşır', () => {
    const g = kayitGovdesi(talep(), { durum: 'degerlendirme' });
    assert.deepEqual(Object.keys(g).sort(), ['durum', 'id', 'kalemler', 'karar', 'onaylar', 'surum']);
    assert.equal(g['durum'], 'degerlendirme');
    assert.equal(g['surum'], 1);
  });

  it('kart seçimi birimsizi atlar; boş liste açık iletiyle düşer', () => {
    const r = rastgeleUret(1);
    assert.deepEqual(kartSec({ malzemeler: [{ no: 1, kod: 'A', birim: null }, { no: 2, kod: 'B', birim: 'adet' }] }, r), { no: 2, kod: 'B', birim: 'adet' });
    assert.throws(() => kartSec({ malzemeler: [{ no: 1, kod: 'A', birim: ' ' }] }, r), /örnek veri/);
    const robotunKarti = { no: 3, kod: 'HM-BNZ-00001-26-12-007', birim: 'adet' };
    for (let i = 0; i < 20; i += 1) assert.equal(kartSec({ malzemeler: [robotunKarti, { no: 2, kod: 'HM-ORN-1', birim: 'kg' }] }, r).no, 2, 'başka senaryonun kartı seçilmez');
    assert.throws(() => kartSec({ malzemeler: [robotunKarti] }, r), /örnek veri/);
    assert.throws(() => kartSec({ hata: 'x' }, r), /dizi değil/);
  });

  it('teklif her kaleme fiyat verir; veri BNZ- önekli, tutar ondalık metin', () => {
    const q = teklifKur(talep(), { firmaId: 9, ad: 'BNZ-TEDARIKCI-X' }, rastgeleUret(2), '2026-10-23');
    assert.equal(q['tedarikciAdi'], 'BNZ-TEDARIKCI-X');
    const fiyatlar = q['fiyatlar'] as { kalemId: string; birimFiyat: string }[];
    assert.deepEqual(fiyatlar.map((f) => f.kalemId), ['k1', 'k2']);
    for (const f of fiyatlar) assert.match(f.birimFiyat, /^\d+\.\d{2}$/);
    assert.equal(q['firmaId'], 9);
  });

  it('ret onayı ekler ve değerlendirmeye döndürür; onay durumu değiştirmez; eski onaylar korunur', () => {
    const eski = { id: 'o0', sonuc: 'ret' };
    const ret = onayEkle(talep({ durum: 'onayda', onaylar: [eski] }), 'ret', 'n');
    assert.equal(ret['durum'], 'degerlendirme');
    assert.deepEqual((ret['onaylar'] as { sonuc: string }[]).map((o) => o.sonuc), ['ret', 'ret']);
    assert.equal(onayEkle(talep({ durum: 'onayda' }), 'onay', '')['durum'], 'onayda');
  });

  it('sipariş komutu karardaki teklifin fiyatını ve kalem miktarını aynen taşır; onaylı olmayan tedarikçi gerekçesi doludur', () => {
    const g = siparisKomutu(talep({ durum: 'onayda', surum: 4, karar: { teklifId: 'q1' }, kalemler: [{ id: 'k1', miktar: '3' }, { id: 'k2', miktar: '5' }],
      teklifler: [{ id: 'q0', fiyatlar: [] }, { id: 'q1', fiyatlar: [{ kalemId: 'k1', birimFiyat: '7.50' }, { kalemId: 'k2', birimFiyat: '2.00' }] }] }), 'BNZ-S', '2026-10-23');
    assert.deepEqual((g['paylar'] as Record<string, unknown>[]).map((x) => [x['kalemId'], x['teklifId'], x['miktar'], x['birimFiyat']]), [['k1', 'q1', '3', '7.50'], ['k2', 'q1', '5', '2.00']]);
    const s = (g['siparisler'] as Record<string, unknown>[])[0]!;
    assert.deepEqual([s['teklifId'], s['siparisNo'], s['beklenenTeslim'], s['tedarikciGerekcesi'] !== '', g['surum']], ['q1', 'BNZ-S', '2026-10-23', true, 4]);
    assert.throws(() => siparisKomutu(talep({ karar: { teklifId: 'q9' }, teklifler: [] }), 'BNZ-S', '2026-10-23'));
  });

  // 2433-4 a: teslim tarihi olmayan sipariş oluşmaz; senaryo beklenen teslimi sipariş günü verir.
  it('sipariş kararın teklifine beklenen teslimiyle yazılır; kararsız talepte düşer', () => {
    const g = siparisEkle(talep({ durum: 'onayda', karar: { teklifId: 'q1', siparisler: [] } }), 'BNZ-S', '2026-10-23');
    assert.equal(g['durum'], 'siparis_verildi');
    assert.deepEqual((g['karar'] as { siparisler: unknown[] }).siparisler, [{ teklifId: 'q1', siparisNo: 'BNZ-S', siparisTarihi: '2026-10-23', beklenenTeslim: '2026-10-23' }]);
    assert.throws(() => siparisEkle(talep(), 'x', 'y'), /nesne değil/);
  });

  it('okuyucular eksik kaydı açık iletiyle düşürür', () => {
    assert.throws(() => talepBul({ talepler: [] }, 't1'), /açılışta yok/);
    assert.throws(() => siparisSatirIdsi(talep({ karar: { siparisler: [] } })), /sipariş sayısı/);
    assert.throws(() => acikSatirBul({ satirlar: [{ id: 5 }] }, 6), /mal kabul listesinde yok/);
    assert.throws(() => girisHareketiDenetle({ satirlar: [{ id: 1, tur: 'giris', girisKaynagi: 'mal_kabul', miktar: '4.000' }] }, 1, '5'), /hareket miktarı/);
    assert.doesNotThrow(() => girisHareketiDenetle({ satirlar: [{ id: 1, tur: 'giris', girisKaynagi: 'mal_kabul', miktar: '5.000' }] }, 1, '5'));
  });

  it('ikinci kopya ret yolunu yürür', () => {
    assert.deepEqual([1, 2, 3, 4].map(retYoluMu), [false, true, false, true]);
  });
});

// Satın alma ve stok uçlarının kara kutu taklidi: senaryonun yolu, sırası ve rolleri doğru mu (sunucu kuralları sunucu testlerinde).
function sahteSunucu(bozuk: { malKabul?: number } = {}): { istemci: (h: Hesap) => RolIstemcisi; cagrilar: string[]; hareketler: Record<string, unknown>[] } {
  const cagrilar: string[] = [];
  const talepler = new Map<string, Record<string, unknown>>();
  let satirNo = 100;
  const acik: Record<string, unknown>[] = [];
  const hareketler: Record<string, unknown>[] = [];
  const kisi: Record<string, number> = { 'ornek.satinalma': 1, 'ornek.mudur': 2, 'ornek.depo': 3 };
  const cevap = (durum: number, govde: unknown): Promise<Cevap> => Promise.resolve({ durum, govde });
  const istemci = (h: Hesap): RolIstemcisi => ({
    istek(yontem, yol, govde) {
      cagrilar.push(`${h} ${yontem} ${yol.split('?')[0] ?? yol}`);
      const g = (govde ?? {}) as Record<string, unknown>;
      // Uzun koşudaki gibi: aramasız ilk sayfada yalnız robotun kartları kalır.
      if (yol.startsWith('/api/satin-alma-malzeme-secenekleri')) return cevap(200, { malzemeler: [yol.includes('ara=ORN-') ? { no: 7, kod: 'HM-ORN-00001', birim: 'adet' } : { no: 8, kod: 'HM-BNZ-00001', birim: 'adet' }] });
      if (yol === '/api/satin-alma-talepleri/hizli-ac') {
        const id = String(g['id']);
        const kalem = (g['kalemler'] as { miktar: string }[])[0]!;
        talepler.set(id, { id, no: `T-${String(talepler.size + 1)}`, durum: 'talep_onayda', surum: 1, kalemler: [{ id: `k-${id}`, miktar: kalem.miktar }], onaylar: [], karar: null, teklifler: [] });
        return cevap(200, { id, no: talepler.get(id)!['no'], durum: 'talep_onayda' });
      }
      const talepOnayi = /^\/api\/satin-alma-talepleri\/([^/]+)\/talep-onayi$/.exec(yol);
      if (talepOnayi !== null) {
        const yeni = { ...talepler.get(talepOnayi[1]!)!, durum: 'taslak', surum: 2 };
        talepler.set(talepOnayi[1]!, yeni);
        return cevap(200, yeni);
      }
      if (yol === '/api/musteri-tedarikci/firmalar/ekle') return cevap(200, { firma: { id: 9 } });
      if (yol === '/api/satin-alma-tedarikcileri/kaydet') return cevap(200, { firmaId: 9 });
      if (yol === '/api/kalite-merkezi/giris/bekleyenler') return cevap(200, { kayitlar: [{ malKabulSatirId: 4, malKabulNo: 'MK-1', miktar: '2' }] });
      if (yol === '/api/kalite-merkezi/giris/4/gkk') return cevap(200, {});
      if (yol === '/api/satin-alma-acilis') {
        const goster = [...talepler.values()].map((t) => {
          const k = t['karar'] as { siparisler: { satirlar: { id: number }[] }[] } | null;
          const teslim = k?.siparisler[0]?.satirlar.every((s) => !acik.some((a) => a['id'] === s.id)) === true && k.siparisler.length > 0;
          return teslim ? { ...t, durum: 'teslim_alindi', karar: { ...k, siparisler: k.siparisler.map((x) => ({ ...x, teslimDurumu: 'tamam' })) } } : t;
        });
        return cevap(200, { kullanici: { id: kisi[h] }, talepler: goster });
      }
      const ver = /^\/api\/satin-alma-talepleri\/([^/]+)\/siparis-ver$/.exec(yol);
      if (ver !== null) {
        const eski = talepler.get(ver[1]!)!;
        const { siparisler } = g as { siparisler: Record<string, unknown>[] };
        if (siparisler.some((x) => !x['tedarikciGerekcesi'])) return cevap(422, { mesaj: 'gerekçe ister' });
        const yeni = { ...eski, durum: 'siparis_verildi', surum: Number(eski['surum']) + 1,
          karar: { ...(eski['karar'] as object), siparisler: siparisler.map((x) => ({ ...x, satirlar: [{ id: (satirNo += 1) }] })) } };
        acik.push({ id: satirNo, talepNo: eski['no'], malzemeId: 7, kalanMiktar: (eski['kalemler'] as { miktar: string }[])[0]!.miktar });
        talepler.set(ver[1]!, yeni);
        return cevap(200, yeni);
      }
      const kaydet = /^\/api\/satin-alma-talepleri\/([^/]+)\/kaydet$/.exec(yol);
      if (kaydet !== null) {
        const eski = talepler.get(kaydet[1]!)!;
        if (g['surum'] !== eski['surum']) return cevap(409, { mesaj: 'sürüm' });
        const gecis = `${String(eski['durum'])}>${String(g['durum'])}`;
        if (gecis === 'degerlendirme>siparis_verildi') return cevap(422, { mesaj: 'geçiş yok' });
        const yeni = { ...eski, ...g, no: eski['no'], surum: Number(eski['surum']) + 1 };
        talepler.set(kaydet[1]!, yeni);
        return cevap(200, yeni);
      }
      if (yol.startsWith('/api/satin-alma-taleplerim')) {
        return cevap(200, { talepler: [...talepler.values()].map((t) => ({ id: t['id'], durum: t['durum'] })) });
      }
      if (yol === '/api/stok/acik-siparis-satirlari') return cevap(200, { satirlar: acik });
      if (yol === '/api/stok/mal-kabul') {
        if (bozuk.malKabul !== undefined) return cevap(bozuk.malKabul, { mesaj: 'bozuk' });
        const s = (g['satirlar'] as { miktar: string }[])[0]!;
        hareketler.push({ id: 1, tur: 'giris', girisKaynagi: 'mal_kabul', miktar: `${s.miktar}.000` });
        return cevap(200, { belge: { id: 1, no: 'MK-0' }, hareketIdler: [1] });
      }
      if (yol === '/api/stok/mal-kabuller/1/duzelt') {
        const s = (g['satirlar'] as { siparisSatirId: number; miktar: string }[])[0]!;
        acik.splice(acik.findIndex((a) => a['id'] === s.siparisSatirId), 1);
        hareketler.push({ id: 2, tur: 'geri_alma' }, { id: 3, tur: 'giris', girisKaynagi: 'mal_kabul', miktar: `${s.miktar}.000` });
        return cevap(200, { belge: { id: 2, no: 'MK-1' }, hareketIdler: [2, 3] });
      }
      if (yol.startsWith('/api/stok/hareketler')) return cevap(200, { satirlar: hareketler });
      return cevap(404, { mesaj: yol });
    },
  });
  return { istemci, cagrilar, hareketler };
}

const hareketMiktarlari = (l: Record<string, unknown>[]): number[] => l.filter((h) => h['tur'] === 'giris').map((h) => Number(h['miktar']));

const kayitAc = (kosuId: string): KosuKaydi => new KosuKaydi({
  kok: gecici, kosuId, taban: 'abc1234', tohum: 7, gunSayisi: 1, roller: [...tedarik.roller], senaryolar: ['tedarik'],
  model: { kip: 'kapali', ustSinir: 0 }, simdi: () => new Date('2026-10-23T10:00:00Z'),
});
const satirlar = (k: KosuKaydi): AdimSatiri[] => readFileSync(join(k.klasor, DOSYA.adimlar), 'utf8').split('\n')
  .filter((s) => s !== '').map((s) => adimSatiriOku(s) as AdimSatiri);

describe('tedarik senaryosu', () => {
  it('onay ve ret yolları uçtan uca geçer; roller ve sıra beklenen', async () => {
    const k = kayitAc('t1');
    const s = sahteSunucu();
    await gunleriKos({ kayit: k, senaryolar: [tedarik], istemci: s.istemci, tohum: 3, gunSayisi: 1, esZamanli: 1 });
    const adimlar = satirlar(k);
    assert.deepEqual(adimlar.filter((a) => a.sonuc !== 'gecti').map((a) => `${a.adim}: ${a.ileti ?? ''}`), []);
    const onay = adimlar.slice(0, 19).map((a) => `${a.rol} ${a.adim}`);
    assert.deepEqual(onay, [
      'ornek.depo malzeme kartı seç', 'ornek.depo talep aç', 'ornek.mudur onay bekleyen yeni talebi aç', 'ornek.mudur talebin açılmasını onayla',
      'ornek.satinalma talebi iş kutusunda bul', 'ornek.satinalma tedarikçi firmayı aç', 'ornek.satinalma tedarikçiyi satın almaya kaydet',
      'ornek.satinalma teklif gir', 'ornek.satinalma karar ver, onaya gönder', 'ornek.mudur onay bekleyen talebi aç', 'ornek.mudur talebi onayla',
      'ornek.satinalma sipariş ver', 'ornek.depo açık sipariş satırını bul', 'ornek.depo mal kabul: bir eksik sayıldı', 'ornek.mudur mal kabulün miktarını düzelt', 'ornek.kalite giriş kontrol bekleyenleri oku',
      'ornek.kalite giriş kontrolünde kabul et', 'ornek.depo stok hareketini gör', 'ornek.satinalma talep teslim alındı',
    ]);
    assert.deepEqual(adimlar.slice(19).map((a) => a.adim).slice(-5), [
      'talebi reddet', 'reddedilen talep siparişe geçmez', 'reddedilen talebi iptal et', 'talep eden iptali görür', 'iptal talep mal kabulde yok',
    ]);
    const girilen = hareketMiktarlari(s.hareketler);
    assert.equal(girilen[1], (girilen[0] ?? 0) + 1, 'düzeltme eksik sayılanı tamamlar');
    assert.equal(s.cagrilar.filter((c) => c.endsWith('/firmalar/ekle')).length, 1, 'kopyalar tek tedarikçiyi paylaşır');
    assert.equal(s.cagrilar.filter((c) => c.endsWith('/api/stok/mal-kabul')).length, 1);
  });

  it('yazma düşerse senaryo durur ve yazma yeniden gönderilmez', async () => {
    const k = kayitAc('t2');
    const s = sahteSunucu({ malKabul: 500 });
    await gunleriKos({ kayit: k, senaryolar: [{ ...tedarik, kopya: 1 }], istemci: s.istemci, tohum: 3, gunSayisi: 1, esZamanli: 1 });
    const son = satirlar(k).at(-2)!;
    assert.deepEqual([son.adim, son.sonuc, son.beklenen, son.gelen], ['mal kabul: bir eksik sayıldı', 'dustu', '200', '500']);
    assert.equal(s.cagrilar.filter((c) => c.endsWith('/api/stok/mal-kabul')).length, 1);
    const kalan = satirlar(k).at(-1)!;
    assert.deepEqual([kalan.adim, kalan.sonuc], ['akışın sonu: talep teslim alındı', 'denenmedi']);
  });
});
