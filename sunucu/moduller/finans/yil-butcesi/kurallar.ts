import { GIDER_KALEMI_ADI, kategoriKalemi } from '#paylasilan/finans-motor/donustur.ts';
import { YIL_BUTCESI_KALEMLERI, type YilButcesiDurumu, type YilButcesiKalemi, type YilButcesiOlayi, type YilButcesiTuru } from '#paylasilan/sozlesme/yil-butcesi.ts';

// Durum yazılmaz, son olaydan hesaplanır: onay ve geri alma eklenen kayıttır, sürümün satırını değiştirmez.
const OLAY_DURUMU: Record<YilButcesiOlayi, YilButcesiDurumu> = { gonder: 'onayda', geri_cek: 'taslak', geri_gonder: 'taslak', onayla: 'onayli', onay_geri_al: 'geri_alindi', vazgec: 'vazgecildi' };
export const durumHesapla = (sonOlay: YilButcesiOlayi | null): YilButcesiDurumu => (sonOlay === null ? 'taslak' : OLAY_DURUMU[sonOlay]);

// Yılın sürümleri yeniden eskiye. Geçerli olan en yeni onaylı sürümdür; açık olan taslak ya da onaydakidir (yılda en çok bir tane).
export interface ZincirSurumu { id: number; surumNo: number; tur: YilButcesiTuru; durum: YilButcesiDurumu }
export interface Zincir<S> { gecerli: S | null; acik: S | null; son: S | null; yeniNo: number }
export function zincir<S extends ZincirSurumu>(surumler: readonly S[]): Zincir<S> {
  const sirali = [...surumler].sort((a, b) => b.surumNo - a.surumNo);
  return {
    gecerli: sirali.find((s) => s.durum === 'onayli') ?? null, acik: sirali.find((s) => s.durum === 'taslak' || s.durum === 'onayda') ?? null,
    // Vazgeçilen sürüm hiç açılmamış gibidir, yalnız numarası kullanılmıştır.
    son: sirali.find((s) => s.durum !== 'vazgecildi') ?? null, yeniNo: (sirali[0]?.surumNo ?? 0) + 1,
  };
}

const yilOf = (gun: string): number => Number(gun.slice(0, 4));
// Onaylı bütçede değişebilen ilk ay. Bitmiş ayın bütçesi değişmez: sapması sonradan silinirdi. İçinde bulunulan ay bitmemiştir, değişebilir.
export function enErkenAy(butceYili: number, bugun: string): number | null {
  return yilOf(bugun) > butceYili ? null : yilOf(bugun) < butceYili ? 1 : Number(bugun.slice(5, 7));
}

export function degisiklikHatasi(z: Zincir<ZincirSurumu>, g: { yil: number; baslangicAyi: number }, bugun: string): string | null {
  const enErken = enErkenAy(g.yil, bugun);
  if (enErken === null) return `${g.yil} bitti; bitmiş yılın bütçesi değişmez.`;
  if (z.acik !== null) return `Sürüm ${z.acik.surumNo} henüz kapanmadı; önce o onaylanmalı ya da ondan vazgeçilmeli.`;
  if (z.gecerli === null) return `${g.yil} için onaylı bütçe yok.`;
  return g.baslangicAyi < enErken ? 'Bitmiş ayın bütçesi değişmez; başlangıç bu ay ya da sonrası olmalı.' : null;
}

export interface GecisDurumu {
  id: number; durum: YilButcesiDurumu; tur: YilButcesiTuru; yil: number; baslangicAyi: number | null; oncekiId: number | null; bugun: string; zincir: Zincir<ZincirSurumu>;
  // Yalnız göndermede okunur.
  hucreSayisi: number; degisen: boolean; turHatasi: string | null; gerekce: string | null;
}
const ONCEKI_GECERSIZ = 'Bu sürümün değiştirdiği bütçe artık geçerli değil; vazgeçip geçerli bütçeden yeniden açın.';
export function gecisHatasi(d: GecisDurumu, islem: YilButcesiOlayi): string | null {
  const bittiMi = d.yil < yilOf(d.bugun), degisiklik = d.tur !== 'ilk';
  const oncekiGecersiz = degisiklik && d.zincir.gecerli?.id !== d.oncekiId;
  if (islem === 'gonder') {
    if (d.durum !== 'taslak') return d.durum === 'onayda' ? 'Bütçe zaten onayda.' : d.durum === 'vazgecildi' ? 'Vazgeçilmiş sürüm gönderilmez.' : 'Onaylanmış bütçe yeniden gönderilmez.';
    if (d.hucreSayisi === 0) return 'Tutar girilmemiş bütçe onaya gönderilmez.';
    if (!degisiklik) return null;
    if (bittiMi) return `${d.yil} bitti; bitmiş yılın bütçesi değişmez.`;
    if (oncekiGecersiz) return ONCEKI_GECERSIZ;
    if (d.baslangicAyi! < enErkenAy(d.yil, d.bugun)!) return 'Başlangıç ayı geçti; önce başlangıcı ilerletin.';
    if (!d.degisen) return 'Hiçbir tutar değişmemiş; gönderilecek değişiklik yok.';
    if (d.turHatasi !== null) return d.turHatasi;
    return d.gerekce === null ? 'Onaylı bütçeyi değiştirmenin gerekçesini yazın.' : null;
  }
  if (islem === 'vazgec') {
    if (!degisiklik) return 'Yılın ilk bütçesinden vazgeçilmez.';
    return d.durum === 'taslak' ? null : d.durum === 'onayda' ? 'Bütçe onayda; önce geri çekin.' : 'Yalnız taslaktan vazgeçilir.';
  }
  // Bitmiş yılın bütçesi değişirse kapanmış raporların sayısı da değişir.
  if (islem === 'onay_geri_al') {
    if (d.durum !== 'onayli') return 'Bütçe onaylı değil.';
    if (bittiMi) return `${d.yil} bitti; bitmiş yılın onayı geri alınmaz.`;
    if (d.zincir.acik !== null) return 'Bu sürümden sonra açılmış bir sürüm var; önce o kapanmalı.';
    return d.zincir.gecerli?.id === d.id ? null : 'Geçerli olan daha yeni bir sürüm var; önce onun onayı geri alınır.';
  }
  if (d.durum !== 'onayda') return 'Bütçe onayda değil.';
  if (islem !== 'onayla') return null;
  return bittiMi ? `${d.yil} bitti; bitmiş yılın bütçesi onaylanmaz.` : oncekiGecersiz ? ONCEKI_GECERSIZ : null;
}

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const kalemAdi = (k: YilButcesiKalemi): string => (k === 'gelir' ? 'Gelir' : GIDER_KALEMI_ADI[k].split(' (')[0]!);
const tlMetni = (k: number): string => `₺${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export interface SurumHucresi extends ButceHucresi { birimNo: number | null }
// Aktarım parayı aynı ay içinde taşır: yalnız yıl toplamı tutsaydı tutar aylar arasında kayıp birikimli sapmayı kapatabilirdi, o revizyondur.
// Ek ödenek yalnız artırır. İkisi de gelir hedefini değiştirmez.
export function turHatasi(tur: YilButcesiTuru, eski: readonly SurumHucresi[], yeni: readonly SurumHucresi[]): string | null {
  if (tur !== 'aktarim' && tur !== 'ek_odenek') return null;
  const ad = tur === 'aktarim' ? 'Aktarımda' : 'Ek ödenekte';
  const anahtar = (h: SurumHucresi) => `${h.birimNo ?? ''}:${h.kalem}:${h.ay}`;
  const yeniler = new Map(yeni.map((h) => [anahtar(h), h])), eskiler = new Map(eski.map((h) => [anahtar(h), h]));
  const farklar = [...new Map([...eskiler, ...yeniler])].flatMap(([a, h]) => {
    const e = eskiler.get(a), y = yeniler.get(a), fark = (y === undefined ? 0 : kurus(y.tutar)) - (e === undefined ? 0 : kurus(e.tutar));
    return e?.tutar === y?.tutar ? [] : [{ ...h, fark, silinen: y === undefined }];
  });
  const gelir = farklar.find((f) => f.kalem === 'gelir');
  if (gelir !== undefined) return `${ad} gelir değişmez (${AYLAR[gelir.ay - 1]}).`;
  if (tur === 'ek_odenek') {
    const azalan = farklar.find((f) => f.silinen || f.fark < 0);
    if (azalan !== undefined) return `Ek ödenekte tutar azaltılmaz: ${kalemAdi(azalan.kalem)}, ${AYLAR[azalan.ay - 1]}.`;
    return farklar.some((f) => f.fark > 0) ? null : 'Ek ödenekte en az bir tutar artmalı.';
  }
  for (let ay = 1; ay <= 12; ay += 1) {
    const fark = farklar.filter((f) => f.ay === ay).reduce((t, f) => t + f.fark, 0);
    if (fark !== 0) return `Aktarımda ayın toplamı değişmez: ${AYLAR[ay - 1]} ${tlMetni(Math.abs(fark))} ${fark > 0 ? 'fazla' : 'eksik'}.`;
  }
  return null;
}

// Kaynağın aylarına bakiyesi oranında, tam sayı kuruşla bölünür. Yuvarlamadan artan kuruş, bakiyesi kalan aylara yazılır: hiçbir ay eksiye düşmez.
// Bakiye yetmezse boş döner.
export function aktarimiBol(kaynak: readonly { ay: number; kurus: number }[], tutar: number): { ay: number; kurus: number }[] | null {
  const toplam = kaynak.reduce((t, x) => t + x.kurus, 0);
  if (toplam < tutar) return null;
  const paylar = kaynak.map((x) => ({ ay: x.ay, bakiye: x.kurus, kurus: Number((BigInt(x.kurus) * BigInt(tutar)) / BigInt(toplam)) }));
  let artan = tutar - paylar.reduce((t, x) => t + x.kurus, 0);
  for (const p of paylar) {
    const ek = Math.min(artan, p.bakiye - p.kurus);
    p.kurus += ek;
    artan -= ek;
  }
  return paylar.filter((p) => p.kurus > 0).map(({ ay, kurus: k }) => ({ ay, kurus: k }));
}

// Onaylı yıl varken ondan önceki yılların da eski tutarı değişmez: yılı olmayan tek sayıdır, bugünkü yazı geçmişi de değiştirirdi.
export const eskiTutarKapaliYil = (onayliYillar: readonly number[], yildan: number): number | null => {
  const y = onayliYillar.filter((x) => x >= yildan);
  return y.length === 0 ? null : Math.min(...y);
};

// Eski aylık bütçenin kalemleri (finans_butce) gider kategorileridir, gelirinki satış hedefidir.
const eskiKalem = (kategori: string): YilButcesiKalemi | null => (kategori === 'satis_hedefi' ? 'gelir' : kategoriKalemi(kategori));
export interface EskiButceSatiri { kategori: string; baslangicAyi: string; aylikTutar: string }
export interface ButceHucresi { kalem: YilButcesiKalemi; ay: number; tutar: string }
const kurus = (t: string): number => Math.round(Number(t) * 100);

// Eski satır "bu aydan itibaren" geçerlidir: o gün kategorinin son başlamış tutarı alınır.
export function eskiGecerliler<S extends EskiButceSatiri>(satirlar: readonly S[], gun: string): S[] {
  const gecerli = new Map<string, S>();
  for (const s of satirlar) {
    const onceki = gecerli.get(s.kategori);
    if (s.baslangicAyi <= gun && (onceki === undefined || onceki.baslangicAyi < s.baslangicAyi)) gecerli.set(s.kategori, s);
  }
  return [...gecerli.values()];
}
// Her ay için kategorilerin o ayda geçerli tutarı kaleme toplanır. Hiç satırı
// olmayan ay boş kalır, sıfır yazılmaz.
export function eskidenHucreler(yil: number, satirlar: readonly EskiButceSatiri[]): ButceHucresi[] {
  const sonuc: ButceHucresi[] = [];
  for (let ay = 1; ay <= 12; ay += 1) {
    const gun = `${yil}-${String(ay).padStart(2, '0')}-01`;
    const toplam = new Map<YilButcesiKalemi, number>();
    for (const s of eskiGecerliler(satirlar, gun)) {
      const kalem = eskiKalem(s.kategori);
      if (kalem !== null) toplam.set(kalem, (toplam.get(kalem) ?? 0) + kurus(s.aylikTutar));
    }
    for (const kalem of YIL_BUTCESI_KALEMLERI) {
      const t = toplam.get(kalem);
      if (t !== undefined) sonuc.push({ kalem, ay, tutar: (t / 100).toFixed(2) });
    }
  }
  return sonuc;
}
