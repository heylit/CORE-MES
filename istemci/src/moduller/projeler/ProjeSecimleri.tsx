import { useDeferredValue, useId, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { FirmaSecenekleriCevabi, SablonSecenekleriCevabi, SiparisProjeleriCevabi, SiparisSecenekleriCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { PROJE_KATEGORILERI, type ProjeKategorisi } from '#paylasilan/sozlesme/proje-kategorileri.ts';
import { AramaliAlan, Secim, Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { kisaFirmaAdi } from '../../ortak/veri/firma-adi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { tarihMetni } from './gosterim.ts';

export type SiparisSecenegi = SiparisSecenekleriCevabi['siparisler'][number];
export type FirmaSecenegi = FirmaSecenekleriCevabi['firmalar'][number];

// Sunucu ilk 20 eşleşmeyi verir; seçili kayıt aramanın dışında kalsa da listede durur. Cevabı bekleyen harfin eski sonucu
// gösterilmez: Enter onu seçerdi.
function useSunucuArama<K extends { id: number }>(yol: string, anahtar: (ara: string) => readonly unknown[], alan: (cevap: unknown) => readonly K[], secili: K | null) {
  const [ara, araYaz] = useState('');
  const gecikmeli = useDeferredValue(ara.trim());
  const sorgu = useQuery({ queryKey: anahtar(gecikmeli), queryFn: () => api.get(`${yol}?ara=${encodeURIComponent(gecikmeli)}`), placeholderData: keepPreviousData });
  const bekliyor = gecikmeli !== ara.trim() || sorgu.isPlaceholderData || sorgu.isPending;
  const gelen = sorgu.data === undefined ? [] : alan(sorgu.data);
  const uyanlar = new Set(bekliyor ? [] : gelen.map((x) => String(x.id)));
  return {
    araYaz, uyar: (d: string) => uyanlar.has(d), hata: sorgu.isError ? sorgu.error : null, ek: bekliyor && !sorgu.isError ? <p className="tc-ksecici-ipucu" role="status">Aranıyor…</p> : undefined,
    kayitlar: secili === null || gelen.some((x) => x.id === secili.id) ? gelen : [secili, ...gelen],
  };
}

// Firma finanstadır; seçiciyi bu modülün ucu besler.
export function MusteriSecimi({ secili, sec, hata, zorunlu }: { secili: FirmaSecenegi | null; sec: (firma: FirmaSecenegi | null) => void; hata?: string | undefined; zorunlu: boolean }) {
  const a = useSunucuArama<FirmaSecenegi>('/projeler/firma-secenekleri', anahtarlar.firmalar, (c) => (c as FirmaSecenekleriCevabi).firmalar, secili);
  return (
    <AramaliAlan
      etiket="Müşteri" zorunlu={zorunlu} deger={secili === null ? '' : String(secili.id)} bos={zorunlu ? undefined : 'Firma yok'} yerTutucu="Müşteri seçin" araYerTutucu="Firma adı ya da kodu" genis
      secenekler={a.kayitlar.map((f) => ({ deger: String(f.id), baslik: f.ad, alt: f.kod ?? undefined }))} araDegisti={a.araYaz} uyar={a.uyar} ek={a.ek}
      hata={hata ?? (a.hata === null ? undefined : hataIletisi(a.hata, 'Firmalar alınamadı'))}
      sec={(d) => { sec(a.kayitlar.find((f) => String(f.id) === d) ?? null); }}
    />
  );
}

const terminMetni = (t: string | null): string => (t === null ? 'termin yok' : `termin ${tarihMetni(t)}`);
const HAZIR_SIPARIS = 3;
// 4612 a: sipariş isteğe bağlıdır. Projesi açılmamış son siparişlerden termini en yakın olanlar tek dokunuşla, ötekiler aramayla seçilir.
export function SiparisSecimi({ secili, sec }: { secili: SiparisSecenegi | null; sec: (siparis: SiparisSecenegi | null) => void }) {
  const bagsiz = useQuery({ queryKey: anahtarlar.bagsizSiparisler, queryFn: () => api.get<SiparisSecenekleriCevabi>('/projeler/siparis-secenekleri?bagsiz=1') });
  const a = useSunucuArama<SiparisSecenegi>('/projeler/siparis-secenekleri', anahtarlar.siparisler, (c) => (c as SiparisSecenekleriCevabi).siparisler, secili);
  const hazir = [...(bagsiz.data?.siparisler ?? [])].sort((x, y) => (x.termin ?? '9').localeCompare(y.termin ?? '9')).slice(0, HAZIR_SIPARIS);
  return (
    <div className="tc-prj-siparisler">
      {/* Yerleri baştan ayrılır: cevap gelince form kayıp Kategori'ye basan siparişe basmasın. */}
      {bagsiz.isPending && <div role="group" aria-label="Siparişler geliyor" aria-busy="true">{Array.from({ length: HAZIR_SIPARIS }, (_, i) => <button key={i} type="button" disabled><Simge ad="box" /><span><b>…</b><small>…</small></span></button>)}</div>}
      {hazir.length > 0 && (
        <div role="group" aria-label="Projesi açılmamış siparişler">
          {hazir.map((s) => (
            <button key={s.id} type="button" title={s.firmaAd ?? undefined} aria-pressed={s.id === secili?.id} onClick={() => { sec(s.id === secili?.id ? null : s); }}>
              <Simge ad="box" /><span><b>{s.no}</b><small>{s.firmaAd === null ? 'Firma bilinmiyor' : kisaFirmaAdi(s.firmaAd)}</small></span><em>{terminMetni(s.termin)}</em>
            </button>
          ))}
        </div>
      )}
      <AramaliAlan
        etiket="Sipariş" deger={secili === null ? '' : String(secili.id)} bos="Siparişsiz" araYerTutucu="Sipariş no" genis
        secenekler={a.kayitlar.map((s) => ({ deger: String(s.id), baslik: s.no, alt: `${s.firmaAd ?? 'Firma bilinmiyor'} · ${terminMetni(s.termin)}` }))} araDegisti={a.araYaz} uyar={a.uyar} ek={a.ek}
        hata={a.hata === null ? undefined : hataIletisi(a.hata, 'Siparişler alınamadı')}
        sec={(d) => { sec(a.kayitlar.find((s) => String(s.id) === d) ?? null); }}
      />
      {secili !== null && <SiparisinProjeleri siparisId={String(secili.id)} />}
    </div>
  );
}

// Aynı siparişe ikinci proje açılabilir; işin iki projeye dağılmaması için var olanlar bağıyla gösterilir (PRO-3).
function SiparisinProjeleri({ siparisId }: { siparisId: string }) {
  const projeler = useQuery({
    queryKey: anahtarlar.siparisinProjeleri(siparisId),
    queryFn: () => api.get<SiparisProjeleriCevabi>(`/projeler/siparis/${siparisId}`),
  });
  const liste = projeler.data?.projeler ?? [];
  if (liste.length === 0) return null;
  return (
    <p className="tc-prj-uyari" role="status">
      {'Bu siparişin projesi var: '}
      {liste.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link to={`/projeler/${p.id}`}>{`${p.kod} ${p.ad}`}</Link></span>)}
      {'. Yine de yeni proje açabilirsiniz.'}
    </p>
  );
}

const KATEGORI_SIMGESI: Record<ProjeKategorisi, SimgeAdi> = {
  PRJ: 'users', SAT: 'chart', ARG: 'lab', URT: 'makine', GAR: 'wrench', YAT: 'building', IDR: 'clipboard-check', MUH: 'lira', IKA: 'user-plus', BLG: 'laptop', DIG: 'more',
};
const TELEFON = '(max-width: 767px)';
const medya = () => (typeof window.matchMedia === 'function' ? window.matchMedia(TELEFON) : null);
const useTelefon = (): boolean => useSyncExternalStore((d) => { const m = medya(); m?.addEventListener('change', d); return () => { m?.removeEventListener('change', d); }; }, () => medya()?.matches === true, () => false);

// 4613 a: on bir sabit kategori. Geniş ekranda hepsi görünür, tek dokunuşla seçilir; telefonda on bir düğme formu uzatırdı, açılır listedir.
export function KategoriSecimi({ deger, sec, hata }: { deger: ProjeKategorisi | ''; sec: (kategori: ProjeKategorisi | '') => void; hata?: string | undefined }) {
  const kimlik = useId(), telefon = useTelefon(), aciklama = PROJE_KATEGORILERI.find((k) => k.kod === deger)?.aciklama;
  if (telefon) {
    return (
      <Secim
        etiket="Kategori" required value={deger} bosSecenek="Kategori seçin" hata={hata} ipucu={aciklama}
        secenekler={PROJE_KATEGORILERI.map((k) => ({ deger: k.kod, baslik: `${k.kod} · ${k.ad}` }))} onChange={(e) => { sec(e.target.value as ProjeKategorisi | ''); }}
      />
    );
  }
  return (
    <div className="tc-prj-kategoriler" role="radiogroup" aria-label="Kategori" aria-required="true" aria-invalid={hata === undefined ? undefined : true} aria-describedby={`${kimlik}-alt`}>
      <p id={`${kimlik}-alt`} data-hata={hata === undefined ? undefined : ''}><b>Kategori <span className="tc-alan-zorunlu" aria-hidden="true">*</span></b> <span role={hata === undefined ? undefined : 'alert'}>{hata ?? aciklama ?? 'Siparişi yoksa seçin; proje kodunun öneki buradan gelir.'}</span></p>
      {PROJE_KATEGORILERI.map((k) => (
        <label key={k.kod} title={k.aciklama}>
          <input type="radio" name={kimlik} value={k.kod} checked={deger === k.kod} onChange={() => { sec(k.kod); }} />
          <Simge ad={KATEGORI_SIMGESI[k.kod]} /><span>{k.ad}</span><small>{k.kod}</small>
        </label>
      ))}
    </div>
  );
}

// 3458-2 a: seçilen şablon proje açılınca uygulanmaz; Görevleri dağıt ekranı onu seçili açar. Boş seçim varsayılan şablondur (varsa).
export const SABLONSUZ = 'yok';
export function useSablonlar(etkin: boolean) {
  const sorgu = useQuery({ queryKey: anahtarlar.sablonSecenekleri, queryFn: () => api.get<SablonSecenekleriCevabi>('/projeler/sablon-secenekleri'), enabled: etkin });
  const liste = sorgu.data?.sablonlar ?? [], varsayilan = liste.find((x) => x.varsayilan);
  return {
    hata: sorgu.isError ? hataIletisi(sorgu.error, 'Şablonlar alınamadı') : undefined,
    bos: varsayilan === undefined ? 'Varsayılan şablon yok' : `${varsayilan.ad} (varsayılan) · ${varsayilan.gorevSayisi} görev`,
    secenekler: [
      ...liste.filter((x) => !x.varsayilan).map((x) => ({ deger: String(x.id), baslik: `${x.ad} · ${x.gorevSayisi} görev` })),
      { deger: SABLONSUZ, baslik: 'Şablonsuz (görevleri sonra eklerim)' },
    ],
    // Özette yazılan kısa hâli; şablon yoksa null.
    adi: (deger: string): string | null => (deger === SABLONSUZ ? 'Şablonsuz' : (deger === '' ? varsayilan : liste.find((x) => String(x.id) === deger))?.ad ?? null),
  };
}
