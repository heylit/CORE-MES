import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CARI_HAREKET_YOLU, FATURA_DEGISEN_YOLU, FATURA_LISTESI_YOLU } from './fatura-cari-sozlesmesi.ts';
import { MALZEME_FISI_UCU } from './kurallar.ts';

// Sahte Logo köprüsü: YALNIZ test ve yerel deneme içindir (kart #207, kullanıcı kararı 3). Üretim kodu bunu ithal etmez;
// sunucu köprü adresini yalnız TMIV2_LOGO_KOPRU_ADRESI'nden alır. Yalnız 127.0.0.1'de dinler.
// Taklit edilen: GET /api/Material/exists/{kod} (kart varsa adıyla), GET /api/Material/codes, POST /api/Material/AddRich, GET /api/Lookup/unitsets, GET /api/Lookup/warehouses ve
// { success, logicalRef, error, validate } cevabı. Cevap biçiminin bilinmeyen kısımları VARSAYIM'dır (LB8).
// Hizmet: POST /api/PurchaseService/AddRich ve /api/SalesService/AddRich (gövdede CODE). Hizmet "var mı" için sahte köprüdeki
// GET /sahte/hizmet-var-mi/{alinan|verilen}/{kod} yalnız test yoludur; gerçek yol kopru.ts HIZMET_VAR_MI_YOLU.
// Sipariş (not 2.3, 3b): GET /api/PurchaseOrder/find/{no} (yoksa 404), GET /api/PurchaseOrder/{no}/lines, POST /api/PurchaseOrder/AddRich
// (cevap order.lines[].logicalRef), POST /api/PurchaseOrder/{no}/cancel; GET /api/Arp/find/{kod}. Satır listesinin biçimi VARSAYIM.
// Düzenleme ve kapatma: POST /api/PurchaseOrder/UpdateRich (kayıtsız satır eklenir, gövdede olmayan satır kapanır ama listede kalır),
// POST /api/PurchaseOrder/{no}/close {lineRefs}. Talep: POST /api/DemandFiche/AddRich (cevap fiche.lines); karşılama: POST /api/DemandFiche/peg,
// GET ve DELETE /api/DemandFiche/peg/byOrder/{ref}. Kart güncelleme: POST /api/Material/UpdateRich, /api/{Purchase|Sales}Service/UpdateRich.
// Satış (not 2.6, 2.7): GET /api/SalesOffer/customer/{cari} (yoksa 404), POST /api/SalesOffer/AddRich (cevapta satır yok; satırlar
// GET /api/SalesOffer/{ref} ile okunur, biçimi VARSAYIM), POST /api/SalesOffer/{ref}/toOrder (cevap order.lines),
// 4153: POST /api/SalesOrder/AddRich (teklifsiz satış siparişi; cevap order.lines).
// Okuma: GET /api/PurchaseOrder/receipts?since=, GET /api/Arp/list, GET /api/PurchaseOrder/{no}/invoices (yoksa 404); 2116 ve 2118: GET /api/Material/list, /api/Stock/totals, /api/Material/usage (3079), /api/Material/search (3080), /api/Arp/search, /api/Arp/card/{kod}; 3360: /api/Document/search?type=&q=&days= (days yok sayılır). Malzeme fişi: POST
// /api/MaterialSlip/Add{Consumption|ProductionEntry|Scrap|WarehouseTransfer|CountSurplus|CountShortage}, DELETE /api/MaterialSlip/{tür}/{no}. Kartı kullanım dışı bırakma (2114b):
// POST /api/Material/{ref}/deactivate ve /api/{Purchase|Sales}Service/{ref}/deactivate (gövde { code }). Hepsinin cevap biçimi VARSAYIM.
// Proje kartı (3315): GET /api/Project/exists/{kod} (yoksa logicalRef 0), POST /api/Project/AddRich { code, name }; ölçüm yokken 501.

const FIS_UCLARI = Object.values(MALZEME_FISI_UCU).join('|');
const FIS_EKLE = new RegExp(`^/api/MaterialSlip/(Add(?:${FIS_UCLARI}))$`);
const FIS_SIL = new RegExp(`^/api/MaterialSlip/(${FIS_UCLARI})/(.+)$`);

export type SahteSenaryo =
  // Kart açılır, numarası döner.
  | 'basari'
  // success=false ve validate dolu; kart açılmaz.
  | 'dogrulama'
  // Bütün istekler 401.
  | 'yetkisiz'
  // Açma isteği cevapsız kalır ve kart açılmaz (istemci zaman aşımına düşer).
  | 'zaman-asimi'
  // Açma isteği gecikmeMs bekler, sonra kartı açar ve cevap verir.
  | 'yavas'
  // Kart açılır, cevap yolda kaybolur (bağlantı koparılır).
  | 'cevap-kayboldu'
  // Açma isteği cevapsız kalır ama kart gecikmeMs sonra yine açılır (köprünün kuyruğunda bekleyen istek).
  | 'gec-islenen'
  // 3698: Logo oturumu açılamadı; açma isteği 503 ve makine okunur neden alır, kart açılmaz (istek Logo'ya gitmedi).
  | 'oturum-yok'
  // 3698: açma isteği 500 alır (sonucu bilinmez: yardımcı çağrı sırasında koptu); kart açılmaz.
  | 'sunucu-hatasi';

export interface SahteIstek {
  yontem: string;
  yol: string;
  anahtar: string | null;
  govde: unknown;
}

export interface SahteKopru {
  adres: string;
  anahtar: string;
  senaryo: SahteSenaryo;
  gecikmeMs: number;
  // 3698: GET /api/session/check cevabı. 'acik': oturum açık; 'kapali': 503 neden gövdesi (senaryo 'oturum-yok' da aynı cevabı verir);
  // 'uc-yok': eski yardımcı (404). Oturum denemesi Logo'ya yazmaz.
  oturum: 'acik' | 'kapali' | 'uc-yok';
  // Logo'daki kartlar: kod -> logicalRef. Teste önceden kart konabilir ("kod zaten var").
  kartlar: Map<string, number>;
  // Logo'daki kartların adı (kod -> ad); "var mı" cevabında `name` olarak döner.
  kartAdlari: Map<string, string>;
  // Kod başına açılan kart sayısı (çift açma ölçüsü).
  acilan: Map<string, number>;
  // Logo'daki hizmet kartları (ayrı tablo): kod -> logicalRef; kod başına açılan sayı.
  hizmetKartlari: Map<string, number>;
  hizmetAcilan: Map<string, number>;
  istekler: SahteIstek[];
  birimSetleri: { code: string; name: string }[];
  // Logo'daki siparişler: numara -> başlık ve satır kayıt numaraları; numara başına açılan sayı; iptal edilenler; Logo'daki cari kodları.
  siparisler: Map<string, { ref: number; satirlar: number[] }>;
  siparisAcilan: Map<string, number>;
  iptaller: Map<string, number>;
  cariler: Set<string>;
  // Doluyken AddRich ve satır okuması bu kadar satır kaydı döner (eşleme bozukluğu senaryosu).
  satirSayisiBoz: number | null;
  // Düzenleme sayısı ve kapanan satırlar (numara başına), talep fişleri, karşılamalar, güncellenen kart adları (kod -> ad).
  guncellemeler: Map<string, number>;
  kapananSatirlar: Map<string, number[]>;
  talepler: Map<string, { ref: number; satirlar: number[] }>;
  talepAcilan: Map<string, number>;
  // 4667: GET /api/DemandFiche/serviceLineCheck cevabı; null iken eski yardımcı gibi 404 "Not found".
  talepHizmetDenetimi: { found: boolean; seenTypes: number[] } | null;
  karsilamalar: { ref: number; siparisRef: number; orderLineRef: number; demandLineRef: number; amount: number }[];
  adGuncellemeleri: Map<string, string>;
  // CRM satış müşterisi olan cari kodları; satış teklifleri (numara -> kayıt), açılan sayısı; tekliften açılan siparişler.
  satisMusterileri: Set<string>;
  // 3391 a: cari kodu -> bağlı CRM müşteri kodları (yoksa cevapta liste yok: eski yardımcı gibi).
  crmKodlari: Map<string, string[]>;
  // 4764: CRM'li cari kodlarının toplu listesi satisMusterileri'nden türer; 'yok' eski yardımcıdır (yol tanınmaz), 'eksik' sayısı tutmayan cevap.
  crmListesi: 'var' | 'yok' | 'eksik';
  // 3391-2 a: yardımcı teklifte verilen CRM kodunu kullanır (yeni yardımcı); false: 3391 yardımcısı gibi bildirmez.
  crmSecimi: boolean;
  satisTeklifleri: Map<string, { ref: number; satirlar: number[] }>;
  // 4636 C: true iken yardımcı teklif proje alanını tanır (projectCode yazılır ve yankılanır); false iken eski yardımcı gibi yok sayar, proje ucu 501.
  teklifProjeAlani: boolean;
  // 4636: teklif kaydı -> Logo'daki proje kodu (testte elle değiştirilebilir).
  teklifProjeleri: Map<number, string | null>;
  // 5126: siparişin proje ucu (false: eski yardımcı, 404), Logo'daki proje kodu ve sevk edilmiş siparişler (yazılmaz).
  siparisProjeUcu: boolean;
  siparisProjeleri: Map<number, string | null>;
  sevkliSiparisler: Set<number>;
  // 4636: Logo'da bulunmayan proje kodları; AddRich ve proje ucu bunları yardımcı gibi reddeder.
  logodaOlmayanProjeler: Set<string>;
  satisTeklifAcilan: Map<string, number>;
  satisSiparisleri: Map<string, { ref: number; teklifRef: number | null; satirlar: number[]; govde: unknown }>;
  // 4153: eski yardımcı gibi teklifsiz satış siparişi ucunu tanımaz (404 Not found).
  teklifsizUcuYok: boolean;
  // Okuma uçlarının verdiği listeler: mal kabul satırları ("zarf": { success, data }, aksi halde düz dizi), cari ve ambar listeleri,
  // sipariş no -> faturalar (olmayan sipariş 404). Malzeme fişleri: uç adı, fiş no, kayıt, gövde.
  malKabulSatirlari: Record<string, unknown>[];
  malKabulBicimi: 'dizi' | 'zarf' | 'bozuk';
  // Mal kabul isteklerinin since değerleri (istek sırasıyla).
  malKabulSince: number[];
  // 3345 a: yardımcının /api/Dispatch uçları gibi: başlıklar (lines dahil) ve dönem; isteklerin sorgu dizgeleri sırasıyla.
  irsaliyeler: Record<string, unknown>[];
  irsaliyeDonemi: { firm: number; period: number };
  irsaliyeIstekleri: string[];
  // 3675 D1: önerilen fatura ve cari hareket uçları (fatura-cari-sozlesmesi.ts, doğrulanmadı); kayıt sırasıyla sayfaBoyu kadar, dönem irsaliyeDonemi.
  logoFaturalari: Record<string, unknown>[];
  logoCariHareketleri: Record<string, unknown>[];
  faturaCariIstekleri: string[];
  faturaCariUcuYok: boolean;
  cariListesi: unknown;
  ambarlar: unknown;
  faturalar: Map<string, unknown[]>;
  malzemeFisleri: { uc: string; no: string; ref: number; govde: unknown }[];
  // Açıkken aynı türde aynı numaralı fiş yardımcı gibi reddedilir (Islemler.cs MalzemeFisiEkle "zaten var").
  fisNumaraKalkani: boolean;
  // 2116 ve 2118 okumaları (yardımcının sözleşmesi): Logo malzeme kartları ve stok satırları kayıt sırasıyla sayfa sayfa (sayfaBoyu),
  // cariler. Okuma istekleri `istekler`de görünür; Logo'ya yazmazlar.
  logoKartlari: Record<string, unknown>[];
  logoStoklari: Record<string, unknown>[];
  // 3079 a: kart başına kullanım izi (itemCode, lastMovement, openOrder); sayfa kart sayfasıyla aynı, satırı olmayan kart dönmez.
  logoKullanimlari: Record<string, unknown>[];
  // 3384-c a: yardımcının /api/Material/purchases ucu gibi: alış faturası satırları (itemCode dahil), kayıt sırasıyla sayfaBoyu kadar; dönem irsaliyeDonemi.
  logoAlislari: Record<string, unknown>[];
  // Bu ucu bilmeyen eski yardımcı gibi 404 "Not found".
  topluAlisUcuYok: boolean;
  // 3453: irsaliye uçlarını (3360) bilmeyen eski yardımcı gibi 404 "Not found".
  irsaliyeUcuYok: boolean;
  logoCarileri: Record<string, unknown>[];
  // 3360 a: Document/search için tür başına belgeler (yardımcının cevap biçiminde; type alanı yardımcıdaki tür adı).
  logoBelgeleri: Record<string, unknown>[];
  sayfaBoyu: number;
  // 2114b: Logo'da kullanım dışı bırakılan kart kodları (istek sırasıyla; kart haritada kalır).
  pasifKartlar: string[];
  // D7: Logo'da CORE MES dışında açılmış satın alma siparişleri (numara -> yardımcının içerik cevabı biçimi). GET {no}/content bunu döner;
  // UpdateRich kaydı logicalRef ile bulur ve yardımcı gibi uygular (gönderilen alan yazılır, gövdede olmayan açık satır kapanır,
  // kayıtsız satır eklenir). Gelen düzeltme gövdeleri sırayla `disGuncellemeler`de.
  disSiparisler: Map<string, Record<string, unknown>>;
  disGuncellemeler: Record<string, unknown>[];
  // 3315: Logo'daki proje kartları (kod -> kayıt), kod başına açılan sayı. projeNesnesi false iken iki uç yardımcı gibi 501 döner.
  projeler: Map<string, number>;
  projeAcilan: Map<string, number>;
  projeNesnesi: boolean;
  // Proje uçları olmayan eski yardımcı gibi bilinmeyen yola 404 "Not found" döner.
  projeUcuYok: boolean;
  // 4154: doluyken her GET yardımcının beklenmeyen hatası gibi 500 alır (Islemler.cs Isle; gövdede yalnız hata türü).
  okumaHataTuru: string | null;
  // 4172: dilim dosyalarının sahte uçları (sahte-<ad>.ts kendi işleyicisini ekler). Yardımcıdaki gibi yerleşik yollardan sonra, 404'ten
  // hemen önce sırayla denenir (var olan yolu gölgeleyemez); işleyici kendi yolu değilse false döner. DELETE hiçbir işleyiciye gelmez (yardımcı gibi 404).
  ekUclar: SahteEkUc[];
  kapat(): Promise<void>;
}

export interface SahteEkIstek {
  yontem: string;
  yol: string;
  sorgu: URLSearchParams;
  govde: unknown;
}

export type SahteEkUc = (istek: SahteEkIstek, yanit: (durum: number, govde: unknown) => void) => boolean;

function govdeOku(istek: IncomingMessage): Promise<unknown> {
  return new Promise((coz) => {
    const parcalar: Buffer[] = [];
    istek.on('data', (p: Buffer) => parcalar.push(p));
    istek.on('end', () => {
      const metin = Buffer.concat(parcalar).toString('utf8');
      try { coz(metin === '' ? null : JSON.parse(metin)); } catch { coz(metin); }
    });
  });
}

function json(cevap: ServerResponse, durum: number, govde: unknown): void {
  cevap.writeHead(durum, { 'Content-Type': 'application/json' });
  cevap.end(JSON.stringify(govde));
}

// Süreç boyunca artar: art arda açılan sahte köprüler aynı Logo kaydı numarasını iki karta vermez (gerçek Logo'daki gibi).
let sonRef = 1000;

export async function sahteKopruAc(secenek: { anahtar?: string; port?: number } = {}): Promise<SahteKopru> {
  const bekleyenler = new Set<ServerResponse>();
  const saatler = new Set<NodeJS.Timeout>();
  const sonra = (ms: number, is: () => void): void => {
    const saat = setTimeout(() => { saatler.delete(saat); is(); }, ms);
    saatler.add(saat);
  };

  const kopru: SahteKopru = {
    adres: '',
    anahtar: secenek.anahtar ?? 'sahte-anahtar',
    senaryo: 'basari',
    gecikmeMs: 0,
    oturum: 'acik',
    kartlar: new Map(),
    kartAdlari: new Map(),
    acilan: new Map(),
    hizmetKartlari: new Map(),
    hizmetAcilan: new Map(),
    siparisler: new Map(),
    disSiparisler: new Map(),
    disGuncellemeler: [],
    projeler: new Map(),
    projeAcilan: new Map(),
    projeNesnesi: true,
    projeUcuYok: false,
    ekUclar: [],
    okumaHataTuru: null,
    siparisAcilan: new Map(),
    iptaller: new Map(),
    cariler: new Set(),
    satirSayisiBoz: null,
    guncellemeler: new Map(),
    kapananSatirlar: new Map(),
    talepler: new Map(),
    talepAcilan: new Map(),
    talepHizmetDenetimi: null,
    karsilamalar: [],
    adGuncellemeleri: new Map(),
    satisMusterileri: new Set(),
    crmKodlari: new Map(),
    crmListesi: 'var',
    crmSecimi: true,
    satisTeklifleri: new Map(),
    teklifProjeAlani: false,
    teklifProjeleri: new Map(),
    siparisProjeUcu: true,
    siparisProjeleri: new Map(),
    sevkliSiparisler: new Set(),
    logodaOlmayanProjeler: new Set(),
    satisTeklifAcilan: new Map(),
    satisSiparisleri: new Map(),
    teklifsizUcuYok: false,
    malKabulSatirlari: [],
    malKabulBicimi: 'dizi',
    malKabulSince: [],
    irsaliyeler: [],
    irsaliyeDonemi: { firm: 1, period: 1 },
    irsaliyeIstekleri: [],
    logoFaturalari: [],
    logoCariHareketleri: [],
    faturaCariIstekleri: [],
    faturaCariUcuYok: false,
    cariListesi: [],
    ambarlar: [{ nr: 0, name: 'Merkez' }],
    faturalar: new Map(),
    malzemeFisleri: [],
    fisNumaraKalkani: false,
    logoKartlari: [],
    logoStoklari: [],
    logoKullanimlari: [],
    logoAlislari: [],
    topluAlisUcuYok: false,
    irsaliyeUcuYok: false,
    logoCarileri: [],
    logoBelgeleri: [],
    sayfaBoyu: 500,
    pasifKartlar: [],
    istekler: [],
    birimSetleri: [
      { code: '05', name: 'ADET' }, { code: '06', name: 'KG' }, { code: '07', name: 'M' },
      { code: '08', name: 'SET' }, { code: '10', name: 'LT' }, { code: '12', name: 'M2' },
    ],
    kapat: async () => undefined,
  };
  const ac = (kartlar: Map<string, number>, acilan: Map<string, number>, kod: string): number => {
    const ref = (sonRef += 1);
    kartlar.set(kod, ref);
    acilan.set(kod, (acilan.get(kod) ?? 0) + 1);
    return ref;
  };

  const siparisAc = (no: string, satirSayisi: number): { ref: number; satirlar: number[] } => {
    const kayit = { ref: (sonRef += 1), satirlar: Array.from({ length: satirSayisi }, () => (sonRef += 1)) };
    kopru.siparisler.set(no, kayit);
    kopru.siparisAcilan.set(no, (kopru.siparisAcilan.get(no) ?? 0) + 1);
    return kayit;
  };
  const satirCevabi = (satirlar: number[]) => satirlar.slice(0, kopru.satirSayisiBoz ?? satirlar.length).map((ref, i) => ({ logicalRef: ref, lineNo: i + 1 }));

  const sunucu = createServer((istek, cevap) => {
    void (async () => {
      const yol = decodeURI((istek.url ?? '').split('?')[0] ?? '');
      const anahtar = typeof istek.headers['x-api-key'] === 'string' ? istek.headers['x-api-key'] : null;
      const govde = await govdeOku(istek);
      kopru.istekler.push({ yontem: istek.method ?? '', yol, anahtar, govde });
      if (kopru.senaryo === 'yetkisiz' || anahtar !== kopru.anahtar) {
        json(cevap, 401, { success: false, logicalRef: 0, error: 'Unauthorized', validate: null });
        return;
      }
      if (istek.method === 'GET' && kopru.okumaHataTuru !== null) {
        json(cevap, 500, { success: false, logicalRef: 0, error: `Yardımcıda beklenmeyen hata (${kopru.okumaHataTuru}); işlendiği bilinmiyor, yardımcı günlüğüne bakın.`, validate: null });
        return;
      }
      const varMi = /^\/api\/Material\/exists\/(.+)$/.exec(yol);
      if (istek.method === 'GET' && varMi) {
        const ref = kopru.kartlar.get(varMi[1] ?? '') ?? 0;
        const ad = kopru.kartAdlari.get(varMi[1] ?? '');
        json(cevap, 200, { success: true, logicalRef: ref, error: null, validate: null, ...(ref > 0 && ad !== undefined ? { name: ad } : {}) });
        return;
      }
      if (istek.method === 'GET' && yol === '/api/Material/codes') {
        json(cevap, 200, [...kopru.kartlar.keys()].sort());
        return;
      }
      const projeVarMi = /^\/api\/Project\/exists\/(.+)$/.exec(yol);
      if ((istek.method === 'GET' && projeVarMi) || (istek.method === 'POST' && yol === '/api/Project/AddRich')) {
        if (kopru.projeUcuYok) {
          json(cevap, 404, { success: false, logicalRef: 0, error: 'Not found', validate: null });
          return;
        }
        if (!kopru.projeNesnesi) {
          json(cevap, 501, { success: false, logicalRef: 0, error: 'Proje kartı Logo\'da ölçülmedi; ayar dosyasına proje_nesnesi yazılınca açılır (kurulum/logo-yardimcisi.md).', validate: null });
          return;
        }
        if (projeVarMi) {
          json(cevap, 200, { success: true, logicalRef: kopru.projeler.get(projeVarMi[1] ?? '') ?? 0, error: null, validate: null });
          return;
        }
        const g = (govde ?? {}) as { code?: unknown; name?: unknown };
        const kod = typeof g.code === 'string' ? g.code : '';
        if (kod === '' || typeof g.name !== 'string' || g.name === '') {
          json(cevap, 400, { success: false, logicalRef: 0, error: 'code ve name gerekli.', validate: null });
          return;
        }
        if (kopru.projeler.has(kod)) {
          json(cevap, 200, { success: false, logicalRef: 0, error: `Bu kodla proje kartı zaten var (logicalRef ${kopru.projeler.get(kod)}).`, validate: null });
          return;
        }
        if (kopru.senaryo === 'dogrulama') { json(cevap, 200, { success: false, logicalRef: 0, error: 'Validation failed', validate: ['CODE gecersiz'] }); return; }
        const ref = ac(kopru.projeler, kopru.projeAcilan, kod);
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        json(cevap, 200, { success: true, logicalRef: ref, error: null, validate: null });
        return;
      }
      const hizmetVarMi = /^\/sahte\/hizmet-var-mi\/(alinan|verilen)\/(.+)$/.exec(yol);
      if (istek.method === 'GET' && hizmetVarMi) {
        const ref = kopru.hizmetKartlari.get(hizmetVarMi[2] ?? '') ?? 0;
        json(cevap, 200, { success: true, logicalRef: ref, error: null, validate: null });
        return;
      }
      if (istek.method === 'GET' && yol === '/api/Lookup/unitsets') {
        json(cevap, 200, kopru.birimSetleri);
        return;
      }
      if (istek.method === 'GET' && yol === '/api/session/check') {
        if (kopru.oturum === 'uc-yok') json(cevap, 404, { success: false, logicalRef: 0, error: 'Not found', validate: null });
        else if (kopru.oturum === 'kapali' || kopru.senaryo === 'oturum-yok') {
          json(cevap, 503, {
            success: false, logicalRef: 0, error: 'Logo UserLogin false: [code=-93] Kullanıcı sayısı limiti aşılmıştır', validate: null,
            neden: 'baglanamadi', adim: 'UserLogin', kod: -93, ileti: '[code=-93] Kullanıcı sayısı limiti aşılmıştır', beklemeSn: 240,
          });
        } else json(cevap, 200, { oturum: 'acik', logoSurumu: '9.9' });
        return;
      }
      // Bağlantı kontrolünün ilk adımı; ambar listesinin biçimi VARSAYIM (kontrol yalnız 2xx'e bakar).
      if (istek.method === 'GET' && yol === '/api/Lookup/warehouses') {
        json(cevap, 200, kopru.ambarlar);
        return;
      }
      // Okuma uçları (biçimleri VARSAYIM): mal kabul since'ten büyük satır kayıtlarını verir; cari listesi; sipariş faturaları (yoksa 404).
      if (istek.method === 'GET' && yol === '/api/PurchaseOrder/receipts') {
        const since = Number(new URL(istek.url ?? '', 'http://sahte').searchParams.get('since') ?? 0);
        kopru.malKabulSince.push(since);
        const liste = kopru.malKabulSatirlari.filter((x) => typeof x['logicalRef'] !== 'number' || x['logicalRef'] > since);
        json(cevap, 200, kopru.malKabulBicimi === 'bozuk' ? { success: true } : kopru.malKabulBicimi === 'zarf' ? { success: true, data: liste } : liste);
        return;
      }
      // Yardımcının Islemler.IrsaliyeListesi ve IrsaliyeRefleri davranışı: from'dan yeni tarihli, kayıt (ya da değişme zamanı ve kayıt) sırasıyla 100'lük sayfa.
      if (istek.method === 'GET' && (yol === '/api/Dispatch/list' || yol === '/api/Dispatch/refs')) {
        const q = new URL(istek.url ?? '', 'http://sahte').searchParams;
        kopru.irsaliyeIstekleri.push(`${yol}?${q.toString()}`);
        if (kopru.irsaliyeUcuYok) { json(cevap, 404, { success: false, logicalRef: 0, error: 'Not found', validate: null }); return; }
        const from = q.get('from') ?? '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) { json(cevap, 400, { success: false, error: 'from yyyy-MM-dd olmalı.' }); return; }
        const ref = (x: Record<string, unknown>): number => Number(x['logicalRef']);
        const tarihli = kopru.irsaliyeler.filter((x) => String(x['date']) >= from);
        if (yol === '/api/Dispatch/refs') { json(cevap, 200, { ...kopru.irsaliyeDonemi, refs: tarihli.map(ref) }); return; }
        const since = Number(q.get('since') ?? 0);
        const sonra = q.get('changedAfter');
        const degisme = (x: Record<string, unknown>): string => (typeof x['modifiedAt'] === 'string' ? x['modifiedAt'] : '');
        const secilen = sonra === null
          ? tarihli.filter((x) => ref(x) > since).sort((a, b) => ref(a) - ref(b))
          : tarihli.filter((x) => degisme(x) > sonra || (degisme(x) === sonra && ref(x) > since))
            .sort((a, b) => (degisme(a) < degisme(b) ? -1 : degisme(a) > degisme(b) ? 1 : ref(a) - ref(b)));
        json(cevap, 200, { ...kopru.irsaliyeDonemi, dispatches: secilen.slice(0, 100) });
        return;
      }
      if (istek.method === 'GET' && yol === '/api/Arp/list') {
        json(cevap, 200, kopru.cariListesi);
        return;
      }
      if (istek.method === 'GET' && yol === '/api/Arp/crmCodes' && kopru.crmListesi !== 'yok') {
        const codes = [...kopru.satisMusterileri].sort();
        json(cevap, 200, { codes, count: codes.length + (kopru.crmListesi === 'eksik' ? 1 : 0) });
        return;
      }
      if (istek.method === 'GET' && (yol === '/api/Material/list' || yol === '/api/Stock/totals' || yol === '/api/Material/usage')) {
        const since = Number(new URL(istek.url ?? '', 'http://sahte').searchParams.get('since') ?? 0);
        const kartlar = kopru.logoKartlari.filter((x) => Number(x['logicalRef']) > since)
          .sort((a, b) => Number(a['logicalRef']) - Number(b['logicalRef'])).slice(0, kopru.sayfaBoyu);
        const sonraki = kartlar.length >= kopru.sayfaBoyu ? Number(kartlar.at(-1)?.['logicalRef']) : null;
        const refler = new Set(kartlar.map((x) => Number(x['logicalRef'])));
        const data = yol === '/api/Material/list' ? kartlar
          : (yol === '/api/Stock/totals' ? kopru.logoStoklari : kopru.logoKullanimlari).filter((x) => refler.has(Number(x['itemRef'])));
        json(cevap, 200, { data, next: sonraki });
        return;
      }
      if (istek.method === 'GET' && yol === '/api/Material/purchases') {
        if (kopru.topluAlisUcuYok) { json(cevap, 404, { success: false, logicalRef: 0, error: 'Not found', validate: null }); return; }
        const since = Number(new URL(istek.url ?? '', 'http://sahte').searchParams.get('since') ?? 0);
        const data = kopru.logoAlislari.filter((x) => Number(x['logicalRef']) > since)
          .sort((a, b) => Number(a['logicalRef']) - Number(b['logicalRef'])).slice(0, kopru.sayfaBoyu);
        json(cevap, 200, { ...kopru.irsaliyeDonemi, data, next: data.length >= kopru.sayfaBoyu ? Number(data.at(-1)?.['logicalRef']) : null });
        return;
      }
      if (istek.method === 'GET' && (yol === FATURA_LISTESI_YOLU || yol === CARI_HAREKET_YOLU || yol === FATURA_DEGISEN_YOLU)) {
        kopru.faturaCariIstekleri.push(istek.url ?? '');
        if (kopru.faturaCariUcuYok) { json(cevap, 404, { success: false, logicalRef: 0, error: 'Not found', validate: null }); return; }
        const q = new URL(istek.url ?? '', 'http://sahte').searchParams;
        const since = Number(q.get('since') ?? 0);
        const from = q.get('from') ?? '';
        const donem = q.get('period') === null ? kopru.irsaliyeDonemi.period : Number(q.get('period'));
        const donemde = (x: Record<string, unknown>): boolean => Number(x['period'] ?? kopru.irsaliyeDonemi.period) === donem;
        let data: Record<string, unknown>[];
        if (yol === FATURA_DEGISEN_YOLU) {
          // (modifiedAt, logicalRef) sırasıyla, verilen (after, since) çiftinden büyükler.
          const sonra = Date.parse(q.get('after') ?? '');
          const an = (x: Record<string, unknown>): number => Date.parse(String(x['modifiedAt']));
          data = kopru.logoFaturalari.filter((x) => typeof x['modifiedAt'] === 'string' && donemde(x) && String(x['date']) >= from
            && (Number.isNaN(an(x)) || an(x) > sonra || (an(x) === sonra && Number(x['logicalRef']) > since)))
            .sort((a, b) => an(a) - an(b) || Number(a['logicalRef']) - Number(b['logicalRef'])).slice(0, kopru.sayfaBoyu);
        } else {
          const kaynak = yol === FATURA_LISTESI_YOLU ? kopru.logoFaturalari.filter((x) => x['type'] === q.get('type')) : kopru.logoCariHareketleri;
          data = kaynak.filter((x) => Number(x['logicalRef']) > since && String(x['date']) >= from && donemde(x))
            .sort((a, b) => Number(a['logicalRef']) - Number(b['logicalRef'])).slice(0, kopru.sayfaBoyu);
        }
        const sonraki = yol !== FATURA_DEGISEN_YOLU && data.length >= kopru.sayfaBoyu ? Number(data.at(-1)?.['logicalRef']) : null;
        json(cevap, 200, { firm: kopru.irsaliyeDonemi.firm, period: donem, data, next: yol === FATURA_DEGISEN_YOLU && data.length >= kopru.sayfaBoyu ? Number(data.at(-1)?.['logicalRef']) : sonraki });
        return;
      }
      if (istek.method === 'GET' && yol === '/api/PurchaseService/search') {
        const q = (new URL(istek.url ?? '', 'http://sahte').searchParams.get('q') ?? '').trim().toLocaleLowerCase('tr');
        json(cevap, 200, [...kopru.hizmetKartlari].filter(([kod]) => kod.toLocaleLowerCase('tr').includes(q)).sort(([a], [b]) => a.localeCompare(b))
          .slice(0, 20).map(([kod, ref]) => ({ logicalRef: ref, code: kod, name: `ORN ${kod}` })));
        return;
      }
      if (istek.method === 'GET' && yol === '/api/Material/search') {
        const q = (new URL(istek.url ?? '', 'http://sahte').searchParams.get('q') ?? '').trim();
        if (q.length < 3 || q.length > 100) { json(cevap, 400, { success: false, logicalRef: 0, error: 'q', validate: null }); return; }
        const icinde = (d: unknown): boolean => typeof d === 'string' && d.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr'));
        json(cevap, 200, kopru.logoKartlari.filter((k) => k['active'] !== false && (icinde(k['code']) || icinde(k['name'])))
          .sort((a, b) => String(a['code']).localeCompare(String(b['code']))).slice(0, 20));
        return;
      }
      if (istek.method === 'GET' && yol === '/api/Document/search') {
        const p = new URL(istek.url ?? '', 'http://sahte').searchParams;
        const q = (p.get('q') ?? '').trim().toLocaleLowerCase('tr');
        const tur = p.get('type') ?? '';
        if (q.length < 3 || !['project', 'salesOrder', 'salesOffer', 'demand', 'purchaseOrder'].includes(tur)) {
          json(cevap, 400, { success: false, logicalRef: 0, error: 'q', validate: null }); return;
        }
        const icinde = (d: unknown): boolean => typeof d === 'string' && d.toLocaleLowerCase('tr').includes(q);
        const sonuc = kopru.logoBelgeleri.filter((b) => b['type'] === tur).flatMap((b) => {
          const satirlar = (Array.isArray(b['lines']) ? b['lines'] as Record<string, unknown>[] : [])
            .filter((x) => icinde(x['code']) || icinde(x['name']) || icinde(x['description']));
          const baslik = ['number', 'docNumber', 'arpCode', 'arpName', 'projectCode', 'projectName', 'description'].some((a) => icinde(b[a]));
          if (!baslik && satirlar.length === 0) return [];
          const { type: _t, lines: _l, ...ust } = b;
          return [{ ...ust, matchedLines: satirlar.slice(0, 5), matchedLineCount: satirlar.length }];
        }).slice(0, 50);
        json(cevap, 200, sonuc);
        return;
      }
      if (istek.method === 'GET' && yol === '/api/Arp/search') {
        const q = (new URL(istek.url ?? '', 'http://sahte').searchParams.get('q') ?? '').trim();
        if (q.length < 3) { json(cevap, 400, { success: false, logicalRef: 0, error: 'q', validate: null }); return; }
        const icinde = (d: unknown): boolean => typeof d === 'string' && d.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr'));
        json(cevap, 200, kopru.logoCarileri.filter((c) => c['active'] !== false
          && (icinde(c['code']) || icinde(c['name']) || c['taxNr'] === q || c['tckNo'] === q)).slice(0, 20));
        return;
      }
      const cariKarti = /^\/api\/Arp\/card\/(.+)$/.exec(yol);
      if (istek.method === 'GET' && cariKarti) {
        const c = kopru.logoCarileri.find((x) => x['code'] === decodeURIComponent(cariKarti[1] ?? ''));
        if (c) json(cevap, 200, c);
        else json(cevap, 404, { success: false, logicalRef: 0, error: 'Arp not found', validate: null });
        return;
      }
      const faturalar = /^\/api\/PurchaseOrder\/(.+)\/invoices$/.exec(yol);
      if (istek.method === 'GET' && faturalar) {
        const liste = kopru.faturalar.get(faturalar[1] ?? '');
        if (liste) json(cevap, 200, liste);
        else json(cevap, 404, { success: false, logicalRef: 0, error: 'Order not found', validate: null });
        return;
      }
      // Malzeme fişi (türler kurallar.ts MALZEME_FISI_UCU); fişi numarayla arama ucu yok. Aynı numara tekrar gelirse yine açar (kalkanın Logo'ya güvenmediği görünsün).
      const fis = FIS_EKLE.exec(yol);
      if (istek.method === 'POST' && fis) {
        if (kopru.senaryo === 'dogrulama') { json(cevap, 200, { success: false, logicalRef: 0, error: 'Validation failed', validate: ['ITEM_CODE gecersiz'] }); return; }
        if (kopru.senaryo === 'zaman-asimi') { bekleyenler.add(cevap); return; }
        const fisNo = typeof (govde as Record<string, unknown> | null)?.['NUMBER'] === 'string' ? String((govde as Record<string, unknown>)['NUMBER']) : '';
        const varolan = kopru.fisNumaraKalkani ? kopru.malzemeFisleri.find((f) => f.uc === (fis[1] ?? '') && f.no === fisNo) : undefined;
        if (varolan) {
          json(cevap, 200, { success: false, logicalRef: 0, error: `Bu numarada malzeme fişi zaten var (logicalRef ${varolan.ref}); yeniden yazılmadı, Logo'da denetleyin.`, validate: null });
          return;
        }
        const ref = (sonRef += 1);
        kopru.malzemeFisleri.push({ uc: fis[1] ?? '', no: fisNo, ref, govde });
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        json(cevap, 200, { success: true, logicalRef: ref, error: null, validate: null });
        return;
      }
      // 233: fişi numarasıyla silme; yoksa 404. Doğrulama senaryosunda Logo silmeyi reddeder.
      const fisSil = FIS_SIL.exec(yol);
      if (istek.method === 'DELETE' && fisSil) {
        if (kopru.senaryo === 'dogrulama') { json(cevap, 200, { success: false, logicalRef: 0, error: 'Delete false', validate: null }); return; }
        const uc = `Add${fisSil[1] ?? ''}`;
        const no = decodeURIComponent(fisSil[2] ?? '');
        const i = kopru.malzemeFisleri.findIndex((f) => f.uc === uc && f.no === no);
        const silinen = i < 0 ? undefined : kopru.malzemeFisleri.splice(i, 1)[0];
        if (silinen) json(cevap, 200, { success: true, logicalRef: silinen.ref, error: null, validate: null });
        else json(cevap, 404, { success: false, logicalRef: 0, error: 'Slip not found', validate: null });
        return;
      }
      const siparisBul = /^\/api\/PurchaseOrder\/find\/(.+)$/.exec(yol);
      if (istek.method === 'GET' && siparisBul) {
        const kayit = kopru.siparisler.get(siparisBul[1] ?? '');
        if (kayit) json(cevap, 200, { success: true, logicalRef: kayit.ref, error: null, validate: null });
        else json(cevap, 404, { success: false, logicalRef: 0, error: 'Order not found', validate: null });
        return;
      }
      const icerik = /^\/api\/PurchaseOrder\/(.+)\/content$/.exec(yol);
      if (istek.method === 'GET' && icerik) {
        const kayit = kopru.disSiparisler.get(icerik[1] ?? '');
        if (kayit) json(cevap, 200, kayit);
        else json(cevap, 404, { success: false, logicalRef: 0, error: 'Order not found', validate: null });
        return;
      }
      const siparisSatirlari = /^\/api\/PurchaseOrder\/(.+)\/lines$/.exec(yol);
      if (istek.method === 'GET' && siparisSatirlari) {
        const kayit = kopru.siparisler.get(siparisSatirlari[1] ?? '');
        if (kayit) json(cevap, 200, satirCevabi(kayit.satirlar));
        else json(cevap, 404, { success: false, logicalRef: 0, error: 'Order not found', validate: null });
        return;
      }
      const iptal = /^\/api\/PurchaseOrder\/(.+)\/cancel$/.exec(yol);
      if (istek.method === 'POST' && iptal) {
        const no = iptal[1] ?? '';
        const kayit = kopru.siparisler.get(no);
        if (!kayit) json(cevap, 200, { success: false, logicalRef: 0, error: 'Order not found', validate: null });
        else if (kopru.senaryo === 'dogrulama') json(cevap, 200, { success: false, logicalRef: 0, error: 'Irsaliye bagli', validate: null });
        else {
          kopru.iptaller.set(no, (kopru.iptaller.get(no) ?? 0) + 1);
          json(cevap, 200, { success: true, logicalRef: kayit.ref, error: null, validate: null });
        }
        return;
      }
      const cari = /^\/api\/Arp\/find\/(.+)$/.exec(yol);
      if (istek.method === 'GET' && cari) {
        if (kopru.cariler.has(cari[1] ?? '')) json(cevap, 200, { success: true, logicalRef: 77, error: null, validate: null });
        else json(cevap, 404, { success: false, logicalRef: 0, error: 'Arp not found', validate: null });
        return;
      }
      const nesne = govde !== null && typeof govde === 'object' ? (govde as Record<string, unknown>) : {};
      const ret = (): void => json(cevap, 200, { success: false, logicalRef: 0, error: 'Validation failed', validate: ['Kayit kilitli'] });
      const basari = (ref: number, ek: Record<string, unknown> = {}): void => json(cevap, 200, { success: true, logicalRef: ref, error: null, validate: null, ...ek });
      const dis = istek.method === 'POST' && yol === '/api/PurchaseOrder/UpdateRich'
        ? [...kopru.disSiparisler.values()].find((k) => k['logicalRef'] === nesne['logicalRef']) : undefined;
      if (dis) {
        if (kopru.senaryo === 'dogrulama') { ret(); return; }
        if (nesne['arpCode'] !== dis['arpCode']) { json(cevap, 200, { success: false, logicalRef: 0, error: 'Cari değişikliği Logo\'ya yazılmaz.', validate: null }); return; }
        kopru.disGuncellemeler.push(nesne);
        const isoya = (d: unknown): unknown => (typeof d === 'string' && /^\d{2}\.\d{2}\.\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : d);
        if (nesne['date'] !== undefined) dis['date'] = isoya(nesne['date']);
        const kur = typeof dis['rate'] === 'number' ? dis['rate'] : 0;
        const dovizli = typeof dis['currencyType'] === 'number' && dis['currencyType'] > 0;
        const mevcut = dis['lines'] as Record<string, unknown>[];
        const gelen = Array.isArray(nesne['lines']) ? (nesne['lines'] as Record<string, unknown>[]) : [];
        const fiyatla = (hedef: Record<string, unknown>, fiyat: unknown): void => {
          if (typeof fiyat !== 'number') return;
          if (dovizli) { hedef['currencyPrice'] = fiyat; hedef['price'] = fiyat * kur; } else hedef['price'] = fiyat;
        };
        for (const s of mevcut) if (s['closed'] !== true && !gelen.some((g) => g['logicalRef'] === s['logicalRef'])) s['closed'] = true;
        for (const g of gelen) {
          const s = typeof g['logicalRef'] === 'number' ? mevcut.find((m) => m['logicalRef'] === g['logicalRef']) : undefined;
          if (s) {
            if (g['quantity'] !== undefined) s['quantity'] = g['quantity'];
            fiyatla(s, g['price']);
            if (g['dueDate'] !== undefined) s['dueDate'] = isoya(g['dueDate']);
            if (g['description'] !== undefined) s['description'] = g['description'];
          } else {
            const yeni: Record<string, unknown> = {
              logicalRef: (sonRef += 1), type: g['type'], code: g['masterCode'], name: null, quantity: g['quantity'], unitCode: g['unitCode'],
              vatRate: g['vatRate'] ?? null, dueDate: isoya(g['dueDate'] ?? null), description: g['description'] ?? null, closed: false,
            };
            fiyatla(yeni, g['price']);
            mevcut.push(yeni);
          }
        }
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        basari(dis['logicalRef'] as number);
        return;
      }
      if (istek.method === 'POST' && yol === '/api/PurchaseOrder/UpdateRich') {
        const kayit = [...kopru.siparisler.entries()].find(([, k]) => k.ref === nesne['logicalRef']);
        if (!kayit) { json(cevap, 200, { success: false, logicalRef: 0, error: 'Order not found', validate: null }); return; }
        if (kopru.senaryo === 'dogrulama') { ret(); return; }
        const [no, k] = kayit;
        const satirlar = Array.isArray(nesne['lines']) ? (nesne['lines'] as Record<string, unknown>[]) : [];
        for (const x of satirlar) if (typeof x['logicalRef'] !== 'number') k.satirlar.push((sonRef += 1));
        kopru.guncellemeler.set(no, (kopru.guncellemeler.get(no) ?? 0) + 1);
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        basari(k.ref);
        return;
      }
      const kapat = /^\/api\/PurchaseOrder\/(.+)\/close$/.exec(yol);
      if (istek.method === 'POST' && kapat) {
        const no = kapat[1] ?? '';
        const kayit = kopru.siparisler.get(no);
        if (!kayit) { json(cevap, 200, { success: false, logicalRef: 0, error: 'Order not found', validate: null }); return; }
        if (kopru.senaryo === 'dogrulama') { ret(); return; }
        const refler = Array.isArray(nesne['lineRefs']) ? (nesne['lineRefs'] as number[]) : [];
        kopru.kapananSatirlar.set(no, [...(kopru.kapananSatirlar.get(no) ?? []), ...refler]);
        basari(kayit.ref);
        return;
      }
      if (istek.method === 'GET' && yol === '/api/DemandFiche/serviceLineCheck' && kopru.talepHizmetDenetimi !== null) {
        json(cevap, 200, kopru.talepHizmetDenetimi);
        return;
      }
      if (istek.method === 'POST' && yol === '/api/DemandFiche/AddRich') {
        if (kopru.senaryo === 'dogrulama') { ret(); return; }
        const no = typeof nesne['number'] === 'string' ? nesne['number'] : '';
        const sayi = Array.isArray(nesne['lines']) ? nesne['lines'].length : 0;
        const k = { ref: (sonRef += 1), satirlar: Array.from({ length: sayi }, () => (sonRef += 1)) };
        kopru.talepler.set(no, k);
        kopru.talepAcilan.set(no, (kopru.talepAcilan.get(no) ?? 0) + 1);
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        basari(k.ref, { fiche: { logicalRef: k.ref, number: no, lines: satirCevabi(k.satirlar) } });
        return;
      }
      if (istek.method === 'POST' && yol === '/api/DemandFiche/peg') {
        const satir = Number(nesne['orderLineRef']);
        const siparis = [...kopru.siparisler.values()].find((k) => k.satirlar.includes(satir));
        if (!siparis || kopru.senaryo === 'dogrulama') { ret(); return; }
        const ref = (sonRef += 1);
        kopru.karsilamalar.push({ ref, siparisRef: siparis.ref, orderLineRef: satir, demandLineRef: Number(nesne['demandLineRef']), amount: Number(nesne['amount']) });
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        basari(ref);
        return;
      }
      const karsilama = /^\/api\/DemandFiche\/peg\/byOrder\/(\d+)$/.exec(yol);
      if (karsilama && (istek.method === 'GET' || istek.method === 'DELETE')) {
        const ref = Number(karsilama[1]);
        const olan = kopru.karsilamalar.filter((k) => k.siparisRef === ref);
        if (istek.method === 'GET') {
          json(cevap, 200, olan.map((k) => ({ logicalRef: k.ref, orderLineRef: k.orderLineRef, demandLineRef: k.demandLineRef, amount: k.amount })));
          return;
        }
        if (olan.length === 0) { json(cevap, 404, { success: false, logicalRef: 0, error: 'No pegging', validate: null }); return; }
        kopru.karsilamalar = kopru.karsilamalar.filter((k) => k.siparisRef !== ref);
        basari(ref);
        return;
      }
      const satisMusterisi = /^\/api\/SalesOffer\/customer\/(.+)$/.exec(yol);
      if (istek.method === 'GET' && satisMusterisi) {
        const kod = decodeURIComponent(satisMusterisi[1] ?? '');
        const kodlar = kopru.crmKodlari.get(kod);
        if (kopru.satisMusterileri.has(satisMusterisi[1] ?? '')) json(cevap, 200, { success: true, logicalRef: 88, error: null, validate: null, ...(kodlar ? { customers: kodlar.slice(0, 20), customerCount: kodlar.length, ...(kopru.crmSecimi ? { salesCustomerCodeAccepted: true } : {}) } : {}) });
        else json(cevap, 404, { success: false, logicalRef: 0, error: 'Customer not found', validate: null });
        return;
      }
      const projeYok = (): boolean => {
        const p = nesne['projectCode'];
        if (typeof p !== 'string' || !kopru.logodaOlmayanProjeler.has(p)) return false;
        json(cevap, 200, { success: false, logicalRef: 0, error: `Proje ${p} Logo'da yok; önce proje kartı açılmalı.`, validate: null });
        return true;
      };
      if (istek.method === 'POST' && yol === '/api/SalesOffer/AddRich') {
        if (kopru.senaryo === 'dogrulama') { ret(); return; }
        if (kopru.teklifProjeAlani && projeYok()) return;
        const no = typeof nesne['number'] === 'string' ? nesne['number'] : '';
        const sayi = Array.isArray(nesne['lines']) ? nesne['lines'].length : 0;
        const k = { ref: (sonRef += 1), satirlar: Array.from({ length: sayi }, () => (sonRef += 1)) };
        kopru.satisTeklifleri.set(no, k);
        kopru.satisTeklifAcilan.set(no, (kopru.satisTeklifAcilan.get(no) ?? 0) + 1);
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        const proje = kopru.teklifProjeAlani && typeof nesne['projectCode'] === 'string' ? nesne['projectCode'] : null;
        kopru.teklifProjeleri.set(k.ref, proje);
        basari(k.ref, proje === null ? {} : { projectCode: proje });
        return;
      }
      const teklifProjesi = /^\/api\/SalesOffer\/(\d+)\/project$/.exec(yol);
      if (istek.method === 'POST' && teklifProjesi) {
        if (!kopru.teklifProjeAlani) { json(cevap, 501, { success: false, logicalRef: 0, error: 'ORN teklif proje alanı ölçülmedi', validate: null }); return; }
        const ref = Number(teklifProjesi[1]);
        if (![...kopru.satisTeklifleri.values()].some((x) => x.ref === ref)) { json(cevap, 404, { success: false, logicalRef: 0, error: 'Offer not found', validate: null }); return; }
        const logodaki = kopru.teklifProjeleri.get(ref) ?? null;
        const beklenen = typeof nesne['expectedProjectCode'] === 'string' ? nesne['expectedProjectCode'] : null;
        const kod = String(nesne['projectCode']);
        if (logodaki !== kod && logodaki !== beklenen) { json(cevap, 200, { success: false, logicalRef: 0, error: `Logo'da teklifin proje kodu ${logodaki ?? 'boş'}; elle değişmiş olabilir.`, validate: null }); return; }
        kopru.teklifProjeleri.set(ref, kod);
        basari(ref, { projectCode: kod });
        return;
      }
      const siparisProjesi = /^\/api\/SalesOrder\/(\d+)\/project$/.exec(yol);
      if (istek.method === 'POST' && siparisProjesi && kopru.siparisProjeUcu) {
        const ref = Number(siparisProjesi[1]);
        const red = (error: string): void => json(cevap, 200, { success: false, logicalRef: 0, error, validate: null });
        if (kopru.satisSiparisleri.get(String(nesne['number']))?.ref !== ref) { red(`Logo'daki ${String(ref)} numaralı kayıt ${String(nesne['number'])} siparişi değil; proje kodu yazılmadı.`); return; }
        const logodaki = kopru.siparisProjeleri.get(ref) ?? null;
        const kod = String(nesne['projectCode']);
        if (logodaki !== kod && logodaki !== (nesne['expectedProjectCode'] ?? null)) { red(`Logo'da siparişin proje kodu ${logodaki ?? 'boş'}; elle değişmiş olabilir.`); return; }
        if (kopru.sevkliSiparisler.has(ref)) { red('Sipariş Logo\'da sevk edilmiş; proje kodu yazılmaz.'); return; }
        kopru.siparisProjeleri.set(ref, kod);
        basari(ref, { projectCode: kod });
        return;
      }
      const satisTeklifi = /^\/api\/SalesOffer\/(\d+)$/.exec(yol);
      if (istek.method === 'GET' && satisTeklifi) {
        const k = [...kopru.satisTeklifleri.values()].find((x) => x.ref === Number(satisTeklifi[1]));
        if (k) json(cevap, 200, { success: true, logicalRef: k.ref, offer: { logicalRef: k.ref, lines: satirCevabi(k.satirlar) } });
        else json(cevap, 404, { success: false, logicalRef: 0, error: 'Offer not found', validate: null });
        return;
      }
      const tekliftenSiparis = /^\/api\/SalesOffer\/(\d+)\/toOrder$/.exec(yol);
      if (istek.method === 'POST' && tekliftenSiparis) {
        const teklifRef = Number(tekliftenSiparis[1]);
        const teklif = [...kopru.satisTeklifleri.values()].find((x) => x.ref === teklifRef);
        if (!teklif) { json(cevap, 200, { success: false, logicalRef: 0, error: 'Offer not found', validate: null }); return; }
        if (kopru.senaryo === 'dogrulama') { ret(); return; }
        if (projeYok()) return;
        const no = typeof nesne['number'] === 'string' ? nesne['number'] : '';
        const sayi = Array.isArray(nesne['lines']) ? nesne['lines'].length : 0;
        const k = { ref: (sonRef += 1), teklifRef, satirlar: Array.from({ length: sayi }, () => (sonRef += 1)), govde };
        kopru.satisSiparisleri.set(no, k);
        kopru.siparisProjeleri.set(k.ref, typeof nesne['projectCode'] === 'string' ? nesne['projectCode'] : null);
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        basari(k.ref, { order: { logicalRef: k.ref, number: no, lines: satirCevabi(k.satirlar) } });
        return;
      }
      if (istek.method === 'POST' && yol === '/api/SalesOrder/AddRich' && !kopru.teklifsizUcuYok) {
        if (kopru.senaryo === 'dogrulama') { ret(); return; }
        if (projeYok()) return;
        const no = typeof nesne['number'] === 'string' ? nesne['number'] : '';
        const sayi = Array.isArray(nesne['lines']) ? nesne['lines'].length : 0;
        const k = { ref: (sonRef += 1), teklifRef: null, satirlar: Array.from({ length: sayi }, () => (sonRef += 1)), govde };
        kopru.satisSiparisleri.set(no, k);
        kopru.siparisProjeleri.set(k.ref, typeof nesne['projectCode'] === 'string' ? nesne['projectCode'] : null);
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        basari(k.ref, { order: { logicalRef: k.ref, number: no, lines: satirCevabi(k.satirlar) } });
        return;
      }
      const kartGuncelle = /^\/api\/(Material|PurchaseService|SalesService)\/UpdateRich$/.exec(yol);
      if (istek.method === 'POST' && kartGuncelle) {
        const malzeme = kartGuncelle[1] === 'Material';
        const kod = String(nesne[malzeme ? 'code' : 'CODE'] ?? '');
        const ref = (malzeme ? kopru.kartlar : kopru.hizmetKartlari).get(kod);
        if (ref === undefined) { json(cevap, 200, { success: false, logicalRef: 0, error: 'Card not found', validate: null }); return; }
        if (kopru.senaryo === 'dogrulama') { ret(); return; }
        kopru.adGuncellemeleri.set(kod, String(nesne[malzeme ? 'name' : 'DESCRIPTION'] ?? ''));
        basari(ref);
        return;
      }
      // 2114b: kart kayıt numarasıyla kullanım dışı bırakılır (silinmez); `code` kayıttaki kartın koduyla uyuşmalı. Zaten kullanım dışı kart başarıdır.
      const kartPasif = /^\/api\/(Material|PurchaseService|SalesService)\/(\d+)\/deactivate$/.exec(yol);
      if (istek.method === 'POST' && kartPasif) {
        const harita = kartPasif[1] === 'Material' ? kopru.kartlar : kopru.hizmetKartlari;
        const ref = Number(kartPasif[2]);
        const kod = [...harita.entries()].find(([, r]) => r === ref)?.[0];
        if (kod === undefined) { json(cevap, 404, { success: false, logicalRef: 0, error: 'Card not found', validate: null }); return; }
        if (nesne['code'] !== kod) { json(cevap, 200, { success: false, logicalRef: 0, error: `Kayıttaki kartın kodu farklı (${kod}).`, validate: null }); return; }
        if (kopru.senaryo === 'dogrulama') { ret(); return; }
        if (!kopru.pasifKartlar.includes(kod)) kopru.pasifKartlar.push(kod);
        if (kopru.senaryo === 'cevap-kayboldu') { istek.socket.destroy(); return; }
        basari(ref);
        return;
      }
      const hizmet = yol === '/api/PurchaseService/AddRich' || yol === '/api/SalesService/AddRich';
      const siparis = yol === '/api/PurchaseOrder/AddRich';
      if (istek.method !== 'POST' || (yol !== '/api/Material/AddRich' && !hizmet && !siparis)) {
        // Yardımcı gibi: dilim yolları yerleşik yollardan sonra, 404'ten hemen önce denenir; DELETE hiçbir dilime gelmez.
        if (istek.method !== 'DELETE') {
          const ekIstek: SahteEkIstek = { yontem: istek.method ?? '', yol, sorgu: new URLSearchParams((istek.url ?? '').split('?')[1] ?? ''), govde };
          if (kopru.ekUclar.some((uc) => uc(ekIstek, (d, g) => json(cevap, d, g)))) return;
        }
        json(cevap, 404, { success: false, logicalRef: 0, error: 'Not found', validate: null });
        return;
      }
      const alan = hizmet ? 'CODE' : siparis ? 'number' : 'code';
      const deger = nesne[alan];
      const kod = typeof deger === 'string' ? deger : '';
      const satirSayisi = Array.isArray(nesne['lines']) ? nesne['lines'].length : 0;
      const kartAc = (k: string): number => {
        if (hizmet) return ac(kopru.hizmetKartlari, kopru.hizmetAcilan, k);
        if (typeof nesne['name'] === 'string') kopru.kartAdlari.set(k, nesne['name']);
        return ac(kopru.kartlar, kopru.acilan, k);
      };
      // Açar ve başarı cevabını kurar: siparişte order.lines da döner (not 3b).
      const acCevap = (): Record<string, unknown> => {
        if (!siparis) return { success: true, logicalRef: kartAc(kod), error: null, validate: null };
        const k = siparisAc(kod, satirSayisi);
        return { success: true, logicalRef: k.ref, error: null, validate: null, order: { logicalRef: k.ref, number: kod, lines: satirCevabi(k.satirlar) } };
      };
      const sessizAc = (): void => { if (siparis) siparisAc(kod, satirSayisi); else kartAc(kod); };
      switch (kopru.senaryo) {
        case 'oturum-yok':
          json(cevap, 503, {
            success: false, logicalRef: 0, error: 'Logo UserLogin false: [code=-93] Kullanıcı sayısı limiti aşılmıştır', validate: null,
            neden: 'baglanamadi', adim: 'UserLogin', kod: -93, ileti: '[code=-93] Kullanıcı sayısı limiti aşılmıştır', beklemeSn: 240,
          });
          return;
        case 'sunucu-hatasi':
          json(cevap, 500, { success: false, logicalRef: 0, error: 'Yardımcıda beklenmeyen hata; işlendiği bilinmiyor.', validate: null });
          return;
        case 'dogrulama':
          json(cevap, 200, { success: false, logicalRef: 0, error: 'Validation failed', validate: ['NAME alani zorunlu', 'UNITSETCODE gecersiz'] });
          return;
        case 'zaman-asimi':
          bekleyenler.add(cevap);
          return;
        case 'gec-islenen':
          bekleyenler.add(cevap);
          sonra(kopru.gecikmeMs, sessizAc);
          return;
        case 'cevap-kayboldu':
          sessizAc();
          istek.socket.destroy();
          return;
        case 'yavas':
          sonra(kopru.gecikmeMs, () => { json(cevap, 200, acCevap()); });
          return;
        case 'basari':
        default: {
          // Logo davranışı bilinmiyor (LB8): sahte köprü aynı kodu ikinci kez açar; kalkanın Logo'ya güvenmediği böyle görünür.
          json(cevap, 200, acCevap());
        }
      }
    })();
  });
  await new Promise<void>((coz) => sunucu.listen(secenek.port ?? 0, '127.0.0.1', coz));
  kopru.adres = `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}`;
  kopru.kapat = async () => {
    for (const saat of saatler) clearTimeout(saat);
    for (const c of bekleyenler) c.destroy();
    sunucu.closeAllConnections();
    await new Promise<void>((coz) => sunucu.close(() => coz()));
  };
  return kopru;
}
