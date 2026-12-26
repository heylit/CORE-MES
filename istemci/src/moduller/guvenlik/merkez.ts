import type { OzetCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Ayrinti, MetrikDakikasi } from '#paylasilan/sozlesme/saglik.ts';
import type { RobotSonucuCevabi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import type { DefterFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { SorunlarCevabi, SorunSatiri } from '#paylasilan/sozlesme/sorun.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import {
  DURUM_BILGISI, TUR_BILGISI, bakimSatirlari, buSurumunKosulari, gunluSaat, hizHukmu, izlemeYolu, kezMetni, kosuAciklamasi, kosuAdi, robotHukmu, saglikKararlari, sorunMetni,
  stokHukmu, sureMetni, yavaslamaOzeti, type HizKaynagi, type SaglikTonu,
} from '../sistem/disari.ts';
import type { Karar } from './karar.ts';
import { GENEL_TONU, genelDurum, guvenlikAltMetni, guvenlikBasligi } from './genel-durum.ts';

// Bir kaynağın hâli: okunamayan ile yetkisi olmayan ayrıdır; ikisi de "sorun yok" sayılmaz.
export type Kaynak<T> = { hal: 'var'; veri: T } | { hal: 'bekliyor' | 'okunamadi' | 'yetkisiz' };

// Yenilemede hata gelirse react-query eski veriyi tutar; eski veri güncelmiş gibi gösterilmez.
export function kaynak<T>(gorur: boolean, q: { isError: boolean; data: T | undefined }): Kaynak<T> {
  if (!gorur) return { hal: 'yetkisiz' };
  if (q.isError) return { hal: 'okunamadi' };
  return q.data === undefined ? { hal: 'bekliyor' } : { hal: 'var', veri: q.data };
}

export interface Kaynaklar {
  // Herkese açık yoklama; null: cevap henüz gelmedi.
  saglikli: boolean | null;
  ayrinti: Kaynak<Ayrinti>;
  // undefined: ölçü okunamıyor, null: son dakikanın ölçüsü yok.
  sonDakika: MetrikDakikasi | null | undefined;
  sorunlar: Kaynak<SorunlarCevabi>;
  hiz: Kaynak<HizKaynagi>;
  // Stok denetimi ayrı yetkidir: görmeyen kişiye varlığı da söylenmez. `kurulumAn` bilinmiyorsa null.
  stok: Kaynak<{ denetim: DefterFarklariCevabi; kurulumAn: string | null }>;
  robot: Kaynak<RobotSonucuCevabi>;
  // Güvenlik özeti, alarm listesi ve korumalar birlikte: biri okunamadıysa güvenlik okunamadı.
  guvenlik: Kaynak<{ ozet: OzetCevabi; kararlar: readonly Karar[]; alarmToplam: number; alarmGorunen: number }>;
}

export interface MerkezKutusu { anahtar: string; ad: string; simge: SimgeAdi; ton: SaglikTonu; hukum: string; alt: string; yol: string | null }

const HAL_METNI = {
  bekliyor: { hukum: 'Bakılıyor', alt: 'Cevap bekleniyor' },
  okunamadi: { hukum: 'Bilinmiyor', alt: 'Okunamadı' },
  yetkisiz: { hukum: 'Yetkiniz dışında', alt: 'Bu bölümü göremezsiniz' },
} as const;

function kutu<T>(sabit: Pick<MerkezKutusu, 'anahtar' | 'ad' | 'simge'> & { yol: string }, k: Kaynak<T>, oku: (veri: T) => Pick<MerkezKutusu, 'ton' | 'hukum' | 'alt'> & Partial<Pick<MerkezKutusu, 'yol'>>): MerkezKutusu {
  if (k.hal === 'var') return { ...sabit, ...oku(k.veri) };
  return { ...sabit, ton: 'pasif', ...HAL_METNI[k.hal], yol: k.hal === 'yetkisiz' ? null : sabit.yol };
}

// Bir kutuda iki kaynak: önce bakılması gereken, sonra stok, sonra robot yazar. Robot sonucunun gelmemiş olması temiz stoğu soldurmaz, yanında söylenir.
function testKutusu(k: Kaynaklar, simdi: number): MerkezKutusu {
  const sabit = { anahtar: 'testler', ad: 'Testler', simge: 'clipboard-check', yol: '/sistem/testler' } as const;
  const robot = kutu(sabit, k.robot, robotHukmu);
  if (k.stok.hal === 'yetkisiz') return robot;
  const stok = kutu(sabit, k.stok, (s) => stokHukmu(s.denetim, s.kurulumAn, simdi));
  if (stok.ton === 'uyari' || (robot.ton !== 'uyari' && stok.ton === 'pasif')) return stok;
  if (robot.ton === 'uyari') return robot;
  return { ...stok, alt: `${stok.alt}. ${robot.alt}` };
}

// Önce sunucunun aşılan sınırı, sonra bu sürümde yavaşlayanlar, sonra son dakikanın yanıt süresi.
function hizKutusu(k: Kaynaklar): MerkezKutusu {
  const sabit = { anahtar: 'hiz', ad: 'Hız', simge: 'gauge' } as const;
  const esik = k.ayrinti.hal === 'var' ? k.ayrinti.veri.uyarilar.filter((u) => u.tur === 'esik').length : 0;
  if (esik > 0) return { ...sabit, ton: 'uyari', hukum: 'Sınır aşıldı', alt: esik === 1 ? 'Bir ölçü sınırını geçti' : `${String(esik)} ölçü sınırını geçti`, yol: '/sistem/performans/yuk' };
  return kutu({ ...sabit, yol: '/sistem/performans' }, k.hiz, (v) => {
    const yavas = yavaslamaOzeti(v);
    const h = hizHukmu(k.sonDakika);
    return yavas === null ? { ton: h.ton, hukum: h.hukum, alt: h.yorum } : { ton: 'uyari', hukum: 'Yavaşlama var', alt: yavas.baslik, yol: yavas.yol };
  });
}

export function merkezKutulari(k: Kaynaklar, simdi: number): MerkezKutusu[] {
  const uygulama = { anahtar: 'uygulama', ad: 'Uygulama', simge: 'cpu', yol: k.ayrinti.hal === 'yetkisiz' ? null : '/sistem/performans/su-an' } as const;
  return [
    k.saglikli === null ? { ...uygulama, ton: 'pasif', ...HAL_METNI.bekliyor }
      : k.saglikli ? { ...uygulama, ton: 'tamam', hukum: 'Çalışıyor', alt: k.ayrinti.hal === 'var' ? `${sureMetni(k.ayrinti.veri.calismaSuresiSn)} önce açıldı` : 'Sunucu ve veritabanı yanıt veriyor' }
        : { ...uygulama, ton: 'hata', hukum: 'Sorun var', alt: 'Sunucu ya da veritabanı yanıt vermiyor' },
    kutu({ anahtar: 'sorunlar', ad: 'Sorunlar', simge: 'alert', yol: '/sistem/sorunlar' }, k.sorunlar, ({ sayilar: s, dolu, kaydedilemeyen }) => ({
      ton: s.geri > 0 ? 'hata' : s.bakilacak > 0 || dolu || kaydedilemeyen > 0 ? 'uyari' : 'tamam', hukum: `${String(s.acik)} açık`,
      alt: dolu || kaydedilemeyen > 0 ? 'Bazı hatalar listeye yazılamadı' : s.geri > 0 ? `${String(s.geri)} sorun geri geldi`
        : s.bakilacak > 0 ? `${String(s.bakilacak)} soruna bakılmadı` : s.acik > 0 ? 'Hepsine bakılıyor' : 'Geri gelen yok',
    })),
    hizKutusu(k),
    kutu({ anahtar: 'guvenlik', ad: 'Güvenlik', simge: 'lock', yol: '/sistem/guvenlik' }, k.guvenlik, ({ ozet }) => {
      const durum = genelDurum(ozet);
      return { ton: GENEL_TONU[durum], hukum: guvenlikBasligi(ozet, durum), alt: guvenlikAltMetni(ozet) };
    }),
    kutu({ anahtar: 'bakim', ad: 'Bakım', simge: 'tool', yol: '/sistem/bakim' }, k.ayrinti, (a) => {
      const satirlar = bakimSatirlari(a);
      const bakilacak = satirlar.filter((s) => s.ton === 'hata' || s.ton === 'uyari');
      const bilinmeyen = satirlar.filter((s) => s.okunamadi);
      const ilk = bakilacak[0] ?? bilinmeyen[0];
      return {
        ton: bakilacak.some((s) => s.ton === 'hata') ? 'hata' : bakilacak.length > 0 ? 'uyari' : bilinmeyen.length > 0 ? 'pasif' : 'tamam',
        hukum: bakilacak.length > 0 ? `${String(bakilacak.length)} iş bakılmalı` : bilinmeyen.length > 0 ? 'Bilinmiyor' : 'Yolunda',
        alt: ilk === undefined ? 'Yedek, disk ve otomatik işler iyi' : `${ilk.ad}: ${ilk.durum.toLocaleLowerCase('tr')}`,
      };
    }),
    testKutusu(k, simdi),
  ];
}

export interface Konu {
  anahtar: string;
  ton: 'hata' | 'uyari';
  onem: string;
  alan: string;
  simge: SimgeAdi;
  baslik: string;
  ne: string;
  yap: string;
  eylem: { metin: string; yol: string } | null;
}

export const bakilacakMi = (s: SorunSatiri): boolean => s.durum === 'geri' || s.durum === 'yeni' || s.surumSorusu;

function sorunKonusu(s: SorunSatiri, simdi: number): Konu {
  const m = sorunMetni(s);
  const tutmayan = s.tur === 'sayi';
  return {
    anahtar: `sorun:${String(s.id)}`, ton: s.durum === 'geri' || tutmayan ? 'hata' : 'uyari',
    onem: s.surumSorusu ? 'Cevabınız bekleniyor' : tutmayan && s.durum !== 'geri' ? 'Önce bu' : DURUM_BILGISI[s.durum].ad,
    alan: TUR_BILGISI[s.tur].ad, simge: TUR_BILGISI[s.tur].simge, baslik: s.baslik,
    ne: `${kezMetni(s.kez)}, son ${gunluSaat(s.sonAn, simdi)}. ${m.etki}`,
    yap: s.surumSorusu ? 'Düzeltmenin çalışan sürümde olup olmadığını yanıtlayın.' : m.yap,
    eylem: { metin: 'Sorunu aç', yol: izlemeYolu({ sekme: 'sorunlar', kayit: s.id, suzgec: {} }) },
  };
}

const robotKonulari = (r: RobotSonucuCevabi): Konu[] => buSurumunKosulari(r).filter((x) => x.karar === 'kaldi').map((x) => ({
  anahtar: `robot:${x.ad}`, ton: 'uyari', onem: 'Başarısız deneme', alan: 'Testler', simge: 'clipboard-check', baslik: `Robot denemesi başarısız: ${kosuAdi(x)}`,
  ne: `${kosuAciklamasi(x)}${x.dusenler[0] === undefined ? '' : ` İlki: ${x.dusenler[0]}.`}`, yap: 'Düşen adım yaptığınız bir işse, o işi yapmadan önce haber verin.',
  eylem: { metin: 'Testleri aç', yol: '/sistem/testler' },
}));

function hizKonusu(v: HizKaynagi): Konu[] {
  const o = yavaslamaOzeti(v);
  return o === null ? [] : [{
    anahtar: 'hiz:yavaslama', ton: 'uyari', onem: 'Yavaşladı', alan: 'Performans', simge: 'gauge', baslik: o.baslik, ne: o.ne,
    yap: 'Listede satıra basıp hangi sürümde başladığına bakın; kurulumu hazırlayana iletin.', eylem: { metin: 'Yavaşlayanları aç', yol: o.yol },
  }];
}

const kararKonusu = (k: Karar): Konu => ({
  anahtar: k.anahtar, ton: k.ton, onem: k.onem, alan: k.alan === 'Sistem' ? 'Bakım' : 'Güvenlik', simge: k.alan === 'Sistem' ? 'tool' : 'lock', baslik: k.baslik, ne: k.ne, yap: k.oneri,
  eylem: k.alarm !== null ? { metin: 'Alarmı aç', yol: '/sistem/guvenlik' } : k.git,
});

// Sıra: geri gelen sorun, tutmayan stok, önemli alarm ve bakım, yeni sorun, başarısız robot denemesi, yavaşlama, geri kalanı. Aynı kümede kaynağın kendi sırası korunur.
export function konular(k: Kaynaklar, simdi: number): { liste: Konu[]; toplam: number } {
  const sorunlar = k.sorunlar.hal === 'var' ? k.sorunlar.veri.satirlar.filter(bakilacakMi).sort((a, b) => Number(b.durum === 'geri') - Number(a.durum === 'geri')).map((s) => sorunKonusu(s, simdi)) : [];
  const guvenlik = k.guvenlik.hal === 'var' ? k.guvenlik.veri.kararlar.map(kararKonusu) : [];
  const sistem = k.ayrinti.hal === 'var' ? saglikKararlari(k.ayrinti.veri).map((x) => kararKonusu({ ...x, alan: 'Sistem', alarm: null })) : [];
  const kararlar = [...guvenlik, ...sistem];
  const robot = k.robot.hal === 'var' ? robotKonulari(k.robot.veri) : [];
  const hiz = k.hiz.hal === 'var' ? hizKonusu(k.hiz.veri) : [];
  const liste = [...sorunlar.filter((x) => x.ton === 'hata'), ...kararlar.filter((x) => x.ton === 'hata'), ...sorunlar.filter((x) => x.ton === 'uyari'), ...robot, ...hiz, ...kararlar.filter((x) => x.ton === 'uyari')];
  const sorunToplam = k.sorunlar.hal === 'var' ? Math.max(k.sorunlar.veri.sayilar.bakilacak, sorunlar.length) : 0;
  const gorunmeyenAlarm = k.guvenlik.hal === 'var' ? Math.max(0, k.guvenlik.veri.alarmToplam - k.guvenlik.veri.alarmGorunen) : 0;
  return { liste, toplam: sorunToplam + robot.length + hiz.length + kararlar.length + gorunmeyenAlarm };
}

export interface Hukum { ton: 'tamam' | 'uyari' | 'hata' | 'bilgi'; baslik: string; metin: string }

const listele = (adlar: readonly string[]): string => (adlar.length < 2 ? adlar.join('') : `${adlar.slice(0, -1).join(', ')} ve ${adlar.at(-1) ?? ''}`);

// "Bakılacak konu yok" yalnız görülebilen her kaynak okunduğunda yazılır; okunamayan ya da kişinin göremediği adıyla söylenir.
export function hukum(k: Kaynaklar, kutular: readonly MerkezKutusu[], liste: readonly Konu[], toplam: number): Hukum {
  if (k.saglikli === false) return { ton: 'hata', baslik: 'Uygulama yanıt vermiyor', metin: 'Sunucu ya da veritabanı cevap vermedi. Sunucu bilgisayarında PostgreSQL hizmetinin çalıştığına bakın.' };
  const kaynaklar = [['Sorunlar', k.sorunlar], ['Bakım', k.ayrinti], ['Güvenlik', k.guvenlik], ['Robot sonucu', k.robot], ['Hız ölçüleri', k.hiz]] as const;
  const okunamayan: string[] = kaynaklar.filter(([, x]) => x.hal === 'okunamadi').map(([ad]) => ad);
  if (k.stok.hal === 'okunamadi') okunamayan.push('Stok denetimi');
  if (k.robot.hal === 'var' && k.robot.veri.hal === 'okunamadi') okunamayan.push('Robot sonucu');
  if (k.ayrinti.hal === 'var') okunamayan.push(...bakimSatirlari(k.ayrinti.veri).filter((s) => s.okunamadi).map((s) => s.ad));
  if (k.sorunlar.hal === 'var' && (k.sorunlar.veri.dolu || k.sorunlar.veri.kaydedilemeyen > 0)) okunamayan.push('Listeye yazılamayan hatalar');
  const yetkisiz = kaynaklar.filter(([, x]) => x.hal === 'yetkisiz' && x !== k.robot && x !== k.hiz).map(([ad]) => ad);
  const ekler = [
    okunamayan.length > 0 ? `Bilinmeyen: ${listele(okunamayan)}.` : null,
    yetkisiz.length > 0 ? `Yetkiniz dışında: ${listele(yetkisiz)}.` : null,
  ].filter((x): x is string => x !== null);
  const ek = (ilk: string): string => [ilk, ...ekler].filter((x) => x !== '').join(' ');

  if (toplam > 0) {
    const ilk = liste[0];
    return { ton: 'uyari', baslik: `Uygulama çalışıyor, ${String(toplam)} konu bakılmayı bekliyor`, metin: ek(ilk === undefined ? '' : `Önce buna bakın: ${ilk.baslik}.`) };
  }
  if (k.saglikli === null || k.stok.hal === 'bekliyor' || kaynaklar.some(([, x]) => x.hal === 'bekliyor')) return { ton: 'bilgi', baslik: 'Bakılıyor', metin: 'Kaynakların cevabı bekleniyor.' };
  if (okunamayan.length > 0) return { ton: 'uyari', baslik: 'Uygulama çalışıyor, bazı bilgiler okunamadı', metin: ek('') };
  // Konu açmayan ama kutusu sarı olan durum (kilitli hesap, yavaşlama) varken hüküm yeşil olmaz.
  const dikkat = kutular.find((x) => x.ton === 'hata' || x.ton === 'uyari');
  if (dikkat !== undefined) return { ton: 'uyari', baslik: `Uygulama çalışıyor, ${dikkat.ad} dikkat istiyor`, metin: ek(`${dikkat.hukum}. ${dikkat.alt.replace(/\.$/, '')}.`) };
  // Stok denetimini göremeyen kişiye eksik kaynak adıyla söylenmez, "bütün" de denmez.
  return { ton: 'tamam', baslik: 'Uygulama çalışıyor, bakılacak konu yok', metin: ek(yetkisiz.length > 0 ? '' : k.stok.hal === 'yetkisiz' ? 'Görebildiğiniz bölümler okundu.' : 'Bütün kaynaklar okundu.') };
}
