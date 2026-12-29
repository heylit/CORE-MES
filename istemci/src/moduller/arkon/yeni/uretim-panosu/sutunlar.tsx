import type { ReactNode } from 'react';
import type { UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { Dugme, Ilerleme, Rozet, Simge, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { sureMetni } from '../../../../../../arkon/web/src/data/anomali.ts';
import { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';
import { CIZIMSIZ_GITTI, IS_DURUMU_ADI, type IsDurumu } from '../hazirlik/kurallar.ts';
import { maddeSekmesi, type PaketSekmesi } from '../hazirlik/HazirlikOzeti.ts';
import { KAYNAK_BEKLIYOR } from '../hazirlik/toplu.ts';
import { baslamadi, bolunmezSure, dikkatAcikMi, dikkatKapali, dikkatMetni, EYLEM_ADI, gecenSure, hazirlikMetni, isinDurumu, oranDisi, planliDurusu, sapmaMetni, satirEylemi, ustBilgisi, yapilanDegeri, yapilanYok, yuzde, type Bakis, type Eylem, type EylemYetkisi, type Gun, type HedefSayisi, type Kutu, type Satir, type Ton, type Ust, type YerBilgisi } from './kurallar.ts';
import { gonderilir } from './secim.ts';

// 4714: tablonun sütunları. Her bilgi tek sütundur; kapalı bölümün sütunu diziye girmez (aramada ve CSV'de de yoktur). Makine bilgisi başlık
// satırında yazılır, süzgeç ve CSV iş satırında da makinenin değerini okur.
export type Kume = 'gonderme' | 'ozet' | 'plan' | 'hazirlik' | 'sapma' | 'bakim' | 'hepsi';
export const KUME_ADI: Readonly<Record<Kume, string>> = { gonderme: 'İş ve gönderme', ozet: 'Özet', plan: 'Plan', hazirlik: 'Hazırlık', sapma: 'Hedef ve sapma', bakim: 'Bakım', hepsi: 'Bütün sütunlar' };
const KUME: Readonly<Record<Exclude<Kume, 'hepsi'>, readonly string[]>> = {
  gonderme: ['ad', 'gonderme', 'durum', 'parca', 'makinesi', 'istasyon', 'kisi', 'termin', 'adet', 'islem'],
  ozet: ['ad', 'durum', 'dikkat', 'parca', 'hedef', 'yapilan', 'fark', 'hazirlik', 'islem'],
  plan: ['ad', 'durum', 'acil', 'parcaNo', 'parca', 'op', 'istasyon', 'kisi', 'baslar', 'biter', 'termin', 'adet', 'hatali', 'vardiya', 'durus', 'islem'],
  hazirlik: ['ad', 'durum', 'isDurumu', 'gonderme', 'acikNot', 'madde', 'kontrolPlani', 'ilkParca', 'paket', 'islem'],
  sapma: ['ad', 'durum', 'sure', 'neden', 'hedef', 'yapilan', 'fark', 'bugunHatali', 'oee', 'sapma', 'olay', 'islem'],
  bakim: ['ad', 'durum', 'sure', 'neden', 'cagri', 'ariza', 'bakim', 'durus', 'oee', 'islem'],
};
export const kumeler = (c: UretimPanosuCevabi): Kume[] => (Object.keys(KUME_ADI) as Kume[]).filter((k) => (k === 'hazirlik' || k === 'gonderme' ? c.hazirlik !== null : k === 'bakim' ? c.bakim !== null : k === 'sapma' ? c.sapma !== null || c.hedef !== null : true));
// Uzun ad bu kümede sütunu itmez, alt satıra iner: gönderme ve iş bilgisi yana kaydırmadan okunsun.
const KIRILAN = new Set(['ad', 'parca', 'makinesi', 'istasyon', 'kisi']);
export const kumeSutunlari = (l: readonly Sutun<Satir>[], kume: Kume): Sutun<Satir>[] =>
  (kume === 'hepsi' ? l.filter((s) => s.anahtar !== 'dikkat' && s.anahtar !== 'hazirlik') : KUME[kume].flatMap((k) => l.filter((s) => s.anahtar === k || (k === 'madde' && s.anahtar.startsWith('madde-')))))
    .map((s) => (kume === 'gonderme' && KIRILAN.has(s.anahtar) ? { ...s, kirilmaz: false, hucre: (x: Satir) => <span className="tc-up-kir">{s.hucre(x)}</span> } : s));

export const DURUM: Readonly<Record<string, { ad: string; ton: RozetTonu }>> = {
  ariza: { ad: 'Arıza', ton: 'hata' }, calisiyor: { ad: 'Çalışıyor', ton: 'tamam' }, 'planli-durus': { ad: 'Planlı duruş', ton: 'bilgi' }, bakim: { ad: 'Bakımda', ton: 'hata' },
  durdu: { ad: 'Durdu', ton: 'hata' }, durakli: { ad: 'Duraklı', ton: 'uyari' }, kayitsiz: { ad: 'Kayıtsız çalışıyor', ton: 'uyari' }, 'vardiya-disi': { ad: 'Vardiya dışı', ton: 'pasif' },
  'is-yok': { ad: 'Açık iş yok', ton: 'pasif' }, bekliyor: { ad: 'Bekliyor', ton: 'pasif' }, tamam: { ad: 'Bitti', ton: 'tamam' },
};
export const HAL: Readonly<Record<string, { ad: string; ton: Ton; simge: SimgeAdi | null }>> = {
  tamam: { ad: 'Tamam', ton: 'run', simge: 'check' }, eksik: { ad: 'Eksik', ton: 'stop', simge: 'x' }, uyari: { ad: 'Uyarı', ton: 'hold', simge: 'alert' },
  muaf: { ad: 'Muaf', ton: 'idle', simge: 'lock' }, bilinmiyor: { ad: 'Bilinmiyor', ton: 'idle', simge: 'help' }, gerekmez: { ad: 'Gerekmez', ton: 'idle', simge: null },
};
export const PAKET: Readonly<Record<string, string>> = { draft: 'Taslak', review: 'Onayda', published: 'Terminalde', done: 'Bitti' };
const IS_DURUMU_TONU: Readonly<Record<IsDurumu, RozetTonu>> = { hazirlanacak: 'pasif', eksik: 'hata', uyarili: 'uyari', hazir: 'tamam', terminalde: 'bilgi', biten: 'tamam' };
const GONDERILECEK = { degisti: 'Paket gönderildikten sonra değişti; terminalde eski sürüm var.', cizimsiz: CIZIMSIZ_GITTI } as const;
const ILK_PARCA: Readonly<Record<string, { ad: string; ton: Ton }>> = { bekliyor: { ad: 'Bekliyor', ton: 'hold' }, onay: { ad: 'Onaylandı', ton: 'run' }, ret: { ad: 'Reddedildi', ton: 'stop' } };
const SIMGE: Readonly<Partial<Record<Ton, SimgeAdi>>> = { stop: 'alert', hold: 'alert', run: 'check' };

// Bilgi o satırın değilse hücre boş durur; "—" yalnız olması gereken ama olmayan bilgidir.
const BOS = <span className="tc-up-bos" />;
const YOK = <span className="tc-up-yok">—</span>;
export function Hal({ ton, simge, children }: { ton: Ton; simge?: SimgeAdi | null; children: ReactNode }) {
  const s = simge === undefined ? SIMGE[ton] : simge;
  return <span className="tc-up-hal" data-ton={ton}>{s ? <Simge ad={s} boyut="k" /> : null}<span>{children}</span></span>;
}
export const ekipAdi = (k: string): string => CAGRI_EKIPLERI.find((x) => x.k === k)?.l ?? k;
export const gunSaat = (iso: string | null): string | null => (iso === null ? null : new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
export const durumu = (s: Pick<Satir, 'is' | 'ust'>): string | null => (s.is !== null ? s.is.durum : s.ust.durum?.durum ?? null);
export const seritTonu = (s: Satir): RozetTonu | null => { const d = durumu(s); return d === null ? null : DURUM[d]!.ton; };

// Nedeni girilmemiş plansız duruş boş bırakılmaz.
export const NEDENSIZ = 'Neden girilmedi';
export const durusNedeni = (s: Pick<Satir, 'ust'>): string | null => s.ust.durum?.neden ?? (s.ust.durum?.durum === 'durdu' ? NEDENSIZ : null);
// Başlayan işin kesin hedefi plandakinden farklıysa yazılır; hedef yoksa nedeni.
export const hedefNotu = (h: HedefSayisi): string | null => (h.kesin !== null && h.kesin !== h.planlanan ? `kesin ${h.kesin.toLocaleString('tr-TR')}` : h.planlanan === null ? h.neden : null);
// "08:00–17:00 · 8 sa 30 dk net · %80 dolu"; vardiyası olmayan kaynakta nedeni.
export const vardiyaMetni = (k: Ust['kaynak']): string | null => (k === null ? null : k.vardiya === null ? k.neden
  : [k.vardiya, k.vardiyaDk === null ? null : `${sureMetni(k.vardiyaDk)} net`, k.doluluk === null ? null : `%${String(Math.round(k.doluluk))} dolu`].filter(Boolean).join(' · '));

// paketAc: eksik ya da uyarılı maddenin ve açık notun hücresi, paketi ilgili sekmesinde açar.
export interface IslemOlayi { yetki: EylemYetkisi; yap: (e: Eylem, s: Satir) => void; paketAc?: (sekme: PaketSekmesi, s: Satir) => void }
export function sutunlariKur(c: UretimPanosuCevabi, bakis: Bakis, simdi: number, gun: Gun = 'bugun', islem: IslemOlayi | null = null, kutu: Kutu | null = null): Sutun<Satir>[] {
  type Deger = string | number | null | undefined;
  const metin = (anahtar: string, baslik: string, d: (s: Satir) => Deger, ek: Partial<Sutun<Satir>> = {}): Sutun<Satir> =>
    ({ anahtar, baslik, kirilmaz: true, sirala: true, csv: (s) => d(s) ?? '', hucre: (s) => d(s) ?? YOK, ...ek });
  // Yalnız işte olan bilgi: başlık satırı boş kalır.
  const iste = (anahtar: string, baslik: string, d: (i: NonNullable<Satir['is']>, s: Satir) => Deger, ek: Partial<Sutun<Satir>> = {}): Sutun<Satir> =>
    metin(anahtar, baslik, (s) => (s.is === null ? null : d(s.is, s)), { hucre: (s) => (s.is === null ? BOS : d(s.is, s) ?? YOK), ...ek });
  // Yalnız makinede (ya da makinesiz istasyonda) olan bilgi: iş satırında yazılmaz, süzgeç ve CSV makinenin değerini okur.
  const makinede = (anahtar: string, baslik: string, d: (b: YerBilgisi, s: Satir) => Deger, gorunum?: (metni: string, b: YerBilgisi, s: Satir) => ReactNode, ek: Partial<Sutun<Satir>> = {}): Sutun<Satir> => {
    const oku = (s: Satir): Deger => { const b = ustBilgisi(c, s.ust); return b === null ? null : d(b, s); };
    return metin(anahtar, baslik, oku, {
      hucre: (s) => { if (s.is !== null) return BOS; const v = oku(s); return v == null || v === '' ? YOK : gorunum ? gorunum(String(v), ustBilgisi(c, s.ust)!, s) : v; }, ...ek,
    });
  };
  const dikkat = (s: Satir) => dikkatMetni(c, s, HAZIRLIK_MADDE_BILGISI, simdi, ekipAdi, kutu);
  // Hiçbir işte gerekmeyen madde sütun açmaz.
  const maddeler = c.hazirlik === null ? [] : [...new Set(c.hazirlik.isler.flatMap((h) => h.maddeler.filter((m) => m.hal !== 'gerekmez').map((m) => m.madde)))]
    .sort((a, b) => MADDE_SIRASI.indexOf(a) - MADDE_SIRASI.indexOf(b));
  const calisanIs = (s: Satir) => s.is ?? s.ust.isler.find((i) => i.isEmriId === s.ust.durum?.isEmriId) ?? null;
  return [
    {
      anahtar: 'ad', baslik: bakis === 'emir' ? 'Emir / iş' : bakis === 'kisi' ? 'Kişi / iş' : 'Makine / iş', sabit: 'sol', kirilmaz: true, sirala: true,
      csv: (s) => (s.is === null ? s.ust.kod : `${s.ust.kod} ${s.is.emirNo} OP ${String(s.is.opNo)}`), suzgecMetni: (s) => `${s.ust.kod} ${s.ust.ad} ${s.is === null ? '' : `${s.is.emirNo} OP ${String(s.is.opNo)}`}`,
      hucre: (s) => (s.is === null
        ? <span className="tc-up-ad"><b>{s.ust.kod}</b>{s.ust.ad ? <small>{s.ust.ad}</small> : null}</span>
        : (
          <span className="tc-up-ad" data-is="">
            <span className="tc-up-mono">{bakis === 'emir' ? `OP ${String(s.is.opNo)} · ${s.is.opAd}` : <><i>{s.no}</i>{s.is.emirNo}</>}</span>
            <small>{bakis === 'emir' ? yeri(c, s) : `OP ${String(s.is.opNo)} · ${bakis === 'kisi' ? yeri(c, s) : s.is.opAd}`}</small>
          </span>
        )),
    },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, sirala: true, kartRozet: true, csv: (s) => { const d = durumu(s); return d === null ? '' : DURUM[d]!.ad; }, hucre: (s) => { const d = durumu(s); return d === null ? BOS : <Rozet ton={DURUM[d]!.ton}>{DURUM[d]!.ad}</Rozet>; } },
    ...(dikkatAcikMi(c, bakis) ? [
      metin('dikkat', 'Dikkat', (s) => dikkat(s)?.metin ?? dikkatKapali(c, s), {
        kartta: true, kirilmaz: false,
        hucre: (s) => { const d = dikkat(s); const kapali = d === null ? dikkatKapali(c, s) : null; return d !== null ? <span className="tc-up-dikkat"><Hal ton={d.ton}>{bolunmezSure(d.metin)}</Hal></span> : kapali === null ? YOK : <span className="tc-up-dikkat tc-up-yetki">{kapali}</span>; },
      }),
    ] : []),
    ...(c.makine === null ? [] : [
      metin('sure', 'Süre', (s) => (s.is === null ? gecenSure(s.ust.durum?.beri ?? null, simdi) : null), { hizala: 'sag', hucre: (s) => (s.is === null ? gecenSure(s.ust.durum?.beri ?? null, simdi) ?? YOK : BOS) }),
      metin('neden', 'Neden', (s) => (s.is === null ? durusNedeni(s) : s.is.bekleme), {
        hucre: (s) => { const n = s.is === null ? durusNedeni(s) : s.is.bekleme; return n == null ? YOK : n === NEDENSIZ ? <Hal ton="hold">{n}</Hal> : n; },
      }),
    ]),
    // Acil iş yoksa sütun açılmaz.
    ...(c.isler.some((x) => x.acil) ? [iste('acil', 'Öncelik', (x) => (x.acil ? 'Acil' : null), { hucre: (s) => (s.is?.acil ? <Hal ton="stop">Acil</Hal> : BOS) })] : []),
    iste('parcaNo', 'Parça no', (i) => i.parcaNo),
    metin('parca', 'Parça', (s) => calisanIs(s)?.parcaAd, { kartta: true, kirilmaz: false }),
    iste('op', 'Operasyon', (i) => i.opAd), iste('istasyon', 'İstasyon', (i) => i.istasyon),
    // Makine görünümünde makine, işin üstündeki başlık satırıdır.
    ...(bakis === 'makine' ? [] : [iste('makinesi', 'Makine', (_i, s) => makineAdlari(c, s))]),
    metin('kisi', 'Operatör', (s) => (s.is?.kisiler ?? s.ust.makine?.kisiler ?? []).map((k) => k.ad).join(', ') || null),
    iste('baslar', 'Başlar', (i) => gunSaat(i.baslar), { suzgecMetni: (s) => gunSaat(s.is?.baslar ?? null) }), iste('biter', 'Biter', (i) => gunSaat(i.biter)),
    iste('termin', 'Termin', (i) => (i.termin === null ? null : tarihMetni(i.termin)), {
      hucre: (s) => (s.is === null ? BOS : s.is.termin === null ? YOK : s.is.gecikecek ? <Hal ton="stop" simge="clock"><span title="Plan bitişi terminden sonra">{tarihMetni(s.is.termin)}</span></Hal> : tarihMetni(s.is.termin)),
    }),
    iste('adet', 'Biten / adet', (i) => `${String(i.biten)} / ${String(i.adet)}`, { hizala: 'sag' }),
    iste('hatali', 'Hatalı', (i) => i.hatali, { hizala: 'sag' }),
    ...(c.hedef === null ? [] : [
      metin('hedef', 'Hedef', (s) => s.hedef?.planlanan, {
        hizala: 'sag', kartta: true,
        hucre: (s) => {
          const h = s.hedef;
          const alt = h === null ? null : hedefNotu(h);
          return alt === null ? h?.planlanan ?? YOK : <span className="tc-up-hedef">{h!.planlanan ?? '—'}<small>{alt}</small></span>;
        },
      }),
      // Yarının yapılanı ve farkı yoktur; sıfır yazılmaz, sütun açılmaz.
      ...(gun === 'yarin' ? [] : [metin('yapilan', 'Yapılan', (s) => (s.hedef === null ? null : yapilanDegeri(s.hedef)), {
        hizala: 'sag', kartta: true,
        hucre: (s) => {
          const h = s.hedef;
          if (h === null) return YOK;
          const ek = oranDisi(h);
          if (h.planlanan === null && ek.length === 0) return h.yapilan;
          return <span className="tc-up-cubuklu">{yapilanYok(h) ? null : h.yapilan}{h.planlanan === null ? null : <Ilerleme deger={Math.max(0, h.yapilan)} en={Math.max(h.planlanan, 1)} etiket={`${String(h.yapilan)} / ${String(h.planlanan)}`} ton={(h.fark ?? 0) < 0 ? 'hata' : 'calisiyor'} ince />}{ek.map((x) => <small key={x}>{x}</small>)}</span>;
        },
      }),
      metin('fark', 'Plana göre', (s) => s.hedef?.fark, {
        hizala: 'sag', kartta: true,
        hucre: (s) => { const f = s.hedef?.fark ?? null; return f === null ? YOK : <span className="tc-up-hal" data-ton={f < 0 ? 'stop' : 'run'} title={f < 0 ? 'Bu saatte olması gerekenden geride' : 'Planda ya da önde'}>{f > 0 ? '+' : f < 0 ? '−' : ''}{Math.abs(f)}</span>; },
      })]),
    ]),
    ...(c.makine === null ? [] : [
      makinede('bugunHatali', 'Bugün hatalı', (_b, s) => s.ust.durum?.bugunHatali, undefined, { hizala: 'sag' }),
      makinede('oee', 'OEE', (b) => yuzde(b.oee?.oee), undefined, { hizala: 'sag' }),
    ]),
    ...(c.hazirlik === null ? [] : [
      // Payı eksik iş "gönderildi" diye arayınca çıkmasın diye süzgeçte "pay gitti" geçer.
      iste('gonderme', 'Gönderme', (_i, s) => { const g = gonderme(s); return g === null ? null : [g.metin, ...g.alt].join(', '); }, {
        kartta: true, suzgecMetni: (s) => { const g = gonderme(s); return g === null ? null : [gonderilir(s) ? 'Gönderilecek' : g.hal === 'gonderildi' ? 'Gönderildi' : '', g.metin.replace('pay gönderildi', 'pay gitti'), ...g.alt].filter(Boolean).join(' '); },
        hucre: (s) => { const g = gonderme(s); return s.is === null ? BOS : g === null ? YOK : <GondermeHucresi g={g} />; },
      }),
      metin('hazirlik', 'Hazırlık', (s) => hazirlikMetni(c, s)?.metin, {
        kartta: true,
        hucre: (s) => { const h = hazirlikMetni(c, s); if (h === null) return YOK; return s.hazirlik === null || s.hazirlik.gerekli === 0 ? <Hal ton={h.ton}>{h.metin}</Hal>
          : <span className="tc-up-cubuklu"><span>{h.metin}</span><Ilerleme deger={s.hazirlik.tamam} en={Math.max(s.hazirlik.gerekli, 1)} etiket="Hazır madde" ton={h.ton === 'stop' ? 'hata' : h.ton === 'hold' ? 'uyari' : 'calisiyor'} ince /></span>; },
      }),
      metin('isDurumu', 'Hazırlık', (s) => { const d = rozeti(c, s); return d === null ? null : [IS_DURUMU_ADI[d], hazirlikAlti(c, s, d), hazirlikNotu(s, d), planNotu(s)].filter(Boolean).join(', '); }, {
        kartta: true, suzgecMetni: (s) => { const d = rozeti(c, s); return d === null ? null : IS_DURUMU_ADI[d]; },
        hucre: (s) => { const d = rozeti(c, s), h = hazirlikMetni(c, s); if (h === null) return YOK; return d === null ? <Hal ton={h.ton}>{h.metin}</Hal> : <span className="tc-up-hazirlik"><Rozet ton={IS_DURUMU_TONU[d]}>{IS_DURUMU_ADI[d]}</Rozet>{hazirlikAlti(c, s, d) === null ? null : <small>{h.metin}</small>}{hazirlikNotu(s, d) === null ? null : <small data-ton={s.hazirlik!.eksik > 0 ? 'stop' : 'hold'}>{hazirlikNotu(s, d)}</small>}{s.hazirlik?.gonderilecek == null ? null : <small data-ton="hold" title={GONDERILECEK[s.hazirlik.gonderilecek]}>{paketMetni(s.hazirlik)}</small>}{planNotu(s) === null ? null : <small>{planNotu(s)}</small>}</span>; },
      }),
      ...maddeler.map((m) => {
        const hal = (s: Satir) => { const h = s.hazirlik?.maddeler.find((x) => x.madde === m)?.hal; return h === undefined ? null : HAL[h]!; };
        return iste(`madde-${m}`, HAZIRLIK_MADDE_BILGISI[m].kisa, (_i, s) => hal(s)?.ad, { hucre: (s) => {
          const h = hal(s);
          if (s.is === null) return BOS;
          if (h === null) return YOK;
          const icerik = <Hal ton={h.ton} simge={h.simge}>{h.ad}</Hal>;
          if (islem?.paketAc === undefined || !islem.yetki.hazirlik || (h !== HAL['eksik'] && h !== HAL['uyari'])) return icerik;
          return <button type="button" className="tc-up-madde" aria-label={`${satirAdi(s)}: ${HAZIRLIK_MADDE_BILGISI[m].ad}, ${h.ad.toLocaleLowerCase('tr-TR')}, paketi aç`} title={`${HAZIRLIK_MADDE_BILGISI[m].ad}: paketi aç`} onClick={(o) => { o.stopPropagation(); islem.paketAc!(maddeSekmesi(m), s); }}>{icerik}</button>;
        } });
      }),
      iste('kontrolPlani', 'Kontrol planı', (_i, s) => (s.hazirlik?.kontrolPlani == null ? null : s.hazirlik.kontrolPlani === 'bagli' ? 'Bağlı' : 'Bağlı değil')),
      iste('ilkParca', 'İlk parça', (_i, s) => (s.hazirlik?.ilkParca == null ? null : ILK_PARCA[s.hazirlik.ilkParca]!.ad), {
        hucre: (s) => { const p = s.hazirlik?.ilkParca; return s.is === null ? BOS : p == null ? YOK : <Hal ton={ILK_PARCA[p]!.ton}>{ILK_PARCA[p]!.ad}</Hal>; },
      }),
      iste('paket', 'Paket', (_i, s) => paketMetni(s.hazirlik), {
        hucre: (s) => { const m = paketMetni(s.hazirlik), g = s.hazirlik?.gonderilecek ?? null; return s.is === null ? BOS : m === null ? YOK : g !== null ? <span title={GONDERILECEK[g]}><Hal ton="hold">{m}</Hal></span> : s.hazirlik!.eksikleGitti || s.hazirlik!.uyariylaGitti ? <Hal ton="hold">{m}</Hal> : m; },
      }),
      // Açık not yoksa sütun açılmaz.
      ...(c.hazirlik.isler.some((h) => h.acikNot > 0) ? [iste('acikNot', 'Resim notu', (_i, s) => notMetni(s.hazirlik), {
        kartta: true,
        hucre: (s) => {
          const m = notMetni(s.hazirlik);
          if (s.is === null || m === null) return BOS;
          const icerik = <Hal ton="hold">{m}</Hal>;
          return islem?.paketAc === undefined || !islem.yetki.hazirlik ? icerik
            : <button type="button" className="tc-up-madde" aria-label={`${satirAdi(s)}: ${m} operatör notu, paketi aç`} title="Operatörün resme yazdığı not: paketi aç" onClick={(o) => { o.stopPropagation(); islem.paketAc!('docs', s); }}>{icerik}</button>;
        },
      })] : []),
    ]),
    ...(c.sapma === null ? [] : [
      iste('sapma', 'Sapma', (_i, s) => (s.sapma === null ? null : sapmaMetni(s.sapma)), { hucre: (s) => (s.is === null ? BOS : s.sapma === null ? YOK : <Hal ton="stop">{sapmaMetni(s.sapma)}</Hal>) }),
      iste('olay', 'Açık olay', (_i, s) => s.sapma?.olay, { hizala: 'sag' }),
    ]),
    ...(c.makine === null ? [] : [makinede('cagri', 'Açık çağrı', (b) => b.cagrilar.map((x) => `${ekipAdi(x.ekip)} ${gecenSure(x.acilis, simdi) ?? ''}${x.yukseltildi ? ', yükseltildi' : x.ustlenildi ? ', üstlenildi' : ''}`).join(' · '), (m, b) => <Hal ton={b.cagrilar.some((x) => x.yukseltildi) ? 'stop' : 'hold'} simge="bell">{m}</Hal>)]),
    ...(c.bakim === null ? [] : [
      makinede('ariza', 'Arıza', (b) => b.arizalar.map((a) => [a.baslik || 'Arıza', gecenSure(a.acilis, simdi)].filter(Boolean).join(' ')).join(' · '), (m) => <Hal ton="stop" simge="wrench">{m}</Hal>),
      makinede('bakim', 'Sonraki bakım', (b) => (b.bakim === null ? null : b.bakim.kalanGun === null ? 'Hiç yapılmadı' : b.bakim.durum === 'gecikti' ? `${String(Math.max(0, -b.bakim.kalanGun))} gün gecikti` : `${String(b.bakim.kalanGun)} gün sonra`),
        (m, b) => <Hal ton={b.bakim?.durum === 'gecikti' ? 'stop' : b.bakim?.durum === 'yaklasti' ? 'hold' : 'idle'} simge={null}>{m}</Hal>),
    ]),
    ...(c.hedef === null || bakis === 'emir' ? [] : [metin('vardiya', 'Vardiya', (s) => vardiyaMetni(s.ust.kaynak), { hucre: (s) => (s.is === null ? vardiyaMetni(s.ust.kaynak) ?? YOK : BOS) })]),
    ...(c.makine === null ? [] : [makinede('durus', 'Planlı duruş', (_b, s) => { const d = planliDurusu(s.ust); return d ? `${d.baslik} ${gunSaat(d.baslangic) ?? ''}` : null; })]),
    // Hiçbir satırda yapılacak işlem yoksa sütun açılmaz.
    ...(islem === null || !(Object.values(islem.yetki).some(Boolean)) ? [] : [{
      anahtar: 'islem', baslik: 'İşlem', sabit: 'sag' as const, eylem: true, csv: false as const, kirilmaz: true,
      hucre: (s: Satir) => { const e = satirEylemi(c, s, islem.yetki); return e === null ? BOS : <Dugme className="tc-up-eylem" title={EYLEM_ADI[e].tam} aria-label={`${EYLEM_ADI[e].tam}: ${satirAdi(s)}`} onClick={(o) => { o.stopPropagation(); islem.yap(e, s); }}>{EYLEM_ADI[e].kisa}</Dugme>; },
    }]),
  ];
}
// Hazırlık yazısı olmayan işin (fason, gönderilmeden başlamış) rozeti de yoktur; ekran, süzgeç ve CSV aynı şeyi söyler.
const rozeti = (c: UretimPanosuCevabi, s: Satir): IsDurumu | null => (hazirlikMetni(c, s) === null ? null : isinDurumu(s));
// Terminaldeki sürüm eskiyse o yazılır: gönderilmesi gereken iş "Terminalde" diye okunmasın.
export const paketMetni = (h: Satir['hazirlik']): string | null => (h?.paket == null && h?.gonderilecek == null ? null
  : h.gonderilecek !== null ? 'Değişti, gönderilmedi' : h.eksikleGitti ? 'Eksikle gönderildi' : h.uyariylaGitti ? 'Uyarıyla gönderildi' : h.paket === null ? null : PAKET[h.paket] ?? null);
const notMetni = (h: Satir['hazirlik']): string | null => (h == null || h.acikNot === 0 ? null : `${String(h.acikNot)} açık`);
// Hazırlık plandan önce başlayabilir; canlı planda olmayan bekleyen iş söylenir.
const planNotu = (s: Pick<Satir, 'is' | 'hazirlik'>): string | null => (s.is !== null && baslamadi(s.is) && s.hazirlik?.planlanmadi ? 'Planlanmadı' : null);
const yeri = (c: UretimPanosuCevabi, s: Pick<Satir, 'is'>): string => makineAdlari(c, s) ?? s.is?.istasyon ?? KAYNAK_BEKLIYOR;
// Rozet terminal durumunu söylerken eksik ya da uyarı görünmez kalmasın: dal "1 iş uyarılı" derken hangi iş olduğu hücreden okunur.
const hazirlikNotu = (s: Pick<Satir, 'hazirlik'>, d: IsDurumu): string | null => (s.hazirlik === null || d === 'eksik' || d === 'uyarili' ? null
  : s.hazirlik.eksik > 0 ? `${String(s.hazirlik.eksik)} eksik` : s.hazirlik.uyari > 0 ? `${String(s.hazirlik.uyari)} uyarı` : null);
// Gereken maddesi olmayan işte rozet zaten "Terminalde" ya da "Bitti" der, değişen paketi kendi satırı söyler; aynı söz iki kez yazılmaz.
const hazirlikAlti = (c: UretimPanosuCevabi, s: Satir, d: IsDurumu): string | null => {
  const m = hazirlikMetni(c, s)?.metin ?? null;
  return s.hazirlik?.gerekli === 0 && (m === IS_DURUMU_ADI[d] || s.hazirlik.gonderilecek !== null) ? null : m;
};
export const satirAdi = (s: Pick<Satir, 'is' | 'ust'>): string => (s.is === null ? s.ust.kod : `${s.is.emirNo} OP ${String(s.is.opNo)}`);
const MADDE_SIRASI = Object.keys(HAZIRLIK_MADDE_BILGISI);
export const makineAdlari = (c: UretimPanosuCevabi, s: Pick<Satir, 'is'>): string | null => (s.is?.makineler ?? []).map((id) => c.makineler.find((m) => m.id === id)?.kod).filter(Boolean).join(', ') || null;

// 5560: iş terminale gitti mi. Metin hâli, alt satır anın yanındaki kişiyi ya da bilinen eksiği yazar. Pencerenin nedeni tahmin edilmez:
// burada bilinen eksik yoksa yalnız "Gönderilmedi" yazar.
export interface Gonderme { hal: 'gonderildi' | 'gonderilecek' | 'acik' | 'yok'; metin: string; alt: string[] }
export function gonderme(s: Pick<Satir, 'is' | 'hazirlik'>): Gonderme | null {
  const h = s.hazirlik, g = h?.gonderim;
  if (s.is === null || h === null || g === undefined) return null;
  if (s.is.durum === 'tamam' || h.paket === 'done') return { hal: 'yok', metin: 'Bitti', alt: [] };
  if (h.terminaleGitmez === true) return { hal: 'yok', metin: 'Terminale gitmez', alt: [] };
  const an = gunSaat(g.an), son = an === null ? [] : [`son gönderim ${an}`];
  const acik = g.gonderilmedenAcik ? ['göndermeden de açık'] : [];
  if (g.giden > 0 && g.giden < g.toplam) return { hal: 'gonderilecek', metin: `${String(g.giden)}/${String(g.toplam)} pay gönderildi`, alt: [...(h.gonderilecek === null ? [] : ['giden pay değişti']), ...acik] };
  if (g.giden > 0) return h.gonderilecek !== null ? { hal: 'gonderilecek', metin: h.gonderilecek === 'degisti' ? 'Değişti' : 'Çizimsiz gitti', alt: son } : { hal: 'gonderildi', metin: an ?? 'Gönderildi', alt: g.kisi === null ? [] : [g.kisi] };
  if (g.gonderilmedenAcik) return { hal: 'acik', metin: 'Göndermeden açık', alt: [] };
  if (s.is.istasyonId === null) return { hal: 'yok', metin: 'İstasyon bekliyor', alt: [] };
  return { hal: 'gonderilecek', metin: 'Gönderilmedi', alt: [
    // Kaydı olmayan ya da bölünmüş paketin planı burada bilinmez.
    ...(h.paket === null || g.toplam > 1 ? [] : h.kontrolPlani === null ? ['Kontrol planı yok'] : h.kontrolPlani === 'bagsiz' ? ['Kalite Merkezi’ne bağlı değil'] : []),
    ...(h.planlanmadi ? ['Canlı planda değil'] : []), ...(h.eksik > 0 ? [`${String(h.eksik)} hazırlık eksiği`] : []),
  ] };
}
const GONDERME_TONU = { gonderildi: 'run', gonderilecek: 'hold', acik: 'idle', yok: 'idle' } as const;
const GONDERMEDEN_ACIK = 'Paketi gönderilmedi ama operatör başlatabilir: yayını elle onaylandı ya da gönderilmiş operasyona sonradan geldi.';
function GondermeHucresi({ g }: { g: Gonderme }) {
  const ek = g.alt.length > 1 ? ` +${String(g.alt.length - 1)}` : '';
  return (
    <span className="tc-up-gonderme" title={g.hal === 'acik' ? GONDERMEDEN_ACIK : g.alt.length > 1 ? g.alt.join(' · ') : undefined}>
      {g.hal === 'yok' ? <span className="tc-up-yetki">{g.metin}</span> : <Hal ton={GONDERME_TONU[g.hal]}>{g.metin}</Hal>}
      {g.alt.length === 0 ? null : <small>{g.alt[0]}{ek}</small>}
    </span>
  );
}
