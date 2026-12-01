import type { RaciFaaliyetGovdesi, RaciHarfi, RaciHucresi, RaciSureci, RaciUyumsuzlugu } from '#paylasilan/sozlesme/kisiler.ts';
import { ETKISIZ_ISLEMLER, VERI_ISLEMLERI } from '#paylasilan/islemler.ts';
import { grupAdi, islemAdi, islemGrubu } from '#paylasilan/islem-adlari.ts';

// Sorumluluk matrisi (RACI, 3974 b) ekran kuralları; sunucu yalnız saklar ve kapsamı birleştirir.
export type Kapsam = { isMerkeziId: number | null; istasyonId: number | null };
// Taslak hücre: harf, '-' (kapsamda boş) ya da null (kapsamda tesise döner, tesiste siler).
export type TaslakHarf = RaciHarfi | '-' | null;

export const RACI_SIRASI: readonly RaciSureci[] = ['uretim', 'plan', 'kalite', 'tedarik', 'finans', 'bakim', 'diger'];
export const SUREC_ADLARI: Record<RaciSureci, string> = {
  uretim: 'Üretim', plan: 'Plan', kalite: 'Kalite', tedarik: 'Tedarik', finans: 'Finans', bakim: 'Bakım ve mühendislik', diger: 'Diğer',
};

// Boş matriste tek dokunuşla eklenen genel faaliyetler; harf verilmez, harfleri kurum yazar.
// islemler: faaliyetin sistemdeki karşılığı (4100 a); yalnız uyumsuzluğu göstermek içindir, yetki vermez.
export const RACI_ONERILEN: readonly RaciFaaliyetGovdesi[] = [
  { surec: 'uretim', ad: 'Tezgah kurulumu ve ayar', aciklama: 'İstasyonlar, Terminal', islemler: ['cnc-kurulum.yaz', 'cnc-kurulum.hazirlik-onayla'] },
  { surec: 'uretim', ad: 'İlk parça onayı', aciklama: 'Kalite Merkezi', islemler: ['kalite-merkezi.onayla'] },
  { surec: 'uretim', ad: 'Duruş müdahalesi', aciklama: 'Terminal, OEE', islemler: ['istasyonlar.makine-durumu', 'terminal.uret'] },
  { surec: 'plan', ad: 'Haftalık plan onayı', aciklama: 'Plan', islemler: ['plan.kilitle', 'plan.canliya-al'] },
  { surec: 'plan', ad: 'Acil iş araya alma', aciklama: 'Plan kuyruğu', islemler: ['plan.yaz', 'uretim-emirleri.duzenle'] },
  { surec: 'kalite', ad: 'Uygunsuz ürün kararı', aciklama: 'Kalite Merkezi', islemler: ['kalite-merkezi.onayla'] },
  { surec: 'kalite', ad: 'Kalibrasyon takibi', aciklama: 'Kalibrasyon', islemler: ['kalibrasyon.yaz'] },
  { surec: 'tedarik', ad: 'Satın alma talebi onayı', aciklama: 'Satın alma', islemler: ['satin-alma.onayla'] },
  { surec: 'tedarik', ad: 'Sipariş verme', aciklama: 'Satın alma', islemler: ['satin-alma.yaz'] },
  { surec: 'tedarik', ad: 'Mal kabul ve giriş kontrolü', aciklama: 'Stok, Kalite', islemler: ['stok.giris'] },
  { surec: 'finans', ad: 'Fatura onayı', aciklama: 'Finans', islemler: ['satin-alma.fatura-bagla', 'finans.onay'] },
  { surec: 'bakim', ad: 'Periyodik bakım', aciklama: 'Bakım planı', islemler: ['arkon.bakim', 'istasyonlar.makine-durumu'] },
  { surec: 'bakim', ad: 'NC program değişikliği', aciklama: 'Proses, CNC kurulum', islemler: ['proses.nc-yaz', 'proses.nc-onayla'] },
  { surec: 'bakim', ad: 'Rota revizyonu', aciklama: 'Reçete ve Rota', islemler: ['rota.revizyon-yaz', 'rota.onayla'] },
];

const DONGU: readonly (RaciHarfi | null)[] = ['R', 'A', 'C', 'I', null];

// Tesiste: R, A, C, I, boş. Kapsamda boş, tesiste harf varsa '-' (orada boşalt), yoksa null (tesise dön) yazılır;
// tesisle aynı harf de null olur (fark değildir).
export function sonrakiHarf(simdi: RaciHarfi | null, kapsamli: boolean, tesisHarfi: RaciHarfi | null): TaslakHarf {
  const sonraki = DONGU[(DONGU.indexOf(simdi) + 1) % DONGU.length] ?? null;
  if (!kapsamli) return sonraki;
  if (sonraki === null) return tesisHarfi === null ? null : '-';
  return sonraki === tesisHarfi ? null : sonraki;
}

// Kullanımdaki faaliyette tam bir A ve en az bir R olmalı; olmayanların adı döner. Kayıt engellenmez (bilgi amaçlı).
export function raciEksikleri(satirlar: readonly { ad: string; harfler: readonly (RaciHarfi | null)[] }[]): Set<string> {
  return new Set(satirlar.filter((s) => s.harfler.filter((h) => h === 'A').length !== 1 || !s.harfler.includes('R')).map((s) => s.ad));
}

export function kapsamDegeri(k: Kapsam, sorgu: boolean): string {
  if (k.isMerkeziId !== null) return sorgu ? `?isMerkeziId=${k.isMerkeziId}` : `m${k.isMerkeziId}`;
  if (k.istasyonId !== null) return sorgu ? `?istasyonId=${k.istasyonId}` : `i${k.istasyonId}`;
  return '';
}

export function kapsamAyristir(deger: string): Kapsam {
  const no = Number(deger.slice(1));
  if (deger.startsWith('m') && no > 0) return { isMerkeziId: no, istasyonId: null };
  if (deger.startsWith('i') && no > 0) return { isMerkeziId: null, istasyonId: no };
  return { isMerkeziId: null, istasyonId: null };
}

// Taslak hücre kayıtlı hâline eşitse değişiklik değildir. Kapsamda null "tesise dön" demektir: hücre zaten tesisten geliyorsa aynıdır.
export function ayniMi(kayitli: RaciHucresi | undefined, taslak: TaslakHarf, kapsamli: boolean): boolean {
  if (!kapsamli) return (kayitli?.harf ?? null) === taslak;
  if (taslak === null) return kayitli === undefined || kayitli.kaynak === 'tesis';
  if (kayitli?.kaynak !== 'kapsam') return false;
  return taslak === '-' ? kayitli.harf === null : kayitli.harf === taslak;
}

const EKSIK_GOSTER = 3;
export function eksikMetni(adlar: readonly string[]): string {
  const ilk = adlar.slice(0, EKSIK_GOSTER).join(', ');
  const kalan = adlar.length - EKSIK_GOSTER;
  return `${adlar.length} faaliyette Onaylayan (A) tek değil ya da Yapan (R) yok: ${ilk}${kalan > 0 ? ` ve ${kalan} faaliyet daha` : ''}.`;
}

// Faaliyete bağlanabilecek işlemler: etkisiz eski anahtarlar dışındaki veri işlemleri, modül adıyla.
export const RACI_EN_COK_ISLEM = 20;
export function islemSecenekleri(secili: readonly string[]): { deger: string; baslik: string; alt: string }[] {
  return VERI_ISLEMLERI.filter((i) => !ETKISIZ_ISLEMLER.includes(i) && !secili.includes(i))
    .map((i) => ({ deger: i, baslik: islemAdi(i), alt: grupAdi(islemGrubu(i)) }));
}

// Sunucunun kayıtlı matristen çıkardığı uyumsuzluk (4100 a), hücre anahtarıyla. Taslaktaki hücre kayıtlı değildir, işaret almaz.
export function uyumsuzlukHaritasi(liste: readonly RaciUyumsuzlugu[]): Map<string, RaciUyumsuzlugu['tur']> {
  return new Map(liste.map((u) => [`${u.faaliyetId}:${u.rolId}`, u.tur]));
}

// Harfsiz roller satırda en çok üç adla yazılır; satır uzayıp asıl hatayı (yetkisiz hücre) gömmesin (Arayüz 4100).
const HARFSIZ_GOSTER = 3;
export function harfsizMetni(adlar: readonly string[]): string {
  const kalan = adlar.length - HARFSIZ_GOSTER;
  return `Yetkisi var, harfi yok: ${adlar.slice(0, HARFSIZ_GOSTER).join(', ')}${kalan > 0 ? ` +${String(kalan)} rol` : ''}`;
}

export function uyumMetni(yetkisiz: number, harfsiz: number, baglisiz: number): string | null {
  const parca = [
    yetkisiz > 0 ? `${yetkisiz} hücrede harf var ama rolün bu işin sistem yetkisi yok` : '',
    harfsiz > 0 ? `${harfsiz} yerde rolün sistem yetkisi var ama harfi yok` : '',
    baglisiz > 0 ? `${baglisiz} faaliyet henüz sistem yetkisine bağlı değil` : '',
  ].filter(Boolean);
  return parca.length === 0 ? null : `Sistem yetkileriyle karşılaştırma: ${parca.join('; ')}.`;
}
