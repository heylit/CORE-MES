import type { Page } from '@playwright/test';

// 5425: refakat görünümünün uydurma emri: ayarı, duruşu, fasonu, geri alınan ve karar bekleyen sayımı olan, süren bir iş; uzun adlarla.
const EMIR = { id: 7, no: 'ORN-UE-2026-0007' }, PARCA = { no: 'ORN-PRC-114', ad: 'ORN Bağlantı flanşı Ø80' };
const BOS = {
  emir: EMIR, parca: PARCA, adim: null, makine: null, istasyon: null, ureten: null, baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null, sonuc: 'yazildi', sahip: null,
  neden: null, giren: null, nereden: null, cikan: null, nereye: null,
};
const OP = [[71, 10, 'ORN CNC tornalama ve delik işleme'], [72, 20, 'ORN Freze'], [73, 30, 'ORN Kaplama'], [74, 40, 'ORN Son kontrol'], [75, 50, 'ORN Paketleme']].map(([id, opNo, ad]) => ({ id: Number(id), opNo: Number(opNo), ad: String(ad) }));
const KISI = { id: 2, ad: 'ORN Operatör Uzunsoyad' }, TORNA = { id: 4, ad: 'ORN-CNC-TORNA-04' }, FREZE = { id: 5, ad: 'ORN-CNC-FREZE-11' };
const yer = (konumId: number, ad: string, tur = 'istasyon', firmaId: number | null = null) => ({ tur, ad, konumId, istasyonId: null, firmaId, rota: false, islem: null });
const DEPO = yer(11, 'ORN Ham depo', 'depo'), KAPLAMACI = yer(0, 'ORN Fason Kaplama Sanayi', 'fason', 8);
const HAMMADDE = { malzemeId: 3, ad: 'ORN-HM-1040 Yuvarlak çubuk Ø90', miktar: '185.500', birim: 'kg' };
const KART = { kart: { id: 4, no: 'ORN-RK-0004' } };
const t = (n: number, op: number, gunSaat: string, islem: string, ek: object = {}) => ({
  ...BOS, id: `k${String(n)}`, zaman: `2026-12-${gunSaat}:00.000Z`, asama: 'uretim', islem, adim: OP[op], makine: op === 0 ? TORNA : FREZE, ureten: KISI, kaynak: 'terminal', ...ek,
});
const o = (n: number, gunSaat: string, asama: string, islem: string, ek: object = {}) => ({ ...BOS, id: `h${String(n)}`, zaman: `2026-12-${gunSaat}:00.000Z`, asama, islem, ...ek });
// Sunucu gibi yeniden eskiye.
export const SATIRLAR = [
  o(1, '01T05:05', 'emir', 'Emir açıldı', { ureten: { id: 6, ad: 'ORN Planlamacı' }, neden: '60 adet' }),
  o(2, '01T05:40', 'malzeme', 'Malzeme istendi', { giren: HAMMADDE, nereden: DEPO, nereye: yer(12, 'ORN CNC torna') }),
  o(3, '01T06:10', 'stok', 'Taşıma', { giren: HAMMADDE, nereden: DEPO, nereye: yer(12, 'ORN CNC torna'), ureten: { id: 5, ad: 'ORN Depocu' }, ...KART }),
  t(4, 0, '01T06:35', 'Ayar', { sureDk: 45, sureTuru: 'ayar' }),
  t(5, 0, '01T07:20', 'Başlatıldı', { baslangic: '2026-12-01T07:20:00.000Z' }),
  t(6, 0, '01T09:10', 'Duraklatıldı', { neden: 'ORN Takım değişimi' }),
  t(7, 0, '01T10:05', 'Devam edildi', { sureDk: 55, sureTuru: 'duraklama' }),
  t(8, 0, '01T10:30', 'Sağlam sayım', { saglam: 40, sonuc: 'geri_alindi', neden: 'Nötrlendi: ORN yanlış emre girilmiş' }),
  t(9, 0, '01T13:55', 'Hurda', { hurda: 1, neden: 'ORN Çapak' }),
  t(10, 0, '01T14:06', 'Sağlam sayım', { saglam: 59, ...KART }),
  t(11, 0, '01T14:06', 'Çalışma', { saglam: 59, baslangic: '2026-12-01T07:20:00.000Z', bitis: '2026-12-01T14:06:00.000Z', sureDk: 406, sureTuru: 'calisma' }),
  t(12, 1, '01T13:00', 'Başlatıldı', { baslangic: '2026-12-01T13:00:00.000Z' }),
  o(13, '01T15:00', 'stok', 'Taşıma', { giren: { ...HAMMADDE, ad: 'ORN-YM-114', miktar: '59', birim: 'adet' }, nereden: yer(12, 'ORN CNC torna'), nereye: yer(13, 'ORN Freze') }),
  t(14, 1, '02T08:00', 'Karar bekliyor', { sonuc: 'bekliyor', neden: '4 adet · İlk parça kararı' }),
  t(15, 1, '02T11:30', 'Çalışma', { saglam: 58, baslangic: '2026-12-01T13:00:00.000Z', bitis: '2026-12-02T11:30:00.000Z', sureDk: 1350, sureTuru: 'calisma' }),
  t(16, 2, '02T13:00', 'Fasona gönderildi', { asama: 'fason', makine: null, kaynak: null, cikan: 58, nereye: KAPLAMACI }),
  t(17, 2, '04T13:20', 'Fasondan döndü', { asama: 'fason', makine: null, kaynak: null, saglam: 57, hurda: 1, nereden: KAPLAMACI }),
  t(18, 3, '05T06:00', 'Başlatıldı', { baslangic: '2026-12-05T06:00:00.000Z', makine: null, istasyon: { id: 9, ad: 'ORN Kalite masası' } }),
].reverse();
const ILERLEME = [['tamam', 60, 59], ['tamam', 59, 58], ['tamam', 58, 57], ['calisiyor', 57, 0], ['bekliyor', 57, 0]] as const;
const AYRINTI = {
  emir: {
    id: 7, emirNo: EMIR.no, parcaNo: PARCA.no, parcaAd: PARCA.ad, adet: 60, istasyon: { id: 9, ad: 'ORN Kalite masası' }, durum: 'basladi', acan: { id: 6, ad: 'ORN Planlamacı' }, acilma: '2026-12-01T05:05:00.000Z',
    baslama: '2026-12-01T06:35:00.000Z', bitis: null, iptal: null, saglamAdet: null, canli: { calisma: 'calisiyor', saglam: 0, hurda: 2, durusNedeni: null, durusBaslangic: null }, bitenUrun: { adet: 0, opNo: 50 },
  },
  kayitlar: [], ilerleme: { esas: 'sure', rota: 70, adimlar: OP.map((x, i) => ({ ...x, dal: null, durum: ILERLEME[i]![0], hedef: ILERLEME[i]![1], yapilan: ILERLEME[i]![2], yuzde: 0 })) },
};
const olcu = (dk: number | null, acik = false) => ({ dk, acik });
const sureler = [[25, 45, 351, 55, null], [0, null, 1350, 0, null], [90, null, null, null, 2900], [1000, null, 210, 0, null], [null, null, null, null, null]] as const;
export const AKIS = {
  olculer: { uctanUca: olcu(6620, true), hammaddeBekleme: olcu(null), uretimAkis: olcu(null), sevkBekleme: olcu(null), islemeToplamDk: 1911, akisVerimi: null, vardiyaSaatiyle: true },
  adimlar: OP.map((x, i) => ({ isEmriId: x.id, opNo: x.opNo, istasyon: null, fason: i === 2, beklemeDk: sureler[i]![0], hazirlikDk: sureler[i]![1], islemeDk: sureler[i]![2], duraklamaDk: sureler[i]![3], durusDk: null, fasonDk: sureler[i]![4], saglamAdet: 0 })),
  toplam: { hammadde: null, bekleme: 1115, hazirlik: 45, isleme: 1911, duraklama: 55, durus: null, fason: 2900, sevk: null },
};
const say = (toplam: number) => ({ toplam, sorunlu: 0 });
export async function refakatBesle(page: Page, parcaAd = PARCA.ad): Promise<void> {
  // Süzmeyi sunucu yapar; sahte uç aramayı ve aşamayı onun gibi satırın yazılarında uygular.
  await page.route('**/api/akis/uretim-akisi/csv?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const ara = (q.get('ara') ?? '').toLocaleLowerCase('tr-TR');
    const uyar = (s: (typeof SATIRLAR)[number]) => (q.get('asama') ?? s.asama) === s.asama && [s.islem, s.neden, s.adim?.ad, s.makine?.ad, s.ureten?.ad].join(' ').toLocaleLowerCase('tr-TR').includes(ara);
    return r.fulfill({ json: { satirlar: SATIRLAR.filter(uyar) } });
  });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: { satirlar: SATIRLAR, sayfa: 1, sayfaBoyu: 50, toplam: SATIRLAR.length, asamalar: {
    emir: say(1), hazirlik: say(0), gonderim: say(0), malzeme: say(1), uretim: say(12), kalite: say(0), fason: say(2), stok: say(2), kapanis: say(0) } } }));
  await page.route('**/api/uretim-emirleri/7', (r) => r.fulfill({ json: { ...AYRINTI, emir: { ...AYRINTI.emir, parcaAd } } }));
  // Örnek verinin 7 numaralı emri seçicide uydurma emrin adını ezmesin.
  await page.route('**/api/uretim-emirleri?istasyonsuz=1', (r) => r.fulfill({ json: { emirler: [] } }));
  await page.route('**/api/akis/emirler/7', (r) => r.fulfill({ json: AKIS }));
}
