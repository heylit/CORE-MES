import { createServer } from 'node:http';

// Kara kutu Logo yardımcısı: satış siparişlerini ve malzeme kartlarını senaryonun verdiği gibi döner. Sunucunun kendi sahte köprüsü ithal
// edilmez. Yalnız 127.0.0.1 dinler, kapısı TMIV2_LOGO_KOPRU_ADRESI'ndendir. Bilinmeyen uç 404'tür, yazma isteği sayılır.
export interface LogoSiparisi { ref: number; no: string; cari: string; malzeme: string; adet: number; fiyat: number }
export interface LogoMalzemesi { ref: number; kod: string; ad: string }
export interface LogoTaklidi {
  // Listede dönecek siparişler, verilen sırayla (istenen kayıt numarasından büyükler); aynı sipariş iki kez yazılabilir.
  liste: readonly LogoSiparisi[];
  // Malzeme aramasında bulunacak kartlar.
  malzemeler: readonly LogoMalzemesi[];
  yazmalar: string[];
  kapi: number;
  kapat(): Promise<void>;
}

const govde = (s: LogoSiparisi, gun: string): Record<string, unknown> => ({
  logicalRef: s.ref, number: s.no, date: gun, docode: null, customerOrderNo: `${s.no}-M`, arpCode: s.cari, status: 4, cancelled: false, currencyType: 0, rate: 0,
  grossTotal: s.adet * s.fiyat, totalDiscounts: 0, totalVat: 0, netTotal: s.adet * s.fiyat, currencyNet: 0, sourceIndex: 0, paymentPlan: null, project: null,
  modifiedAt: `${gun}T08:00:00.000+03:00`,
});
const satir = (s: LogoSiparisi, gun: string): Record<string, unknown> => ({
  logicalRef: s.ref * 10, lineNo: 1, type: 0, code: s.malzeme, unitCode: 'ADET', quantity: s.adet, shippedQuantity: 0, closed: false, cancelled: false,
  price: s.fiyat, total: s.adet * s.fiyat, vatRate: 20, dueDate: gun, dispatches: [],
});

export async function logoTaklidiAc(kapi: number, gun: string): Promise<LogoTaklidi> {
  const sunucu = createServer((istek, cevap) => {
    const { pathname: yol, searchParams } = new URL(istek.url ?? '/', 'http://taklit');
    const yaz = (durum: number, d: unknown): void => { cevap.writeHead(durum, { 'Content-Type': 'application/json; charset=utf-8' }); cevap.end(JSON.stringify(d)); };
    istek.resume();
    if (istek.method !== 'GET') { t.yazmalar.push(`${String(istek.method)} ${yol}`); yaz(404, {}); return; }
    if (yol === '/api/SalesOrder/list') { yaz(200, { firm: 1, period: 1, next: null, data: t.liste.filter((s) => s.ref > Number(searchParams.get('since') ?? '0')).map((s) => govde(s, gun)) }); return; }
    if (yol === '/api/Material/search') {
      const q = (searchParams.get('q') ?? '').toLocaleLowerCase('tr');
      yaz(200, t.malzemeler.filter((m) => `${m.kod} ${m.ad}`.toLocaleLowerCase('tr').includes(q)).map((m) => ({ logicalRef: m.ref, code: m.kod, name: m.ad, cardType: 12, unitSetCode: 'ADET', active: true })));
      return;
    }
    const no = /^\/api\/SalesOrder\/([^/]+)\/content$/.exec(yol)?.[1];
    const s = no === undefined ? undefined : t.liste.find((x) => x.no === decodeURIComponent(no));
    if (s === undefined) yaz(404, { success: false, logicalRef: 0, error: 'Not found', validate: null });
    else yaz(200, { ...govde(s, gun), lines: [satir(s, gun)] });
  });
  const t: LogoTaklidi = { liste: [], malzemeler: [], yazmalar: [], kapi, kapat: () => new Promise((tamam) => { sunucu.closeAllConnections(); sunucu.close(() => { tamam(); }); }) };
  await new Promise<void>((tamam, hata) => { sunucu.once('error', hata); sunucu.listen(kapi, '127.0.0.1', tamam); });
  const adres = sunucu.address();
  if (typeof adres === 'object' && adres !== null) t.kapi = adres.port;
  return t;
}
