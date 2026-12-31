import type { AdimStatusu, IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';

// 5767: iş emri penceresinin "şimdi ne gerekiyor" cümlesi. Saf; sistemin durumundan seçilir, elle yazılan durum cümleyi değiştirmez.
// Bilinmeyen sayı ya da okunmamış malzeme cümleye girmez.
export type SimdiTonu = 'tamam' | 'bilgi' | 'uyari' | 'hata' | 'notr';
export type SimdiKonusu = 'malzeme' | 'hazirlik' | 'kalite';
export interface Simdi { ton: SimdiTonu; baslik: string; ek: string | null; git: SimdiKonusu | null }
export interface SimdiGirdisi {
  durum: AdimStatusu; basladi: boolean; nedenler: readonly string[]; tedarik: string | null; hedef: number;
  is: Pick<IsEmri, 'fason' | 'bagimlilik' | 'beklemeBitisi' | 'planPaylari' | 'gecmisGiris'> | null;
  // Bu işe parça veren, bitmemiş önceki işlerin adları. belirsiz: önünde bitmemiş iş var ama bu işe parça verip vermediği bilinmiyor (dallı rota).
  oncekiler: readonly string[]; oncekiBelirsiz: boolean; eksikAltParcalar: readonly string[];
  kalan: number | null; kararBekleyen: number; hurda: number; sayildi: boolean; birimDk: number | null; gecikme: { metin: string; gec: boolean } | null; durusNedeni: string | null;
  // Başlatmayı durduran eksiklerin adları, terminale gönderme dışında.
  durduran: readonly string[];
  // Okunamadıysa null. istasyonda ve gelecek önceki işin parçasıdır, adet.
  malzeme: { eksikler: readonly { ad: string; eksik: string | null }[]; adetlik: number | null; istasyonda: number | null; gelecek: number } | null;
  yaz: { sayi: (n: number) => string; sure: (dk: number) => string };
}
const ONCEKI_BITMEDI = 'Önceki adım bitmedi';
const HAZIRLIK_DURDU = 'Hazırlık durdu';
const KALITE_KARARI = 'Kalite kararı bekleniyor';
const s = (baslik: string, ton: SimdiTonu, ek: string | null = null, git: SimdiKonusu | null = null): Simdi => ({ baslik, ton, ek, git });
const birlestir = (l: readonly (string | null)[], ara = ' '): string | null => l.filter((x) => x !== null && x !== '').join(ara) || null;

export function isSimdi(g: SimdiGirdisi): Simdi {
  const { sayi, sure } = g.yaz;
  const kaldi = g.kalan === null || g.kalan === 0 ? null : `${sayi(g.kalan)} adet kaldı`;
  const karar = g.kararBekleyen > 0 ? `${sayi(g.kararBekleyen)} parça kalite kararı bekliyor.` : null;
  const kararaGit = karar === null ? null : 'kalite' as const;
  const isleri = g.oncekiler.join(' ve ');
  const akisli = g.is?.bagimlilik === 'akisli';
  const bekler = g.durum === 'onceki' || g.nedenler.includes(ONCEKI_BITMEDI);
  const f = g.is?.fason ?? null;
  if (g.durum === 'iptal') return s('İş iptal edildi', 'notr');
  if (g.durum === 'bitti') {
    const hurda = g.hurda > 0 ? `${sayi(g.hurda)} parça hurda oldu.` : null;
    if (g.is?.gecmisGiris != null) return s('Geçmiş girişle bitirildi', 'notr', hurda);
    return g.gecikme === null ? s('İş tamamlandı', 'tamam', hurda) : s(g.gecikme.metin, g.gecikme.gec ? 'notr' : 'tamam', hurda);
  }
  if (g.durum === 'beklemede') return s(g.nedenler[0] ?? 'Beklemede', 'uyari', karar, g.nedenler[0]?.startsWith(KALITE_KARARI) === true ? 'kalite' : kararaGit);
  if (f !== null && f.gonderilen > 0) {
    const donen = f.donenSaglam + f.donenHurda; const firmada = f.gonderilen - donen; const gitmeyen = Math.max(0, g.hedef - f.gonderilen);
    const gitmedi = gitmeyen === 0 ? null : `${sayi(gitmeyen)} adet gönderilmedi`;
    if (firmada <= 0) return s(gitmedi === null ? 'Hepsi döndü, iş açık' : `Giden ${sayi(donen)} adet döndü, ${gitmedi}`, 'uyari', karar, kararaGit);
    return s(donen > 0 ? `${sayi(donen)} adet döndü, ${sayi(firmada)} adet firmada` : `${sayi(firmada)} adet firmada`, karar === null ? 'bilgi' : 'uyari', birlestir([gitmedi === null ? null : `${gitmedi}.`, g.tedarik, karar]), kararaGit);
  }
  switch (g.durum) {
    // Başlamamış işin duruşu hazırlık duruşudur; nedenini sistem yazar. Hareketteki duruş nedeni yalnız başlamış işindir.
    case 'duraklatildi': case 'durdu':
      if (!g.basladi) return s(g.nedenler.find((n) => n.startsWith(HAZIRLIK_DURDU)) ?? HAZIRLIK_DURDU, 'uyari', karar, kararaGit);
      return s(birlestir([`${g.durum === 'durdu' ? 'Durdu' : 'Duraklatıldı'}${g.durusNedeni === null ? '' : `: ${g.durusNedeni}`}`, kaldi], ', ')!, 'uyari', karar, kararaGit);
    case 'bekleme': return s(g.is?.beklemeBitisi == null ? 'Bekleme sürüyor' : `Bekleme sürüyor, bitişi ${zamanMetni(g.is.beklemeBitisi)}`, 'bilgi');
    case 'fasonda': return s('Fasonda', 'bilgi', birlestir([g.tedarik, karar]), kararaGit);
    case 'uretimde': {
      if (g.kalan === 0) {
        if (isleri !== '') return s('Gelen parçaların hepsi işlendi', karar === null ? 'bilgi' : 'uyari', birlestir([karar, `${isleri} sürüyor.`]), kararaGit);
        if (karar !== null) return s('Kalan parça yok', 'uyari', karar, 'kalite');
        return g.oncekiBelirsiz ? s('Kalan parça yok', 'bilgi') : s('Kalan parça yok, bitirilebilir', 'tamam');
      }
      // Süre yalnız çalışırken, sayım varken ve tek yerde çalışırken yazılır; vardiya ve gece içermez.
      const kac = g.kalan !== null && g.sayildi && g.birimDk !== null && g.is?.planPaylari === undefined ? `, yaklaşık ${sure(g.kalan * g.birimDk)} çalışma` : '';
      return s(kaldi === null ? 'Üretim sürüyor' : `${kaldi}${kac}`, karar === null ? 'bilgi' : 'uyari', karar, kararaGit);
    }
    case 'program': case 'cizim': case 'yayin': case 'makine': case 'talep': case 'siparis': case 'malzeme': case 'firma': case 'baslayabilir': case 'onceki': case 'diger': break;
  }
  // Buradan sonrası başlamamış iştir.
  const once = !bekler ? null : isleri === '' ? 'Önceki adım da bitmedi.' : `Önce ${isleri} ${akisli ? 'parça verecek' : 'bitecek'}.`;
  const altParca = g.eksikAltParcalar.length === 0 ? null : `Alt parça bitmedi: ${g.eksikAltParcalar.join(', ')}.`;
  if (f !== null) {
    if (g.durum === 'firma') return s('Fason firması seçilmedi', 'uyari', birlestir([once, g.tedarik]));
    if (g.durduran.length > 0) return s(`Gönderilmeden önce tamamlanacak: ${g.durduran.join(', ')}`, 'hata', birlestir([once, g.tedarik]), 'hazirlik');
    if (bekler) return s(isleri === '' ? ONCEKI_BITMEDI : `${isleri} ${akisli ? 'parça verince' : 'bitince'} fasona gider`, 'uyari', g.tedarik);
    if (g.durum === 'baslayabilir') return s('Fasona gönderilecek', 'uyari', birlestir([g.tedarik, altParca]));
    return s(g.tedarik ?? g.nedenler[0] ?? 'Bekliyor', 'uyari');
  }
  const eksikler = g.malzeme?.eksikler ?? [];
  const eksikMetni = eksikler.map((m) => `${m.ad}: ${m.eksik ?? 'yolda ya da istendi'}`).join(' · ');
  const malzemeDe = eksikMetni === '' ? null : `Malzeme de eksik. ${eksikMetni}`;
  if (g.durduran.length > 0) return s(`Başlamaz, eksik: ${g.durduran.join(', ')}`, 'hata', malzemeDe ?? once, 'hazirlik');
  if (g.durum === 'yayin') return s('Terminale gönderilmeden başlamaz', 'hata', malzemeDe ?? once, 'hazirlik');
  if (eksikler.length > 0) return s(g.malzeme!.adetlik ? `Malzeme ${sayi(g.malzeme!.adetlik)} adede yetiyor` : 'Malzeme eksik, hiçbir adede yetmiyor', 'uyari', birlestir([eksikMetni, once], ' · '), 'malzeme');
  if (g.durum === 'baslayabilir') {
    const m = g.malzeme;
    const gelecek = m !== null && m.gelecek > 0 && isleri !== '' ? `Kalan ${sayi(m.gelecek)} adet ${isleri} bitirdikçe gelir.` : null;
    return s(m === null || m.istasyonda === null || m.istasyonda === 0 ? 'Başlayabilir' : `${sayi(m.istasyonda)} adet istasyonda, işlenmeyi bekliyor`, altParca === null ? 'tamam' : 'uyari', birlestir([altParca, gelecek]));
  }
  if ((g.durum === 'talep' || g.durum === 'siparis') && g.tedarik !== null) return s(g.tedarik, 'uyari', once);
  if (g.durum === 'onceki') return s(isleri === '' ? ONCEKI_BITMEDI : `${isleri} ${akisli ? 'parça verince' : 'bitince'} başlar`, 'bilgi', altParca);
  // Tanınmayan hâlde tahmin yok: sistemin nedeni.
  return s(g.nedenler[0] ?? 'Bekliyor', 'uyari');
}
