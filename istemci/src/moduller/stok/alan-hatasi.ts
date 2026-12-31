import { createContext, useContext, useEffect, type RefObject } from 'react';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import type { Satir } from './MalKabul.tsx';

// Sunucu reddettiği alanı gövdedeki yoluyla söyler (`satirlar.1.fason.partiId`). Kişi o adı bilmez: ileti kalemin o alanının altında, alanın
// ekrandaki adıyla durur; alan ekranda değilse kalem sırası ve alan adıyla genel iletiye yazılır.
interface AlanTanimi { ad: string | ((s: Satir) => string); bagli: readonly (keyof Satir)[] }
const MIKTAR = ['miktar', 'ambalajSayisi', 'ambalajIci'] as const;
const ALANLAR: Record<string, AlanTanimi> = {
  malzemeId: { ad: (s) => (s.hizmetKarti === '' ? 'Malzeme' : 'Dönen malzeme'), bagli: ['kart'] },
  miktar: { ad: (s) => (s.fasonIsEmriId !== '' ? 'Dönen adet' : s.hizmetKarti !== '' && s.donus === 'hizmet' ? 'Teslim alınan miktar' : 'Sayılan miktar'), bagli: MIKTAR },
  konumId: { ad: (s) => (s.fasonIsEmriId !== '' && s.donusYolu !== 'adet-hasar' ? 'Karantina konumu' : 'Konum'), bagli: ['konumId'] },
  hedefKonumId: { ad: 'Hedef raf', bagli: ['hedefKonumId'] },
  parti: { ad: 'Tedarikçi parti no', bagli: ['tedarikciPartiNo', 'dokumNo', 'sertifikaNo'] },
  'parti.dokumNo': { ad: 'Döküm no', bagli: ['dokumNo'] },
  'parti.sertifikaNo': { ad: 'Sertifika no', bagli: ['sertifikaNo'] },
  sonKullanma: { ad: 'Son kullanma tarihi', bagli: ['sonKullanma'] },
  sertifika: { ad: 'Sertifika dosyası', bagli: ['sertifikaOzet', 'tedarikciPartiNo', 'dokumNo', 'sertifikaNo'] },
  ambalaj: { ad: 'Ambalaj', bagli: ['ambalajTur', 'ambalajOlcu'] },
  'ambalaj.olcu': { ad: 'Ölçü', bagli: ['ambalajTur', 'ambalajOlcu'] },
  'ambalaj.adet': { ad: 'Ambalaj sayısı', bagli: ['ambalajSayisi'] },
  'ambalaj.ozelOlcu.uzunlukCm': { ad: 'Uzunluk (cm)', bagli: ['ambalajOlcu', 'ozelL'] },
  'ambalaj.ozelOlcu.genislikCm': { ad: 'Genişlik (cm)', bagli: ['ambalajOlcu', 'ozelW'] },
  'ambalaj.ozelOlcu.yukseklikCm': { ad: 'Yükseklik (cm)', bagli: ['ambalajOlcu', 'ozelH'] },
  siparisSatirId: { ad: 'Sipariş satırı', bagli: ['siparisSatirId', 'kart'] },
  siparisMiktari: { ad: 'Siparişe teslim', bagli: ['siparisMiktari', ...MIKTAR] },
  'fason.malzemeId': { ad: 'Giden malzeme', bagli: ['gidenKart'] },
  'fason.konumId': { ad: 'Fason kutusu', bagli: ['fasonKonumId'] },
  'fason.miktar': { ad: 'Giden miktar', bagli: ['gidenMiktar', ...MIKTAR] },
  'fason.partiId': { ad: 'Giden parti', bagli: ['gidenParti', 'gidenKart', 'fasonKonumId'] },
  fasonIsi: { ad: 'Fason işi', bagli: ['fasonIsEmriId'] },
  'fasonIsi.hasarAdet': { ad: 'Hasarlı adet', bagli: ['hasarAdet', 'miktar'] },
  'fasonIsi.retAdet': { ad: 'Ret adedi', bagli: ['retAdet', 'miktar'] },
  farkliKartOnayi: { ad: 'Farklı kart onayı', bagli: ['farkliOnay', 'kart'] },
  sevkKalemiId: { ad: 'Sevkiyat kalemi', bagli: ['sevkKalemiId'] },
  'iade.sevkHareketId': { ad: 'Hangi sevkten geldi?', bagli: ['iadeSevki'] },
  'iade.neden': { ad: 'İade nedeni', bagli: ['iadeNedeni'] },
  'iade.aciklama': { ad: 'İade açıklaması', bagli: ['iadeAciklama', 'iadeSevki', 'iadeNedeni'] },
  'iade.sikayetKimligi': { ad: 'Müşteri şikâyeti', bagli: ['iadeSikayeti'] },
};
// Tanımı olmayan yolun üstüne bakılır: parti.tedarikciPartiNo parti, fasonIsi.isEmriId fasonIsi alanıdır.
function alanYolu(yol: string): string | null {
  for (let y = yol; y !== ''; y = y.includes('.') ? y.slice(0, y.lastIndexOf('.')) : '') if (y in ALANLAR) return y;
  return null;
}

// Gönderilen form: hata, gönderimdeki satır sırasıyla gelir; telefonda sayılmayan kalem gönderilmez, sıra kayar.
export interface Gonderim { satirlar: readonly Satir[]; anahtarlar: readonly number[] }
// Belgenin kendi alanları; kalem hatasıyla birlikte reddedilince genel iletiye adıyla yazılır.
const BELGE_ALANLARI: Record<string, string> = { irsaliyeNo: 'İrsaliye no', irsaliyeTarihi: 'İrsaliye tarihi', musteriFirmaId: 'Müşteri' };
// yol: ALANLAR'daki alan; tanınmayan alanda null. satir: gönderildiği andaki kalem; hata bir kalemde değilse null.
export interface AlanHatasi { satir: Satir | null; yol: string | null; ad: string | null; mesaj: string }

export function alanHatalari(hata: unknown, g: Gonderim): AlanHatasi[] {
  if (!(hata instanceof ApiHatasi)) return [];
  const { alan, mesaj, ayrinti } = hata.govde as { alan?: string; mesaj: string; ayrinti?: unknown };
  const liste = Array.isArray(ayrinti) ? ayrinti as { alan?: string; mesaj?: string }[] : [{ alan, mesaj }];
  const bulunan = liste.flatMap((x): AlanHatasi[] => {
    const parca = /^satirlar\.(\d+)(?:\.(.+))?$/.exec(x.alan ?? '');
    const satir = parca === null ? undefined : g.satirlar.find((s) => s.anahtar === g.anahtarlar[Number(parca[1])]);
    if (typeof x.mesaj !== 'string') return [];
    if (satir === undefined) return [{ satir: null, yol: null, ad: BELGE_ALANLARI[x.alan ?? ''] ?? null, mesaj: x.mesaj }];
    const yol = alanYolu(parca![2] ?? '');
    const ad = yol === null ? null : ALANLAR[yol]!.ad;
    return [{ satir, yol, ad: typeof ad === 'function' ? ad(satir) : ad, mesaj: x.mesaj }];
  });
  // Hiçbiri kalemde değilse sunucunun iletisi olduğu gibi çıkar. O ileti yalnız ilk hatayı taşır: karışık redde her hata burada kalır.
  return bulunan.some((h) => h.satir !== null) ? bulunan : [];
}
// Hata, alan reddedildiği değerde durdukça görünür.
export const suruyorMu = (h: AlanHatasi, s: Satir): boolean => {
  const eski = h.satir;
  return eski?.anahtar === s.anahtar && (h.yol === null || ALANLAR[h.yol]!.bagli.every((k) => (s[k] ?? '') === (eski[k] ?? '')));
};

export const alanMetni = (h: AlanHatasi): string => (h.ad === null ? h.mesaj : `${h.ad}: ${h.mesaj}`);
export function genelIleti(hatalar: readonly AlanHatasi[], g: Gonderim): string {
  return hatalar.map((h) => {
    const sira = g.satirlar.length > 1 && h.satir !== null ? `${String(g.satirlar.findIndex((s) => s.anahtar === h.satir?.anahtar) + 1)}. kalem` : '';
    return h.ad === null ? [sira, h.mesaj].filter(Boolean).join(': ') : `${[sira, h.ad].filter(Boolean).join(', ')}: ${h.mesaj}`;
  }).join(' ');
}

// Kalemin alanları iletilerini yollarıyla okur; hatasız alanda undefined.
const HATALAR = createContext<ReadonlyMap<string, string>>(new Map());
export const AlanHatalari = HATALAR.Provider;
export function useAlanHatasi(): (yol: string) => { hata?: string } {
  const m = useContext(HATALAR);
  return (yol) => { const hata = m.get(yol); return hata === undefined ? {} : { hata }; };
}

// Reddedilen gönderimin alan hataları. Alan ekrandaysa imleç oraya gider; değilse ileti kalemin sırası ve alanın adıyla bildirimde çıkar.
export function useAlanHatalari(hata: unknown, gonderilen: { readonly current: Gonderim }, kok: RefObject<HTMLElement | null>, sessiz = false): readonly AlanHatasi[] {
  const { bildir, kaldir } = useBildirim();
  const hatalar = alanHatalari(hata, gonderilen.current);
  useEffect(() => {
    if (hatalar.length === 0 || sessiz) return undefined;
    const kutular = kok.current?.querySelectorAll('.tc-stok-satir');
    const alani = (h: AlanHatasi): Element | undefined => [...(kutular?.[gonderilen.current.satirlar.findIndex((s) => s.anahtar === h.satir?.anahtar)]?.querySelectorAll('.tc-alan-hatali') ?? [])]
      .find((x) => x.querySelector('.tc-alan-alt')?.textContent === alanMetni(h));
    const ilk = hatalar.map(alani).find((x) => x !== undefined);
    ilk?.closest('details')?.setAttribute('open', '');
    ilk?.querySelector<HTMLElement>('input:not([hidden]), select, button')?.focus();
    const genel = hatalar.filter((h) => alani(h) === undefined);
    if (genel.length === 0) return undefined;
    const no = bildir('hata', genelIleti(genel, gonderilen.current));
    return () => { kaldir(no); };
  }, [hata]);
  return hatalar;
}
