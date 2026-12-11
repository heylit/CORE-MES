import { useCallback, useEffect, useRef, useState } from 'react';
import { Dugme, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { TerminalUyarisi } from './Parcalar.tsx';
import { KAYIT_SONUCU_OLAYI, KUYRUK_BITTI_OLAYI, SAYIM_YENIDEN_YAZILDI_OLAYI, kayitSonucu, type BekleyenDurumu, type BekleyenKayit } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { useArkon, useArkonDurumu } from '../veri/baglam.ts';
import './bekleyen-islemler.css';

// Bağlantı yokken yapılan üretim işlemi cihazda bekler; bağlantı gelince sistem kuralla kesinleştirir ya da "Karar bekliyor" olur (3154 a, 3158 a).
// Liste gönderim kuyruğundan okunur; yalnız oturumdaki kişinin işlemleri görünür.

export type CozumYolu = 'yeniden' | 'duzelt' | 'vazgec';
// "kesin" ve "reddedildi" (4049): bu oturumda kuyruktan düşen işlemin sunucudaki sonucu; cihazda tutulmaz, yalnız ekranda kalır.
export type Bekleyen = Omit<BekleyenKayit<number | string>, 'durum'> & { durum: BekleyenDurumu | 'kesin' | 'reddedildi' };

const DURUM_ADLARI: Record<string, string> = {
  running: 'Başlatıldı', setup: 'Hazırlığa geçildi', paused: 'Duraklatıldı', stopped: 'Durduruldu', done: 'Bitirildi',
};

export function islemAdi(k: Pick<Bekleyen, 'tur' | 'satir'>): string {
  const s = k.satir;
  if (k.tur === 'counts' && typeof s['delta'] === 'number') {
    const d = s['delta'];
    return `${s['kind'] === 'scrap' ? 'Hurda' : 'İyi'} ${d < 0 ? '−' : '+'}${String(Math.abs(d))}`;
  }
  if (k.tur === 'events') return DURUM_ADLARI[String(s['state'])] ?? 'Durum değişikliği';
  return 'İşlem';
}

// Sistemin kaydettikten sonra reddettiği işlemden yalnız sayım yeniden denenir (3167 b); adet yalnız sayımda düzeltilir.
export function cozumYollari(k: Pick<Bekleyen, 'tur' | 'durum' | 'yenidenDenenir'>): CozumYolu[] {
  // Reddedilen işlem cihazda beklemez: vazgeçilecek ya da düzeltilecek kayıt yoktur, yalnız sayım yeniden denenir.
  if (k.durum === 'reddedildi') return k.yenidenDenenir ? ['yeniden'] : [];
  if (k.durum !== 'karar') return [];
  return [...(k.yenidenDenenir ? ['yeniden' as const] : []), ...(k.tur === 'counts' ? ['duzelt' as const] : []), 'vazgec'];
}

// Karar bekleyen satırda nedenin altındaki yol cümlesi; yalnız sunulan yollara göre (neden metni yorumlanmaz: ne yapılacağını sunucu nedeni söyler).
export function yolIpucu(k: Pick<Bekleyen, 'tur' | 'durum' | 'yenidenDenenir' | 'neden'>): string | null {
  if (k.durum === 'reddedildi') {
    // Kullanıcı kararı (4049): malzeme nedeniyle reddedilen sayımda yol malzemenin gelmesidir. Sunucu metni "Hammadde ..." diye başlar.
    const neden = (k.neden ?? '').toLocaleLowerCase('tr-TR');
    if (neden.includes('malzeme') || neden.includes('hammadde')) return 'Malzeme gelince yeniden sayın.';
    if (k.yenidenDenenir) return 'Yeniden denerseniz kayıt emrin güncel hâline göre denetlenir.';
    return 'Bu işlem kaydedilmedi. Gerekirse terminalden yeniden yapın.';
  }
  if (k.durum !== 'karar') return null;
  if (k.yenidenDenenir) return 'Yeniden denerseniz kayıt emrin güncel hâline göre denetlenir.';
  if (k.tur === 'counts') return 'Gerçekte yaptığınız adedi yazıp gönderin ya da vazgeçin.';
  return 'Bu işlem buradan yeniden denenmez. İşi terminalden yeniden yapın ya da vazgeçin.';
}

export interface BekleyenSayilari { bekliyor: number; karar: number; reddedildi: number; kesin: number }
export const bekleyenSayilari = (l: readonly Pick<Bekleyen, 'durum'>[]): BekleyenSayilari => ({
  bekliyor: l.filter((x) => x.durum === 'bekliyor' || x.durum === 'gonderiliyor').length,
  karar: l.filter((x) => x.durum === 'karar').length,
  reddedildi: l.filter((x) => x.durum === 'reddedildi').length,
  kesin: l.filter((x) => x.durum === 'kesin').length,
});

// Sayaç çipi yalnız bekleyen, karar bekleyen ya da reddedilen işlem varken görünür (dar ekranda üst çubuktaki kısa çip de).
export const cipGorunur = (s: BekleyenSayilari): boolean => s.bekliyor > 0 || s.karar > 0 || s.reddedildi > 0;

// Kuyruk boşalınca tek seferlik özet ve penceredeki özet satırı; yalnız kesinleşen, reddedilen ya da karar bekleyen varsa.
export function kesinlesmeOzeti(o: { kesin: number; karar: number; reddedildi?: number }): string | null {
  const parcalar = [
    o.kesin > 0 ? `${String(o.kesin)} işlem kesinleşti` : null,
    (o.reddedildi ?? 0) > 0 ? `${String(o.reddedildi)} işlem reddedildi` : null,
    o.karar > 0 ? `${String(o.karar)} işlem karar bekliyor` : null,
  ].filter((x): x is string => x !== null);
  return parcalar.length > 0 ? parcalar.join(', ') : null;
}

// Kuyruktan düşen kaydın sunucudaki sonucu (kayıt kimliğiyle). `yenidenDenendi`: reddedilen sayım bu oturumda bir kez yeniden denendi.
export interface DusenSonucu { durum: 'kesin' | 'reddedildi'; neden: string | null; yenidenDenendi: boolean }

const KESIN_SATIR_SINIRI = 20;
const kayitKimligi = (k: Pick<Bekleyen, 'satir'>): string | null => (typeof k.satir['cid'] === 'string' ? k.satir['cid'] : null);

// Kuyruktan düşen kayıt yalnız sunucunun kararıyla "kesin" ya da "reddedildi" olur (4049): 200 cevabın `reddedilen` listesindeki kayıt da
// kuyruktan düşer. Sonucu henüz gelmemiş kayıt "Kesinleşiyor" kalır. Vazgeçilen ya da düzeltilen iz olarak kuyrukta kalır.
export function kesinlesenleriKat(onceki: readonly Bekleyen[], yeni: readonly Bekleyen[], sonuclar: ReadonlyMap<string, DusenSonucu> = new Map()): Bekleyen[] {
  const kalan = new Set(yeni.map((k) => k.anahtar));
  const dusen = onceki.filter((k) => !kalan.has(k.anahtar) && k.durum !== 'vazgecildi' && k.durum !== 'duzeltildi');
  return [...dusen.slice(-KESIN_SATIR_SINIRI).map((k): Bekleyen => {
    const cid = kayitKimligi(k);
    const s = cid === null ? undefined : sonuclar.get(cid);
    if (s?.durum === 'reddedildi') return { ...k, durum: 'reddedildi', neden: s.neden, yenidenDenenir: k.tur === 'counts' && !s.yenidenDenendi };
    if (s?.durum === 'kesin') return { ...k, durum: 'kesin', neden: null, yenidenDenenir: false };
    return { ...k, durum: 'gonderiliyor', neden: null, yenidenDenenir: false };
  }), ...yeni];
}

// 4399 (Risk k1): işin kuyrukta bekleyen sayımı (iyi ve hurda, net), sunucuya henüz yazılmamış adet. Vazgeçilen ve düzeltilen sayılmaz;
// karar bekleyen sayılır (kişi yeniden deneyebilir). Tezgâh şeridi bunu farktan düşer: aynı parça kuyruktayken yeniden yazılmaz.
export function kuyruktakiSayim(kuyruk: readonly Pick<Bekleyen, 'tur' | 'durum' | 'satir'>[], pkgId: string | null): number {
  if (pkgId === null) return 0;
  return kuyruk.reduce((t, k) => {
    if (k.tur !== 'counts' || k.satir['pkgId'] !== pkgId || !(k.durum === 'bekliyor' || k.durum === 'gonderiliyor' || k.durum === 'karar')) return t;
    const d = k.satir['delta'];
    return typeof d === 'number' && Number.isFinite(d) ? t + d : t;
  }, 0);
}

export function useBekleyenIslemler(): {
  liste: readonly Bekleyen[]; kuyruk: readonly Bekleyen[]; kopuk: boolean; yenile: () => void; reddedileniDene: (k: Bekleyen) => Promise<boolean>;
} {
  const { depo } = useArkon();
  const d = useArkonDurumu();
  const sunucuda = d.mode === 'server';
  const [liste, listeYaz] = useState<readonly Bekleyen[]>([]);
  // Yalnız kuyrukta duranlar (listedeki kesinleşmiş satırlar olmadan).
  const [kuyruk, kuyrukYaz] = useState<readonly Bekleyen[]>([]);
  const sonuclar = useRef(new Map<string, DusenSonucu>());
  const yenile = useCallback(() => {
    if (!sunucuda) { listeYaz([]); kuyrukYaz([]); return; }
    void depo.Log.bekleyenler().then((yeni) => { kuyrukYaz(yeni); listeYaz((onceki) => kesinlesenleriKat(onceki, yeni, sonuclar.current)); }, () => undefined);
  }, [depo, sunucuda]);
  useEffect(() => { yenile(); }, [yenile, d.pending, d.online]);
  useEffect(() => {
    const yaz = (cid: string, durum: DusenSonucu['durum'], neden: string | null) => {
      sonuclar.current.set(cid, { durum, neden, yenidenDenendi: sonuclar.current.get(cid)?.yenidenDenendi ?? false });
    };
    // Sonuç olayı kayıt kuyruktan düştükten sonra gelir; liste o an yenilenir, son satır "Kesinleşiyor"da kalmaz.
    const sonucOlayi = (e: Event) => {
      const s = kayitSonucu((e as CustomEvent).detail);
      if (s) yaz(s.cid, s.sonuc, s.neden);
      yenile();
    };
    // Gecikmeli ret ($tmiRet) kesinleşmiş görünen sayımı da "reddedildi" yapar; kuyruktaki karar bekleyen kayıt kendi durumunu korur.
    const retOlayi = (e: Event) => {
      const r = (e as CustomEvent<{ cid?: unknown; msg?: unknown } | null>).detail;
      if (typeof r?.cid === 'string') yaz(r.cid, 'reddedildi', typeof r.msg === 'string' && r.msg !== '' ? r.msg : null);
      yenile();
    };
    const yazildiOlayi = (e: Event) => {
      const c = (e as CustomEvent<{ cid?: unknown } | null>).detail?.cid;
      if (typeof c === 'string') yaz(c, 'kesin', null);
      yenile();
    };
    window.addEventListener(KUYRUK_BITTI_OLAYI, yenile);
    window.addEventListener(KAYIT_SONUCU_OLAYI, sonucOlayi);
    window.addEventListener('arkon-rejected', retOlayi);
    window.addEventListener(SAYIM_YENIDEN_YAZILDI_OLAYI, yazildiOlayi);
    return () => {
      window.removeEventListener(KUYRUK_BITTI_OLAYI, yenile);
      window.removeEventListener(KAYIT_SONUCU_OLAYI, sonucOlayi);
      window.removeEventListener('arkon-rejected', retOlayi);
      window.removeEventListener(SAYIM_YENIDEN_YAZILDI_OLAYI, yazildiOlayi);
    };
  }, [yenile]);
  // Reddedilen sayım sunucudaki kayıt kimliğiyle bir kez yeniden denenir (yenidenDenenir kuralı, 3167 b). false: sonuç bilinmez, hak yanmaz.
  const reddedileniDene = useCallback(async (k: Bekleyen): Promise<boolean> => {
    const cid = kayitKimligi(k);
    if (cid === null || k.durum !== 'reddedildi' || !k.yenidenDenenir) return false;
    const s = await depo.Log.reddedilenSayimiDene(k.satir);
    if (s === null) return false;
    const eski = sonuclar.current.get(cid);
    sonuclar.current.set(cid, { durum: s.yazildi ? 'kesin' : 'reddedildi', neden: s.yazildi ? null : s.neden ?? eski?.neden ?? null, yenidenDenendi: true });
    yenile();
    return true;
  }, [depo, yenile]);
  return { liste, kuyruk, kopuk: sunucuda && !d.online, yenile, reddedileniDene };
}

const DURUMLAR: Record<Bekleyen['durum'], { ad: string; simge: SimgeAdi; ton: string }> = {
  kesin: { ad: 'Kesinleşti', simge: 'check', ton: 'kesin' },
  bekliyor: { ad: 'Bekliyor', simge: 'clock', ton: 'bekliyor' },
  gonderiliyor: { ad: 'Kesinleşiyor', simge: 'rotate', ton: 'gonderiliyor' },
  karar: { ad: 'Karar bekliyor', simge: 'alert', ton: 'karar' },
  reddedildi: { ad: 'Reddedildi', simge: 'x', ton: 'reddedildi' },
  vazgecildi: { ad: 'Vazgeçildi', simge: 'x', ton: 'vazgecildi' },
  duzeltildi: { ad: 'Düzeltildi', simge: 'edit', ton: 'kesin' },
};

const saatMetni = (t: number | null) => (t === null ? '' : new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }));

function Satir({ k, coz }: { k: Bekleyen; coz: (k: Bekleyen, y: CozumYolu, adet?: number) => Promise<void> }) {
  const [duzelt, duzeltYaz] = useState<number | null>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const yollar = cozumYollari(k);
  const ipucu = yolIpucu(k);
  const durum = DURUMLAR[k.durum];
  const yap = (y: CozumYolu, adet?: number) => {
    mesgulYaz(true);
    void coz(k, y, adet).finally(() => { mesgulYaz(false); duzeltYaz(null); });
  };
  const is = typeof k.satir['orderNo'] === 'string' ? k.satir['orderNo'] : '';
  const delta = typeof k.satir['delta'] === 'number' ? Math.abs(k.satir['delta']) : 1;
  return (
    <li className="tc-bk-satir" data-ton={durum.ton}>
      <div className="tc-bk-satir-ust">
        <b>{islemAdi(k)}</b>
        <span className="tc-bk-soluk">{[is, saatMetni(k.zaman)].filter(Boolean).join(' · ')}</span>
        <span className="tc-bk-isaret"><Simge ad={durum.simge} boyut="k" /><span>{durum.ad}</span></span>
      </div>
      {/* 4049 a: bağlantı gelince kurala takılan kayıt "Karar bekliyor" kalır (3154 a, 3158 a); satır reddedildiğini nedeniyle söyler. */}
      {(k.durum === 'karar' || k.durum === 'reddedildi') && k.neden ? <p className="tc-bk-neden"><Simge ad="alert" boyut="k" />{k.durum === 'karar' ? `Reddedildi · ${k.neden}` : k.neden}</p> : null}
      {ipucu ? <p className="tc-bk-soluk">{ipucu}</p> : null}
      {k.durum === 'karar' && duzelt !== null ? (
        <div className="tc-bk-duzelt">
          <label>Gönderilecek adet <input type="number" inputMode="numeric" min={0} value={duzelt} onChange={(e) => duzeltYaz(Math.max(0, Math.trunc(Number(e.target.value)) || 0))} /></label>
          <Dugme tur="birincil" simge="check" yukleniyor={mesgul} onClick={() => yap('duzelt', duzelt)}>Gönder</Dugme>
          <Dugme tur="ikincil" disabled={mesgul} onClick={() => duzeltYaz(null)}>Vazgeç</Dugme>
        </div>
      ) : yollar.length > 0 ? (
        <div className="tc-bk-yollar">
          {yollar.includes('yeniden') ? <Dugme tur="birincil" simge="rotate" yukleniyor={mesgul} onClick={() => yap('yeniden')}>Yeniden dene</Dugme> : null}
          {yollar.includes('duzelt') ? <Dugme tur={yollar.includes('yeniden') ? 'ikincil' : 'birincil'} simge="edit" disabled={mesgul} onClick={() => duzeltYaz(delta)}>Düzelterek gönder</Dugme> : null}
          {yollar.includes('vazgec') ? <Dugme tur="ikincil" simge="x" disabled={mesgul} onClick={() => yap('vazgec')}>Vazgeç</Dugme> : null}
        </div>
      ) : null}
    </li>
  );
}

// Terminaldeki pencere: bu cihazda bu kişinin bekleyen ve karar bekleyen işlemleri.
export function BekleyenPenceresi({ acik, kapat, liste, kopuk, coz }: {
  acik: boolean; kapat: () => void; liste: readonly Bekleyen[]; kopuk: boolean; coz: (k: Bekleyen, y: CozumYolu, adet?: number) => Promise<void>;
}) {
  const s = bekleyenSayilari(liste);
  const gorunen = liste.filter((x) => x.durum !== 'vazgecildi' && x.durum !== 'duzeltildi').slice().reverse();
  return (
    <Pencere acik={acik} kapat={kapat} baslik="Bekleyen işlemlerim" tur="yan">
      <p className="tc-bk-ozet">
        {kopuk ? <><Simge ad="clock" boyut="k" /> Bağlantı yok. Yaptıklarınız bu cihazda tutuluyor; bağlantı gelince sistem kurallarla kesinleştirir. Yeniden girmeyin.</>
          : s.karar + s.reddedildi > 0 ? <><Simge ad="alert" boyut="k" /> {kesinlesmeOzeti(s)}.</>
            : s.bekliyor > 0 ? <><Simge ad="rotate" boyut="k" /> Bağlantı geldi, işlemler kesinleşiyor.</>
              : <><Simge ad="check" boyut="k" /> Bütün işlemler kesinleşti.</>}
      </p>
      <p className="tc-bk-soluk">Bekleyen işlem stoğa, panolara ve raporlara girmez; yalnız burada görünür.</p>
      {gorunen.length === 0 ? <p className="tc-bk-soluk">Bekleyen işlem yok.</p>
        : <ol className="tc-bk-liste">{gorunen.map((k) => <Satir key={String(k.anahtar)} k={k} coz={coz} />)}</ol>}
    </Pencere>
  );
}

// Sayacın üstünde tek çip (3158 a): yalnız bekleyen, karar bekleyen ya da bu oturumda reddedilen işlem varken görünür.
// Ret, bekleyen gönderimden önce gelir (4049): operatör sayımın kaydedilmediğini hemen görür.
// 4152: genişte çipin yerine üstteki Bildirimler satırında aynı ileti (öncelik çipinkidir: karar, ret, bekleyen).
export function bekleyenBildirimi(liste: readonly Bekleyen[], kopuk: boolean, ac: () => void): TerminalUyarisi | null {
  const s = bekleyenSayilari(liste);
  if (s.karar > 0) return { anahtar: 'bekleyen', simge: 'alert', metin: `${String(s.karar)} işlem karar bekliyor`, ton: 'durdu', ac };
  if (s.reddedildi > 0) return { anahtar: 'bekleyen', simge: 'x', metin: `${String(s.reddedildi)} işlem reddedildi`, ton: 'durdu', ac };
  if (!cipGorunur(s)) return null;
  return { anahtar: 'bekleyen', simge: kopuk ? 'clock' : 'rotate', metin: kopuk ? `${String(s.bekliyor)} işlem bekliyor` : `Kesinleşiyor · ${String(s.bekliyor)}`, ton: kopuk ? 'durakli' : 'sirada', ac };
}

export function SayacCipi({ liste, kopuk, ac, kisa = false }: { liste: readonly Bekleyen[]; kopuk: boolean; ac: () => void; kisa?: boolean }) {
  const s = bekleyenSayilari(liste);
  if (s.karar > 0) {
    return (
      <button type="button" className="tc-bk-cip" data-ton="karar" onClick={ac} aria-label={`${String(s.karar)} işlem karar bekliyor`}>
        <Simge ad="alert" boyut="k" /><b>{kisa ? `${String(s.karar)} karar` : `${String(s.karar)} işlem karar bekliyor`}</b>{kisa ? null : <span>Aç ›</span>}
      </button>
    );
  }
  if (s.reddedildi > 0) {
    return (
      <button type="button" className="tc-bk-cip" data-ton="reddedildi" onClick={ac} aria-label={`${String(s.reddedildi)} işlem reddedildi`}>
        <Simge ad="x" boyut="k" /><b>{kisa ? `${String(s.reddedildi)} ret` : `${String(s.reddedildi)} işlem reddedildi`}</b>{kisa ? null : <span>Aç ›</span>}
      </button>
    );
  }
  if (!cipGorunur(s)) return null;
  return (
    <button type="button" className="tc-bk-cip" data-ton={kopuk ? 'bekliyor' : 'gonderiliyor'} onClick={ac} aria-label={`${String(s.bekliyor)} işlem bekliyor`}>
      <Simge ad={kopuk ? 'clock' : 'rotate'} boyut="k" />
      <b>{kisa ? `${String(s.bekliyor)} bekliyor` : kopuk ? `${String(s.bekliyor)} işlem bekliyor` : `Kesinleşiyor · ${String(s.bekliyor)}`}</b>
      {kisa ? null : <span>Liste ›</span>}
    </button>
  );
}
