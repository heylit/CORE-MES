// Satırların denetimi, satır başına önbellekle: bir hücre değişince yalnız o satır ve onunla çakışanlar yeniden bakılır. Kart listesi ya da ayar
// değişince çağıran yeni denetim kurar; sonuç baştan hesaplanana hep eşittir.
import type { PlanSatiri } from '../katalog/excel.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KartKaydi } from '../tipler.ts';
import { hammaddeOkunan } from './hammadde.ts';
import { cozumle, doluMu, kuralSorunu, yerler, type Sonuc, type TopluSatir } from './kurallar.ts';

interface Ayni { yer: string; kart: Sonuc['ayniKartlar'][number]; adFarkli: boolean }
interface Bakilan {
  anahtar: string;
  // Çakışma dışında bütün sonuç; `kayit` yalnız çakışmaya girecek satırda doludur.
  taban: Sonuc;
  kayit: KartKaydi | null;
  katalogdaAyni: Ayni[];
  // Öteki satırla aynı malzeme mi; öteki satırın o andaki anahtarıyla.
  cift: Map<string, { anahtar: string; ayni: Pick<Ayni, 'adFarkli'> | null }>;
}

const BOS: Sonuc = { tur: 'bos', kisa: '', neden: '', hucre: null, ad: '', okunanTur: null, okunan: {}, plan: null, ayni: [], ayniKartlar: [], adFarkli: false };
const OZELLIK_AYNI = 'Aynı kategori ve özellikler';
const adFarkliMi = (kayit: KartKaydi, y: { neden: string; x: { com: { ad: string } } }): boolean =>
  kayit.tur === 'sarf' && y.neden === OZELLIK_AYNI && y.x.com.ad.trim().toLocaleLowerCase('tr') !== kayit.com.ad.trim().toLocaleLowerCase('tr');
const anahtari = (s: TopluSatir): string => JSON.stringify(Object.entries(s.h).sort(([a], [b]) => (a < b ? -1 : 1)));

export class Denetim {
  private readonly bakilan = new Map<string, Bakilan>();
  private readonly kartlar: readonly KartKaydi[];
  private readonly b: KuralBaglami;

  constructor(kartlar: readonly KartKaydi[], b: KuralBaglami) {
    this.kartlar = kartlar;
    this.b = b;
  }

  private satirBak(s: TopluSatir): Bakilan {
    const anahtar = anahtari(s);
    const eski = this.bakilan.get(s.id);
    if (eski?.anahtar === anahtar) return eski;
    const yeni = this.hesapla(s, anahtar);
    this.bakilan.set(s.id, yeni);
    return yeni;
  }

  private hesapla(s: TopluSatir, anahtar: string): Bakilan {
    const { b } = this;
    const c = cozumle(s, b);
    const ortak = { ...BOS, okunanTur: c.okunanTur };
    const bitir = (taban: Sonuc): Bakilan => ({ anahtar, taban, kayit: null, katalogdaAyni: [], cift: new Map() });
    const sorunlu = (x: NonNullable<typeof c.sorun>, ek: Partial<Sonuc> = {}) => bitir({ ...ortak, ...ek, tur: x.hata ? 'hata' : 'eksik', kisa: x.kisa, neden: x.neden, hucre: x.hucre });
    if (c.sorun) return sorunlu(c.sorun);
    const plan = K.xlPlan([{ tur: c.tur, sayfa: '', satir: 1, r: c.r }], [], b, true)[0] as unknown as PlanSatiri;
    const sorun = kuralSorunu(c, s, plan.hatalar, b);
    if (sorun || !plan.kayit) return sorunlu(sorun ?? { hata: true, hucre: 'metin', kisa: 'Hatalı', neden: 'Satır okunamadı' });
    if (c.yerlilik !== null) plan.kayit.g = { ...plan.kayit.g, yerlilik: c.yerlilik };
    const kayit: KartKaydi = { ...plan.kayit, id: s.id };
    const benzer = K.benzerKartlar(kayit, this.kartlar, b);
    const ilkBenzer = benzer.find((x) => x.seviye === 'benzer');
    const uyari = ilkBenzer ? `Benzeri var: ${ilkBenzer.x.com.kod} (${ilkBenzer.neden.toLocaleLowerCase('tr')})` : c.uyari || (plan.uyarilar[0] ?? '');
    return {
      anahtar, kayit, cift: new Map(),
      katalogdaAyni: benzer.filter((x) => x.seviye === 'ayni').map((x) => ({ yer: x.x.com.kod, kart: { kod: x.x.com.kod }, adFarkli: adFarkliMi(kayit, x) })),
      taban: { ...ortak, tur: uyari === '' ? 'hazir' : 'uyari', kisa: ilkBenzer ? `Benzeri: ${ilkBenzer.x.com.kod}` : uyari === '' ? 'Hazır' : 'Hazır, uyarılı', neden: uyari, ad: K.finalAd(kayit, b), okunan: { birim: K.finalBirim(plan.kayit, b), ...(c.tur === 'hammadde' ? hammaddeOkunan(kayit, b) : {}) }, plan },
    };
  }

  // Aynı malzeme tabloda birden çok kez varsa ilki geçer, sonrakiler bekler.
  private tablodaAyni(x: Bakilan, oncekiler: readonly { sira: number; id: string; k: Bakilan }[]): Ayni[] {
    const eksik = oncekiler.filter((o) => x.cift.get(o.id)?.anahtar !== o.k.anahtar);
    if (eksik.length > 0) {
      const bulunan = new Map(K.benzerKartlar(x.kayit!, eksik.map((o) => o.k.kayit!), this.b).filter((y) => y.seviye === 'ayni').map((y) => [y.x.id, { adFarkli: adFarkliMi(x.kayit!, y) }]));
      for (const o of eksik) x.cift.set(o.id, { anahtar: o.k.anahtar, ayni: bulunan.get(o.id) ?? null });
    }
    return oncekiler.flatMap((o) => { const a = x.cift.get(o.id)!.ayni; return a === null ? [] : [{ ...a, yer: `${String(o.sira)}. satır`, kart: { satir: o.id } }]; });
  }

  bak(satirlar: readonly TopluSatir[]): Map<string, Sonuc> {
    const sonuc = new Map<string, Sonuc>();
    const oncekiler: { sira: number; id: string; k: Bakilan }[] = [];
    satirlar.forEach((s, i) => {
      if (s.kod !== undefined) {
        const kart = this.kartlar.find((k) => k.id === s.kart);
        const neden = kart && K.onayDurum(kart, this.b) === 'onayda' ? 'Onaya gönderildi' : 'Taslak kart açıldı';
        sonuc.set(s.id, { ...BOS, tur: 'kayitli', kisa: s.kod, neden, ad: kart?.com.ad ?? '' });
        return;
      }
      if (!doluMu(s)) { sonuc.set(s.id, BOS); return; }
      const x = this.satirBak(s);
      if (x.kayit === null) { sonuc.set(s.id, s.farkli ? { ...x.taban, tur: 'hata', kisa: 'Kartı farklı', neden: s.ret ?? '', hucre: null } : x.taban); return; }
      // Kartı açılmış ama cevabı kaybolmuş satır kendi kartını "aynısı" saymaz; karar kayıtta verilir.
      const kendi = s.kart === undefined ? null : this.kartlar.find((k) => k.id === s.kart)?.com.kod ?? null;
      const bulunan = [...x.katalogdaAyni.filter((k) => k.yer !== kendi), ...this.tablodaAyni(x, oncekiler)].sort((p, q) => Number(p.adFarkli) - Number(q.adFarkli));
      const ayni = bulunan.map((y) => y.yer);
      const adFarkli = bulunan.length > 0 && bulunan.every((y) => y.adFarkli);
      const nedenli = s.gerekce !== undefined && (adFarkli || !s.gerekceAd);
      oncekiler.push({ sira: i + 1, id: s.id, k: x });
      const t = { ...x.taban, ayni, ayniKartlar: bulunan.map((y) => y.kart), adFarkli };
      if (s.farkli) sonuc.set(s.id, { ...t, tur: 'hata', kisa: 'Kartı farklı', neden: s.ret ?? '', hucre: null });
      else if (ayni.length > 0 && !nedenli) sonuc.set(s.id, { ...t, tur: 'ayni', kisa: `${adFarkli ? 'Çeşidi aynı' : 'Aynısı'}: ${ayni[0]!}`, neden: adFarkli ? `Kategorisi ve çeşidi aynı, adı farklı malzeme var: ${yerler(ayni)}` : `Aynı malzeme zaten var: ${yerler(ayni)}` });
      else if (s.ret !== undefined) sonuc.set(s.id, { ...t, tur: 'hata', kisa: 'Kaydedilmedi', neden: s.ret });
      else if (ayni.length > 0) sonuc.set(s.id, { ...t, tur: 'uyari', kisa: 'Hazır, uyarılı', neden: `${adFarkli ? 'Çeşidi aynı' : 'Aynısı var'} (${yerler(ayni)}); gerekçe: ${s.gerekce ?? ''}` });
      else sonuc.set(s.id, t);
    });
    return sonuc;
  }
}

// Reddedilen satır yeniden denenir; içeriği sunucudakinden farklı olan denenmez.
export const kaydedilirMi = (s: TopluSatir, x: Sonuc | undefined): boolean =>
  s.kod === undefined && !s.farkli && x !== undefined && x.plan !== null && (x.tur === 'hazir' || x.tur === 'uyari' || (x.tur === 'hata' && s.ret !== undefined));
