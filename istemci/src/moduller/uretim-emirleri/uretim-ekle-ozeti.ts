import type { FormOzeti, FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../ortak/arayuz/durum.ts';
import type { GirisAlani, GirisTaslagi } from './uretim-akisi-giris.ts';

// 5502: "Üretim ekle" formunun özeti. Yeni kural koymaz: alan hatalarını UretimEkle.tsx verir, burada yazılanın karşılığı yazar.
interface Secenek { deger: string; baslik: string }
export interface UretimEkleOzetBilgisi {
  d: GirisTaslagi; hatalar: Partial<Record<GirisAlani, string>>; tur: 'uretim' | 'fason' | 'sayilmaz';
  // hazir değilse seçeneklerin adı bilinmez; özet ad uydurmaz.
  liste: 'hazir' | 'okunuyor' | 'okunamadi';
  emirNo: string | null;
  adimlar: readonly Secenek[]; uretenler: readonly Secenek[]; makineler: readonly Secenek[]; nedenler: readonly Secenek[];
  atananMakine: string; kalan: number | null; gidisYazildi: boolean; fasonGidis: boolean;
  ekSatirlar: readonly FormOzetSatiri[];
  // Kaydetme kapalıyken nedeni.
  kapaliNedeni: string | null;
  simdi: Date;
}

const ADET = /^\s*\d{1,9}\s*$/;
/** Neden sorulacak hurda var mı: okunamayan metin hurda sayılmaz, neden kutusu da eksiği de çıkmaz. */
export const hurdaVar = (m: string): boolean => ADET.test(m) && Number(m) > 0;

// Seçilmiş ama adı bilinmeyen kaydın yazısı ve yanındaki açıklama; hiçbiri tik almaz.
const BILINMEYEN: Readonly<Record<string, string>> = { okunuyor: 'liste bekleniyor', okunamadı: 'liste gelmedi', 'listede yok': 'yeniden seçin' };

const adetVar = (m: string): boolean => m.trim() !== '' && !(ADET.test(m) && Number(m) === 0);
const adetMetni = (m: string): string => (ADET.test(m) ? sayiYaz(Number(m)) : m.trim());

// Taslak zamanı "GG.AA.YYYY" ya da "GG.AA.YYYY SS:DD" metnidir.
function zamanMetni(m: string, simdi: Date): string {
  const [gun = '', saat] = m.trim().split(' ');
  const iki = (n: number) => String(n).padStart(2, '0');
  const ad = gun === `${iki(simdi.getDate())}.${iki(simdi.getMonth() + 1)}.${String(simdi.getFullYear())}` ? 'bugün' : gun;
  return saat === undefined ? `${ad}, saatsiz` : `${ad} ${saat}`;
}

export function uretimEkleOzeti(x: UretimEkleOzetBilgisi): FormOzeti {
  const { d, hatalar: h } = x;
  // Boş olmayan ama hatalı alan eksik sayılmaz, tik de almaz.
  const satir = (ad: string, alan: GirisAlani, deger: string | null, ek: Partial<FormOzetSatiri> = {}): FormOzetSatiri =>
    ({ ad, deger, git: alan, ...ek, ...(deger === null ? {} : BILINMEYEN[deger] !== undefined ? { varsayilan: BILINMEYEN[deger] } : h[alan] !== undefined ? { varsayilan: 'hatalı' } : {}) });
  const secilen = (deger: string, liste: readonly Secenek[]): string | null =>
    (deger === '' ? null : x.liste === 'okunuyor' ? 'okunuyor' : x.liste === 'okunamadi' ? 'okunamadı' : liste.find((s) => s.deger === deger)?.baslik ?? 'listede yok');
  const tek = (liste: readonly Secenek[], metin: string) => (liste.length === 1 ? { varsayilan: metin } : {});

  const satirlar: FormOzetSatiri[] = [
    satir('Emir', 'emir', d.emir !== '' && x.liste === 'hazir' && x.emirNo !== null ? x.emirNo : secilen(d.emir, []), { zorunlu: true }),
    satir('Operasyon', 'adim', secilen(d.adim, x.adimlar), { zorunlu: true, ...tek(x.adimlar, 'tek operasyon') }),
  ];
  const adetler: string[] = [];
  const adet = (alan: 'giden' | 'saglam' | 'hurda', ad: string, ek: Partial<FormOzetSatiri> = {}) => {
    if (!adetVar(d[alan])) return;
    adetler.push(`${adetMetni(d[alan])} ${ad.toLocaleLowerCase('tr-TR')}`);
    satirlar.push(satir(ad, alan, adetMetni(d[alan]), ek));
  };
  if (x.tur !== 'sayilmaz') {
    if (x.tur === 'fason') adet('giden', 'Giden', x.gidisYazildi ? { varsayilan: 'gidiş yazıldı' } : {});
    adet('saglam', x.tur === 'fason' ? 'Dönen' : 'Sağlam');
    adet('hurda', x.tur === 'fason' ? 'Hasarlı' : 'Hurda');
    // Sağlam, hurda ya da giden yeter: hiçbiri yoksa tek eksiktir.
    if (adetler.length === 0) satirlar.push({ ad: 'Adet', deger: null, zorunlu: true, git: x.tur === 'fason' && x.fasonGidis ? 'giden' : 'saglam' });
  }
  if (x.tur === 'uretim') {
    if (hurdaVar(d.hurda)) satirlar.push(satir('Hurda nedeni', 'neden', secilen(d.neden, x.nedenler), { zorunlu: true }));
    satirlar.push(satir('Üreten', 'ureten', secilen(d.ureten, x.uretenler), { zorunlu: true, ...(d.adim === '' ? {} : tek(x.uretenler, 'tek uygun kişi')) }));
    const atanan = d.makine === '' && x.atananMakine !== '' ? x.makineler.find((m) => m.deger === x.atananMakine)?.baslik ?? null : null;
    satirlar.push(satir('Makine', 'makine', atanan ?? secilen(d.makine, x.makineler), atanan === null ? {} : { varsayilan: 'operasyonun makinesi' }));
    if (d.baslangic === '' && d.bitis === '') satirlar.push({ ad: 'Zaman', deger: 'kayıt anı', varsayilan: 'yazılmadı', git: 'baslangic' });
    else {
      for (const [ad, alan] of [['Başlangıç', 'baslangic'], ['Bitiş', 'bitis']] as const) {
        satirlar.push(d[alan] === '' ? { ad, deger: 'yazılmadı', yon: 'ayni', git: alan } : satir(ad, alan, zamanMetni(d[alan], x.simdi)));
      }
    }
  }
  satirlar.push(...x.ekSatirlar);
  const not = x.kapaliNedeni ?? (x.gidisYazildi ? 'Gidiş yazıldı; yalnız dönüş gidecek.' : x.kalan === null ? undefined : `Kalan ${sayiYaz(x.kalan)}`);
  return {
    baslik: x.tur === 'fason' ? 'Fason hareketi' : 'Üretim girişi',
    sonuc: x.tur === 'sayilmaz' ? 'Burada sayılmaz' : adetler.length === 0 ? 'Adet yazılmadı' : adetler.join(', '),
    ...(not === undefined ? {} : { not }), satirlar,
  };
}
