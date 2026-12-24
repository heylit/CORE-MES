import { describe, expect, it } from 'vitest';
import type { Oge } from '#paylasilan/sozlesme/formlar.ts';
import { satirdanOge, yazidanOgeler } from './yazidan.ts';
import { ogeSorunu } from '#paylasilan/sozlesme/formlar-oge-siniri.ts';
import { TURLER, turCevir, turu } from './oge.ts';
import { bosOge } from './gorunum.ts';

const oge = (yazi: string): Oge => { const o = satirdanOge(yazi); if (o === null) throw new Error(`öğe yok: ${yazi}`); return o; };
const al = <T extends Oge['tur']>(o: Oge | undefined, tur: T): Extract<Oge, { tur: T }> => { if (o?.tur !== tur) throw new Error(`${tur} değil: ${String(o?.tur)}`); return o as Extract<Oge, { tur: T }>; };

describe('Yazıdan alan türü (4886 D2)', () => {
  it.each([
    ['Tarih', 'tarih'], ['Sayım tarihi', 'tarih'], ['Sonuç tarihi', 'tarih'], ['TERMİN TARİHİ', 'tarih'], ['Saat: 08:30', 'saat'], ['Başlama saati', 'saat'],
    ['Çalışma saati', 'sayi', 'sa'], ['Süre', 'sayi', 'dk'], ['Adet', 'sayi', 'adet'], ['Sayfa sayısı', 'sayi', null], ['Malzeme sayısı', 'sayi', null],
    ['Fırın sıcaklığı', 'sayi', '°C'], ['ISI', 'sayi', '°C'], ['Ölçü: 12,5 mm', 'sayi', 'mm'], ['Boy (cm)', 'sayi', 'cm'], ['Hız: m/dk', 'sayi', 'm/dk'], ['İlerleme: mm', 'sayi', 'mm'],
    ['Kapı kapalı mı?', 'evet-hayir'], ['Uygun mu', 'evet-hayir'], ['Koruma takılı: Evet / Hayır', 'evet-hayir'], ['Kaç parça işlendi?', 'metin'],
    ['Operatör', 'kisi'], ['Kontrol eden', 'kisi'], ['Vardiya amiri', 'kisi'], ['Teslim alan adı soyadı', 'kisi'], ['Ad Soyad', 'kisi'],
    ['Tezgâh', 'istasyon'], ['TEZGAH NO', 'istasyon'], ['Makine', 'istasyon'], ['Malzeme', 'malzeme'], ['Hammadde kodu', 'malzeme'], ['İş emri', 'is-emri'], ['İŞ EMRİ NO', 'is-emri'],
    ['Müşteri', 'firma'], ['Tedarikçi adı', 'firma'], ['Kumpas', 'olcu-aleti'],
    ['Vardiya: Gündüz, Gece', 'secim'], ['Sonuç: Kabul / Şartlı kabul / Ret', 'secim'],
    ['Kontrol listesi: Yağ seviyesi, Hava basıncı', 'kontrol-maddeleri'], ['Temizlik kontrolleri: Talaş, Yağ', 'kontrol-maddeleri'], ['Malzeme listesi', 'tablo'], ['Ölçümler', 'tablo'],
    ['İmza', 'imza-kutulari'], ['Fotoğraf', 'ek'], ['Ekler', 'ek'], ['Açıklama', 'cok-satir'], ['Tespit nedeni', 'cok-satir'], ['# Giriş kontrolü', 'bolum-basligi'],
    ['Parça no', 'metin'], ['Malzeme sertifika numarası', 'metin'], ['5S puanı', 'sayi', null], ['Operatör eldiveni', 'metin'], ['Raporlayan bölüm', 'metin'],
  ] as const)('%s: %s', (yazi, tur, ...birim) => {
    const o = oge(yazi);
    expect(turu(o)).toBe(tur);
    if (birim.length > 0) expect(al(o, 'alan').birim).toBe(birim[0]);
  });

  it('yazının hiçbir parçası kaybolmaz: seçenek, ipucu, zorunlu ve sıra işareti', () => {
    expect(oge('Ölçü: 12,5 mm')).toMatchObject({ baslik: 'Ölçü', ipucu: '12,5 mm' });
    expect(oge('Saat: 08:30')).toMatchObject({ baslik: 'Saat', ipucu: '08:30' });
    expect(oge('Vardiya*: Gündüz, Gece')).toMatchObject({ baslik: 'Vardiya', zorunlu: true, secenekler: ['Gündüz', 'Gece'] });
    expect(oge('Vardiya: Gündüz, Gece *')).toMatchObject({ zorunlu: true, secenekler: ['Gündüz', 'Gece'] });
    expect(oge('3. Adet')).toMatchObject({ baslik: 'Adet' });
    expect(oge('2.5 mm çap')).toMatchObject({ baslik: '2.5 mm çap' });
    expect(oge('3.1 sertifika no')).toMatchObject({ baslik: '3.1 sertifika no' });
    expect(yazidanOgeler('1. Vardiya adedi\n2. Vardiya adedi\n3. Vardiya adedi: ORN-gece\n4. Tarih', []).ogeler.map((o) => o.baslik)).toEqual(['1. Vardiya adedi', '2. Vardiya adedi', '3. Vardiya adedi', 'Tarih']);
    expect(oge('5S denetimi')).toMatchObject({ baslik: '5S denetimi' });
    expect(oge('3 parça numune')).toMatchObject({ baslik: '3 parça numune' });
    expect(oge('Operatör imzası')).toMatchObject({ roller: ['Operatör'] });
    const uzun = 'ORN-uzun yazı '.repeat(12).trim();
    expect(oge(uzun)).toMatchObject({ tur: 'sabit-metin', metin: uzun });
  });

  it('yalnız işaret yazılan satır alan açmaz ve nedeni yazar', () => {
    for (const yazi of [':', '*', '#', '- ', '...']) {
      expect(yazidanOgeler(yazi, [])).toEqual({ ogeler: [], kalan: [{ yazi: yazi.trim(), neden: 'Alan adı yok.' }] });
    }
    expect(yazidanOgeler(' \n\n ', [])).toEqual({ ogeler: [], kalan: [] });
  });

  it('kırk satır kırk alandır, boş satır atlanır, aynı ad ayrı anahtar alır', () => {
    const { ogeler } = yazidanOgeler(Array.from({ length: 40 }, () => 'Not').join('\r\n\r\n'), []);
    expect(ogeler).toHaveLength(40);
    expect(new Set(ogeler.map((o) => o.anahtar)).size).toBe(40);
  });

  it('Excel: art arda sekmeli satırlar tek tablodur; karışık metin sırasıyla alan, tablo, alan', () => {
    const satir = (i: number) => `ORN-${String(i)}\t${String(i)}`;
    const tek = yazidanOgeler(`Parça\tAdet\r\n${Array.from({ length: 39 }, (_, i) => satir(i)).join('\r\n')}`, []);
    expect(tek.ogeler).toHaveLength(1);
    const t = al(tek.ogeler[0], 'tablo');
    expect(t.sutunlar).toEqual([{ ad: 'Parça', tur: 'metin' }, { ad: 'Adet', tur: 'sayi' }]);
    expect(t.sabitSatirlar).toHaveLength(39);
    const karisik = yazidanOgeler('Tarih\nParça\tAdet\nORN-A\t\n\tORN-B\nAçıklama', []);
    expect(karisik.ogeler.map(turu)).toEqual(['tarih', 'tablo', 'cok-satir']);
    expect(al(karisik.ogeler[1], 'tablo').sabitSatirlar).toEqual([['ORN-A', ''], ['', 'ORN-B']]);
  });

  it('tırnak içindeki satır sonu yeni alan ya da satır açmaz', () => {
    expect(yazidanOgeler('"Teslim\nalan"\nTarih', []).ogeler.map((o) => o.baslik)).toEqual(['Teslim alan', 'Tarih']);
    expect(al(yazidanOgeler('Ad\tNot\nORN-A\t"bir\niki"', []).ogeler[0], 'tablo').sabitSatirlar).toEqual([['ORN-A', 'bir iki']]);
    expect(yazidanOgeler('"Genel" bilgiler\nTarih', []).ogeler.map((o) => o.baslik)).toEqual(['"Genel" bilgiler', 'Tarih']);
  });

  it('sınırı aşan satır alınmaz, nedeni yazar; ötekiler alınır', () => {
    const cok = `Renk: ${Array.from({ length: 21 }, (_, i) => `ORN${String(i)}`).join(', ')}`;
    const uzunSecenek = `Renk: Mavi, ${'x'.repeat(61)}`;
    const imza = 'İmza: a, b, c, d, e, f, g';
    const s = yazidanOgeler([cok, 'Tarih', uzunSecenek, imza].join('\n'), []);
    expect(s.ogeler.map(turu)).toEqual(['tarih']);
    expect(s.kalan.map((k) => k.yazi)).toEqual([cok, uzunSecenek, imza]);
    expect(s.kalan[0]?.neden).toBe('En çok 20 seçenek olabilir; 21 yazıldı.');
    expect(s.kalan[2]?.neden).toContain('En çok 6 imza');
    const dolu = yazidanOgeler('Tarih\nSaat', Array.from({ length: 199 }, () => bosOge('alan')));
    expect([dolu.ogeler.length, dolu.kalan]).toEqual([1, [{ yazi: 'Saat', neden: 'Bir formda en çok 200 alan olur.' }]]);
  });

  it('kaydedilemeyecek büyüklükte form alınmaz', () => {
    const buyuk = { ...bosOge('sabit-metin'), metin: 'x'.repeat(4000) } as Oge;
    const s = yazidanOgeler('Tarih', Array.from({ length: 240 }, () => buyuk).slice(0, 199).map((o) => ({ ...o, ipucu: 'ş'.repeat(400) })));
    expect(s.kalan[0]?.neden).toBe('Form kaydedilemeyecek kadar büyüdü.');
  });

  it('kurulan ve türü değiştirilen her öğe kaydedilebilir; anahtar, ad ve ipucu kalır', () => {
    const kaynak = [oge('Vardiya*: Gündüz, Gece'), oge('Kontrol listesi: ORN-a, ORN-b'), oge('Adet'), oge('Operatör: ORN-ipucu'), oge('Ölçümler'), oge('İmza')];
    for (const o of kaynak) {
      expect(ogeSorunu(o)).toBeNull();
      for (const t of TURLER) {
        const y = turCevir(o, t);
        expect([turu(y), y.anahtar, y.baslik, y.ipucu]).toEqual([t, o.anahtar, o.baslik, o.ipucu]);
        const bosListe = (t === 'secim' || t === 'coklu') && o.tur !== 'kontrol-maddeleri' && !(o.tur === 'alan' && o.secenekler.length > 0);
        expect(ogeSorunu(y) === null, `${o.baslik} > ${t}`).toBe(!bosListe);
      }
    }
    expect(turCevir(kaynak[1] as Oge, 'secim')).toMatchObject({ secenekler: ['ORN-a', 'ORN-b'] });
    expect(ogeSorunu(turCevir(oge('Adet'), 'secim'))).toBe('En az bir seçenek yazın.');
  });
});
