// Arkon MES değiştirilmeden TMI içinde çalışır. Arkon kendi sunucusuyla konuştuğunu sanır: istekleri sanal bir sunucu
// adresine gider, bu katman onları TMI'nin /api/arkon uçlarına çevirir. Oturum TMI'nindir (çerez); Arkon'a ayrı giriş yoktur.
import type {
  AnomaliCevabi, AnomaliIstatistikCevabi, AnomaliOlaylariCevabi, EksikIslerCevabi, EksikIslerimCevabi, OperatorOzetiCevabi, BitisEksigiCevabi, SayarakBitirCevabi, ArkonBenCevabi, ArkonKisi, ArkonKisilerCevabi, ArkonMalzemelerCevabi, BelgeCevabi, BelgeYazCevabi, BelgelerCevabi,
  CalismaDevralRedAyrintisi, EksikDosyaCevabi, HazirVeriBulCevabi, IletilerCevabi, IslerimCevabi, KayitEkleCevabi, KayitlarCevabi, MakineAyrimlariCevabi, MakineDoluRedAyrintisi, KuralGecisiRedAyrintisi, MerkezBelgelerCevabi, MerkezEkleCevabi, MerkezKontrolCevabi,
  RefakatKartlariCevabi, YansimaYenidenCevabi,
} from '#paylasilan/sozlesme/arkon.ts';
import type { CagriEkiplerimCevabi } from '#paylasilan/sozlesme/bildirim.ts';
import type { IstasyonSecimiCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { UretimHazirligiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { AdimCevabi, EmirAyrintiCevabi, TalimatAtlamaCevabi, TalimatOkunduCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import { AgHatasi, ApiHatasi, OTURUM_BITTI, api, istekKimligiMi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { MALZEME_TESLIM_AC, type MalzemeTeslimOdagi } from '../stok/disari.ts';
import { hazirlikMetni } from './kurallar.ts';

// Malzeme · Teslim panelini o malzemeyle açtıran olay; panel stok modülündedir (stok/ust-eylem.tsx dinler).
export { MALZEME_TESLIM_AC } from '../stok/disari.ts';
// Terminalin malzeme çipi (618): işin malzeme durumu ve paneli işle açma stok modülündedir.
export { baslatmaMalzemesiMetni, durumMetni, useBaslatmaMalzemesi, useIsMalzemeDurumu } from '../stok/disari.ts';
// Terminalin iki sepeti (745, 758 a): gelen ve çıkan, seçili emir için; okuma ve düğmeler stok modülündedir.
// 4646 D2: rotadaki adımdan Malzeme iste (panel stok modülünde).
export { adetMetni, adimMalzemesiniIste, buradaUretilen, CikanSepet, EtiketSatiri, HataliTeslimSatiri, IstasyonSepetleri, KaliteRozeti, satirAnahtari, teslimeUygun, useAdimMalzemeSayilari, useIsMalzemeleri, useIstasyonSepetiSayilari, useIstasyonSepetleri, useTerminalStokunuYenile } from '../stok/disari.ts';

// Terminalin tezgâh şeridi (4399): okuma ve çizim tezgâh bağlantısı modülündedir.
export { TezgahSeridi, type SmartesBaska, type SmartesEmirsiz } from '../tezgah-baglantisi/disari.ts';

// Arkon'un "sunucu adresi"; gerçek bir yol değildir, yalnız bu katman tanır.
export const SANAL_SUNUCU = '/arkon-tmi';
// Sunucunun parça sınırının altında kalır (paylasilan/sozlesme/arkon.ts DOSYA_PARCASI).
export const PARCA = 512 * 1024;
const AZAMI_SATIR = 500;
export const ILETI_ARALIGI_MS = 2000;

// `ikili` verilmezse dosya `ikiliOku` ile okunur (testte sahte istemci verir).
export type Istemci = Pick<typeof api, 'get' | 'post'> & { ikili?: (yol: string) => Promise<Uint8Array<ArrayBuffer>> };

// Dosya JSON'a sarılmadan, sunucunun ikili cevabı olarak okunur: 200 MB'lık dosya base64 metne çevrilmez.
export async function ikiliOku(yol: string): Promise<Uint8Array<ArrayBuffer>> {
  let cevap: Response;
  try {
    cevap = await fetch(`/api${yol}`, { credentials: 'include' });
  } catch (hata) {
    throw new AgHatasi(hata);
  }
  if (!cevap.ok) {
    let govde: unknown = null;
    try { govde = await cevap.json(); } catch { govde = null; }
    if (cevap.status === 401) window.dispatchEvent(new CustomEvent(OTURUM_BITTI));
    const hata = govde as { kod?: unknown; mesaj?: unknown } | null;
    throw new ApiHatasi(cevap.status, hata !== null && typeof hata.kod === 'string' && typeof hata.mesaj === 'string' ? (hata as HataGovdesi) : null);
  }
  return new Uint8Array(await cevap.arrayBuffer());
}

export interface Cevap {
  durum: number;
  govde?: unknown;
  ham?: Uint8Array<ArrayBuffer>;
  // Kabuğun kullanıcıya söyleyeceği bilgi (ret değil).
  uyari?: string;
}

const tamam = (govde: unknown): Cevap => ({ durum: 200, govde });
const ret = (durum: number, mesaj: string): Cevap => ({ durum, govde: { error: mesaj } });
const yolParcasi = (p: string): string => encodeURIComponent(p);
export const listeKesildi = (n: number): string => `Liste en yeni ${n} kayıtla sınırlandı; daha eskisi için tarih aralığını daraltın.`;

export const arkonKisisi = (k: ArkonKisi) => ({ id: k.kimlik, name: k.ad, role: k.rol, ...(k.cagriAmiri === true ? { amir: true } : {}), wcs: k.isMerkezleri, st: k.istasyon, sts: k.istasyonlar ?? [], ...(k.makineler === undefined ? {} : { mks: k.makineler }), active: k.aktif });

export function base64Yaz(veri: Uint8Array): string {
  let ikili = '';
  for (let i = 0; i < veri.length; i += 0x8000) ikili += String.fromCharCode(...veri.subarray(i, i + 0x8000));
  return btoa(ikili);
}

export function base64Oku(metin: string): Uint8Array<ArrayBuffer> {
  const ikili = atob(metin);
  const veri = new Uint8Array(ikili.length);
  for (let i = 0; i < ikili.length; i++) veri[i] = ikili.charCodeAt(i);
  return veri;
}

function govdeyiOku(govde: unknown): unknown {
  if (typeof govde !== 'string') return govde;
  try { return JSON.parse(govde) as unknown; } catch { return undefined; }
}

const KAYIT_SORGUSU: Record<string, string> = {
  machine: 'makine', wc: 'isMerkezi', from: 'baslangic', to: 'bitis', order: 'emirNo', pkg: 'paketId', item: 'madde', limit: 'sinir', since: 'varisSonra',
};

function kayitSorgusu(sorgu: URLSearchParams): string {
  const cikti = new URLSearchParams();
  for (const [arkon, tmi] of Object.entries(KAYIT_SORGUSU)) {
    const deger = sorgu.get(arkon);
    if (deger !== null && deger !== '') cikti.set(tmi, deger);
  }
  const metin = cikti.toString();
  return metin === '' ? '' : `?${metin}`;
}

async function dosyaYukle(istemci: Istemci, ozet: string, veri: Uint8Array): Promise<void> {
  const toplam = Math.max(1, Math.ceil(veri.length / PARCA));
  for (let sira = 0; sira < toplam; sira++) {
    const parca = veri.subarray(sira * PARCA, (sira + 1) * PARCA);
    await istemci.post(`/arkon/dosyalar/${ozet}/parca`, { sira, toplam, veri: base64Yaz(parca) });
  }
}

// Belge ve kayıt yazımı Arkon'un gönderim kuyruğundan gider: ulaşılamazsa kayıt cihazda kalır, aynı kimlikle (belge sürümü, kayıt
// cid'i) yeniden gönderilir, sunucu tekrarı tek yazar. Bu yazma "sonucu bilinmeyen" sayılmaz; kuyruk her yeniden denemede yeni
// bir belirsiz kayıt sayılırdı. Bekleyen sayıyı kabuk şeridine Arkon'un bağlantı rozeti bildirir (yeni/ortak/BaglantiDurumu.tsx).
// İleti (bus) de sayılmaz: kuyruğa girmez, kayıt değildir, kalıcı karşılığı (çağrı, sonuç) kayıt ya da belge olarak ayrıca gider.
const BELIRSIZ_SAYILMAZ = { arkaPlan: true } as const;

export interface IstekGirdisi {
  yontem: string;
  // '/api' sonrası yol: '/doc/pkgs/x'
  yol: string;
  sorgu: URLSearchParams;
  govde: unknown;
}

// Arkon sunucu sözleşmesi (Arkon web/src/data/store.ts) -> TMI /api/arkon uçları.
// Başlatma her basışta istasyon listesini yeniden okumasın: kod -> kimlik eşlemesi kısa süre bellekte kalır. Listede bulunmayan kod
// için liste yeniden okunur (atama yeni eklenmiş olabilir).
export const ISTASYON_SECIMI_SURE_MS = 5 * 60_000;
type SecilebilenIstasyon = IstasyonSecimiCevabi['gruplar'][number]['istasyonlar'][number];
const istasyonSecimleri = new WeakMap<Istemci, { zaman: number; istasyonlar: readonly SecilebilenIstasyon[] }>();
async function secilebilenIstasyon(istemci: Istemci, kod: string): Promise<SecilebilenIstasyon | undefined> {
  const onbellek = istasyonSecimleri.get(istemci);
  if (onbellek !== undefined && Date.now() - onbellek.zaman < ISTASYON_SECIMI_SURE_MS) {
    const bulunan = onbellek.istasyonlar.find((x) => x.kod === kod);
    if (bulunan !== undefined) return bulunan;
  }
  const { gruplar } = await istemci.get<IstasyonSecimiCevabi>('/istasyonlar/secim');
  const istasyonlar = gruplar.flatMap((x) => x.istasyonlar);
  istasyonSecimleri.set(istemci, { zaman: Date.now(), istasyonlar });
  return istasyonlar.find((x) => x.kod === kod);
}

export async function cevir(istemci: Istemci, g: IstekGirdisi, cikis?: () => void): Promise<Cevap> {
  const p = g.yol.split('/').filter(Boolean).map(decodeURIComponent);
  const kaynak = g.sorgu.get('c') ?? 'tmi';
  const [ilk, ikinci, ucuncu] = p;

  if (ilk === 'health') {
    await istemci.get<ArkonBenCevabi>('/arkon/ben');
    return tamam({ ok: true, app: 'arkon-mes', version: '26', db: true, time: Date.now() });
  }
  if (ilk === 'me') return tamam(arkonKisisi((await istemci.get<ArkonBenCevabi>('/arkon/ben')).kisi));
  if (ilk === 'users' && g.yontem === 'GET') {
    return tamam((await istemci.get<ArkonKisilerCevabi>('/arkon/kisiler')).kisiler.map(arkonKisisi));
  }
  if (ilk === 'users') return ret(403, 'Kişiler ve roller CORE\'da yönetilir (Personel).');
  if (ilk === 'login') return ret(403, 'Giriş CORE\'dan yapılır.');
  // Arkon'dan çıkış TMI oturumunu kapatır: Arkon'un ayrı girişi yoktur.
  if (ilk === 'logout') {
    cikis?.();
    return tamam({ ok: true });
  }

  if (ilk === 'materials' && g.yontem === 'GET') {
    const ara = g.sorgu.get('q')?.trim() ?? '';
    return tamam((await istemci.get<ArkonMalzemelerCevabi>(`/arkon/malzemeler${ara === '' ? '' : `?ara=${encodeURIComponent(ara)}`}`)).malzemeler);
  }
  if (ilk === 'doc' && ikinci !== undefined) {
    const depo = yolParcasi(ikinci);
    if (ucuncu === undefined && g.yontem === 'GET') {
      const hazirsiz = g.sorgu.get('hazirsiz') === '1' ? '?hazirsiz=1' : '';
      const { belgeler } = await istemci.get<BelgelerCevabi>(`/arkon/belgeler/${depo}${hazirsiz}`);
      return tamam(belgeler.map((b) => ({ id: b.kimlik, u: b.surum, d: b.govde })));
    }
    if (ucuncu === undefined) return ret(404, 'Bilinmeyen istek');
    const yol = `/arkon/belgeler/${depo}/${yolParcasi(ucuncu)}`;
    if (g.yontem === 'GET') {
      const { belge } = await istemci.get<BelgeCevabi>(yol);
      return belge === null ? ret(404, 'yok') : tamam({ u: belge.surum, d: belge.govde });
    }
    if (g.yontem === 'PUT') {
      const taban = g.sorgu.get('base');
      const sonuc = await istemci.post<BelgeYazCevabi>(`${yol}/yaz`, {
        taban: taban === null ? null : Number(taban), govde: govdeyiOku(g.govde), kaynak,
      }, BELIRSIZ_SAYILMAZ);
      if (sonuc.sonuc === 'yazildi') return tamam({ ok: true, u: sonuc.surum });
      return { durum: 409, govde: { error: 'Kayıt başka bir cihazda değişti', cur: { u: sonuc.guncel.surum, d: sonuc.guncel.govde } } };
    }
    // Silme de son bilinen sürümle gider; sürümü bilinmeyen silme sunucuda reddedilir (taban yok).
    if (g.yontem === 'DELETE') {
      const taban = g.sorgu.get('base');
      await istemci.post(`${yol}/sil`, { kaynak, ...(taban === null ? {} : { taban: Number(taban) }) }, BELIRSIZ_SAYILMAZ);
      return tamam({ ok: true });
    }
  }

  if (ilk === 'blob' && ikinci === 'missing') {
    const ozetler = govdeyiOku(g.govde);
    return tamam((await istemci.post<EksikDosyaCevabi>('/arkon/dosyalar/eksikler', { ozetler })).eksikler);
  }
  if (ilk === 'hazir-veri' && ikinci === 'bul' && g.yontem === 'POST') {
    const govde = govdeyiOku(g.govde) as { anahtarlar?: unknown } | null;
    return tamam(await istemci.post<HazirVeriBulCevabi>('/arkon/hazir-veri/bul', { anahtarlar: govde?.anahtarlar ?? [] }));
  }
  if (ilk === 'blob' && ikinci !== undefined && g.yontem === 'PUT') {
    // Gövde Arkon çerçevesinin Uint8Array'idir (başka pencere): instanceof değil isView sınanır.
    if (!ArrayBuffer.isView(g.govde)) return ret(400, 'Dosya içeriği yok');
    const v = g.govde;
    await dosyaYukle(istemci, ikinci, new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    return tamam({ ok: true });
  }
  // Arka plan indirmesi ayrı uçtan gider: kişi açmadığı için indirme günlüğüne yazılmaz (kart #731, karar 730 a).
  if (ilk === 'blob' && ikinci !== undefined && ucuncu === 'arka') {
    return { durum: 200, ham: await (istemci.ikili ?? ikiliOku)(`/arkon/dosyalar/${yolParcasi(ikinci)}/arka-plan`) };
  }
  if (ilk === 'blob' && ikinci !== undefined) {
    return { durum: 200, ham: await (istemci.ikili ?? ikiliOku)(`/arkon/dosyalar/${yolParcasi(ikinci)}`) };
  }

  // Çizim Merkezi (kart #800): yalnız merkezden ALMA vardır; Arkon'da yüklenen dosya merkeze gitmez.
  if (ilk === 'merkez' && ikinci === 'belgeler' && g.yontem === 'GET' && p[2] === undefined) {
    const ara = g.sorgu.get('q')?.trim() ?? '';
    const malzeme = g.sorgu.get('malzeme') ?? '';
    const sorgu = new URLSearchParams({ ...(ara === '' ? {} : { ara }), ...(/^[1-9]\d*$/.test(malzeme) ? { malzeme } : {}) }).toString();
    return tamam((await istemci.get<MerkezBelgelerCevabi>(`/arkon/cizim-merkezi/belgeler${sorgu === '' ? '' : `?${sorgu}`}`)).belgeler);
  }
  if (ilk === 'merkez' && ikinci === 'belgeler' && g.yontem === 'POST' && p[3] === 'al') {
    return tamam(await istemci.post<MerkezEkleCevabi>(`/arkon/cizim-merkezi/belgeler/${yolParcasi(p[2] ?? '')}/ekle`, {}));
  }
  if (ilk === 'merkez' && ikinci === 'kontrol' && g.yontem === 'GET') {
    return tamam((await istemci.get<MerkezKontrolCevabi>(`/arkon/cizim-merkezi/kontrol?dosyalar=${encodeURIComponent(g.sorgu.get('d') ?? '')}`)).durumlar);
  }

  // Kişinin kendi reddedilen sayımı (3167 b): sonuç cevaptadır, ret ekranda listede gösterilir.
  if (ilk === 'log' && ikinci === 'counts' && ucuncu !== undefined && p[3] === 'yeniden-dene' && p.length === 4 && g.yontem === 'POST') {
    return tamam(await istemci.post<YansimaYenidenCevabi>(`/arkon/kayitlar/counts/${yolParcasi(ucuncu)}/yeniden-dene`, {}));
  }
  if (ilk === 'log' && ikinci !== undefined && g.yontem === 'POST') {
    const govde = govdeyiOku(g.govde);
    const satirlar = (Array.isArray(govde) ? govde : [govde]).filter((s): s is Record<string, unknown> => !!s && typeof s === 'object');
    let n = 0;
    const reddedilen: KayitEkleCevabi['reddedilen'] = [];
    const uyarilar: KayitEkleCevabi['uyarilar'] = [];
    for (let i = 0; i < satirlar.length; i += AZAMI_SATIR) {
      const dilim = satirlar.slice(i, i + AZAMI_SATIR);
      const cevap = await istemci.post<Pick<KayitEkleCevabi, 'eklenen'> & Partial<KayitEkleCevabi>>(`/arkon/kayitlar/${yolParcasi(ikinci)}/ekle`, { satirlar: dilim, kaynak }, BELIRSIZ_SAYILMAZ);
      n += cevap.eklenen;
      reddedilen.push(...(cevap.reddedilen ?? []));
      uyarilar.push(...(cevap.uyarilar ?? []));
    }
    return tamam({ ok: true, n, ...(reddedilen.length === 0 ? {} : { reddedilen }), ...(uyarilar.length === 0 ? {} : { uyarilar }) });
  }
  if (ilk === 'log' && ikinci !== undefined) {
    const liste = await istemci.get<KayitlarCevabi>(`/arkon/kayitlar/${yolParcasi(ikinci)}${kayitSorgusu(g.sorgu)}`);
    // İmleçli okuma (artımlı kayıt okuması) satırlarla birlikte sunucunun okuma anını ve kesilmeyi ister; düz okuma dizi alır.
    if (g.sorgu.get('cursor') === '1') return tamam({ rows: liste.satirlar, at: liste.okumaAni ?? null, cut: liste.kesildi === true });
    return liste.kesildi === true ? { ...tamam(liste.satirlar), uyari: listeKesildi(liste.satirlar.length) } : tamam(liste.satirlar);
  }

  if (ilk === 'bus' && g.yontem === 'POST') {
    const govde = govdeyiOku(g.govde) as { msg?: { mid?: unknown } | null; c?: unknown } | undefined;
    // İleti ucu tekrar korumalıdır. Uygulama iletiye kimlik (`mid`) verir; UUID ise istek kimliği odur ve uygulamanın aynı iletiyi
    // yeniden göndermesi ikinci satır açmaz. Düz http'deki tablette `mid` UUID değildir; o zaman kimlik bu gönderim için üretilir.
    const mid = govde?.msg?.mid;
    const istekKimligi = istekKimligiMi(mid) ? mid : yeniIstekKimligi();
    const yuk = { ileti: govde?.msg, kaynak: typeof govde?.c === 'string' ? govde.c : kaynak };
    await tekrarKorumaliGonder(
      (d) => istemci.post('/arkon/iletiler', yuk, { ...BELIRSIZ_SAYILMAZ, istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }),
      { istekKimligi },
    );
    return tamam({ ok: true });
  }
  // 298: çağrı bandının alıcısı TMI bildirim yönlendirmesindedir; yalnız oturumdaki kişinin ekipleri döner.
  if (ilk === 'cagri-ekiplerim' && g.yontem === 'GET') return tamam(await istemci.get<CagriEkiplerimCevabi>('/bildirimler/cagri-yonlendirme/benim'));
  if (ilk === 'anomaliler' && g.yontem === 'GET') return tamam(await istemci.get<AnomaliCevabi>('/arkon/anomaliler'));
  if (ilk === 'anomali-olaylari' && g.yontem === 'GET') return tamam(await istemci.get<AnomaliOlaylariCevabi>('/arkon/anomali-olaylari'));
  // Eksik iş (kart 2421 c): anomali sayfası ve terminaldeki Girilmemiş işlerim.
  if (ilk === 'eksik-isler' && g.yontem === 'GET') return tamam(await istemci.get<EksikIslerCevabi>('/arkon/eksik-isler'));
  if (ilk === 'bitis-eksigi' && g.yontem === 'GET') return tamam(await istemci.get<BitisEksigiCevabi>(`/arkon/bitis-eksigi?paket=${encodeURIComponent(g.sorgu.get('paket') ?? '')}`));
  if (ilk === 'sayarak-bitir' && g.yontem === 'POST') return tamam(await istemci.post<SayarakBitirCevabi>('/arkon/sayarak-bitir', { ...(govdeyiOku(g.govde) as object), kaynak }, BELIRSIZ_SAYILMAZ));
  if (ilk === 'eksik-islerim' && g.yontem === 'GET') return tamam(await istemci.get<EksikIslerimCevabi>('/arkon/eksik-islerim'));
  if (ilk === 'anomali-istatistik' && g.yontem === 'GET') {
    // Yalnız dönem ve tarih geçer; doğrulamayı TMI ucu yapar.
    const q = new URLSearchParams({ donem: g.sorgu.get('donem') ?? '', tarih: g.sorgu.get('tarih') ?? '' });
    return tamam(await istemci.get<AnomaliIstatistikCevabi>(`/arkon/anomali-istatistik?${q.toString()}`));
  }
  if (ilk === 'operator-ozeti' && g.yontem === 'GET') {
    const sorgu = new URLSearchParams();
    for (const ad of ['donem', 'kisiId']) { const deger = g.sorgu.get(ad); if (deger) sorgu.set(ad, deger); }
    const metin = sorgu.toString();
    return tamam(await istemci.get<OperatorOzetiCevabi>(`/arkon/operator-ozeti${metin ? `?${metin}` : ''}`));
  }
  // Emrin talimat adımları (Üretim Terminali ile aynı uçlar): işaret sunucuya yazılır, cevaptaki liste doğruluk kaynağıdır.
  if (ilk === 'tmi-adimlar' && ikinci !== undefined) {
    const emirId = Number(ikinci);
    if (!Number.isSafeInteger(emirId) || emirId <= 0) return ret(400, 'Geçersiz emir');
    if (g.yontem === 'GET' && ucuncu === undefined) {
      const isEmriId = g.sorgu.get('isEmriId');
      return tamam((await istemci.get<EmirAyrintiCevabi>(`/uretim-emirleri/${emirId}${isEmriId ? `?isEmriId=${encodeURIComponent(isEmriId)}` : ''}`)).adimlar ?? []);
    }
    if (g.yontem === 'POST' && ucuncu !== undefined) {
      const govde = govdeyiOku(g.govde) as { tamam?: unknown; kanit?: unknown; isEmriId?: unknown } | undefined;
      const isaret = govde?.tamam;
      if (typeof isaret !== 'boolean') return ret(400, 'İşaret yok');
      // Kanıtın biçimini TMI ucu denetler; burada yalnız nesne olduğu bakılır.
      const kanit = govde?.kanit !== null && typeof govde?.kanit === 'object' ? { kanit: govde.kanit } : {};
      return tamam((await istemci.post<AdimCevabi>(`/uretim-emirleri/${emirId}/adimlar/${yolParcasi(ucuncu)}/tamamla`, { tamam: isaret, ...kanit, ...(govde?.isEmriId === undefined ? {} : { isEmriId: govde.isEmriId }) })).adimlar);
    }
  }
  // 3338-4 a: zorunlu talimat eksikken "Yine de" kaydı; eylem ve adım kimliklerini TMI ucu denetler.
  if (ilk === 'tmi-talimat-atlama' && ikinci !== undefined && g.yontem === 'POST') {
    const emirId = Number(ikinci);
    if (!Number.isSafeInteger(emirId) || emirId <= 0) return ret(400, 'Geçersiz emir');
    const govde = govdeyiOku(g.govde) as { eylem?: unknown; adimIdler?: unknown; isEmriId?: unknown } | undefined;
    return tamam(await istemci.post<TalimatAtlamaCevabi>(`/uretim-emirleri/${emirId}/talimat-atlama`, { eylem: govde?.eylem, adimIdler: govde?.adimIdler, ...(govde?.isEmriId === undefined ? {} : { isEmriId: govde.isEmriId }) }, { istekKimligi: yeniIstekKimligi() }));
  }
  // 3968 a: "Okudum, anladım"; iş emrini ve sürümü TMI ucu denetler.
  if (ilk === 'tmi-talimat-okundu' && ikinci !== undefined && g.yontem === 'POST') {
    const emirId = Number(ikinci);
    if (!Number.isSafeInteger(emirId) || emirId <= 0) return ret(400, 'Geçersiz emir');
    const govde = govdeyiOku(g.govde) as { isEmriId?: unknown } | undefined;
    return tamam(await istemci.post<TalimatOkunduCevabi>(`/uretim-emirleri/${emirId}/talimat-okundu`, { isEmriId: govde?.isEmriId }, { istekKimligi: yeniIstekKimligi() }));
  }
  // Başlatmadan önce girdiler istasyonda mı (kart #1289): eksikse istek açılır, Malzeme · Teslim paneli o malzemeyle açılır, iş uyarıyla başlar (110 b).
  // İstasyon kişinin seçebildikleri arasında yoksa denetlenmez; son sözü sunucunun başlat denetimi söyler.
  if (ilk === 'uretim-hazirligi' && g.yontem === 'POST') {
    const govde = govdeyiOku(g.govde) as { emirId?: unknown; istasyon?: unknown } | undefined;
    const emirId = govde?.emirId;
    if (typeof emirId !== 'number' || !Number.isSafeInteger(emirId) || emirId <= 0 || typeof govde?.istasyon !== 'string') return ret(400, 'Emir ya da istasyon yok');
    const istasyon = await secilebilenIstasyon(istemci, govde.istasyon);
    if (istasyon === undefined) return tamam({ hazir: true, denetlenmedi: true });
    const c = await istemci.post<UretimHazirligiCevabi>('/stok/uretim-hazirligi', { uretimEmriId: emirId, istasyonId: istasyon.id });
    const metin = hazirlikMetni(c);
    if (metin === null) return tamam({ hazir: true });
    const eksik = c.eksikler[0];
    if (eksik !== undefined && typeof window !== 'undefined') {
      const odak: MalzemeTeslimOdagi = { istasyonId: istasyon.id, uretimEmriId: emirId, malzemeId: eksik.malzemeId };
      window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: odak }));
    }
    return tamam({ hazir: false, metin });
  }
  // 393 d: makine seçicisinin ayrımları; yalnız emir ve paket kimliği geçer, doğrulamayı TMI ucu yapar.
  if (ilk === 'makine-ayrimlari' && g.yontem === 'GET') {
    const paket = g.sorgu.get('paket');
    const q = new URLSearchParams({ emirId: g.sorgu.get('emirId') ?? '', ...(paket === null ? {} : { paket }) });
    return tamam(await istemci.get<MakineAyrimlariCevabi>(`/arkon/makine-ayrimlari?${q.toString()}`));
  }
  // 2125-1 b: çarkın İşlerim şeridi; kişi yalnız kendi çalışan işlerini okur.
  if (ilk === 'islerim' && g.yontem === 'GET') return tamam(await istemci.get<IslerimCevabi>('/arkon/islerim'));
  // Kart #156: işin altındaki refakat kartları; istasyon ve emirler olduğu gibi geçer, doğrulamayı TMI ucu yapar.
  if (ilk === 'refakat-kartlari' && g.yontem === 'GET') {
    const q = new URLSearchParams({ istasyon: g.sorgu.get('istasyon') ?? '', emirler: g.sorgu.get('emirler') ?? '' });
    return tamam(await istemci.get<RefakatKartlariCevabi>(`/arkon/refakat-kartlari?${q.toString()}`));
  }
  if (ilk === 'plan-sira' && g.yontem === 'POST') return tamam(await istemci.post('/arkon/plan-sira/sirala', govdeyiOku(g.govde)));
  if (ilk === 'plan-sira' && g.yontem === 'GET') return tamam(await istemci.get('/arkon/plan-sira/surum'));
  // Kart 527: Üretim Hazırlık kuyruk sırası; istasyon ve paket kimlikleri olduğu gibi geçer, doğrulamayı TMI ucu yapar.
  if (ilk === 'kuyruk-sira' && g.yontem === 'POST' && ikinci === undefined) {
    return tamam(await istemci.post('/arkon/kuyruk-sira/sirala', { ...(govdeyiOku(g.govde) as object), kaynak }));
  }
  if (ilk === 'kuyruk-sira' && g.yontem === 'POST' && ikinci === 'plana-don') {
    return tamam(await istemci.post('/arkon/kuyruk-sira/plana-don', { ...(govdeyiOku(g.govde) as object), kaynak }));
  }
  // 3784: saha ataması; doğrulamayı TMI ucu yapar.
  if (ilk === 'saha-atamasi' && g.yontem === 'POST' && ikinci === undefined) {
    return tamam(await istemci.post('/arkon/saha-atamasi/ver', { ...(govdeyiOku(g.govde) as object), kaynak }));
  }
  if (ilk === 'saha-atamasi' && g.yontem === 'POST' && ikinci === 'plana-don') {
    return tamam(await istemci.post('/arkon/saha-atamasi/plana-don', { ...(govdeyiOku(g.govde) as object), kaynak }));
  }
  if (ilk === 'collector') return tamam({ machines: {}, note: 'Makine verisi CORE\'da toplanır.' });
  if (ilk === 'backups' && g.yontem === 'GET' && ikinci === undefined) return tamam([]);
  if (ilk === 'backups' || ilk === 'restore') return ret(403, 'Yedekleme CORE sunucusunda yapılır.');
  if (ilk === 'schema') return tamam([]);
  return ret(404, 'Bilinmeyen istek');
}

// TMI hatası Arkon'un hata biçimine çevrilir; sunucuya ulaşılamadıysa hata olduğu gibi kalır (Arkon kuyruğa alır).
export async function cevapla(istemci: Istemci, g: IstekGirdisi, cikis?: () => void): Promise<Cevap> {
  try {
    return await cevir(istemci, g, cikis);
  } catch (hata) {
    if (hata instanceof ApiHatasi) return ret(hata.durum, hata.govde.mesaj);
    throw hata;
  }
}

// Arkon ekranı sunucunun yazma reddini çoğu yerde göstermez, çevrimdışı kuyruk da reddedilen öğeyi sessizce düşürür (UYUM-BORCU "Sessiz kayıp").
// Köprü her reddedilen yazmayı TMI bildirimiyle söyler. Söylenmeyenler: okuma; belge çakışması (409, Arkon güncel belgeyle yeniden dener;
// kaydın 409'u ise TMI kuralı reddidir ve söylenir: Arkon'un kendi iletisi kendiliğinden açılan TMI penceresinin arkasında kalır, 12.9);
// oturum düşmesi (401, giriş ekranı açılır); bulunamadı (404, Arkon "yok" sayar); günlük kaydı (audit: günlüğü sunucu yazar, ekranın
// her değişiklikte gönderdiği satır her zaman reddedilir); giriş ve çıkış.
const SESSIZ_DURUMLAR: ReadonlySet<number> = new Set([401, 404, 409]);
const NE_YAZILDI: Record<string, string> = { doc: 'Belge', log: 'Kayıt', bus: 'İleti', blob: 'Dosya' };

// Çağrı kaydının gönderilen aşaması: mesajın ve üstlenmenin reddi çağrının reddi gibi söylenmez.
const cagriRetBasligi = (govde: unknown): string => {
  const asama = typeof govde === 'string' ? /"phase":"(msg|ack)"/.exec(govde)?.[1] : undefined;
  return asama === 'msg' ? 'Mesaj gönderilemedi' : asama === 'ack' ? 'Çağrı üstlenilemedi' : 'Çağrı iletilemedi';
};

export function reddiBildirimi(yontem: string, yol: string, cevap: Cevap, gonderilen?: unknown): string | null {
  if (yontem === 'GET' || cevap.durum < 400) return null;
  const [ilk, ikinci] = yol.split('/').filter(Boolean).map(decodeURIComponent);
  if (SESSIZ_DURUMLAR.has(cevap.durum) && !(cevap.durum === 409 && ilk === 'log')) return null;
  if (ilk === undefined || NE_YAZILDI[ilk] === undefined) return null;
  if (ilk === 'log' && ikinci === 'audit') return null;
  // Yeniden denemenin reddi "Bekleyen işlemlerim" listesinde nedeniyle görünür; ayrıca bildirim çıkmaz.
  if (ilk === 'log' && yol.split('/').filter(Boolean).at(-1) === 'yeniden-dene') return null;
  if (ilk === 'blob' && ikinci === 'missing') return null;
  const hata = (cevap.govde as { error?: unknown } | undefined)?.error;
  const neden = typeof hata === 'string' && hata !== '' ? hata : `HTTP ${cevap.durum}`;
  if (ilk === 'log' && ikinci === 'calls') return `${cagriRetBasligi(gonderilen)}: ${neden}`;
  return `${NE_YAZILDI[ilk]} kaydedilmedi${ikinci === undefined ? '' : ` (${ikinci})`}: ${neden}`;
}

// Kayıt sunucuda yazılır ama TMI üretim kuralı yansımasını reddedebilir (ör. kol önceki adım bitmeden, birleşme adımı parti gelmeden): ekran bunu
// görmez, kaydı tamam sanır. Sunucunun TMI kuralı metni operatöre olduğu gibi söylenir.
// devralinabilir: devralma soran retler (makine dolu, ARK-5 b başkasının çalışması) ayrıca sorulur (`makineDoluRetleri`), burada bildirim olmaz.
export function tmiRetMetni(ileti: string): string {
  return `İşlem reddedildi: ${ileti}`;
}

// kuralGecisli (4213-2): gerekçe penceresi açan retler de ayrıca sorulur (`kuralGecisiRetleri`).
export function tmiReddiBildirimleri(cevap: Cevap, devralinabilir = false, kuralGecisli = false): string[] {
  const liste = (cevap.govde as { reddedilen?: unknown } | undefined)?.reddedilen;
  if (cevap.durum >= 400 || !Array.isArray(liste)) return [];
  return liste.flatMap((r: { ileti?: unknown; makineDolu?: unknown; calismaDevral?: unknown; kuralGecisi?: unknown } | null) => (
    typeof r?.ileti === 'string' && !(devralinabilir && (r.makineDolu !== undefined || r.calismaDevral !== undefined))
      && !(kuralGecisli && r.kuralGecisi !== undefined) ? [tmiRetMetni(r.ileti)] : []));
}

// 4213-2: "Sorarak geç" kipli engele takılan başlatmalar; çerçeve gerekçe penceresini açar.
export interface KuralGecisiRedi extends KuralGecisiRedAyrintisi { cid: string; ileti: string }
export function kuralGecisiRetleri(cevap: Cevap): KuralGecisiRedi[] {
  const liste = (cevap.govde as { reddedilen?: unknown } | undefined)?.reddedilen;
  if (cevap.durum >= 400 || !Array.isArray(liste)) return [];
  return liste.flatMap((r: { cid?: unknown; ileti?: unknown; kuralGecisi?: KuralGecisiRedAyrintisi } | null): KuralGecisiRedi[] =>
    (typeof r?.cid === 'string' && typeof r.ileti === 'string' && r.kuralGecisi !== undefined ? [{ cid: r.cid, ileti: r.ileti, ...r.kuralGecisi }] : []));
}

// 4693 D2: onaylanan devralma gerekçe isteyen kurala takıldıysa 409 ayrıntısındaki engeller; başka hatada null.
export function devralEngelleri(hata: unknown): KuralGecisiRedi['engeller'] | null {
  if (!(hata instanceof ApiHatasi) || hata.durum !== 409) return null;
  const engeller = (hata.govde.ayrinti as { kuralGecisi?: unknown } | null | undefined)?.kuralGecisi;
  return Array.isArray(engeller) && engeller.length > 0 ? engeller as KuralGecisiRedi['engeller'] : null;
}

export interface MakineDevralRedi extends MakineDoluRedAyrintisi { tur?: 'makine'; cid: string; ileti: string }
export interface CalismaDevralRedi extends CalismaDevralRedAyrintisi { tur: 'calisma'; cid: string; ileti: string }
// Devralma sorusu doğuran retler; ad, taşıyıcının ve çerçevenin kullandığı adla aynı kalır.
export type MakineDoluRedi = MakineDevralRedi | CalismaDevralRedi;

// Makine başka işte doluyken ya da (ARK-5 b) aynı iş makinede başkasının çalışmasıyla sürerken reddedilen başlatmalar: kullanıcıya
// "devralınsın mı" diye sorulur.
export function makineDoluRetleri(cevap: Cevap): MakineDoluRedi[] {
  const liste = (cevap.govde as { reddedilen?: unknown } | undefined)?.reddedilen;
  if (cevap.durum >= 400 || !Array.isArray(liste)) return [];
  return liste.flatMap((r: { cid?: unknown; ileti?: unknown; makineDolu?: MakineDoluRedAyrintisi; calismaDevral?: CalismaDevralRedAyrintisi } | null): MakineDoluRedi[] => {
    if (typeof r?.cid !== 'string' || typeof r.ileti !== 'string') return [];
    if (r.makineDolu !== undefined) return [{ cid: r.cid, ileti: r.ileti, ...r.makineDolu }];
    return r.calismaDevral === undefined ? [] : [{ tur: 'calisma', cid: r.cid, ileti: r.ileti, ...r.calismaDevral }];
  });
}

// TMI'nin yazdığı ama söylenmesi gereken kayıtlar (insanlı istasyonda başkası da çalışıyor): ret değil uyarıdır.
// ozetli: bitiş özetinde yazılan uyarı (bitisNotlari) burada dönmez, iki kez okunmasın.
export function tmiUyarilari(cevap: Cevap, ozetli = false): string[] {
  const liste = (cevap.govde as { uyarilar?: unknown } | undefined)?.uyarilar;
  if (cevap.durum >= 400 || !Array.isArray(liste)) return [];
  return liste.flatMap((u: { ileti?: unknown; bitenEmirId?: unknown } | null) => (typeof u?.ileti === 'string' && !(ozetli && typeof u.bitenEmirId === 'number') ? [u.ileti] : []));
}

// Son adımı biten ama sonucu beklenen parçası olan emrin cümlesi: işin bitiş özetinde durur (5439).
export interface BitisNotu { emirId: number; ileti: string }
export function bitisNotlari(cevap: Cevap): BitisNotu[] {
  const liste = (cevap.govde as { uyarilar?: unknown } | undefined)?.uyarilar;
  if (cevap.durum >= 400 || !Array.isArray(liste)) return [];
  return liste.flatMap((u: { ileti?: unknown; bitenEmirId?: unknown } | null) => (typeof u?.ileti === 'string' && typeof u.bitenEmirId === 'number' ? [{ emirId: u.bitenEmirId, ileti: u.ileti }] : []));
}

export interface AnlikIletim {
  onopen: ((olay: Event) => void) | null;
  onmessage: ((olay: MessageEvent) => void) | null;
  onerror: ((olay: Event) => void) | null;
  readyState: number;
  close(): void;
}

// Kalıcı hata: oturum bitti (401) ya da Arkon yetkisi yok (403). Yeniden denemek aynı cevabı alır; döngü durur.
export type YoklamaDurdu = 401 | 403;
export const YETKI_YOK = 'Bu ekran için yetkiniz yok; ileti akışı durduruldu.';
// Geçici hatada (ağ, 5xx, öteki) bekleme her denemede ikiye katlanır, bu sınırda kalır; başarılı okuma aralığı başa döndürür.
export const ILETI_AZAMI_ARALIK_MS = 30_000;

// Sayfa gizliyken (sekme arkada, tablet ekranı kapalı) ileti yoklaması seyrekleşir; sayfa görünür olunca beklemeden yoklar.
// Sunucu iletileri 15 dakika tutar, bu aralık kaçırma sınırının çok altındadır.
export const ILETI_GIZLI_ARALIK_MS = 15_000;

const sayfaGizli = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

function gizliyken(bekle: (ms: number) => Promise<unknown>, ms: number): Promise<void> {
  return new Promise((coz) => {
    let bitti = false;
    const son = () => { if (bitti) return; bitti = true; document.removeEventListener('visibilitychange', degisti); coz(); };
    const degisti = () => { if (!sayfaGizli()) son(); };
    document.addEventListener('visibilitychange', degisti);
    void bekle(ms).then(son, son);
  });
}

export function yoklamaAraligi(ardisikHata: number): number {
  if (ardisikHata <= 0) return ILETI_ARALIGI_MS;
  return Math.min(ILETI_AZAMI_ARALIK_MS, ILETI_ARALIGI_MS * 2 ** Math.min(ardisikHata - 1, 30));
}

const kaliciHata = (hata: unknown): YoklamaDurdu | null =>
  hata instanceof ApiHatasi && (hata.durum === 401 || hata.durum === 403) ? hata.durum : null;

// Arkon'un EventSource beklentisi kısa aralıklı okumayla karşılanır: TMI uçları JSON'dur, akış tutmaz.
// Arkon (store.ts openBus) hatada akışı yeniden açmaz; döngü durunca istek de kesilir. 401'de giriş ekranını api.ts açar.
export function anlikIletimKur(
  istemci: Istemci, kaynak: string, bekle = (ms: number) => new Promise((t) => setTimeout(t, ms)), durdu?: (durum: YoklamaDurdu) => void,
): AnlikIletim {
  let son: number | undefined;
  let acik = true;
  let bagli = false;
  let ardisikHata = 0;
  const iletim: AnlikIletim = {
    onopen: null, onmessage: null, onerror: null, readyState: 0,
    close() { acik = false; iletim.readyState = 2; },
  };
  void (async () => {
    while (acik) {
      try {
        const sorgu = new URLSearchParams({ kaynak, ...(son === undefined ? {} : { son: String(son) }) });
        const cevap = await istemci.get<IletilerCevabi>(`/arkon/iletiler?${sorgu.toString()}`);
        if (!acik) break;
        son = cevap.son;
        ardisikHata = 0;
        if (!bagli) { bagli = true; iletim.readyState = 1; iletim.onopen?.(new Event('open')); }
        for (const ileti of cevap.iletiler) iletim.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ileti) }));
      } catch (hata) {
        if (!acik) break;
        bagli = false;
        const kalici = kaliciHata(hata);
        if (kalici !== null) {
          acik = false;
          iletim.readyState = 2;
          iletim.onerror?.(new Event('error'));
          durdu?.(kalici);
          break;
        }
        ardisikHata += 1;
        iletim.readyState = 0;
        iletim.onerror?.(new Event('error'));
      }
      const aralik = yoklamaAraligi(ardisikHata);
      await (sayfaGizli() ? gizliyken(bekle, Math.max(aralik, ILETI_GIZLI_ARALIK_MS)) : bekle(aralik));
    }
  })();
  return iletim;
}

export interface Tohum {
  kokAdres: string;
  kisi: ArkonKisi;
  tema: 'dark' | 'light';
}

// Arkon açılırken okuduğu ayarlar (localStorage, 'arkon:' önekli JSON). Aynı köken: TMI ile aynı depo.
export function tohumla(depo: Pick<Storage, 'setItem' | 'getItem'>, t: Tohum): void {
  const sunucu = `${t.kokAdres}${SANAL_SUNUCU}`;
  const yaz = (anahtar: string, deger: unknown) => depo.setItem(`arkon:${anahtar}`, JSON.stringify(deger));
  yaz('server', sunucu);
  yaz('session', { token: 'tmi', user: arkonKisisi(t.kisi), srv: sunucu });
  yaz('theme', t.tema);
}

type Pencere = Window & typeof globalThis;

// Kabukta tema değişince çerçevedeki Arkon da değişir: Arkon temayı 'arkon:theme'den okur ve sayfanın kökünde tutar;
// 'arkon-tema' olayı Arkon'un tema düğmesini de yeni değere çeker (arkon/web baslat.ts useTheme).
export function temayiUygula(pencere: Pick<Window, 'localStorage' | 'document' | 'dispatchEvent'>, tema: 'dark' | 'light'): void {
  try { pencere.localStorage.setItem('arkon:theme', JSON.stringify(tema)); } catch { /* depolama kapalıysa yalnız kök değişir */ }
  // Çerçeve yüklenirken belge bir an köksüz olabilir; yüklenince (onLoad) tema yeniden uygulanır.
  const kok = pencere.document.documentElement as HTMLElement | null;
  if (kok) kok.setAttribute('data-theme', tema);
  pencere.dispatchEvent(new Event('arkon-tema'));
}

// Ctrl K'den Üretim Terminali'ne emir seçimi (kullanıcı kararı 16.10): adresteki `?emir=<üretim emri id>` çerçeveye bırakılır, Arkon'un
// operatör ekranı okur (arkon/web/src/data/emir-secimi.ts). Görme yetkisi Arkon'da süzülür: operatörün listesinde olmayan emir yok sayılır.
export const EMIR_PARAMETRESI = 'emir';
export const emirParametresiOku = (deger: string | null): number | null => {
  const id = deger === null || !/^[1-9]\d{0,9}$/.test(deger) ? NaN : Number(deger);
  return Number.isSafeInteger(id) ? id : null;
};
// Malzeme Teslim'in "İş emrini aç"ı (kart #156) okutulan refakat kartını da verir: `&kart=<refakat partisi id>`; iş o kartla açılır.
export const KART_PARAMETRESI = 'kart';
// 4704: `&is=<iş emri id>` açılacak adımı söyler; emrin aynı istasyondaki başka adımı açılmaz. Emirsiz de verilebilir.
export const IS_PARAMETRESI = 'is';
export function emirSeciminiGonder(
  pencere: Pick<Window, 'dispatchEvent'> & { __tmiEmirSec?: number; __tmiKartSec?: number; __tmiIsSec?: number }, emirId: number | null, kartId: number | null = null, isEmriId: number | null = null,
): void {
  if (emirId === null) delete pencere.__tmiEmirSec;
  else pencere.__tmiEmirSec = emirId;
  if (isEmriId === null) delete pencere.__tmiIsSec;
  else pencere.__tmiIsSec = isEmriId;
  if (kartId === null) delete pencere.__tmiKartSec;
  else pencere.__tmiKartSec = kartId;
  pencere.dispatchEvent(new Event('tmi-emir-sec'));
}

export const ONIZLEME_SALT_OKUR = 'Önizlemede kayıt yapılmaz; istek CORE\'a gönderilmedi.';
// Arkon'un TMI'de açtırabileceği sayfalar (A5, kart #541): yalnız bu listedeki hedef açılır, çerçeve TMI'de yol seçemez.
// 4472: talimatı olmayan işte Hazırlık, Şartname ve talimatlar sayfasının Talimat şablonları sekmesini açar.
export const TMI_HEDEFLERI: Readonly<Record<string, string>> = {
  'emir-ac': '/uretim-emirleri?yeni=1', 'recete-rota': '/recete-rota', plan: '/recete-rota/plan', istasyonlar: '/istasyonlar', 'talimat-sablonlari': '/proses/tanimlar/sartnameler?sekme=talimat',
};

export const BASKA_SUNUCU = "CORE yalnız kendi sunucusuna bağlanır; başka sunucuya istek gönderilmedi.";

// Başka sunucuya açılmak istenen olay akışı: bağlantı kurulmaz, Arkon kopmuş akış gibi görür.
export function kapaliIletim(): AnlikIletim {
  const iletim: AnlikIletim = { onopen: null, onmessage: null, onerror: null, readyState: 2, close: () => {} };
  setTimeout(() => iletim.onerror?.(new Event('error')), 0);
  return iletim;
}

// Arkon çerçevesinin penceresinde fetch ve EventSource sanal sunucu adresi için bu katmana yönlenir; öteki istekler dokunulmaz.
// Arkon'un kendi sayfa şeridi gizlenir: sayfaları TMI'nin ikinci menüsü açar. Kural Arkon'un TV kipindekinin aynısıdır.
// Dönen işlev açılan olay akışlarını kapatır: okuma döngüsü TMI penceresinde döner, çerçeve kapanınca kendiliğinden durmaz.
export const SERIT_GIZLE = '.rail{display:none!important}:root{--rail:0px!important}';

// Arkon açılışta oturumu sırayla iki kez sorar (health, me) ve çerçeve onu zaten sormuştur: her biri bir gidiş-dönüş bekletir.
// Kısa süre içinde aynı cevap kullanılır; süre dolunca (ya da hata olunca) yeniden sorulur, oturum düşmesi yine görülür.
export const BEN_TAZE_MS = 5000;
const BEN_YOLU = '/arkon/ben';

export function benOnbellekli(istemci: Istemci, ilk?: { cevap: ArkonBenCevabi; zaman: number }, simdi: () => number = Date.now): Istemci {
  let son: { soz: Promise<ArkonBenCevabi>; zaman: number } | null = ilk === undefined ? null : { soz: Promise.resolve(ilk.cevap), zaman: ilk.zaman };
  const get = (<T>(yol: string, ...geri: unknown[]): Promise<T> => {
    if (yol !== BEN_YOLU) return (istemci.get as (y: string, ...g: unknown[]) => Promise<T>)(yol, ...geri);
    if (son === null || simdi() - son.zaman > BEN_TAZE_MS) {
      const kayit = { soz: istemci.get<ArkonBenCevabi>(BEN_YOLU), zaman: simdi() };
      son = kayit;
      kayit.soz.catch(() => { if (son === kayit) son = null; });
    }
    return son.soz as Promise<T>;
  }) as Istemci['get'];
  return { get, post: istemci.post, ...(istemci.ikili === undefined ? {} : { ikili: istemci.ikili }) };
}

// Aynı ret iletisi kısa aralıkta bir kez gösterilir: ekran reddedilen kaydı yeniden gönderince ya da kullanıcı düğmeye üst üste basınca
// bildirimler üst üste binmesin. Farklı ileti ya da süre geçince yeniden gösterilir.
export const TEKRAR_SUSTURMA_MS = 10_000;
export function tekrarSuzgeci(sure = TEKRAR_SUSTURMA_MS, simdi: () => number = Date.now): (ileti: string) => boolean {
  const son = new Map<string, number>();
  return (ileti) => {
    const an = simdi();
    for (const [i, t] of son) if (an - t >= sure) son.delete(i);
    if (son.has(ileti)) return false;
    son.set(ileti, an);
    return true;
  };
}

export function bagla(
  pencere: Pencere, secenek: {
    istemci?: Istemci; cikis?: () => void; reddedildi?: (ileti: string) => void; git?: (yol: string) => void;
    makineDolu?: (red: MakineDoluRedi) => void; uyari?: (ileti: string) => void;
    // Çerçevenin az önce aldığı /arkon/ben cevabı ve alındığı an (ms): Arkon açılışta sırayla iki kez daha sorar (health, me).
    ben?: { cevap: ArkonBenCevabi; zaman: number };
  } = {},
): () => void {
  const istemci = benOnbellekli(secenek.istemci ?? api, secenek.ben);
  const yeniRet = tekrarSuzgeci();
  const reddet = (ileti: string): void => { if (yeniRet(ileti)) secenek.reddedildi?.(ileti); };
  // "Yeni paket" TMI'de emir açma sayfasına götürür (arkon/web/src/data/yeni-paket.ts `tmiyeGit`).
  (pencere as Pencere & { __tmiGit?: (hedef: string) => boolean }).__tmiGit = (hedef) => {
    const yol = Object.hasOwn(TMI_HEDEFLERI, hedef) ? TMI_HEDEFLERI[hedef] : undefined;
    if (yol === undefined || secenek.git === undefined) return false;
    secenek.git(yol);
    return true;
  };
  const stil = pencere.document.createElement('style');
  stil.textContent = SERIT_GIZLE;
  (pencere.document.head ?? pencere.document.documentElement).appendChild(stil);
  const sunucu = `${pencere.location.origin}${SANAL_SUNUCU}`;
  const asilFetch = pencere.fetch.bind(pencere);
  const AsilEventSource = pencere.EventSource;
  const acikIletimler = new Set<AnlikIletim>();
  // Arkon adres ayarını çerçeve her açıldığında TMI'nin sanal adresine çevirir: elle yazılan başka adres kalıcı olmaz.
  pencere.localStorage.setItem('arkon:server', JSON.stringify(sunucu));
  const baskaKoken = (adres: string): boolean => {
    try {
      return new URL(adres, pencere.location.href).origin !== pencere.location.origin;
    } catch {
      return true;
    }
  };

  pencere.fetch = async (girdi: RequestInfo | URL, ayar?: RequestInit): Promise<Response> => {
    const adres = typeof girdi === 'string' ? girdi : girdi instanceof URL ? girdi.href : girdi.url;
    // TMI içinde Arkon yalnız TMI'ye bağlanır: başka sunucuya giden istek gönderilmez (adres ayarıyla yönlendirme açığı).
    if (baskaKoken(adres)) {
      secenek.reddedildi?.(BASKA_SUNUCU);
      return new pencere.Response(JSON.stringify({ error: BASKA_SUNUCU }), { status: 403, headers: { 'Content-Type': 'application/json' } });
    }
    if (!adres.startsWith(`${sunucu}/api/`)) return asilFetch(girdi, ayar);
    const url = new URL(adres);
    const yontem = (ayar?.method ?? 'GET').toUpperCase();
    const yol = url.pathname.slice(`${SANAL_SUNUCU}/api`.length);
    // Önizleme ("Operatör gözüyle") TMI'yi yalnız okur: ekranın kendi kayıtları önizlemede kapalı, köprü de yazmayı TMI'ye hiç iletmez.
    if (yontem !== 'GET' && pencere.location.hash.startsWith('#onizle:')) {
      return new pencere.Response(JSON.stringify({ error: ONIZLEME_SALT_OKUR }), { status: 403, headers: { 'Content-Type': 'application/json' } });
    }
    const cevap = await cevapla(istemci, { yontem, yol, sorgu: url.searchParams, govde: ayar?.body ?? undefined }, secenek.cikis);
    const ret = reddiBildirimi(yontem, yol, cevap);
    if (ret !== null) reddet(ret);
    for (const ileti of tmiReddiBildirimleri(cevap, secenek.makineDolu !== undefined)) reddet(ileti);
    if (secenek.makineDolu !== undefined) for (const red of makineDoluRetleri(cevap)) secenek.makineDolu(red);
    for (const ileti of tmiUyarilari(cevap)) secenek.uyari?.(ileti);
    if (cevap.uyari !== undefined) secenek.uyari?.(cevap.uyari);
    if (cevap.ham) return new pencere.Response(cevap.ham, { status: cevap.durum, headers: { 'Content-Type': 'application/octet-stream' } });
    return new pencere.Response(JSON.stringify(cevap.govde ?? null), { status: cevap.durum, headers: { 'Content-Type': 'application/json' } });
  };

  function SanalEventSource(adres: string | URL, ayar?: EventSourceInit): AnlikIletim | EventSource {
    const metin = String(adres);
    if (baskaKoken(metin)) {
      secenek.reddedildi?.(BASKA_SUNUCU);
      return kapaliIletim();
    }
    if (!metin.startsWith(`${sunucu}/api/bus`)) return new AsilEventSource(adres, ayar);
    const iletim = anlikIletimKur(istemci, new URL(metin).searchParams.get('c') ?? 'tmi', undefined, (durum) => { if (durum === 403) reddet(YETKI_YOK); });
    const kapat = iletim.close.bind(iletim);
    iletim.close = () => { acikIletimler.delete(iletim); kapat(); };
    acikIletimler.add(iletim);
    return iletim;
  }
  pencere.EventSource = SanalEventSource as unknown as typeof EventSource;
  return () => { for (const iletim of [...acikIletimler]) iletim.close(); };
}
