import { AZAMI_EKSIK_KAYDI, DENETIM_BELGELERI } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { DenetimBelgesi, EksikDurumu, EksiklerCevabi, EksikSatiri } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { Veri } from '../kurallar.ts';

// "Denetçi bugün gelse ne eksik" listesinin kuralları. Saf: kayıtlar ve bugün dışarıdan gelir.

const YAKLASAN_GUN = 30;
const GUN_MS = 86_400_000;
export const gunFarki = (bugun: string, tarih: string): number => Math.round((Date.parse(tarih) - Date.parse(bugun)) / GUN_MS);

type Maddeler = EksikSatiri['maddeler'];
// Madde numaraları ISO 9001:2015, AS9100D ve ISO/IEC 27001:2022'nindir; belge yeni sürüme geçince yalnız bu tablo değişir. EYDEP'in madde
// numarası yoktur, alan adı yazılır.
const iso3 = (madde: string): Maddeler => [{ belge: 'iso9001', madde }, { belge: 'as9100', madde }, { belge: 'iso27001', madde }];
const iso2 = (madde: string): Maddeler => [{ belge: 'iso9001', madde }, { belge: 'as9100', madde }];
const eydep = (madde: string): Maddeler => [{ belge: 'eydep', madde }];
const MADDELER = {
  kalibrasyon: [...iso2('7.1.5'), ...eydep('Altyapı')],
  faaliyet: [...iso3('10.2'), ...eydep('Kalite yönetimi')],
  uygunsuzluk: [...iso2('8.7'), ...eydep('Kalite yönetimi')],
  tedarikci: [...iso2('8.4'), ...eydep('Kalite yönetimi')],
  icDenetim: [...iso3('9.2'), ...eydep('Kalite yönetimi')],
} satisfies Record<string, Maddeler>;

// Kişinin o kaynakta neyi göreceği: `ayrinti` kayıt adları, `sayfa` bağlantılar.
export interface KaynakYetkisi { ayrinti: boolean; sayfa: boolean }
interface Kayit { ad: string; aciklama: string; yol: string | null }

const gecen = (gun: number): string => `${String(gun)} gün geçti`;
const kalan = (gun: number): string => (gun === 0 ? 'bugün doluyor' : `${String(gun)} gün kaldı`);
const sureMetni = (fark: number): string => (fark < 0 ? gecen(-fark) : kalan(fark));

interface SatirGirdisi {
  anahtar: string; durum: EksikDurumu; maddeler: Maddeler; metin: string; aciklama?: string | null; sorumlu?: string | null;
  kayitlar?: readonly Kayit[]; sayfa?: { ad: string; yol: string } | null; yetki?: KaynakYetkisi;
}
const YETKI_YOK = 'Kayıtların ayrıntısını görme yetkiniz yok.';
function satir(g: SatirGirdisi): EksikSatiri {
  const yetki = g.yetki ?? { ayrinti: true, sayfa: true };
  const hepsi = g.kayitlar ?? [];
  const gizli = !yetki.ayrinti && hepsi.length > 0;
  const gorunen = yetki.ayrinti ? hepsi : [];
  return {
    anahtar: g.anahtar, durum: g.durum, maddeler: [...g.maddeler], metin: g.metin,
    aciklama: gizli ? YETKI_YOK : g.aciklama ?? null, sorumlu: g.sorumlu ?? null,
    kayitlar: gorunen.slice(0, AZAMI_EKSIK_KAYDI).map((k) => ({ ...k, yol: yetki.sayfa ? k.yol : null })),
    fazla: Math.max(0, gorunen.length - AZAMI_EKSIK_KAYDI),
    sayfa: yetki.ayrinti && yetki.sayfa ? g.sayfa ?? null : null,
  };
}

export interface AletGirdisi { id: number; no: string; durum: string; vade: string | null; kayitlar: readonly { sonuc: string }[] }
export function kalibrasyonSatirlari(aletler: readonly AletGirdisi[], bugun: string, sayfaAcik: boolean): EksikSatiri[] {
  const ortak = { maddeler: MADDELER.kalibrasyon, sayfa: { ad: 'Ölçü Aletleri', yol: '/kalibrasyon' }, yetki: { ayrinti: true, sayfa: sayfaAcik } };
  const kullanimda = aletler.filter((a) => a.durum !== 'kullanim-disi');
  if (kullanimda.length === 0) return [satir({ ...ortak, anahtar: 'kalibrasyon-yok', durum: 'gorulemiyor', metin: 'Kullanımda ölçü aleti kaydı yok' })];
  const kayit = (a: AletGirdisi, aciklama: string): Kayit => ({ ad: a.no, aciklama, yol: `/kalibrasyon?alet=${String(a.id)}` });
  const vadeli = (l: readonly AletGirdisi[]): Kayit[] =>
    l.flatMap((a) => (a.vade === null ? [] : [{ a, vade: a.vade }])).sort((x, y) => (x.vade < y.vade ? -1 : x.vade > y.vade ? 1 : 0))
      .map(({ a, vade }) => kayit(a, sureMetni(gunFarki(bugun, vade))));
  // Son kaydı uygunsuz olan alet süresi dolmadan da eksiktir; aynı alet iki satırda sayılmaz.
  const uygunsuz = kullanimda.filter((a) => a.kayitlar.at(-1)?.sonuc === 'uygunsuz');
  const kalani = kullanimda.filter((a) => !uygunsuz.includes(a));
  const durumda = (d: string) => kalani.filter((a) => a.durum === d);
  const [kayitsiz, gecmis, yaklasan, gecerli] = [durumda('kayit-yok'), durumda('gecmis'), durumda('yaklasan'), durumda('gecerli')];
  const n = (l: readonly unknown[]): string => String(l.length);
  return [
    ...(uygunsuz.length > 0 ? [satir({ ...ortak, anahtar: 'kalibrasyon-uygunsuz', durum: 'eksik', metin: `Son kalibrasyonu uygunsuz çıkan ${n(uygunsuz)} alet kullanımda`, kayitlar: uygunsuz.map((a) => kayit(a, 'uygunsuz')) })] : []),
    ...(gecmis.length > 0 ? [satir({ ...ortak, anahtar: 'kalibrasyon-gecmis', durum: 'eksik', metin: `${n(gecmis)} ölçü aletinin kalibrasyon süresi geçmiş`, kayitlar: vadeli(gecmis) })] : []),
    ...(kayitsiz.length > 0 ? [satir({ ...ortak, anahtar: 'kalibrasyon-kayitsiz', durum: 'eksik', metin: `${n(kayitsiz)} ölçü aletinin kalibrasyon kaydı yok`, kayitlar: kayitsiz.map((a) => kayit(a, 'kayıt yok')) })] : []),
    ...(yaklasan.length > 0 ? [satir({ ...ortak, anahtar: 'kalibrasyon-yaklasan', durum: 'yaklasan', metin: `${n(yaklasan)} ölçü aletinin kalibrasyonu yakında doluyor`, kayitlar: vadeli(yaklasan) })] : []),
    ...(gecerli.length > 0 ? [satir({ ...ortak, anahtar: 'kalibrasyon-gecerli', durum: 'tamam', metin: `${n(gecerli)} ölçü aletinin kalibrasyonu geçerli` })] : []),
  ];
}

export interface TarihsizKayit { kimlik: string; no: string }
export interface FaaliyetGirdisi { kimlik: string; no: string; termin: string }
export function faaliyetSatirlari(acik: readonly FaaliyetGirdisi[], tarihsiz: readonly TarihsizKayit[], bugun: string, yetki: KaynakYetkisi): EksikSatiri[] {
  const ortak = { maddeler: MADDELER.faaliyet, sayfa: { ad: 'Kalite', yol: '/kalite-merkezi/dof' }, yetki };
  const sirali = [...acik].sort((a, b) => (a.termin < b.termin ? -1 : a.termin > b.termin ? 1 : 0)).map((d) => ({ ...d, fark: gunFarki(bugun, d.termin) }));
  const kayit = (d: (typeof sirali)[number]): Kayit => ({ ad: d.no, aciklama: sureMetni(d.fark), yol: `/kalite-merkezi/dof?ac=${encodeURIComponent(d.kimlik)}` });
  const gecmis = sirali.filter((d) => d.fark < 0);
  const yakin = sirali.filter((d) => d.fark >= 0 && d.fark <= YAKLASAN_GUN);
  return [
    ...(gecmis.length > 0 ? [satir({ ...ortak, anahtar: 'faaliyet-gecmis', durum: 'eksik', metin: `${String(gecmis.length)} düzeltici faaliyetin süresi geçmiş`, kayitlar: gecmis.map(kayit) })] : []),
    ...(tarihsiz.length > 0 ? [satir({ ...ortak, anahtar: 'faaliyet-tarihsiz', durum: 'eksik', metin: `${String(tarihsiz.length)} açık düzeltici faaliyetin bitiş tarihi yok`, kayitlar: tarihsiz.map((d) => ({ ad: d.no, aciklama: 'tarih yok', yol: `/kalite-merkezi/dof?ac=${encodeURIComponent(d.kimlik)}` })) })] : []),
    ...(yakin.length > 0 ? [satir({ ...ortak, anahtar: 'faaliyet-yaklasan', durum: 'yaklasan', metin: `${String(yakin.length)} düzeltici faaliyetin süresi yakında doluyor`, kayitlar: yakin.map(kayit) })] : []),
    ...(gecmis.length === 0 && tarihsiz.length === 0 ? [satir({ ...ortak, anahtar: 'faaliyet-suresinde', durum: 'tamam', metin: 'Süresi geçmiş düzeltici faaliyet yok' })] : []),
  ];
}

export interface UygunsuzlukGirdisi { kimlik: string; no: string; tarih: string }
export function uygunsuzlukSatirlari(bekleyen: readonly UygunsuzlukGirdisi[], tarihsiz: readonly TarihsizKayit[], bugun: string, yetki: KaynakYetkisi): EksikSatiri[] {
  const ortak = { maddeler: MADDELER.uygunsuzluk, sayfa: { ad: 'Kalite', yol: '/kalite-merkezi/uygunsuzluklar' }, yetki };
  if (bekleyen.length + tarihsiz.length === 0) {
    return [satir({ ...ortak, anahtar: 'uygunsuzluk-kararli', durum: 'tamam', metin: 'Karar bekleyen uygunsuz parça yok' })];
  }
  const yol = (kimlik: string): string => `/kalite-merkezi/uygunsuzluklar?ac=${encodeURIComponent(kimlik)}`;
  const kayitlar = [...bekleyen].sort((a, b) => (a.tarih < b.tarih ? -1 : a.tarih > b.tarih ? 1 : 0)).map((k): Kayit => {
    const gun = Math.max(0, -gunFarki(bugun, k.tarih));
    return { ad: k.no, aciklama: gun === 0 ? 'bugün açıldı' : `${String(gun)} gündür bekliyor`, yol: yol(k.kimlik) };
  }).concat(tarihsiz.map((k) => ({ ad: k.no, aciklama: 'tarih yok', yol: yol(k.kimlik) })));
  return [satir({ ...ortak, anahtar: 'uygunsuzluk-bekleyen', durum: 'eksik', metin: `${String(kayitlar.length)} uygunsuz parça kaydı karar bekliyor`, kayitlar })];
}

export interface TedarikciGirdisi { ad: string; durum: string | null; kaynak: string | null; sonraki: string | null }
// Onaylı ve şartlı onaylı firma çalışılan firmadır: yeniden değerlendirme tarihi izlenir. Kapsam dışı, askıda, uygun değil ve listeden
// çıkarılan firma eksik sayılmaz; aday ve onay bekleyen "değerlendirmesi bitmemiş"tir.
export function tedarikciSatirlari(firmalar: readonly TedarikciGirdisi[], bugun: string, yetki: KaynakYetkisi): EksikSatiri[] {
  const ortak = { maddeler: MADDELER.tedarikci, sayfa: { ad: 'Kalite', yol: '/kalite-merkezi/tedarikciler' }, yetki };
  if (firmalar.length === 0) return [satir({ ...ortak, anahtar: 'tedarikci-yok', durum: 'gorulemiyor', metin: 'Aktif tedarikçi kaydı yok' })];
  const adla = [...firmalar].sort((a, b) => a.ad.localeCompare(b.ad, 'tr-TR'));
  const kayit = (ad: string, aciklama: string): Kayit => ({ ad, aciklama, yol: null });
  const calisilan = adla.filter((f) => f.durum === 'onayli' || f.durum === 'sartli_onayli');
  const tarihli = calisilan.flatMap((f) => (f.sonraki === null ? [] : [{ ad: f.ad, fark: gunFarki(bugun, f.sonraki) }])).sort((a, b) => a.fark - b.fark);
  const gecmis = tarihli.filter((f) => f.fark < 0);
  const yakin = tarihli.filter((f) => f.fark >= 0 && f.fark <= YAKLASAN_GUN);
  // Değerlendirmeyle onaylanıp tarihi boş olan firma muaftır; eski kayıttan gelen onayın tarihi ise hiç yazılmamıştır.
  const tarihsiz = calisilan.filter((f) => f.sonraki === null && f.kaynak === 'kalite_kaydi');
  const degerlendirilmemis = adla.filter((f) => f.durum === null || f.durum === 'aday' || f.durum === 'onay_bekliyor');
  const guncel = calisilan.length - gecmis.length - yakin.length - tarihsiz.length;
  const s = (l: readonly unknown[]): string => String(l.length);
  return [
    ...(gecmis.length > 0 ? [satir({ ...ortak, anahtar: 'tedarikci-gecmis', durum: 'eksik', metin: `${s(gecmis)} tedarikçinin yeniden değerlendirmesi gecikmiş`, kayitlar: gecmis.map((f) => kayit(f.ad, gecen(-f.fark))) })] : []),
    ...(tarihsiz.length > 0 ? [satir({ ...ortak, anahtar: 'tedarikci-tarihsiz', durum: 'eksik', metin: `${s(tarihsiz)} onaylı tedarikçinin yeniden değerlendirme tarihi yok`, kayitlar: tarihsiz.map((f) => kayit(f.ad, 'tarih yok')) })] : []),
    ...(degerlendirilmemis.length > 0 ? [satir({ ...ortak, anahtar: 'tedarikci-degerlendirilmemis', durum: 'eksik', metin: `${s(degerlendirilmemis)} aktif tedarikçinin değerlendirmesi tamamlanmamış`, kayitlar: degerlendirilmemis.map((f) => kayit(f.ad, f.durum === null ? 'kayıt yok' : f.durum === 'aday' ? 'aday' : 'onay bekliyor')) })] : []),
    ...(yakin.length > 0 ? [satir({ ...ortak, anahtar: 'tedarikci-yaklasan', durum: 'yaklasan', metin: `${s(yakin)} tedarikçinin değerlendirme günü yaklaşıyor`, kayitlar: yakin.map((f) => kayit(f.ad, kalan(f.fark))) })] : []),
    ...(guncel > 0 ? [satir({ ...ortak, anahtar: 'tedarikci-guncel', durum: 'tamam', metin: `${String(guncel)} tedarikçinin değerlendirmesi güncel` })] : []),
  ];
}

// Denetim sayfasının kendi kaydı prototip biçimindedir (tek belge, `deger` JSON metni); sunucu yalnız okur. Okunamayan kayıt null döner:
// çağıran "okunamadı" der. İstemcinin örnek profili (kurallar/profil.ts ORNEK_PROFIL_ADI) gerçek kayıt değildir, atlanır.
export const ORNEK_PROFIL_ADI = 'Örnek: Anadolu Hassas İşleme A.Ş. (demo)';
export interface BelgeDenetimi { belge: DenetimBelgesi; tur: string; tarih: string; bitis: string; dis: boolean; sonGun: boolean }
export interface PlanliIcDenetim { surec: string; ay: string }
export interface SurenIcDenetim { surec: string; tarih: string }
// planVar yalnız bu yıla bakar: geçen yılın planı bu yılın denetimlerini göstermez.
export interface DenetimDefteri { denetimler: BelgeDenetimi[]; planVar: boolean; bekleyen: PlanliIcDenetim[]; suren: SurenIcDenetim[] }

const TARIH = /^\d{4}-\d{2}-\d{2}$/;
const AY = /^\d{4}-\d{2}$/;
// Firmanın kendi denetimi ya da danışman turu; belge kuruluşunun denetimi değildir.
const IC_TURLER = ['İç denetim / ön denetim', 'Ön değerlendirme (iç / danışman)'];
const nesne = (d: unknown): Veri | null => (d !== null && typeof d === 'object' && !Array.isArray(d) ? (d as Veri) : null);
const nesneler = (d: unknown): Veri[] => (Array.isArray(d) ? (d as unknown[]).map(nesne).filter((x) => x !== null) : []);
const metin = (d: unknown): string => (typeof d === 'string' ? d : '');
const belgeMi = (d: string): d is DenetimBelgesi => (DENETIM_BELGELERI as readonly string[]).includes(d);

export function defteriOku(veri: Veri | null, bugun: string): DenetimDefteri | null {
  const sonuc: DenetimDefteri = { denetimler: [], planVar: false, bekleyen: [], suren: [] };
  if (veri === null) return sonuc;
  let depo: unknown;
  try { depo = JSON.parse(metin(veri['deger'])); } catch { return null; }
  const profiller = nesne(nesne(depo)?.['data']);
  if (profiller === null) return null;
  const buAy = bugun.slice(0, 7);
  for (const ham of Object.values(profiller)) {
    const p = nesne(ham);
    if (p === null || metin(nesne(p['profile'])?.['firma']) === ORNEK_PROFIL_ADI) continue;
    for (const a of nesneler(p['audits'])) {
      const [belge, tarih, bitis, tur] = [metin(a['prog']), metin(a['date']), metin(a['end']), metin(a['type'])];
      if (a['status'] !== 'plan' || !belgeMi(belge) || !TARIH.test(tarih)) continue;
      const sonGun = a['kind'] === 'deadline';
      sonuc.denetimler.push({ belge, tur: tur || (sonGun ? 'Son gün' : 'Denetim'), tarih, bitis: TARIH.test(bitis) ? bitis : tarih, dis: !sonGun && !IC_TURLER.includes(tur), sonGun });
    }
    const ic = nesne(p['ic']);
    const surecler = new Map(nesneler(nesne(p['kys'])?.['procs']).map((s) => [metin(s['id']), metin(s['name'])]));
    const yurutmeler = nesneler(ic?.['runs']);
    for (const y of yurutmeler) {
      const tarih = metin(y['date']);
      if (y['done'] !== true && TARIH.test(tarih)) sonuc.suren.push({ surec: surecler.get(metin(y['pid'])) || metin(y['pname']) || 'Adsız süreç', tarih });
    }
    for (const r of nesneler(nesne(ic?.['plan'])?.['rows'])) {
      const pid = metin(r['pid']);
      const surec = surecler.get(pid);
      const aylar = (Array.isArray(r['months']) ? r['months'] : []).map(metin).filter((m) => AY.test(m));
      if (surec === undefined || aylar.length === 0) continue;
      if (aylar.some((ay) => ay.slice(0, 4) === bugun.slice(0, 4))) sonuc.planVar = true;
      const buSurec = yurutmeler.filter((y) => y['pid'] === pid);
      if (buSurec.some((y) => y['done'] !== true)) continue;
      for (const ay of aylar) {
        if (ay <= buAy && !buSurec.some((y) => metin(y['date']).slice(0, 7) === ay)) sonuc.bekleyen.push({ surec: surec || 'Adsız süreç', ay });
      }
    }
  }
  sonuc.denetimler.sort((a, b) => (a.tarih < b.tarih ? -1 : a.tarih > b.tarih ? 1 : 0));
  sonuc.bekleyen.sort((a, b) => (a.ay < b.ay ? -1 : a.ay > b.ay ? 1 : 0));
  sonuc.suren.sort((a, b) => (a.tarih < b.tarih ? -1 : a.tarih > b.tarih ? 1 : 0));
  return sonuc;
}

// Programda yürütülen denetimler (D2b) eski iç denetim kaydının yanına eklenir; D2c'ye kadar ikisi birlikte sayılır.
export function icDenetimleriEkle(
  d: DenetimDefteri, yeniler: readonly { no: string; bolum: string; planTarihi: string; durum: 'planli' | 'suruyor' | 'bitti'; baslamaGunu: string | null }[], bugun: string,
): DenetimDefteri {
  const ad = (x: { no: string; bolum: string }): string => `${x.no} ${x.bolum}`;
  const artan = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return {
    ...d,
    planVar: d.planVar || yeniler.some((x) => x.planTarihi.slice(0, 4) === bugun.slice(0, 4)),
    bekleyen: [...d.bekleyen, ...yeniler.filter((x) => x.durum === 'planli' && x.planTarihi.slice(0, 7) <= bugun.slice(0, 7)).map((x) => ({ surec: ad(x), ay: x.planTarihi.slice(0, 7) }))]
      .sort((a, b) => artan(a.ay, b.ay)),
    suren: [...d.suren, ...yeniler.flatMap((x) => (x.durum === 'suruyor' && x.baslamaGunu !== null ? [{ surec: ad(x), tarih: x.baslamaGunu }] : []))].sort((a, b) => artan(a.tarih, b.tarih)),
  };
}

const gunMetni = (iso: string): string => iso.split('-').reverse().join('.');
const ACIK_KALAN_GUN = 30;
const BELGE_ADLARI: Readonly<Record<DenetimBelgesi, string>> = { iso9001: 'ISO 9001', as9100: 'AS9100', iso27001: 'ISO 27001', eydep: 'EYDEP' };
const DENETIM_KOKU = '/denetim-hazirlik/yeni';

export function defterSatirlari(d: DenetimDefteri, bugun: string): EksikSatiri[] {
  const buAy = bugun.slice(0, 7);
  const icOrtak = { maddeler: MADDELER.icDenetim, sayfa: { ad: 'İç denetim', yol: `${DENETIM_KOKU}/ic-denetimler` } };
  const ic = (l: readonly PlanliIcDenetim[]): Kayit[] => l.map((x) => ({ ad: x.surec, aciklama: gunMetni(x.ay), yol: null }));
  const geciken = d.bekleyen.filter((x) => x.ay < buAy);
  const surenKaydi = (l: readonly SurenIcDenetim[]): Kayit[] => l.map((x) => ({ ad: x.surec, aciklama: `${gunMetni(x.tarih)} tarihinde başladı`, yol: null }));
  const acikKalan = d.suren.filter((x) => gunFarki(bugun, x.tarih) < -ACIK_KALAN_GUN);
  const suren = d.suren.filter((x) => gunFarki(bugun, x.tarih) >= -ACIK_KALAN_GUN);
  const buAyki = d.bekleyen.filter((x) => x.ay === buAy);
  const sonucsuz = d.denetimler.filter((x) => !x.sonGun && x.bitis < bugun);
  const sonGunler = d.denetimler.filter((x) => x.sonGun && Math.abs(gunFarki(bugun, x.tarih)) <= YAKLASAN_GUN);
  const takvim = { ad: 'Takvim', yol: `${DENETIM_KOKU}/takvim` };
  // Belgeye ait satır: maddesi yoktur, yalnız o belgelerin süzgecinde görünür.
  const belgeleri = (l: readonly BelgeDenetimi[]): Maddeler => DENETIM_BELGELERI.filter((b) => l.some((x) => x.belge === b)).map((belge) => ({ belge, madde: null }));
  // Son günün "teslim edildi" işareti yoktur: günü geçen teslim eksik denemez (satır hiç kapanmazdı), elle bakılır.
  const gecenSonGun = sonGunler.filter((x) => x.tarih < bugun);
  const yakinSonGun = sonGunler.filter((x) => x.tarih >= bugun);
  const sonGunKaydi = (x: BelgeDenetimi): Kayit => ({ ad: `${BELGE_ADLARI[x.belge]} ${x.tur}`, aciklama: `${gunMetni(x.tarih)}, ${sureMetni(gunFarki(bugun, x.tarih))}`, yol: null });
  return [
    ...(geciken.length > 0 ? [satir({ ...icOrtak, anahtar: 'ic-denetim-geciken', durum: 'eksik', metin: `${String(geciken.length)} iç denetim planlandığı ayda yapılmamış`, kayitlar: ic(geciken) })] : []),
    ...(acikKalan.length > 0 ? [satir({ ...icOrtak, anahtar: 'ic-denetim-acik-kalan', durum: 'eksik', metin: `${String(acikKalan.length)} iç denetim ${String(ACIK_KALAN_GUN)} günden uzun süredir bitirilmemiş`, kayitlar: surenKaydi(acikKalan) })] : []),
    ...(sonucsuz.length > 0 ? [satir({ anahtar: 'denetim-sonucsuz', durum: 'eksik', maddeler: belgeleri(sonucsuz), metin: `Günü geçen ${String(sonucsuz.length)} denetimin sonucu girilmemiş`, kayitlar: sonucsuz.map((x) => ({ ad: x.tur, aciklama: gunMetni(x.tarih), yol: null })), sayfa: takvim })] : []),
    ...(gecenSonGun.length > 0 ? [satir({ anahtar: 'son-gun-gecen', durum: 'gorulemiyor', maddeler: belgeleri(gecenSonGun), metin: `Belge kuruluşuna son ${String(YAKLASAN_GUN)} günde ${String(gecenSonGun.length)} teslimin günü geçti`, aciklama: 'Teslim edilip edilmediği programda tutulmuyor.', kayitlar: gecenSonGun.map(sonGunKaydi), sayfa: takvim })] : []),
    ...(buAyki.length > 0 ? [satir({ ...icOrtak, anahtar: 'ic-denetim-bu-ay', durum: 'yaklasan', metin: `Bu ay ${String(buAyki.length)} iç denetim yapılacak`, kayitlar: ic(buAyki) })] : []),
    ...(suren.length > 0 ? [satir({ ...icOrtak, anahtar: 'ic-denetim-suren', durum: 'yaklasan', metin: `${String(suren.length)} iç denetim sürüyor`, kayitlar: surenKaydi(suren) })] : []),
    ...(yakinSonGun.length > 0 ? [satir({ anahtar: 'son-gun-yaklasan', durum: 'yaklasan', maddeler: belgeleri(yakinSonGun), metin: `Belge kuruluşuna ${String(yakinSonGun.length)} teslimin son günü yaklaşıyor`, kayitlar: yakinSonGun.map(sonGunKaydi), sayfa: takvim })] : []),
    ...(!d.planVar ? [satir({ ...icOrtak, anahtar: 'ic-denetim-plansiz', durum: 'gorulemiyor', metin: 'İç denetim planı', aciklama: 'Programda bu yılın planı yok; plan kağıttaysa elle bakın.' })] : []),
    ...(d.planVar && geciken.length === 0 && d.suren.length === 0 ? [satir({ ...icOrtak, anahtar: 'ic-denetim-suresinde', durum: 'tamam', metin: 'Geciken iç denetim yok' })] : []),
  ];
}

export function belgeDurumlari(d: DenetimDefteri | null, bugun: string): EksiklerCevabi['belgeler'] {
  return DENETIM_BELGELERI.map((belge) => {
    const s = d?.denetimler.find((x) => x.belge === belge && x.dis && x.bitis >= bugun);
    return { belge, denetim: s === undefined ? null : { tarih: s.tarih, tur: s.tur, kalanGun: Math.max(0, gunFarki(bugun, s.tarih)) } };
  });
}

// Programın göremediği konular. Kayıt programa geldikçe satır buradan kalkar, kaynaktan okunur.
export function gorulemeyenler(): EksikSatiri[] {
  const g = (anahtar: string, maddeler: Maddeler, metni: string, aciklama: string, sorumlu: string | null = null): EksikSatiri =>
    satir({ anahtar, durum: 'gorulemiyor', maddeler, metin: metni, aciklama, sorumlu });
  return [
    g('saklama-suresi', iso3('7.5.3'), 'Kayıt saklama süreleri listesi', 'Liste programda yok. Kalite Yönetim doldurur, Genel Müdür onaylar.', 'Kalite Yönetim'),
    g('egitim', [...iso3('7.2'), ...eydep('Personel')], 'Eğitim ve yetkinlik kayıtları', 'Programda denetim için okunacak kaydı henüz yok.'),
    g('prosedur', [...iso3('7.5'), ...eydep('Kurumsallık')], 'Prosedürlerin gözden geçirilmesi', 'Programda gözden geçirme tarihi tutulmuyor.'),
    g('ygg', [...iso3('9.3'), ...eydep('Kalite yönetimi')], 'Yönetimin gözden geçirme toplantısı', 'Toplantılarda bu tür ayrı işaretlenmiyor.'),
    g('sahte-parca', [{ belge: 'as9100', madde: '8.1.4' }], 'Sahte ve şüpheli parça kontrolü', 'Programda kaydı yok.'),
    g('bilgi-guvenligi', [{ belge: 'iso27001', madde: '6.1' }], 'Bilgi güvenliği riskleri ve uygulanabilirlik bildirgesi', 'Programda kaydı yok.'),
    g('yeten', eydep('Kurumsallık'), 'YETEN kaydının güncelliği', 'Kayıt SSB sistemindedir; program okuyamaz.'),
  ];
}

export type KaynakAdi = 'kalibrasyon' | 'faaliyet' | 'uygunsuzluk' | 'tedarikci' | 'defter';
const KAYNAKLAR: Readonly<Record<KaynakAdi, { metin: string; maddeler: Maddeler }>> = {
  kalibrasyon: { metin: 'Ölçü aletlerinin kalibrasyonu', maddeler: MADDELER.kalibrasyon },
  faaliyet: { metin: 'Düzeltici faaliyetler', maddeler: MADDELER.faaliyet },
  uygunsuzluk: { metin: 'Karar bekleyen uygunsuz parçalar', maddeler: MADDELER.uygunsuzluk },
  tedarikci: { metin: 'Tedarikçi değerlendirmeleri', maddeler: MADDELER.tedarikci },
  defter: { metin: 'Denetim planı ve takvimi', maddeler: MADDELER.icDenetim },
};
export const okunamadiSatiri = (kaynak: KaynakAdi): EksikSatiri =>
  satir({ anahtar: `${kaynak}-okunamadi`, durum: 'okunamadi', maddeler: KAYNAKLAR[kaynak].maddeler, metin: KAYNAKLAR[kaynak].metin, aciklama: 'Kayıtlar okunamadı; bu konuda eksik olup olmadığı bilinmiyor.' });
