import { describe, expect, it } from 'vitest';
import { sartnameCikar, type MetinParcasi } from './sartname-cikar.ts';

// 4581: kurum şartnamesi PDF'inin metin katmanı (ORN örnek). Her sayfada bant (logo yanı başlık, Dok. No, Revizyon, Sayfa n / N, Bölüm)
// ve alt bilgi tekrar eder; gövde satırları 11 pt, satır aralığı 14.5; son sayfada iki sütunlu imza alanı.
const FIRMA = 'ORN Örnek Makina Sanayi A.Ş.';
const p = (x: number, y: number, s: string, w = s.length * 5, h = 11): MetinParcasi => ({ x, y, w, h, s });
const bant = (n: number, toplam: number): MetinParcasi[] => [
  p(40, 46, 'Gizlilik Derecesi', 54, 8), p(110, 46, ': ORN GİZLİ', 57, 8),
  p(216, 74, 'ORN GENEL ŞARTNAME', 180), p(419, 46, 'Dok. No', 26, 8), p(484, 46, 'ORN.SRT.001', 50, 8),
  p(419, 58, 'Revizyon Tarihi', 48, 8), p(484, 58, '01.12.2026', 36, 8), p(419, 74, 'Revizyon No', 40, 8), p(484, 74, '02', 8, 8),
  p(419, 88, 'Sayfa', 17, 8), p(484, 88, `${String(n)} / ${String(toplam)}`, 15, 8), p(419, 102, 'Bölüm', 21, 8), p(484, 102, 'ORN Tedarik', 60, 8),
  p(40, 757, 'ORN GİZLİ', 48, 8), p(40, 772, `Bu doküman, ${FIRMA} tarafından oluşturulmuştur. İzinsiz çoğaltılamaz.`, 500, 6),
];
const govde = (satirlar: [number, string, number?][]): MetinParcasi[] => satirlar.map(([y, s, w]) => p(36, y, s, w ?? 523));

const SAYFA1 = [...bant(1, 2), ...govde([
  [130, 'Bu şartname siparişlerin ayrılmaz parçasıdır.', 260],
  [160, '1- SİPARİŞ', 60],
  [175, 'SATICI siparişi yedi gün içinde teyit eder; aksi halde ORN’ nin uğrayacağı', 523],
  [189.5, 'zararı tazmin eder.', 100],
  [204, 'Teslim yeri ORN fabrika ambarıdır ve ORNEK sözcüğü değişmez.', 330],
  [233, '2- FİYATLAR', 60],
  [247.5, 'Fiyatlar sabittir. Sipariş tutarı döviz ise fatura tarihindeki kur ile', 523],
  [740, 'Devamı sonraki sayfada', 90],
]),
// Sözcük ortasında bölünmüş parçalar: aradaki boşluk yok, bitişik yazılmalı.
p(36, 262, 'kullanım', 44), p(80, 262, 'ı', 3), p(83.5, 262, ' çevrilir.', 46)];
const SAYFA2 = [...bant(2, 2), ...govde([
  [130, 'Ödeme ORN A.Ş’ye yapılan teslimden sonra yapılır.', 250],
  [160, '3- YÜRÜRLÜK', 70],
  [175, `İşbu şartname ${FIRMA} ile SATICI arasında imza tarihinde yürürlüğe girer.`, 400],
]),
p(50, 523, 'ORN', 19), p(72, 523, 'ÖRNEK MAKİNA SANAYİ A.Ş.', 150), p(376, 523, 'SATICI / TEDARİKÇİ', 105),
p(153, 538, 'Adına', 29), p(392, 538, 'Firma Unvanı:', 73),
p(42, 552, 'Yetkili Adı Soyadı', 86), p(303, 552, 'Yetkili Adı Soyadı', 86),
p(42, 581, 'İmza :', 30), p(303, 581, 'İmza :', 30), p(42, 610, 'Tarih : ....../....../20....', 101), p(303, 610, 'Tarih : ....../....../20....', 101)];

describe('4581 şartname PDF\'inden metin', () => {
  it('bant alanları okunur; tekrar eden bant, alt bilgi ve imza alanı atılır; paragraflar birleşir, maddeler ayrı satır; firma adları yer tutucu', () => {
    const c = sartnameCikar([SAYFA1, SAYFA2]);
    expect({ ...c, metin: undefined }).toEqual({
      baslik: 'ORN GENEL ŞARTNAME', dokNo: 'ORN.SRT.001', revTarihi: '01.12.2026', revNo: '02', bolum: 'ORN Tedarik',
      firma: FIRMA, kisaAd: 'ORN', metin: undefined, atilan: 41, atilanSayfa: 0,
    });
    expect(c.metin.split('\n')).toEqual([
      'Bu şartname siparişlerin ayrılmaz parçasıdır.',
      '1- SİPARİŞ',
      'SATICI siparişi yedi gün içinde teyit eder; aksi halde {FIRMA_KISA}’nin uğrayacağı zararı tazmin eder.',
      'Teslim yeri {FIRMA_KISA} fabrika ambarıdır ve ORNEK sözcüğü değişmez.',
      '2- FİYATLAR',
      'Fiyatlar sabittir. Sipariş tutarı döviz ise fatura tarihindeki kur ile kullanımı çevrilir.',
      'Ödeme {FIRMA}’ye yapılan teslimden sonra yapılır.',
      '3- YÜRÜRLÜK',
      'İşbu şartname {FIRMA} ile SATICI arasında imza tarihinde yürürlüğe girer.',
    ]);
  });

  it('bandı taşımayan önceki sayfa (ekli sipariş emri) alınmaz; bant alanları şartname sayfasından okunur', () => {
    const siparis = [p(200, 70, 'ORN SİPARİŞ EMRİ', 150), p(36, 130, 'ORN sipariş satırı ORN-HAM-001 300 KG.', 300), p(419, 46, 'Dok. No', 26, 8), p(484, 46, 'ORN.FR.009', 50, 8)];
    const c = sartnameCikar([siparis, SAYFA1, SAYFA2]);
    expect(c.atilanSayfa).toBe(1);
    expect(c.dokNo).toBe('ORN.SRT.001');
    expect(c.metin).not.toContain('SİPARİŞ EMRİ');
    expect(c.metin.split('\n')[0]).toBe('Bu şartname siparişlerin ayrılmaz parçasıdır.');
  });

  it('iki satıra kırılmış bant başlığı birleşir; alt alta yazılmış imza kutuları (küçük harfli etiketler) atılır, son madde kalır', () => {
    const sayfa = (n: number) => [
      p(200, 60, 'ORN GENEL', 60), p(200, 72, 'ŞARTNAME', 56), p(419, 46, 'Dok. No', 26, 8), p(484, 46, 'ORN.SRT.003', 50, 8), p(419, 88, `Sayfa ${String(n)} / 2`, 40, 8),
      p(40, 772, `Bu doküman, ${FIRMA} tarafından oluşturulmuştur.`, 300, 6),
    ];
    const c = sartnameCikar([
      [...sayfa(1), ...govde([[130, '1- SİPARİŞ', 60], [145, 'Sipariş yazılı teyit edilir.', 140]])],
      [...sayfa(2), ...govde([[130, '2- DİĞER', 50], [145, 'Mevzuat uygulanır.', 90]]),
        p(54, 466, 'ALICI', 19, 8), p(306, 466, 'SATICI / TEDARİKÇİ', 72, 8), p(54, 486, `${FIRMA} adına`, 143, 10),
        p(54, 505, 'Yetkili adı soyadı / Unvanı', 88, 8), p(54, 525, 'Tarih', 17, 8), p(306, 491, 'Firma unvanı', 44, 8), p(306, 531, 'Tarih', 17, 8),
        p(251, 575, 'Kaşe / İmza', 34, 7), p(504, 575, 'Kaşe / İmza', 34, 7)],
    ]);
    expect(c.baslik).toBe('ORN GENEL ŞARTNAME');
    expect(c.metin).toBe('1- SİPARİŞ\nSipariş yazılı teyit edilir.\n2- DİĞER\nMevzuat uygulanır.');
  });

  it('metin katmanı olmayan (taranmış) PDF boş metin verir; tek sayfada bant ayırt edilemez, satırlar gövdeye girer', () => {
    expect(sartnameCikar([[], []]).metin).toBe('');
    const tek = sartnameCikar([govde([[130, '1- SİPARİŞ', 70], [145, 'Tek sayfa metni.', 120]])]);
    expect(tek.metin).toBe('1- SİPARİŞ\nTek sayfa metni.');
    expect(tek.firma).toBe('');
  });
});
