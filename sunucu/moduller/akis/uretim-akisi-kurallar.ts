import type {
  UretimAkisiAsamasi, UretimAkisiKaynagi, UretimAkisiSahibi, UretimAkisiSatiri, UretimAkisiSonucu,
} from '#paylasilan/sozlesme/uretim-akisi.ts';
import { SORUNLU_SONUCLAR, URETIM_AKISI_ASAMALARI } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { aramaMetni } from './kurallar.ts';

// 4218 dilim 1: üretim akışı satırının saf kuralları. Kaynak satır üretim emirleri modülünün defterlerinden gelir
// (başlat/bitir, olay, sayım, reddedilen komut); adlar çözülmüş olarak verilir.

export type KaynakTuru =
  | 'baslat' | 'bitir' | 'duraklat' | 'durdur' | 'devam' | 'ayar'
  | 'saglam' | 'hurda' | 'duzeltme' | 'kalite_onay' | 'kalite_red' | 'ret';

export interface AdliKimlik { id: number; ad: string }

export interface AkisKaynagi {
  id: string;
  tur: KaynakTuru;
  zaman: string;
  emir: { id: number; no: string } | null;
  parca: { no: string; ad: string } | null;
  adim: { id: number; opNo: number; ad: string } | null;
  makine: AdliKimlik | null;
  istasyon: AdliKimlik | null;
  ureten: AdliKimlik | null;
  adet: number | null;
  kaynak: string | null;
  baslangic: string | null;
  // Duruş ya da hurda nedeninin adı.
  nedenAdi: string | null;
  ret: { kod: string; neden: string; modul: string; yol: string } | null;
}

// Sahiplik reddinin iletileri (4219 D4): sahibi modülün sabitleridir, servis verir.
export interface SahiplikIletileri { smartes: string; terminal: string }

const ISLEM_ADLARI: Readonly<Record<Exclude<KaynakTuru, 'ret'>, string>> = {
  baslat: 'Başlatıldı', bitir: 'Çalışma', duraklat: 'Duraklatıldı', durdur: 'Durduruldu', devam: 'Devam edildi', ayar: 'Ayar',
  saglam: 'Sağlam sayım', hurda: 'Hurda', duzeltme: 'Sayım düzeltmesi', kalite_onay: 'Kalite onayı', kalite_red: 'Kalite reddi',
};

// Reddedilen komutun adı yolundan: ilk eşleşen parça (yol kalıbıdır, kimlik taşımaz). Tanınmayan komut genel adla görünür.
const KOMUT_ADLARI: readonly (readonly [RegExp, string, UretimAkisiAsamasi])[] = [
  [/\/gecmis-giris/, 'Geçmiş giriş', 'uretim'],
  [/\/kapanis/, 'Kapanış', 'kapanis'],
  [/\/kapat$/, 'Emri kapatma', 'kapanis'],
  [/hazirlik/, 'Hazırlık', 'hazirlik'],
  [/fason/, 'Fason', 'fason'],
  [/\/(baslat|devral)/, 'Başlatma', 'uretim'],
  [/\/bitir/, 'Bitirme', 'uretim'],
  [/\/(duraklat|durdur|devam)/, 'Duraklatma / devam', 'uretim'],
  [/\/(sayim|sayimlar|hurda|hatali)/, 'Sayım', 'uretim'],
  [/\/(adim-durumu|katil|katilim|makine)/, 'Adım işlemi', 'uretim'],
  [/\/(iptal|plana-al|bol|birlestir|oncelik|termin|emir-turu|uretim-yeri|parca-revizyonu)/, 'Emir işlemi', 'emir'],
];
const MODUL_ASAMASI: Readonly<Record<string, UretimAkisiAsamasi>> = {
  stok: 'stok', 'kalite-merkezi': 'kalite', smartes: 'uretim', arkon: 'uretim',
};

const MODUL_KOMUTU: Readonly<Record<string, string>> = {
  stok: 'Stok işlemi', 'kalite-merkezi': 'Kalite işlemi', smartes: 'SmartES kaydı', arkon: 'Terminal kaydı',
};

export function retIslemi(ret: { modul: string; yol: string }): { islem: string; asama: UretimAkisiAsamasi } {
  const eslesen = KOMUT_ADLARI.find(([kalip]) => kalip.test(ret.yol));
  const modulAsamasi = MODUL_ASAMASI[ret.modul];
  if (modulAsamasi !== undefined && ret.modul !== 'uretim-emirleri') {
    return { islem: eslesen?.[1] ?? MODUL_KOMUTU[ret.modul] ?? 'Komut', asama: modulAsamasi };
  }
  return eslesen === undefined ? { islem: 'Emir işlemi', asama: 'emir' } : { islem: eslesen[1], asama: eslesen[2] };
}

// Sayımın kaynağı listede üç türdür: geçmiş giriş elle yapılmıştır.
export function kaynakTuru(kaynak: string | null): UretimAkisiKaynagi | null {
  if (kaynak === 'terminal' || kaynak === 'smartes' || kaynak === 'elle') return kaynak;
  if (kaynak === 'gecmis') return 'elle';
  return null;
}

// 4219 D4: makinede üretimi giren kaynak dışından gelen komut reddedilmişse sahip yazılır; neden metni sahibi modülün sabitidir.
export function sahiplikSahibi(neden: string, iletiler: SahiplikIletileri): UretimAkisiSahibi | null {
  if (neden === iletiler.smartes) return 'smartes';
  if (neden === iletiler.terminal) return 'terminal';
  return null;
}

const DAKIKA = 60_000;
export function sureDakika(baslangic: string | null, bitis: string | null): number | null {
  if (baslangic === null || bitis === null) return null;
  const fark = Date.parse(bitis) - Date.parse(baslangic);
  return Number.isFinite(fark) && fark >= 0 ? Math.floor(fark / DAKIKA) : null;
}

export function akisSatiri(k: AkisKaynagi, iletiler: SahiplikIletileri): UretimAkisiSatiri {
  const ortak = {
    id: k.id, zaman: k.zaman, emir: k.emir, parca: k.parca, adim: k.adim, makine: k.makine, istasyon: k.istasyon, ureten: k.ureten,
    kaynak: kaynakTuru(k.kaynak),
    // 4248 G5: Giren/Nereden/Çıkan/Nereye adım düzeyinde sonraki dilimde dolar.
    giren: null, nereden: null, cikan: null, nereye: null,
  };
  if (k.ret !== null) {
    const { islem, asama } = retIslemi(k.ret);
    return {
      ...ortak, asama, islem, baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null,
      sonuc: 'reddedildi', sahip: sahiplikSahibi(k.ret.neden, iletiler), neden: k.ret.neden,
    };
  }
  const tur = k.tur === 'ret' ? 'saglam' : k.tur;
  const bitis = tur === 'bitir' ? k.zaman : null;
  const baslangic = tur === 'bitir' ? k.baslangic : tur === 'baslat' ? k.zaman : null;
  const saglamTuru = tur === 'saglam' || tur === 'duzeltme' || tur === 'kalite_onay' || tur === 'bitir';
  const hurdaTuru = tur === 'hurda' || tur === 'kalite_red';
  const gecmis = k.kaynak === 'gecmis';
  const nedenler = [gecmis ? 'Geçmiş giriş' : null, k.nedenAdi].filter((x): x is string => x !== null && x !== '');
  return {
    ...ortak,
    asama: tur === 'kalite_onay' || tur === 'kalite_red' ? 'kalite' : 'uretim',
    islem: ISLEM_ADLARI[tur],
    baslangic, bitis, sureDk: sureDakika(baslangic, bitis),
    saglam: saglamTuru ? k.adet : null,
    hurda: hurdaTuru ? k.adet : null,
    sonuc: 'yazildi', sahip: null,
    neden: nedenler.length === 0 ? null : nedenler.join(' · '),
  };
}

export const sorunluMu = (s: { sonuc: UretimAkisiSonucu }): boolean => SORUNLU_SONUCLAR.includes(s.sonuc);

export interface AkisSuzgeci {
  asama?: UretimAkisiAsamasi | undefined;
  kaynak?: UretimAkisiKaynagi | undefined;
  sorunlu: boolean;
  ara?: string | undefined;
}

function suzgectenGecer(s: UretimAkisiSatiri, suzgec: AkisSuzgeci, aranan: string): boolean {
  if (suzgec.kaynak !== undefined && s.kaynak !== suzgec.kaynak) return false;
  if (suzgec.sorunlu && !sorunluMu(s)) return false;
  if (aranan === '') return true;
  return aramaMetni([s.emir?.no, s.parca?.no, s.parca?.ad, s.ureten?.ad, s.makine?.ad, s.istasyon?.ad].filter(Boolean).join(' ')).includes(aranan);
}

// Aşama çipinin sayıları aşama süzgecinden önce sayılır: çip öteki aşamalarda kaç satır olduğunu da gösterir.
export function akisiSuz(satirlar: readonly UretimAkisiSatiri[], suzgec: AkisSuzgeci): {
  satirlar: UretimAkisiSatiri[]; asamalar: Record<UretimAkisiAsamasi, { toplam: number; sorunlu: number }>;
} {
  const aranan = aramaMetni(suzgec.ara ?? '');
  const gecen = satirlar.filter((s) => suzgectenGecer(s, suzgec, aranan));
  const asamalar = Object.fromEntries(URETIM_AKISI_ASAMALARI.map((a) => [a, { toplam: 0, sorunlu: 0 }])) as Record<UretimAkisiAsamasi, { toplam: number; sorunlu: number }>;
  for (const s of gecen) {
    asamalar[s.asama].toplam += 1;
    if (sorunluMu(s)) asamalar[s.asama].sorunlu += 1;
  }
  return { satirlar: suzgec.asama === undefined ? gecen : gecen.filter((s) => s.asama === suzgec.asama), asamalar };
}
