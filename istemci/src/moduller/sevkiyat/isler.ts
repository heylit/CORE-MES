// Sevkiyat işleri tablosunun saf görünüm hesapları (5104): gün çipi, durum ve iş türü adı, depo ve kalem metinleri. Aşama ve görünen
// durum sunucudandır; burada yalnız gösterilir.
import { parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import type { IsGovdesi, KalemKaynagi, KalemYonu, SevkiyatIsi, SevkiyatIsiDurumu, SonYazanYeri, Tasima, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { gunKaydir, miktarMetni, sayiMetni, tarihMetni } from './bicim.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { fark, kisaTarih } from './donem.ts';

// 4316 dil birliği: yön Gidecek / Gelecek, taşıma Bizim araç / Firma alır / Firma getirir; bütün sevkiyat ekranlarında aynı ad.
export const YON_ADLARI: Record<KalemYonu, string> = { gidis: 'Gidecek', gelis: 'Gelecek' };
export const YON_SIMGESI = { gidis: 'upload', gelis: 'download' } as const satisfies Record<KalemYonu, SimgeAdi>;
export const tasimaAdi = (tasima: Tasima | null, yon: KalemYonu): string =>
  tasima === 'firma' ? (yon === 'gelis' ? 'Firma getirir' : 'Firma alır') : 'Bizim araç';
export const YER_ADI: Record<SonYazanYeri, string> = { 'tum-isler': 'Sevkiyat işleri', 'satin-alma': 'Satın alma siparişi teslim yöntemi', sevkiyat: 'Sevkiyat', depo: 'Depo işleri', otomatik: 'Otomatik (eski kayıt)' };

// Kalemi kimin serbest bıraktığı (941 c): sahibi modülün yazma işlemi ya da sevkiyat.is-yaz.
export const KAYNAK: Record<KalemKaynagi, { tur: string; sahip: string; islem: string }> = {
  urun: { tur: 'Müşteriye sevk', sahip: 'Planlama', islem: 'uretim-emirleri.duzenle' },
  siparis: { tur: 'Müşteriye sevk', sahip: 'Sevkiyat', islem: 'sevkiyat.is-yaz' },
  fason: { tur: 'Fasona gidiş', sahip: 'Üretim / Planlama', islem: 'uretim-emirleri.fason' },
  'fason-donus': { tur: 'Fasondan dönüş', sahip: 'Üretim / Planlama', islem: 'uretim-emirleri.fason' },
  alim: { tur: 'Malzeme alma', sahip: 'Satın alma', islem: 'satin-alma.yaz' },
  elle: { tur: 'Elle iş', sahip: 'Sevkiyat', islem: 'sevkiyat.is-yaz' },
};
const ELLE_ADI = { numune: 'Numune', tamir: 'Tamir', kalibrasyon: 'Kalibrasyon', iade: 'İade', diger: 'Diğer iş', fason: 'Fason', malzeme: 'Malzeme alma', evrak: 'Evrak', arac: 'Araç bakımı' } as const;
// Siparişsiz malzeme alma, evrak ve araç bakımı depodan geçmez, sonucu girilince kapanır. Evrak ve araç işinde taşınan mal yoktur: irsaliye, kontrol listesi ve koli etiketi sorulmaz.
export const malsizMi = (r: Pick<TumIsSatiri, 'elleTuru'>): boolean => r.elleTuru === 'evrak' || r.elleTuru === 'arac';
export const deposuzMu = (r: Pick<TumIsSatiri, 'elleTuru'>): boolean => r.elleTuru === 'malzeme' || malsizMi(r);
// 5681: sevk formu giden malın kâğıdıdır; engelin asıl denetimi sunucuda (`sevkFormuEngeli`), burada düğme yalnız basılabilecek satırda görünür.
export const sevkFormuVar = (r: SevkiyatIsi): r is SevkiyatIsi & { kalemId: number } =>
  r.kalemId !== null && r.yon === 'gidis' && !deposuzMu(r) && (r.adet !== null || r.depo?.zaman != null);
export const sevkFormuYolu = (kalemIdleri: readonly number[]): string => `/api/sevkiyat/sevk-formu?kalemler=${kalemIdleri.join(',')}`;
export const isTuru = (r: SevkiyatIsi): string => (r.elleTuru ? ELLE_ADI[r.elleTuru] : KAYNAK[r.kaynak].tur);

export const parcaAdi = (r: SevkiyatIsi): string => r.malzemeAd ?? (r.malzemeNo === null ? (r.aciklama ?? '—') : `Malzeme ${r.malzemeNo}`);
// 5455: fason işinde parçanın hangi operasyondan çıktığı.
export const parcaStatusu = (r: SevkiyatIsi): string | null => (r.parcaHali === undefined ? null : parcaStatusuMetni(r.parcaHali));
export const ilgiliNo = (r: SevkiyatIsi): string | null => r.emirNo ?? r.siparisNo;
export const isBasligi = (r: SevkiyatIsi): string => ilgiliNo(r) ?? parcaAdi(r);
export const adimAdi = (r: SevkiyatIsi): string | null => (r.opNo === null ? null : `OP ${r.opNo}${r.adim ? ` ${r.adim}` : ''}`);
export const miktarOlcu = (r: SevkiyatIsi): string | null => [r.adet === null ? null : miktarMetni(r.adet, r.birim), r.olcu].filter(Boolean).join(' · ') || null;
export const saatAraligi = (r: SevkiyatIsi): string | null => {
  const s = r.saat;
  if (s === null) return null;
  return s.enErken !== null && s.enGec !== null ? `${s.enErken}-${s.enGec}` : s.enErken !== null ? `${s.enErken} sonrası` : `${s.enGec!} öncesi`;
};
export const kilogramMetni = (r: SevkiyatIsi): string | null => (r.kilogram === null ? null : `${sayiMetni(r.kilogram)} kg`);
export const paletMetni = (r: SevkiyatIsi): string | null => (r.palet === null ? null : `${r.palet} palet${r.paletOrtak ? ' (ortak)' : ''}`);
export const noktasiz = (r: SevkiyatIsi): boolean => !bitti(r) && (r.firmaId !== null || adresliMi(r)) && r.noktaId === null && r.yer === null && r.tasima !== 'firma';
// Firması kayıtlı olmayan işin adresi elle yazılmıştır; yeri haritada işaretlenince araca verilir.
const adresliMi = (r: SevkiyatIsi): boolean => r.kaynak === 'elle' && r.kalemId !== null && r.firmaId === null;
export const yeriIsaretlenecek = (r: SevkiyatIsi): boolean => noktasiz(r) && adresliMi(r);

export const adayMi = (r: SevkiyatIsi): boolean => r.asama === 'hazir' || r.asama === 'hazir-degil';
// Yüklü iş bitmiş sayılmaz: depodan çıktı ama teslimi yazılmadı.
export const bitti = (r: SevkiyatIsi): boolean => r.durum === 'tamamlandi';
// Anın tesis günü; UTC metni kesilirse gece yarısından sonraki üç saat dünün işi görünür.
export const tesisGunu = (iso: string): string => tarihSaatMetni(iso).slice(0, 10).split('.').reverse().join('-');
// Satırın günü: işin günü, yoksa kaynağın hazır olma ya da istenen günü; kapanmışta depo günü. Hiçbiri yoksa tarihsiz.
export function gunu(r: SevkiyatIsi): string | null {
  if (r.is) return r.is.tarih;
  if (r.asama === 'tamamlandi' && r.depo?.zaman) return tesisGunu(r.depo.zaman);
  return r.hazirTarihi ?? r.istenenTarih;
}
// Sevkiyata verilmiş, istenen günü geçmiş ve yola çıkmamış iş; araca ileri bir gün için verilmiş olsa da gecikmiştir.
const istenenGunuGecti = (r: SevkiyatIsi, bugun: string): boolean =>
  !bitti(r) && r.is !== null && (r.is.durum === 'havuzda' || r.is.durum === 'planlandi') && r.istenenTarih !== null && r.istenenTarih < bugun;
export const geciktiMi = (r: SevkiyatIsi, bugun: string): boolean => gunuGecti(r, bugun) || istenenGunuGecti(r, bugun);
function gunuGecti(r: SevkiyatIsi, bugun: string): boolean {
  if (adayMi(r)) return r.asama === 'hazir' && r.istenenTarih !== null && r.istenenTarih < bugun;
  const g = gunu(r);
  return !bitti(r) && r.asama !== 'bekliyor' && g !== null && g < bugun;
}
// Kaynak istenen günden sonra hazır olacak (canlı planın tahmini).
export const gecKalacakMi = (r: SevkiyatIsi): boolean =>
  r.asama === 'hazir-degil' && r.hazirTarihi !== null && r.istenenTarih !== null && r.hazirTarihi > r.istenenTarih;

export type GunCipi = 'geciken' | 'bugun' | 'yarin' | 'hepsi' | 'fazla';
// Bugün: günü bugün olanlar, günü geçenler, araçta kalan yük ve günü gelmiş ya da tarihi olmayan bekleyen işler. Hazır olmayan kalemin günü
// tahmindir, geçmişse bugünün işi sayılmaz.
export function cipte(r: SevkiyatIsi, cip: GunCipi, bugun: string, aralik: readonly [string, string]): boolean {
  const g = gunu(r);
  switch (cip) {
    case 'geciken': return geciktiMi(r, bugun);
    case 'bugun':
      if (bitti(r)) return g === bugun;
      if (gunuGecti(r, bugun) || r.aractaKaldi || g === bugun) return true;
      return r.asama !== 'hazir-degil' && (g === null || g < bugun);
    case 'yarin': return g === gunKaydir(bugun, 1);
    // 4827: tamamlanmış sevkte de görünür, hata çoğunlukla ondadır.
    case 'fazla': return r.fazla?.durum === 'acik';
    case 'hepsi': return g === null || (g >= aralik[0] && g <= aralik[1]) || geciktiMi(r, bugun) || r.asama === 'hazir' || r.asama === 'depoda' || r.durum === 'yuklendi' || r.durum === 'yolda';
  }
}
// Günün aracına kendiliğinden dağıtılacak iş: bugünde günü gelmiş ve tarihsiz işler de vardır, ileri günde yalnız o günün işleri.
export const gununIsi = (r: SevkiyatIsi, tarih: string, bugun: string): boolean => (tarih === bugun ? cipte(r, 'bugun', bugun, [bugun, bugun]) : gunu(r) === tarih);
// Çipin sayısı açık işlerdir; biten iş listede görünür ama yapılacak iş sayılmaz.
export const cipSayisi = (satirlar: readonly SevkiyatIsi[], cip: GunCipi, bugun: string, aralik: readonly [string, string]): number =>
  satirlar.filter((r) => cipte(r, cip, bugun, aralik) && (cip === 'fazla' || r.durum !== 'tamamlandi')).length;

const DURUM_SIRASI: Record<SevkiyatIsiDurumu, number> = {
  yolda: 0, yuklendi: 1, onayli: 2, aracta: 3, depoda: 4, 'arac-bekliyor': 5, hazir: 6, bekliyor: 7, 'hazir-degil': 8, tamamlandi: 9,
};
// Önce geciken, sonra gün, aynı günde elde olan iş; biten iş en altta.
export function isleriSirala(satirlar: readonly SevkiyatIsi[], bugun: string): SevkiyatIsi[] {
  const anahtar = (r: SevkiyatIsi) => [r.durum === 'tamamlandi' ? 2 : geciktiMi(r, bugun) ? 0 : 1, gunu(r) ?? '9999-12-31', DURUM_SIRASI[r.durum], r.firmaAd ?? '', r.anahtar] as const;
  return satirlar.map((r) => ({ r, a: anahtar(r) })).sort((x, y) => {
    for (const [i, v] of x.a.entries()) { const w = y.a[i]!; if (v !== w) return v < w ? -1 : 1; }
    return 0;
  }).map((x) => x.r);
}

export function durumRozeti(r: SevkiyatIsi): { ad: string; ton: RozetTonu; cizgi?: true } {
  switch (r.durum) {
    case 'hazir-degil': return gecKalacakMi(r) ? { ad: 'Geç kalacak', ton: 'uyari' } : { ad: 'Hazır değil', ton: 'pasif', cizgi: true };
    case 'bekliyor': return { ad: 'Hazır olunca', ton: 'pasif', cizgi: true };
    case 'hazir': return { ad: 'Sevkiyata hazır', ton: 'tamam' };
    case 'arac-bekliyor': return { ad: 'Araç bekliyor', ton: 'uyari' };
    case 'aracta': return { ad: 'Araca verildi', ton: 'bilgi' };
    case 'onayli': return { ad: 'Onaylı', ton: 'bilgi' };
    case 'yuklendi': return r.aractaKaldi ? { ad: 'Araçta kaldı', ton: 'hata' } : { ad: 'Yüklendi', ton: 'bilgi' };
    case 'yolda': return { ad: 'Yolda', ton: 'tamam' };
    case 'depoda': return { ad: r.yon === 'gelis' ? 'Depo kabulü bekliyor' : 'Depo çıkışı bekliyor', ton: 'uyari' };
    case 'tamamlandi': return { ad: r.tasima === 'firma' ? (r.yon === 'gelis' ? 'Firma getirdi' : 'Firma aldı') : 'Tamamlandı', ton: 'tamam' };
  }
}

export function gunAdi(iso: string | null, bugun: string): string {
  if (iso === null) return 'Tarihsiz';
  const n = fark(iso, bugun);
  return n === 0 ? 'Bugün' : n === 1 ? 'Yarın' : n === -1 ? 'Dün' : tarihMetni(iso);
}
// Günün altındaki tek satır: gecikme, istenen gün ya da saat aralığı.
export function gunNotu(r: SevkiyatIsi, bugun: string): string | null {
  const g = gunu(r), ref = adayMi(r) ? r.istenenTarih : g;
  if (geciktiMi(r, bugun) && ref !== null && ref < bugun) return `${-fark(ref, bugun)} gün gecikti`;
  if (gecKalacakMi(r)) return `istenen ${kisaTarih(r.istenenTarih!)} (+${fark(r.hazirTarihi!, r.istenenTarih!)} gün)`;
  return r.istenenTarih !== null && r.istenenTarih !== g ? `istenen ${kisaTarih(r.istenenTarih)}` : null;
}

// Dönüş, gidişi depodan çıkmadan alınmaz (sunucunun ilerleme metni).
export const GIDIS_CIKMADI = 'Gidiş henüz depodan çıkmadı';
export const gidisCiktiMi = (r: SevkiyatIsi): boolean => r.ilerleme !== GIDIS_CIKMADI;

// Depo hareketi (944, 943 a): gidiş son çıkışla, geliş kabulle biter. Firma taşımasında da depo hareketi yapılır.
export function depoMetni(r: SevkiyatIsi): string {
  const kapali = r.asama === 'tamamlandi';
  if (r.elleTuru === 'malzeme') return 'Depo hareketi yok; stoğa girecekse mal kabulden siparişsiz girilir';
  if (deposuzMu(r) || (r.kalemId === null && r.is !== null)) return 'Depo hareketi yok';
  if (r.yon === 'gidis') {
    if (kapali) return r.kaynak === 'fason' ? `Çıktı, ${r.firmaAd ?? 'firma'} konumunda` : r.kaynak === 'elle' ? 'Çıktı' : 'Çıktı, stoktan düştü';
    return r.asama === 'depoda' ? 'Depo çıkışı bekliyor' : 'Çıkacak';
  }
  if (kapali) return 'Kabul edildi';
  if (r.depo?.kabulAdet != null) return `Kısmi: ${sayiMetni(r.depo.kabulAdet)}${r.adet === null ? '' : `/${sayiMetni(r.adet)}`} döndü`;
  if (r.asama === 'depoda') return 'Depo kabulü bekliyor';
  return gidisCiktiMi(r) ? 'Girecek' : 'Bekliyor, gidiş henüz depodan çıkmadı';
}

// Hazır olmayan kalem serbest bırakılamaz (3361): fason önceki adım, ürün bütün adımlar bitince açılır.
export function serbestKapaliNedeni(r: SevkiyatIsi): string | null {
  if (r.asama !== 'hazir-degil') return null;
  const ek = r.ilerleme ? ` (${r.ilerleme})` : '';
  if (r.kaynak === 'fason') return `Önceki adım bitince açılır${ek}`;
  if (r.kaynak === 'urun') return `Bütün adımlar bitince açılır${ek}`;
  return `Kalem hazır olunca açılır${ek}`;
}
// Taşıma, kalem depoya düşene kadar seçilir; firmanın taşıdığı kalemde yalnız hazır olmayı beklerken değişir.
export const tasimaSecilir = (r: SevkiyatIsi): boolean =>
  r.kalemId !== null && !adayMi(r) && !deposuzMu(r) && (r.asama === 'bekliyor' || (r.tasima !== 'firma' && r.asama !== 'depoda' && r.asama !== 'tamamlandi'));

// 4085 a: araç bekleyen kalem doğrudan güne alınır (Hazırla adımının "güne ekle"siyle aynı uç; yük bilinmez ve boş kalır,
// planlayıcı paleti durakta girer). Noktası olmayan, araç beklemeyen ya da kalemsiz satır alınmaz.
export function guneAlGovdesi(r: SevkiyatIsi, tarih: string): IsGovdesi | null {
  if (r.asama !== 'havuzda' || r.kalemId === null || r.noktaId === null || r.is !== null) return null;
  const gidis = r.yon === 'gidis';
  const ad = r.malzemeAd ?? r.aciklama ?? (r.malzemeNo === null ? null : `Malzeme ${r.malzemeNo}`);
  return {
    tarih, tur: gidis ? 'teslimat' : 'alim', alisNoktasiId: gidis ? null : r.noktaId, birakisNoktasiId: gidis ? r.noktaId : null,
    agirlikKilogram: null, paletSayisi: null, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null,
    belgeNo: null, aciklama: [ad, r.emirNo ?? r.siparisNo].filter(Boolean).join(' · ') || null, sabitAracId: null,
  };
}

// Kalemin yolu: biten, sıradaki ve sonraki adımlar.
export function yolAdimlari(r: SevkiyatIsi): { ad: string; alt?: string; durum: 'tamam' | 'simdi' | 'sonra' }[] {
  const ilk: Record<KalemKaynagi, string> = { urun: 'Üretim emri biter', fason: 'Önceki adım biter', 'fason-donus': 'Fason firması adımı bitirir', alim: 'Satın alma siparişi verilir', elle: 'İş elle girilir', siparis: 'Satış siparişi onaylanır' };
  const aday = adayMi(r), firma = r.tasima === 'firma', kapali = r.asama === 'tamamlandi', kalemsiz = r.kalemId === null && r.is !== null, depoYok = kalemsiz || deposuzMu(r);
  const aractaMi = r.durum === 'aracta' || r.durum === 'onayli' || r.durum === 'yuklendi' || r.durum === 'yolda' || r.durum === 'depoda' || r.durum === 'tamamlandi';
  const adimlar: { ad: string; alt?: string | undefined; bitti: boolean }[] = kalemsiz ? [{ ad: 'İş elle girilir', bitti: true }] : [
    { ad: ilk[r.kaynak], alt: r.asama === 'hazir-degil' && gunu(r) ? `Tahmini ${tarihMetni(gunu(r)!)}` : undefined, bitti: r.asama !== 'hazir-degil' && r.asama !== 'bekliyor' },
    { ad: 'Sevke gönderilir', alt: aday ? `${KAYNAK[r.kaynak].sahip} ya da sevkiyat` : undefined, bitti: !aday },
  ];
  if (!gidisCiktiMi(r)) adimlar.push({ ad: 'Gidişin depo çıkışı', bitti: false });
  if (!firma) {
    adimlar.push({ ad: 'Araca verilir', bitti: aractaMi });
    adimlar.push({ ad: 'Araç onaylanır', alt: depoYok ? undefined : 'iş depoya düşer', bitti: aractaMi && r.durum !== 'aracta' });
  }
  const depo = depoYok ? null : r.yon === 'gidis'
    ? { ad: 'Depo çıkışı', alt: r.kaynak === 'fason' ? 'stok fason firmasının konumuna geçer' : r.kaynak === 'elle' ? undefined : 'stoktan düşer', bitti: kapali }
    : { ad: 'Depo kabulü', alt: r.kaynak === 'fason-donus' ? 'sarf, fire ve üretimden giriş; adım biter' : 'giriş fişi', bitti: kapali };
  const teslim = { ad: r.elleTuru === 'arac' ? 'Bakım yapılır' : r.yon === 'gidis' ? 'Teslim edilir' : 'Alınır', bitti: r.durum === 'tamamlandi' || r.durum === 'depoda' };
  if (r.yon === 'gidis') { if (depo) adimlar.push(depo); if (!firma) adimlar.push(teslim); } else { if (!firma) adimlar.push(teslim); if (depo) adimlar.push(depo); }
  const simdi = adimlar.findIndex((a) => !a.bitti);
  return adimlar.map(({ ad, alt, bitti: b }, i) => ({ ad, ...(alt === undefined ? {} : { alt }), durum: b ? 'tamam' : i === simdi ? 'simdi' : 'sonra' }));
}
