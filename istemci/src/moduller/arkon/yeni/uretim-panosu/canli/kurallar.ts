import type { PanoIsi, PanoMakineDurumu, SahaBolumu, UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { SimgeAdi } from '../../../../../ortak/tasarim/simgeler.ts';
import { saatMetni, zamanMetni } from '../../../../../ortak/veri/zaman-metni.ts';
import { baslamadi, dallar, gecenSure, planliDurusu, YERSIZ, type Ust } from '../kurallar.ts';
import { DURUM } from '../sutunlar.tsx';

// 5338: Üretim > Canlı'nın saf kuralları. Hâl, son sayım ve kişiler sunucudan gelir; burada yalnız gruplanır, süzülür ve yazıya çevrilir.
export type CanliCevap = UretimPanosuCevabi & { saha: SahaBolumu };
export const canliMi = (c: UretimPanosuCevabi): c is CanliCevap => c.saha !== null;

export type Grup = 'duran' | 'dikkat' | 'suren' | 'bosta' | 'planli';
export const GRUPLAR = ['duran', 'dikkat', 'suren', 'bosta', 'planli'] as const satisfies readonly Grup[];
export const GRUP_ADI: Readonly<Record<Grup, string>> = { duran: 'Duran', dikkat: 'Dikkat', suren: 'Çalışan', bosta: 'Boşta', planli: 'Planlı duruş' };
// Hâlin adı Tablo ile ortak sözlüktendir.
export const HAL_SIMGESI: Readonly<Record<PanoMakineDurumu, SimgeAdi>> = {
  ariza: 'wrench', calisiyor: 'play', 'planli-durus': 'calendar', bakim: 'wrench', durdu: 'stop', durakli: 'pause', kayitsiz: 'alert', 'vardiya-disi': 'clock', 'is-yok': 'minus',
};
export const halAdi = (h: PanoMakineDurumu): string => DURUM[h]!.ad;
export const grubu = (h: PanoMakineDurumu, uyari: boolean): Grup => {
  switch (h) {
    case 'ariza': case 'bakim': case 'durdu': case 'durakli': return 'duran';
    case 'planli-durus': return 'planli';
    case 'kayitsiz': return 'dikkat';
    case 'calisiyor': return uyari ? 'dikkat' : 'suren';
    case 'vardiya-disi': case 'is-yok': return 'bosta';
  }
};

export interface Kutucuk {
  ust: Ust; kod: string; ad: string; istasyon: string; hal: PanoMakineDurumu; grup: Grup; sure: string | null; uyari: string | null;
  neden: string | null; ortukNeden: string | null;
  tezgahSuruyor: boolean; is: PanoIsi | null; makineSayisi: number; siradaki: PanoIsi | null; siradaSayisi: number;
  sonSayim: string | null; calisanHali: SahaBolumu['makineler'][number]['calisanHali']; calisanlar: { id: number; ad: string }[];
}
const HALSIZ = { durum: 'is-yok', isEmriId: null, neden: null, beri: null } as const;

export function kutucuklar(c: CanliCevap, simdi: number): Kutucuk[] {
  const makineler = new Map(c.saha.makineler.map((m) => [m.makineId, m]));
  const istasyonlar = new Map(c.saha.istasyonlar.map((i) => [i.istasyonId, i]));
  const isler = new Map(c.isler.map((i) => [i.isEmriId, i]));
  return dallar(c, 'makine').filter((u) => u.makine !== null || (u.istasyon !== null && u.istasyon.id !== YERSIZ)).map((ust): Kutucuk => {
    const saha = ust.makine !== null ? makineler.get(ust.makine.id) : istasyonlar.get(ust.istasyon!.id);
    const d = ust.durum ?? istasyonlar.get(ust.istasyon?.id ?? YERSIZ) ?? HALSIZ;
    const is = d.isEmriId === null ? null : isler.get(d.isEmriId) ?? null;
    const kuyruk = ust.isler.filter((i) => i.isEmriId !== d.isEmriId && baslamadi(i));
    const geride = d.durum === 'calisiyor' ? ust.kaynak?.planaGore ?? null : null;
    const sayimsiz = saha?.sayimsizBeri ?? null;
    const uyari = sayimsiz !== null ? 'Sayım yok' : geride !== null && geride < 0 ? `Plandan ${String(-geride)} geride` : null;
    const planli = planliDurusu(ust);
    return {
      ust, kod: ust.kod, ad: ust.makine?.ad ?? ust.istasyon!.ad, istasyon: ust.makine?.istasyonAd ?? 'Tezgâhsız istasyon', hal: d.durum, grup: grubu(d.durum, uyari !== null), uyari,
      // Süre hâlin süresidir; çalışan işte yalnız sayım gecikince, sayımsız geçen tam saat yazılır; dakikası ayrıntıdadır.
      sure: d.durum !== 'calisiyor' ? gecenSure(d.beri, simdi) : sayimsiz === null ? null : `${String(Math.floor((simdi - Date.parse(sayimsiz)) / 3_600_000))} sa`,
      neden: d.neden,
      // Kişinin girdiği mola ve planlı duruşun nedeni özeldir; kişi kartında ve televizyonda yazılmaz. Takvimdeki duruşun adı kişiye ait değildir.
      ortukNeden: d.durum === 'durakli' ? null : d.durum === 'planli-durus' ? (planli !== null && Date.parse(planli.baslangic) <= simdi ? planli.baslik : null) : d.neden,
      tezgahSuruyor: (ust.makine === null ? false : makineler.get(ust.makine.id)?.tezgahCalisiyor === true) && ['ariza', 'planli-durus', 'bakim', 'durdu', 'durakli'].includes(d.durum),
      is, makineSayisi: is === null ? 0 : (c.makine?.durumlar ?? []).filter((x) => x.isEmriId === is.isEmriId).length, siradaki: kuyruk[0] ?? null, siradaSayisi: kuyruk.length,
      sonSayim: saha?.sonSayim ?? null, calisanHali: saha?.calisanHali ?? null, calisanlar: saha?.calisanlar ?? [],
    };
  });
}

// Çalışanın yazısı; süren işte boş bırakılmaz.
export function calisanMetni(k: Pick<Kutucuk, 'calisanHali' | 'calisanlar'>): string | null {
  const adlar = k.calisanlar.map((x) => x.ad).join(', ');
  switch (k.calisanHali) {
    case 'belli': return adlar;
    case 'belirsiz': return `${adlar} (hangi makinede belli değil)`;
    case 'yok': return 'Çalışan kişi yok';
    case 'bilinmiyor': return 'Kişi bilinmiyor';
    case null: return null;
  }
}
export const beklemesi = (i: PanoIsi): string | null => i.bekleme ?? (i.baslatilabilir ? null : 'Önceki adımı bekliyor');

/* ---------------- Yazılar ---------------- */
export const oran = (i: PanoIsi): number => (i.adet === 0 ? 0 : Math.min(100, Math.floor((i.biten / i.adet) * 100)));
// İşlem önde durur: parça adı uzun olunca kesilen yer işlem numarası olmaz.
export const isAdi = (i: PanoIsi): string => `OP ${String(i.opNo)} · ${i.parcaAd ?? i.emirNo}`;
// Bugünse yalnız saat, dünse "dün", değilse gün ve saat.
export const GECIKECEK = 'Plan bitişi terminden sonra';
export const kisaAn = (z: string, simdi: number): string => {
  const gun = tesisGunu(Date.parse(z));
  return gun === tesisGunu(simdi) ? saatMetni(z) : gun === tesisGunu(simdi - 86_400_000) ? `dün ${saatMetni(z)}` : zamanMetni(z);
};
export const projeAdi = (c: CanliCevap, emirId: number | undefined): string | null => { const p = c.saha.projeler.find((x) => x.emirId === emirId); return p === undefined ? null : [p.kod, p.ad].filter(Boolean).join(' '); };
export const basHarfler = (ad: string): string => { const l = ad.split(' ').filter((x) => x !== ''); return [l[0], l.length > 1 ? l.at(-1) : undefined].map((x) => x?.[0] ?? '').join('').toLocaleUpperCase('tr'); };
export const eslesir = (metin: string, ...alan: (string | null | undefined)[]): boolean => {
  const q = metin.trim().toLocaleLowerCase('tr');
  return q === '' || alan.some((a) => a != null && a.toLocaleLowerCase('tr').includes(q));
};

/* ---------------- Kişi kartı ---------------- */
type SahaKisisi = SahaBolumu['kisiler'][number];
// Kişinin bir işi. kutu null: iş makineye ya da istasyon kutusuna bağlanamıyor (makinesi belli değil ya da makineye başka iş geçti).
export interface KisiIsi { is: PanoIsi; kutu: Kutucuk | null; grup: Grup }
export type KisiGrubu = Grup | Exclude<SahaKisisi['hal'], 'iste'>;
export interface KisiKutusu { kisi: SahaKisisi; isler: KisiIsi[]; grup: KisiGrubu; durakli: boolean; band: string; bandNotu: string | null; simge: SimgeAdi }
const ISSIZ: Readonly<Record<Exclude<SahaKisisi['hal'], 'iste'>, string>> = {
  'acik-is-yok': 'Açık işi yok', bilinmiyor: 'Bilinmiyor', 'baska-merkez': 'Başka iş merkezinde', 'vardiya-yok': 'Vardiyası yazılmamış', 'bugun-yok': 'Bugün yok',
};
const KISI_SIRASI: Readonly<Record<SahaKisisi['hal'], number>> = { iste: 0, 'acik-is-yok': 1, bilinmiyor: 2, 'baska-merkez': 3, 'vardiya-yok': 4, 'bugun-yok': 5 };
const IS_SIRASI: Readonly<Record<Grup, number>> = { suren: 0, dikkat: 0, duran: 1, planli: 2, bosta: 3 };

// Kişinin bandı işinin hâlini söyler; kişiye ait süre, gecikme ya da sıralama yazılmaz.
export function kisiKutulari(c: CanliCevap, l: readonly Kutucuk[]): KisiKutusu[] {
  const isById = new Map(c.isler.map((i) => [i.isEmriId, i]));
  return [...c.saha.kisiler].sort((a, b) => KISI_SIRASI[a.hal] - KISI_SIRASI[b.hal] || a.ad.localeCompare(b.ad, 'tr') || a.id - b.id).map((kisi): KisiKutusu => {
    // Önce çalışan iş: kartın bandı ile altındaki iş aynı makineye ait olur.
    const isler = kisi.isler.flatMap((x): KisiIsi[] => {
      const is = isById.get(x.isEmriId);
      if (is === undefined) return [];
      const kutu = l.find((k) => k.is?.isEmriId === x.isEmriId && (x.makineId === null ? k.ust.istasyon?.id === x.istasyonId : k.ust.makine?.id === x.makineId)) ?? null;
      return [{ is, kutu, grup: kutu?.grup ?? (x.suruyor ? 'suren' : 'duran') }];
    }).sort((a, b) => IS_SIRASI[a.grup] - IS_SIRASI[b.grup]);
    if (kisi.hal !== 'iste') return { kisi, isler, grup: kisi.hal, durakli: false, band: ISSIZ[kisi.hal], bandNotu: null, simge: 'user' };
    const ilk = isler[0];
    if (ilk?.grup === 'duran') {
      const hal = ilk.kutu?.hal ?? null;
      const durakli = hal === 'durakli' || (hal === null && ilk.is.durum === 'durakli');
      return {
        kisi, isler, grup: 'duran', durakli, band: durakli ? 'İşi duraklı' : hal === null ? 'İşi duruyor' : 'Makinesi duruyor',
        bandNotu: hal === 'ariza' || hal === 'bakim' ? halAdi(hal) : ilk.kutu?.ortukNeden ?? null, simge: durakli ? 'pause' : 'stop',
      };
    }
    if (ilk?.grup === 'planli') return { kisi, isler, grup: 'planli', durakli: false, band: 'Planlı duruş', bandNotu: null, simge: 'calendar' };
    return { kisi, isler, grup: 'suren', durakli: false, band: 'Çalışıyor', bandNotu: null, simge: 'play' };
  });
}
// Kişinin yeri: işinin makinesi ya da istasyonu; işi yoksa bugün atandığı yerler.
export const kisiYeri = (k: KisiKutusu): string => (k.isler.length === 0 ? k.kisi.yerler.join(', ') : [...new Set(k.isler.map((x) => x.kutu?.kod ?? x.is.istasyon ?? ''))].filter(Boolean).join(', '));
