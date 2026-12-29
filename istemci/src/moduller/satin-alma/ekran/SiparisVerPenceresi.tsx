import { Fragment, useEffect, useReducer, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dugme, Girdi, KalemTablosu, Pencere, Rozet, Secim, CokSatir, Simge, type KalemSutunu } from '../../../ortak/arayuz/index.ts';
import { S, backend, scheduleRender } from '../merkez/store.ts';
import { CURRENCIES, type Currency, type PurchaseRequest, type Quote } from '../merkez/tipler.ts';
import { belgeMasrafi, siparisEmriToplami, siparisSatirTutari } from '#paylasilan/satin-alma-belgeleri.ts';
import { awardOrders, payHesabi, satirIskontosu, supName } from '../merkez/calc.ts';
import {
  beklenenTeslim, firmaSec, payEkle, paySil, siparisGovdesi, siparisOzeti, taslagiBirak, taslak, teslimYontemiYazildi, type Baslik, type Kosul, type Pay, type Taslak,
} from '../merkez/siparis-satirlari.ts';
import { masrafUyarilari } from '../merkez/teklif-sutunlari.ts';
import { siparisEmriAyari } from '../merkez/siparis-emri.ts';
import { sekilElleYazildi, teslimYontemiEtiketi } from '../merkez/teslim-sekli.ts';
import { SIPARIS_PENCERESI, siparisVerKapat } from '../merkez/siparis-penceresi.ts';
import { belgeEpostasiAc, belgeEpostasiVar, belgePenceresiAc, belgePenceresiVar } from '../merkez/belge-epostasi-kopru.ts';
import { siparisAc } from '../merkez/ui.ts';
import { fmtDate, money, numIn, parseNum, todayStr } from '../merkez/util.ts';
import { SURE, cagri } from '../talep/ortak.ts';
import { siparisIzni, siparisUyarisi, type SiparisIzni } from '../merkez/onaysiz-tedarikci.ts';
import { DurumRozeti, TD_LISTE_ANAHTARI } from '../tedarikciler/degerlendirme/ortak.tsx';
import type { TdDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { api } from '../../../ortak/veri/api.ts';
import { BelgeAdresi, TeslimYeriSecimi, useKayitliAdresler } from './firma-adresleri.tsx';
import './siparis-ver.css';

// 4467 (kullanıcı 14.12): sipariş formu talebin adım adım sayfasında değil, bulunulan sayfanın üstünde penceredir. Alanlar Satınalma
// Sipariş Emri düzenindedir (tedarikçi, ödeme ve fiyat, teslimat, kalemler, notlar); para birimi, vade, iskonto, nakliye ve KDV görünür.
// Kayıt bugünkü tek komuttur (siparisGovdesi -> siparis-ver): kalem/firma payları, dört göz ve onaya düşme kuralı aynen sunucudadır.
// SECENEK yalnız ön izlemede üç düzeni ayırır (a: belge düzeni, b: tam ekran + yan özet, c: tek sütun bölümler); karar sonrası tek düzen kalır.
type Duzen = 'a' | 'b' | 'c';
export const SECENEK: Duzen = 'a';

export const PB_ADI: Record<string, string> = { TRY: 'TL (Türk lirası)', USD: 'USD (ABD doları)', EUR: 'EUR (Euro)', GBP: 'GBP (İngiliz sterlini)' };

export function SiparisVerPenceresi() {
  const id = SIPARIS_PENCERESI.talepId;
  const r = id ? S.requests[id] : undefined;
  if (!r?.award) return <Pencere acik={false} kapat={siparisVerKapat} baslik="Satın alma siparişi">{null}</Pencere>;
  return <Govde key={r.id} r={r} />;
}
// Kaydet ve toplam pencerenin altında sabittir (uzun kalem listesinde kaydırmadan görünür); b'de sağdaki yapışkan özettedir.
function Kabuk({ r, alt, children }: { r: PurchaseRequest; alt?: ReactNode; children: ReactNode }) {
  return (
    <Pencere acik kapat={siparisVerKapat} baslik={`Satın alma siparişi · ${r.no}`} tur={SECENEK === 'b' ? 'tam' : 'yan'} genis {...(alt ? { alt } : {})}>
      {children}
    </Pencere>
  );
}

interface FirmaBilgisi { firmaId: string; q: Quote | undefined; h: Baslik; ad: string; pb: Currency; vade: number; avans: number; iskonto: number; nakliye: number; digerMasraf: number | null; eposta: string; cari: string; teslimSekli: string; vadeBaslangici: 'teslim' | 'siparis' }
type KosulAlani = 'avans' | 'vadeGun' | 'vadeBaslangici' | 'iskonto' | 'nakliye' | 'teslimSekli';
const KOSUL_ADI: Record<KosulAlani, string> = { avans: 'avans', vadeGun: 'vade', vadeBaslangici: 'vade başlangıcı', iskonto: 'iskonto', nakliye: 'nakliye', teslimSekli: 'teslim şekli' };
// Teklifteki koşul; siparişte girilen (h.kosul) onun yerine geçer.
function teklifKosulu(r: PurchaseRequest, h: Baslik) {
  const q = r.quotes.find((x) => x.id === h.quoteId);
  return {
    avans: q?.advancePct ?? 0, vadeGun: q?.payDays ?? h.yeni?.payDays ?? 0, vadeBaslangici: r.award?.vadeBaslangici ?? 'teslim',
    iskonto: parseNum(q?.discountPct) || 0, nakliye: q && !q.deliveryIncluded ? parseNum(q.shipping) || 0 : 0, teslimSekli: q?.deliveryTerm ?? '',
  };
}
function degisenKosullar(r: PurchaseRequest, h: Baslik): KosulAlani[] {
  if (!h.kosul || h.yeni) return [];
  const t = teklifKosulu(r, h);
  return (Object.keys(KOSUL_ADI) as KosulAlani[]).filter((k) => h.kosul?.[k] !== undefined && h.kosul[k] !== t[k]);
}
function firmaBilgisi(r: PurchaseRequest, h: Baslik): FirmaBilgisi {
  const q = r.quotes.find((x) => x.id === h.quoteId);
  const sid = q?.supplierId ?? h.yeni?.supplierId ?? '';
  const sup = S.suppliers[sid];
  const tk = teklifKosulu(r, h);
  const k = h.kosul ?? {};
  return {
    firmaId: sid, q, h, ad: q ? supName(q) : h.yeni?.name || 'Başka firma', pb: q?.currency ?? h.yeni?.currency ?? 'TRY',
    vade: h.yeni ? h.yeni.payDays : k.vadeGun ?? tk.vadeGun, avans: k.avans ?? tk.avans, iskonto: k.iskonto ?? tk.iskonto,
    nakliye: k.nakliye ?? tk.nakliye, digerMasraf: q ? belgeMasrafi(q.otherCost, q.thirdPartyCost) : null, eposta: sup?.email ?? '', cari: sup?.cariKodu ?? '', teslimSekli: k.teslimSekli ?? tk.teslimSekli,
    vadeBaslangici: k.vadeBaslangici ?? tk.vadeBaslangici,
  };
}
const belgeKalemi = (f: FirmaBilgisi, p: Pay): { net: number | null; miktar: number | null } => {
  const h = payHesabi(f.q, p.itemId, p.qty, p.price);
  return { net: h && h.net * (1 - f.iskonto / 100), miktar: h && h.miktar };
};
const net = (f: FirmaBilgisi, p: Pay): number | null => { const k = belgeKalemi(f, p); return k.net === null || k.miktar === null ? null : siparisSatirTutari(k.net, k.miktar); };
// Kutudaki fiyat tabandır (kademeli kalemde değişmez); geçerli kademe ve en az miktar altında yazar.
function kademeNotu(f: FirmaBilgisi, p: Pay, birim: string): string[] {
  const h = payHesabi(f.q, p.itemId, p.qty, p.price);
  if (!h) return [];
  return [h.kademe === undefined ? '' : `${numIn(h.kademe)}+ ${birim}: ${numIn(h.birim)}`, h.miktar === p.qty ? '' : `en az ${numIn(h.miktar)} ${birim}`];
}
// Kademeli kalemin taban fiyatı siparişte değişmez (sunucu reddeder); taslakta başka fiyat kalmışsa kutu düzeltilebilsin diye açık durur.
const fiyatKilitli = (f: FirmaBilgisi, p: Pay): boolean => (f.q?.tiers?.[p.itemId]?.length ?? 0) > 0 && f.q?.prices[p.itemId] === p.price;
function toplam(f: FirmaBilgisi, t: Taslak, kdv: number | null) {
  return siparisEmriToplami({ kalemler: t.pays.filter((p) => p.quoteId === f.h.quoteId).map((p) => belgeKalemi(f, p)), nakliye: f.nakliye, digerMasraf: f.digerMasraf, kdvOrani: kdv });
}

/** Birim fiyatın altındaki not; dar kutuda satır yalnız parçaların arasından kırılır. */
export function FiyatNotu({ parcalar }: { parcalar: readonly string[] }) {
  const dolu = parcalar.filter(Boolean);
  return <small className="sa-sv-not">{dolu.map((x, i) => <Fragment key={x}><span>{x}{i < dolu.length - 1 ? ' ·' : ''}</span>{' '}</Fragment>)}</small>;
}
// Ortak alan bileşeni kimliği kendi verir; kendi kimliği olmayan alan adıyla bulunur.
export const odakla = (ad: string): void => { (document.getElementById(ad) ?? document.querySelector<HTMLElement>(`[name="${ad}"]`))?.focus(); };
export function Kutu({ baslik, children }: { baslik: string; children: ReactNode }) {
  return <section className="sa-sv-kutu" aria-label={baslik}><h3 className="sa-sv-kutu-baslik">{baslik}</h3>{children}</section>;
}
// Etiket üstte, alanlar dört sütunlu ızgarada aynı hizada; salt okunur değer de aynı yükseklikte kutuda durur.
export function Bolum({ baslik, not, children }: { baslik: string; not?: ReactNode; children: ReactNode }) {
  return (
    <section className="sa-sv-bolum" aria-label={baslik}>
      <h3 className="sa-sv-kutu-baslik">{baslik}{not && <span className="sa-sv-bolum-not">{not}</span>}</h3>
      <div className="sa-sv-alanlar">{children}</div>
    </section>
  );
}
export function Sabit({ etiket, deger, genis }: { etiket: string; deger: string; genis?: boolean }) {
  return <div className={genis ? 'sa-sv-iki' : undefined}><Girdi etiket={etiket} value={deger || '–'} readOnly tabIndex={-1} className="sa-sv-salt" /></div>;
}
// Firma başına okunur: bölünmüş siparişte her firmanın kendi adresleri gelir.
export function FirmaAdresi({ firmaId, tur, ...p }: { firmaId: string; tur: 'belge' | 'teslim'; deger: string; yaz: (metin: string) => void; disabled?: boolean }) {
  const { adresler, okundu } = useKayitliAdresler(firmaId);
  return tur === 'belge' ? <BelgeAdresi adresler={adresler} okundu={okundu} {...p} /> : <TeslimYeriSecimi adresler={adresler} {...p} />;
}
export function Deger({ etiket, children }: { etiket: string; children: ReactNode }) {
  return <div className="sa-sv-deger"><span className="sa-sv-etiket">{etiket}</span><span>{children ?? '–'}</span></div>;
}

function Govde({ r }: { r: PurchaseRequest }) {
  const [, yenile] = useReducer((x: number) => x + 1, 0);
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [denendi, denendiYaz] = useState(false);
  const [sonuc, sonucYaz] = useState<'verildi' | 'onayda' | null>(null);
  // Aşımı yalnız sunucu hesaplar; gerekçe alanı onun cevabıyla açılır. Odak alan çizildikten sonra verilir: çizim gecikirse
  // zamanlayıcı alanı bulamaz, imleç hiç gelmez.
  const [butceAsar, butceAsarYaz] = useState(false);
  useEffect(() => { if (butceAsar) odakla('sv-gerekce'); }, [butceAsar]);
  // Sipariş Emri ayarı (teslim yeri) açılış verisiyle siparişi verene gelir; ayar yetkisi gerekmez.
  const ayar = S.istekFormu ? siparisEmriAyari(S.istekFormu.icerik) : null;
  const t = taslak(r);
  // 4467 D3: KDV sipariş gününün geçerli oranlarından seçilir; seçilmezse o günün genel oranı (sunucu da aynısını kullanır).
  const kdvTarihi = t.heads[0]?.orderDate || todayStr();
  const kdvSorgu = useQuery({ queryKey: ['satin-alma', 'kdv-secenekleri', kdvTarihi], queryFn: () => cagri.get('/satin-alma-kdv-secenekleri', { sorgu: { tarih: kdvTarihi }, ...SURE }) });
  const genelKdv = kdvSorgu.data?.genel ?? null;
  const kdvOf = (h: Baslik): number | null => { const o = h.kdv || genelKdv; return o ? parseNum(o) : null; };
  const ozTaban = siparisOzeti(r, t);
  // D6 (Risk U4): vade ve avans değişimi onaya gider; iskonto ve nakliye TL toplamıyla onaylı tutar kuralına girer (U3); teslim şekli ve vade başlangıcı onaysız, izde.
  const kosulFarki = t.heads.flatMap((h) => degisenKosullar(r, h)).filter((k) => k === 'vadeGun' || k === 'avans');
  const oz = { ...ozTaban, onayGerekir: ozTaban.onayGerekir || kosulFarki.length > 0 || butceAsar };
  const firmalar = t.heads.map((h) => firmaBilgisi(r, h));
  const cokFirma = firmalar.length > 1;
  // Onay tutarı alımın bütün maliyetidir; siparişin toplamından farkı yazıyla söylenir. Firma değişse de onaylı tutar kararın teklifinindir.
  const baskasinaVar = [...firmalar, ...awardOrders(r)].some((f) => (f.q?.thirdPartyCost ?? 0) > 0);
  // 4921 (4872 madde 17 a): onaylı olmayan ya da değerlendirmesi olmayan tedarikçide uyarı ve zorunlu gerekçe. Durum okunamazsa (yetki, ağ)
  // alan zorunlu değildir; gerekçe gerekiyorsa sunucu söyler.
  const tdSorgu = useQuery({ queryKey: TD_LISTE_ANAHTARI, queryFn: () => api.get<TdListeCevabi>('/kalite-merkezi/tedarikci-degerlendirmeleri'), ...SURE });
  const td = Array.isArray(tdSorgu.data?.firmalar) ? new Map(tdSorgu.data.firmalar.map((f) => [String(f.id), f.durum])) : null;
  // Kayıtlı olmayan firmanın değerlendirmesi olmaz; ona sipariş zaten verilmez (4661 a).
  const tedarikciDurumu = (f: FirmaBilgisi): { izin: SiparisIzni; durum: TdDurumu | null | undefined } => {
    if (!f.firmaId || (td === null && !tdSorgu.isError)) return { izin: 'serbest', durum: undefined };
    const durum = td === null ? undefined : td.get(f.firmaId) ?? null;
    return { izin: siparisIzni(durum), durum };
  };
  const gerekcesiz = firmalar.filter((f) => tedarikciDurumu(f).izin === 'gerekce' && !(f.h.tedarikciGerekcesi ?? '').trim());
  const yasak = firmalar.filter((f) => tedarikciDurumu(f).izin === 'yasak');
  const hatalar = [...oz.hatalar, ...yasak.map((f) => `${f.ad}: ${siparisUyarisi(tedarikciDurumu(f).durum) ?? ''}`), ...gerekcesiz.map((f) => `${f.ad}: onaylı olmayan tedarikçiye sipariş gerekçesini yazın.`)];
  const hataAlanlari = [...oz.hataAlanlari, ...gerekcesiz.map((f) => `sv-ted-gerekce-${f.h.quoteId}`)];
  const degis = (f: () => void) => { f(); yenile(); };
  const baslikYaz = (h: Baslik, alan: 'poNo' | 'orderDate' | 'teslimYeri' | 'tedarikciAdresi' | 'tedarikciNotu' | 'icNot', v: string) => degis(() => { h[alan] = v; });

  const yontemYaz = (yontem: 'firma_getirir' | 'biz_alacagiz') => {
    const uyariVardi = t.yenilendi === true;
    void backend.teslimYontemi(r.id, yontem).then((ok) => {
      const guncel = S.requests[r.id];
      if (!ok || !guncel) return;
      teslimYontemiYazildi(guncel, uyariVardi);
      // Çizim depodan istenir: bu bileşen kendini çizerse elinde hâlâ eski sürümlü talep vardır ve taslak geriye kurulur.
      scheduleRender();
    });
  };

  const kaydet = () => {
    denendiYaz(true);
    // Durum pencere açıkken değişmiş olabilir: verilemeyen tedarikçide yeniden okunur.
    if (yasak.length) void tdSorgu.refetch();
    if (hatalar.length) { const ilk = hataAlanlari[0]; if (ilk) odakla(ilk); return; }
    if (oz.onayGerekir && !t.gerekce.trim()) { odakla('sv-gerekce'); return; }
    // Teslim yeri boş kalırsa formun ayarındaki teslim yeri yazılır (Sipariş Emri de onu basar).
    for (const h of t.heads) if (!h.teslimYeri.trim() && ayar?.teslimYeri) h.teslimYeri = ayar.teslimYeri;
    // Gerekçe yalnız istendiği yerde gider: firma değişince ya da bu arada onaylanınca eski metin onaylayana görünmez.
    if (td !== null) for (const f of firmalar) if (tedarikciDurumu(f).izin === 'serbest') delete f.h.tedarikciGerekcesi;
    gonderiliyorYaz(true);
    void backend.siparisVer(r.id, siparisGovdesi(r, t)).then((s) => {
      gonderiliyorYaz(false);
      if (!s) { void tdSorgu.refetch(); return; }
      if (s === 'gerekce') { butceAsarYaz(true); return; }
      taslagiBirak(r.id);
      sonucYaz(s);
    });
  };

  if (sonuc) return <Kabuk r={r}><Sonuc r={r} sonuc={sonuc} /></Kabuk>;

  const sutunlar: KalemSutunu[] = [
    { anahtar: 'kalem', baslik: 'Malzeme / hizmet', genislik: 'genis' },
    ...(cokFirma || t.pays.some((p) => t.pays.filter((x) => x.itemId === p.itemId).length > 1) ? [{ anahtar: 'firma', baslik: 'Firma', genislik: 'orta' as const }] : []),
    { anahtar: 'miktar', baslik: 'Miktar', genislik: 'kisa', hizala: 'sag', zorunlu: true },
    { anahtar: 'birim', baslik: 'Birim', genislik: 'dar' },
    { anahtar: 'fiyat', baslik: 'Birim fiyat', genislik: 'kisa', hizala: 'sag', zorunlu: true },
    { anahtar: 'tutar', baslik: 'Tutar', genislik: 'kisa', hizala: 'sag' },
    { anahtar: 'termin', baslik: 'Teslim tarihi', genislik: 'orta', zorunlu: true },
  ];
  const hatali = new Set(denendi ? oz.hataAlanlari : []);
  const tekliftekiler = new Set([...r.quotes.map((q) => q.supplierId), ...t.heads.flatMap((h) => (h.yeni ? [h.yeni.supplierId] : []))]);
  const baskaFirmalar = Object.values(S.suppliers).filter((x) => !tekliftekiler.has(x.id) && x.active !== false && x.status !== 'suspended')
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const firmaOf = (p: Pay) => firmalar.find((f) => f.h.quoteId === p.quoteId) ?? firmalar[0]!;
  const kalemler = (
    <KalemTablosu<Pay>
      etiket="Sipariş kalemleri" sutunlar={sutunlar} satirlar={t.pays} satirAnahtari={(p) => p.id}
      silinir={(p) => t.pays.filter((x) => x.itemId === p.itemId).length > 1}
      sil={(i) => { const p = t.pays[i]; if (p) degis(() => { paySil(r, t, p.id); }); }}
      ayrinti={(p) => (
        <Girdi etiket="Satır notu" maxLength={500} value={p.note} onChange={(e) => degis(() => { p.note = e.target.value; })} />
      )}
      ayrintiOzeti={(p) => (p.note ? `Not: ${p.note}` : 'Satır notu')}
      hucre={(p, _i, s) => {
        const it = r.items.find((x) => x.id === p.itemId);
        const f = firmaOf(p);
        const kod = [it?.malzeme?.kart?.com.kod ?? '', it?.spec ?? ''].filter(Boolean).join(' · ');
        switch (s) {
          case 'kalem': return (
            <span className="sa-sv-kalem">
              <b>{it?.name ?? ''}</b>{kod && <small className="mono">{kod}</small>}
              {!it?.sabit && <button type="button" className="sa-sv-bol" onClick={() => degis(() => { payEkle(r, t, p.itemId); })}>İkinci firmaya böl</button>}
            </span>
          );
          case 'firma': return (
            <select id={`sp-${p.id}-firma`} className="sa-sv-secim" aria-label={`${it?.name ?? ''} firması`} value={`q:${p.quoteId}`}
              aria-invalid={hatali.has(`sp-${p.id}-firma`) || undefined} onChange={(e) => degis(() => { firmaSec(r, t, p.id, e.target.value); })}>
              {r.quotes.map((q) => <option key={q.id} value={`q:${q.id}`}>{supName(q)}</option>)}
              {t.heads.filter((h) => h.yeni).map((h) => <option key={h.quoteId} value={`q:${h.quoteId}`}>{h.yeni!.name} (başka firma)</option>)}
              {baskaFirmalar.length > 0 && <optgroup label="Başka firma">{baskaFirmalar.map((x) => <option key={x.id} value={`f:${x.id}`}>{x.name}</option>)}</optgroup>}
            </select>
          );
          case 'miktar': return <input id={`sp-${p.id}-qty`} className="sa-sv-sayi" inputMode="decimal" aria-label={`${it?.name ?? ''} miktarı`} value={numIn(p.qty)}
            aria-invalid={hatali.has(`sp-${p.id}-qty`) || undefined} onChange={(e) => degis(() => { p.qty = parseNum(e.target.value); })} />;
          case 'birim': return it?.unit ?? '';
          case 'fiyat': return (
            <span className="sa-sv-fiyat">
              <input id={`sp-${p.id}-price`} className="sa-sv-sayi" inputMode="decimal" aria-label={`${it?.name ?? ''} birim fiyatı (${f.pb})`} value={numIn(p.price)} disabled={fiyatKilitli(f, p)}
                aria-invalid={hatali.has(`sp-${p.id}-price`) || undefined} onChange={(e) => degis(() => { p.price = parseNum(e.target.value); })} />
              <FiyatNotu parcalar={[f.pb, satirIskontosu(f.q, p.itemId) ? `%${numIn(satirIskontosu(f.q, p.itemId))} satır isk.` : '', f.iskonto ? `%${numIn(f.iskonto)} isk.` : '', ...kademeNotu(f, p, it?.unit ?? '')]} />
            </span>
          );
          case 'tutar': { const n = net(f, p); return <span className="num">{n === null ? '–' : money(n, f.pb)}</span>; }
          case 'termin': return <input id={`sp-${p.id}-exp`} type="date" className="sa-sv-tarih" aria-label={`${it?.name ?? ''} teslim tarihi`} value={p.exp}
            aria-invalid={hatali.has(`sp-${p.id}-exp`) || undefined} onChange={(e) => degis(() => { p.exp = e.target.value; })} />;
          default: return null;
        }
      }}
    />
  );

  const firmaBloklari = firmalar.map((f) => {
    const h = f.h;
    const kdv = kdvOf(h);
    const tp = toplam(f, t, kdv);
    const tl = oz.firmaTutari[h.quoteId];
    const degisen = degisenKosullar(r, h);
    const tdDurum = tedarikciDurumu(f);
    const kosulYaz = <K extends KosulAlani>(k: K, v: NonNullable<Kosul[K]>) => degis(() => { h.kosul = { ...h.kosul, [k]: v }; });
    const sayiYaz = (k: 'avans' | 'vadeGun' | 'iskonto' | 'nakliye', v: string, ust: number) => kosulYaz(k, Math.min(ust, Math.max(0, parseNum(v) ?? 0)));
    const dk = (k: KosulAlani) => (degisen.includes(k) ? 'sa-sv-degisti' : undefined);
    const kunye = (
      <Bolum baslik="Sipariş">
        <Sabit etiket="Sipariş no" deger="Kayıtta verilir" />
        <Girdi etiket="Sipariş tarihi" type="date" value={h.orderDate} onChange={(e) => baslikYaz(h, 'orderDate', e.target.value)} />
        <Sabit etiket="Teklif talep no" deger={r.rfqNo ?? ''} />
        <Girdi etiket="Tedarikçi sipariş no" maxLength={40} value={h.poNo} placeholder="Teyit numarası; boş kalabilir" onChange={(e) => baslikYaz(h, 'poNo', e.target.value)} />
      </Bolum>
    );
    const tedarikci = (
      <Bolum baslik="Tedarikçi" {...(h.yeni || tdDurum.durum !== undefined ? { not: (
        <>{tdDurum.durum !== undefined && <DurumRozeti durum={tdDurum.durum} />}{h.yeni && <>{' '}<Rozet ton="uyari" gorunum="cizgi">onaylı kararda yok</Rozet></>}</>
      ) } : {})}>
        <Sabit etiket="Firma" deger={f.ad} genis />
        <Sabit etiket="Cari kodu" deger={f.cari} />
        <Sabit etiket="E-posta" deger={f.eposta} />
        <FirmaAdresi firmaId={f.firmaId} tur="belge" deger={h.tedarikciAdresi} yaz={(v) => { baslikYaz(h, 'tedarikciAdresi', v); }} />
        {tdDurum.izin !== 'serbest' && (
          <div className="sa-sv-tam">
            <p className="sa-sv-onaysiz" data-izin={tdDurum.izin} role="note"><Simge ad="alert" boyut="k" /><span>{siparisUyarisi(tdDurum.durum)}</span></p>
            {tdDurum.izin !== 'yasak' && (
              <CokSatir name={`sv-ted-gerekce-${h.quoteId}`} etiket="Bu tedarikçiye sipariş gerekçesi" required={tdDurum.izin === 'gerekce'} maxLength={500} rows={2}
                value={h.tedarikciGerekcesi ?? ''} onChange={(e) => degis(() => { h.tedarikciGerekcesi = e.target.value; })}
                {...(denendi && gerekcesiz.includes(f) ? { hata: 'Gerekçe yazın.' } : { ipucu: 'Siparişte adınız ve saatle kalır, denetimde gösterilir.' })} />
            )}
          </div>
        )}
      </Bolum>
    );
    const odeme = (
      <Bolum baslik="Ödeme ve fiyat" not={h.yeni ? 'Başka firma: koşulları girin' : degisen.length ? `Tekliften farklı: ${degisen.map((k) => KOSUL_ADI[k]).join(', ')}` : 'Tekliften geldi; değiştirilebilir'}>
        {h.yeni
          ? <Secim etiket="Para birimi" value={h.yeni.currency} secenekler={CURRENCIES.map((c) => ({ deger: c, baslik: PB_ADI[c] ?? c }))}
              onChange={(e) => degis(() => { h.yeni!.currency = e.target.value as Currency; })} />
          : <Sabit etiket="Para birimi (tekliften)" deger={PB_ADI[f.pb] ?? f.pb} />}
        <Girdi etiket="Avans (%)" type="number" min={0} max={100} className={dk('avans')} value={String(f.avans)} disabled={!!h.yeni} onChange={(e) => sayiYaz('avans', e.target.value, 100)} />
        {h.yeni
          ? <Girdi etiket="Vade (gün)" type="number" min={0} max={3650} placeholder="0 (peşin)" value={h.yeni.payDays ? String(h.yeni.payDays) : ''} onChange={(e) => degis(() => { h.yeni!.payDays = Math.max(0, Math.round(parseNum(e.target.value) ?? 0)); })} />
          : <Girdi etiket="Vade (gün)" type="number" min={0} max={3650} className={dk('vadeGun')} value={String(f.vade)} onChange={(e) => sayiYaz('vadeGun', e.target.value, 3650)} />}
        <Secim etiket="Vade başlangıcı" className={dk('vadeBaslangici')} value={f.vadeBaslangici}
          secenekler={[{ deger: 'teslim', baslik: 'Teslimden' }, { deger: 'siparis', baslik: 'Sipariş tarihinden' }]}
          onChange={(e) => kosulYaz('vadeBaslangici', e.target.value as 'teslim' | 'siparis')} />
        <Girdi etiket="İskonto (%)" type="number" min={0} max={100} step="0.01" className={dk('iskonto')} value={String(f.iskonto)} disabled={!!h.yeni} onChange={(e) => sayiYaz('iskonto', e.target.value, 100)} />
        <Girdi etiket={`Nakliye (${f.pb})`} type="number" min={0} step="0.01" className={dk('nakliye')} value={String(f.nakliye)} disabled={!!h.yeni} onChange={(e) => sayiYaz('nakliye', e.target.value, 1e9)} />
        <Secim etiket="KDV" value={h.kdv ?? ''} disabled={!kdvSorgu.data}
          secenekler={[{ deger: '', baslik: genelKdv === null ? 'Genel oran' : `Genel oran (%${genelKdv})` }, ...(kdvSorgu.data?.oranlar ?? []).map((o) => ({ deger: o, baslik: `%${o}` }))]}
          onChange={(e) => degis(() => { h.kdv = e.target.value; })} />
      </Bolum>
    );
    const teslimat = (
      <Bolum baslik="Teslimat">
        <div className="sa-sv-iki"><Girdi etiket="Teslim yeri" maxLength={200} value={h.teslimYeri} placeholder={ayar?.teslimYeri || 'Örn. ORN fabrika ambarı'}
          onChange={(e) => baslikYaz(h, 'teslimYeri', e.target.value)} /></div>
        <FirmaAdresi firmaId={f.firmaId} tur="teslim" deger={h.teslimYeri} yaz={(v) => { baslikYaz(h, 'teslimYeri', v); }} />
        <Secim etiket={teslimYontemiEtiketi(r)} value={r.teslimYontemi ?? 'firma_getirir'}
          secenekler={[{ deger: 'firma_getirir', baslik: 'Tedarikçi getirir' }, { deger: 'biz_alacagiz', baslik: 'Biz alacağız' }]}
          onChange={(e) => { yontemYaz(e.target.value as 'firma_getirir' | 'biz_alacagiz'); }} />
        <Girdi etiket="Teslim şekli" maxLength={40} className={dk('teslimSekli')} value={f.teslimSekli} placeholder="Örn. DAP" disabled={!!h.yeni}
          {...(sekilElleYazildi(h.kosul?.teslimSekli, f.q?.deliveryTerm ?? '') ? { ipucu: 'Elle yazıldı; yöntem değişince değişmez.' } : {})}
          onChange={(e) => kosulYaz('teslimSekli', e.target.value)} />
        <Sabit etiket="Beklenen teslim" deger={beklenenTeslim(t, h.quoteId) ? fmtDate(beklenenTeslim(t, h.quoteId)) : ''} />
      </Bolum>
    );
    const toplamlar = (
      <dl className="sa-sv-toplam" aria-label={`${f.ad} toplamı`}>
        {f.nakliye > 0 && <><dt>Nakliye</dt><dd className="num">{money(f.nakliye, f.pb)}</dd></>}
        {f.digerMasraf !== null && <><dt>Diğer masraf</dt><dd className="num">{money(f.digerMasraf, f.pb)}</dd></>}
        <dt>Ara toplam</dt><dd className="num">{tp.ara === null ? '–' : money(tp.ara, f.pb)}</dd>
        <dt>KDV {kdv === null ? '' : `%${numIn(kdv)}`}</dt><dd className="num">{tp.kdv === null ? '–' : money(tp.kdv, f.pb)}</dd>
        <dt className="sa-sv-genel">Genel toplam</dt><dd className="num sa-sv-genel">{tp.genel === null ? '–' : money(tp.genel, f.pb)}</dd>
        {f.pb !== 'TRY' && <><dt>TL karşılığı (KDV hariç)</dt><dd className="num">{tl === null || tl === undefined ? '–' : money(tl, 'TRY', 0)}</dd></>}
      </dl>
    );
    const notlar = (
      <div className="sa-sv-notlar">
        <CokSatir etiket="Sipariş notu" ipucu="Tedarikçiye gider, Sipariş Emri'nde yazar" maxLength={2000} rows={2} value={h.tedarikciNotu} onChange={(e) => baslikYaz(h, 'tedarikciNotu', e.target.value)} />
        <CokSatir etiket="İç not" ipucu="Tedarikçi görmez" maxLength={2000} rows={2} value={h.icNot} onChange={(e) => baslikYaz(h, 'icNot', e.target.value)} />
      </div>
    );
    return { f, kunye, tedarikci, odeme, teslimat, toplamlar, notlar };
  });

  const eylem = (
    <div className="sa-sv-eylem">
      {denendi && hatalar.length > 0 && (
        <ul className="sa-sv-hatalar" role="alert">{hatalar.map((x) => <li key={x}><Simge ad="alert" boyut="k" /> {x}</li>)}</ul>
      )}
      {oz.onayGerekir && (
        <>
          <p className="sa-sv-onay" role="status"><Rozet ton="uyari">Onaya gider</Rozet> {oz.yeniFirmalar.length ? `${oz.yeniFirmalar.join(', ')} onaylı kararda yok.` : kosulFarki.length ? `Tekliften farklı ${[...new Set(kosulFarki)].map((k) => KOSUL_ADI[k]).join(', ')} onaya gider; iskonto ve nakliye onaylı tutarla karşılaştırılır.` : ozTaban.onayGerekir ? 'Onaylı tutarı aşıyor.' : 'Onaylı bütçeyi aşıyor; Genel Müdür onaylar.'}</p>
          <CokSatir name="sv-gerekce" etiket="Gerekçe" required maxLength={500} rows={2} value={t.gerekce} onChange={(e) => degis(() => { t.gerekce = e.target.value; })}
            {...(denendi && !t.gerekce.trim() ? { hata: butceAsar ? 'Sipariş bütçeyi aşıyor; gerekçe yazın.' : 'Onaya giden siparişte gerekçe yazın.' } : {})} />
        </>
      )}
      {t.yenilendi && <p className="sa-sv-onay" role="status"><Rozet ton="uyari">talep değişti</Rozet> Girdikleriniz korundu; satırları gözden geçirin.</p>}
      {masrafUyarilari(r).map((m) => <p key={m} className="sa-sv-onay" role="status"><Rozet ton="uyari">Nakliye ve masraf</Rozet> {m}</p>)}
      <div className="sa-sv-dugmeler">
        <span className="sa-sv-ozet">Onaylı <b className="num">{oz.onayliTutar === null ? '–' : money(oz.onayliTutar, 'TRY', 0)}</b> · Bu sipariş <b className="num">{oz.yeniTutar === null ? '–' : money(oz.yeniTutar, 'TRY', 0)}</b> <small>TL, KDV hariç{baskasinaVar ? ', başkasına ödenen masraf dahil' : ''}</small></span>
        <Dugme tur="ikincil" onClick={siparisVerKapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="cart" yukleniyor={gonderiliyor} onClick={kaydet}>{oz.onayGerekir ? 'Onaya gönder' : 'Siparişi ver'}</Dugme>
      </div>
    </div>
  );

  if (SECENEK === 'c') {
    return (
      <Kabuk r={r} alt={eylem}>
      <div className="sa-sv sa-sv-c">
        {firmaBloklari.map((b, i) => (
          <div key={b.f.h.quoteId} className="sa-sv-firma-blok">
            {cokFirma && <h2 className="sa-sv-firma-baslik">{`${String(i + 1)}. ${b.f.ad}`}</h2>}
            {b.kunye}{b.tedarikci}{b.odeme}{b.teslimat}
          </div>
        ))}
        <Kutu baslik="Kalemler">{kalemler}</Kutu>
        {firmaBloklari.map((b) => <div key={b.f.h.quoteId} className="sa-sv-alt">{b.notlar}{b.toplamlar}</div>)}
      </div>
      </Kabuk>
    );
  }
  if (SECENEK === 'b') {
    return (
      <Kabuk r={r}>
      <div className="sa-sv sa-sv-b">
        <div className="sa-sv-ana">
          {firmaBloklari.map((b) => (
            <div key={b.f.h.quoteId} className="sa-sv-firma-blok">
              {cokFirma && <h2 className="sa-sv-firma-baslik">{b.f.ad}</h2>}
              {b.kunye}
              {b.odeme}{b.teslimat}
              {b.notlar}
            </div>
          ))}
          <Kutu baslik="Kalemler">{kalemler}</Kutu>
        </div>
        <aside className="sa-sv-yan" aria-label="Sipariş özeti">
          {firmaBloklari.map((b) => <div key={b.f.h.quoteId} className="sa-sv-yan-firma">{b.tedarikci}{b.toplamlar}</div>)}
          {eylem}
        </aside>
      </div>
      </Kabuk>
    );
  }
  return (
    <Kabuk r={r} alt={eylem}>
    <div className="sa-sv sa-sv-a">
      {firmaBloklari.map((b) => (
        <div key={b.f.h.quoteId} className="sa-sv-firma-blok">
          {cokFirma && <h2 className="sa-sv-firma-baslik">{b.f.ad}</h2>}
          {b.kunye}
          {b.tedarikci}{b.odeme}{b.teslimat}
        </div>
      ))}
      {kalemler}
      {firmaBloklari.map((b) => <div key={b.f.h.quoteId} className="sa-sv-alt">{b.notlar}{b.toplamlar}</div>)}
    </div>
    </Kabuk>
  );
}

// Kayıttan sonra pencere kapanmaz: sipariş verildiyse belge düğmeleri ve siparişe geçiş, onaya düştüyse yalnız bilgi.
function Sonuc({ r, sonuc }: { r: PurchaseRequest; sonuc: 'verildi' | 'onayda' }) {
  const siparisler = sonuc === 'verildi' ? awardOrders(r) : [];
  return (
    <div className="sa-sv sa-sv-sonuc" role="status">
      <p><Rozet ton={sonuc === 'verildi' ? 'tamam' : 'uyari'}>{sonuc === 'verildi' ? 'Sipariş verildi' : 'Onaya gönderildi'}</Rozet>{' '}
        {sonuc === 'verildi' ? 'Sipariş Emri formunu açabilir ya da tedarikçiye onay e-postasıyla gönderebilirsiniz.' : 'Onaylayan onaylayınca sipariş kaydolur; Onaylar sayfasında görünür.'}</p>
      {siparisler.map((o) => {
        const a = { tur: 'siparis-emri' as const, talepId: r.id, firmaId: Number(o.supplierId), firma: S.suppliers[o.supplierId]?.name ?? '' };
        return (
          <div key={o.qid} className="sa-sv-sonuc-satir">
            <span><b className="mono">{o.orderNo || 'Sipariş'}</b> · {a.firma}</span>
            {belgePenceresiVar() && <Dugme simge="file" onClick={() => { belgePenceresiAc(a); }}>Sipariş emri formu</Dugme>}
            {belgeEpostasiVar() && <Dugme simge="mail" onClick={() => { belgeEpostasiAc(a); }}>Sipariş onay maili</Dugme>}
            <Dugme simge="next" onClick={() => { siparisVerKapat(); siparisAc(r.id, o.qid); }}>Siparişe git</Dugme>
          </div>
        );
      })}
      <div className="sa-sv-dugmeler"><Dugme tur="ikincil" onClick={siparisVerKapat}>Kapat</Dugme></div>
    </div>
  );
}
