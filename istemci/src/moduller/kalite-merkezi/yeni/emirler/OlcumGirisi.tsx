import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { KmEmirAdimi, KmEmirKalitesi, KmEmirPartisi, KmParcaOlcumu } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmBalon, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { Bant, DurumKutusu, Dugme, Girdi, Rozet, Secim, Simge, Tablo, useBildirim, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useTelefon } from '../../../../ortak/arayuz/telefon.ts';
import { secilebilirAletler } from '../../../../ortak/cizim/cekirdek/olcum-aleti.ts';
import { olcuOku, ondalikYazi, type Olcum } from '../../../../ortak/cizim/kurallar.ts';
import { useCizimOrtami } from '../../../../ortak/cizim/ortam.tsx';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { Resim } from '../../studyo/KaliteFormu.tsx';
import { cizimBalonu } from '../../studyo/kurallar.ts';
import { useOlcumYaz } from '../../studyo/veri.ts';
import { sayiMetni } from '../bicim.ts';
import { KAYNAK_ADI, olculenMetni, olcuSiniri } from '../bugun/olcum-kurallari.ts';
import { aletKimligi } from '../cizim-ortami.tsx';
import { gorunenNumuneler, mastarMi, NUMUNE_SINIRI, NUMUNE_YAZISI, olcuyuOku, parcaSayildi, sonrakiParca, type OlcumTaslagi } from './emir-metinleri.ts';
import { useParcaOlcumleri, type ParcaYeri } from './emir-veri.ts';
import { etkinParti } from './lot-karari.ts';

export interface OlcuYeri { balon: KmBalon; resim: KmResim }

// Yazılıp kaydedilmeyen değer başka parçaya, operasyona ya da listeye geçince durur; sayfa kapanana dek bu cihazdadır.
const TASLAKLAR = new Map<string, OlcumTaslagi>();
const adimAdi = (uretimEmriId: number, isEmriId: number): string => `${String(uretimEmriId)}|${String(isEmriId)}|`;
// Yeniden sunulan lotun parçası başka turdadır: reddedilen turda yazılıp kaydedilmeyen değer ona geçmez.
const partiAdi = (no: number | null, yeniden: boolean): string => `${String(no ?? '')}${yeniden ? 'y' : ''}`;
const taslakAdi = (y: ParcaYeri): string => `${adimAdi(y.uretimEmriId, y.isEmriId)}${partiAdi(y.parti, y.yeniden)}|${String(y.sira)}`;
export const taslakVar = (uretimEmriId: number, isEmriId?: number): boolean =>
  [...TASLAKLAR.keys()].some((k) => k.startsWith(isEmriId === undefined ? `${String(uretimEmriId)}|` : adimAdi(uretimEmriId, isEmriId)));
// Parçası işin şimdiki partilerinde kalmayan taslaklar: iş yeniden bölündü ya da numune planı değişti.
export const yersizTaslaklar = (uretimEmriId: number, adim: Pick<KmEmirAdimi, 'isEmriId' | 'partiler'>): { ad: string; parti: number | null }[] => {
  const bas = adimAdi(uretimEmriId, adim.isEmriId), yerler = new Set(adim.partiler.map(etkinParti).flatMap((p) => p.numuneler.map((n) => `${partiAdi(p.no, p.yeniden !== null)}|${String(n.sira)}`)));
  return [...TASLAKLAR.keys()].filter((k) => k.startsWith(bas) && !yerler.has(k.slice(bas.length))).map((ad) => { const no = ad.slice(bas.length).split('|')[0]!.replace('y', ''); return { ad, parti: no === '' ? null : Number(no) }; });
};
export const taslakSil = (adlar: readonly string[]): void => { for (const a of adlar) TASLAKLAR.delete(a); };
export const taslaklariBirak = (): void => { TASLAKLAR.clear(); };

// Resim ancak bu genişlikte ölçülerin yanına sığar (emir-kalite.css); altında istenince üstlerinde açılır.
const resimYanda = (): boolean => typeof window.matchMedia !== 'function' || window.matchMedia('(min-width: 1280px)').matches;

const kayitYazisi = (o: KmParcaOlcumu): string => (o.nitel ?? ondalikYazi(o.deger ?? ''));

export function OlcumGirisi({ emir, adim, parti, olculer, engel }: {
  emir: KmEmirKalitesi; adim: KmEmirAdimi; parti: KmEmirPartisi; olculer: ReadonlyMap<number, OlcuYeri>; engel: string | null;
}) {
  const { bildir } = useBildirim();
  const telefon = useTelefon(), yanYana = resimYanda();
  const yaz = useOlcumYaz();
  const [sira, siraYaz] = useState(() => sonrakiParca(adim, parti, null) ?? parti.numuneler[0]!.sira);
  const [, yenidenCiz] = useState(0);
  const [hepsi, hepsiYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const [okunamadi, okunamadiYaz] = useState(false);
  const [resimAcik, resimAcikYaz] = useState(yanYana);
  const [odak, odakYaz] = useState<{ id: number; n: number } | null>(null);
  const [aletSecimi, aletSecimiYaz] = useState('');
  const { aletler } = useCizimOrtami();
  const secilebilir = secilebilirAletler(aletler, null, Date.now());
  const alet = secilebilir.find((a) => a.id === aletSecimi);

  const numune = parti.numuneler.find((n) => n.sira === sira) ?? parti.numuneler[0]!;
  const yer: ParcaYeri = { uretimEmriId: emir.id, isEmriId: adim.isEmriId, parti: parti.no, sira: numune.sira, yeniden: parti.yeniden !== null };
  const ad = taslakAdi(yer);
  const taslak = TASLAKLAR.get(ad) ?? {};
  const taslakYaz = (t: OlcumTaslagi) => {
    if (Object.keys(t).length > 0) TASLAKLAR.set(ad, t); else TASLAKLAR.delete(ad);
    hataYaz(null); okunamadiYaz(false); yenidenCiz((n) => n + 1);
  };
  const kayitlar = useParcaOlcumleri(yer);
  const olculen = useMemo(() => {
    const m = new Map<number, KmParcaOlcumu[]>();
    for (const o of kayitlar.data?.olcumler ?? []) m.set(o.balonId, [...(m.get(o.balonId) ?? []), o]);
    return m;
  }, [kayitlar.data]);
  // Hiç ölçülmemiş parçada beklenecek kayıt yoktur; ölçülmüşte eski değer görünmeden üstüne yazılmasın.
  const hazir = numune.hal === 'bos' || kayitlar.data !== undefined;
  const satirlar = (parti.kumeler[numune.kume] ?? []).flatMap((id) => olculer.get(id) ?? []);
  const yaziOku = (id: number): string => { const son = olculen.get(id)?.[0]; return taslak[id] ?? (son ? kayitYazisi(son) : ''); };
  const kilitli = engel !== null || yaz.isPending || !hazir;

  const kap = useRef<HTMLDivElement>(null);
  const odakla = useRef(false);
  const alanlar = () => [...(kap.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-olculen]') ?? [])];
  useEffect(() => {
    if (!odakla.current || kilitli) return;
    odakla.current = false;
    (alanlar().find((k) => k.value === '') ?? alanlar()[0])?.focus();
  }, [numune.sira, kilitli]);

  const git = (hedef: number) => { siraYaz(hedef); hataYaz(null); okunamadiYaz(false); };
  const degisen = satirlar.filter(({ balon }) => taslak[balon.id] !== undefined && taslak[balon.id]!.trim() !== '').map((s) => ({ ...s, o: olcuyuOku(s.balon, taslak[s.balon.id]!) }));
  const kaydet = async () => {
    if (kilitli || degisen.length === 0) return;
    if (degisen.some((d) => d.o.satir === null)) { okunamadiYaz(true); return; }
    const aletId = alet && aletKimligi(alet.id);
    try {
      await yaz.mutateAsync({
        uretimEmriId: emir.id, isEmriId: adim.isEmriId, parcaSirasi: numune.sira, ...(parti.no === null ? {} : { parti: parti.no }),
        olcumler: degisen.map((d) => ({ ...d.o.satir!, ...(aletId === undefined ? {} : { aletId }) })),
      });
    } catch (h) { hataYaz(hataIletisi(h, 'Bağlantı kurulamadı.')); return; }
    const eksik = satirlar.filter(({ balon }) => yaziOku(balon.id) === '').length, disi = degisen.filter((d) => d.o.uygun === false).length;
    taslakYaz({});
    const parca = `${String(numune.sira)}. parça kaydedildi`;
    if (disi > 0) bildir('uyari', `${parca}, ${String(disi)} ölçü sınır dışı. Değerin doğru olup olmadığı İşler sayfasında sorulur.`);
    else bildir(eksik > 0 ? 'bilgi' : 'tamam', eksik > 0 ? `${parca}, ${String(eksik)} ölçü eksik.` : `${parca}.`);
    const sonraki = eksik === 0 ? sonrakiParca(adim, parti, numune.sira) : null;
    if (sonraki !== null) { odakla.current = true; git(sonraki); }
  };
  const tus = (o: KeyboardEvent<HTMLDivElement>) => {
    if (o.key !== 'Enter' || !(o.target as HTMLElement).matches('[data-olculen]')) return;
    o.preventDefault();
    const hepsiAlan = alanlar(), sonrakiBos = hepsiAlan.slice(hepsiAlan.indexOf(o.target as HTMLInputElement) + 1).find((k) => k.value === '');
    if (sonrakiBos) sonrakiBos.focus(); else void kaydet();
  };
  // Dar ekranda resim tablonun üstünde açılır; numaraya basan kişi onu görsün.
  const resimKabi = useRef<HTMLElement>(null);
  const goster = useRef(false);
  useEffect(() => {
    if (!goster.current) return;
    goster.current = false;
    resimKabi.current?.scrollIntoView?.({ block: 'start' });
  }, [odak, resimAcik]);
  const balonaBak = (no: number) => { odakYaz((e) => ({ id: no, n: (e?.n ?? 0) + 1 })); };

  // Telefonda her ölçü bir karttır; numarası ölçünün yanında durur, ayrı satır tutmaz.
  const noDugmesi = ({ balon: b }: OlcuYeri) => <button type="button" className="km-ek-no" aria-pressed={odak?.id === b.no} aria-label={`${String(b.no)} numaralı ölçüyü resimde göster`} onClick={() => { resimAcikYaz(true); balonaBak(b.no); goster.current = !yanYana; }}>{b.no}</button>;
  const sutunlar: Sutun<OlcuYeri>[] = [
    ...(telefon ? [] : [{ anahtar: 'no', baslik: 'No', hucre: noDugmesi }]),
    { anahtar: 'olcu', baslik: 'Ölçü', kartta: true, hucre: (s) => <span className="km-ek-h">{telefon && noDugmesi(s)} <b>{s.balon.nominal}</b>{s.balon.kritik && <Rozet ton="uyari">Kritik</Rozet>}</span> },
    { anahtar: 'sinir', baslik: 'Sınır ve alet', kartta: true, hucre: ({ balon: b }) => <span className="km-ek-h">{olcuSiniri(b)}{b.alet !== null && <small>{b.alet}</small>}</span> },
    { anahtar: 'deger', baslik: 'Ölçülen', kartta: true, hucre: ({ balon: b }) => {
      const ortak = {
        className: 'km-ek-girdi', 'data-olculen': '', disabled: kilitli, value: yaziOku(b.id), onFocus: () => { if (resimAcik) balonaBak(b.no); },
        onChange: (o: { target: { value: string } }) => { taslakYaz({ ...taslak, [b.id]: o.target.value }); },
      };
      return mastarMi(b)
        ? <select {...ortak} aria-label={`Ölçü ${String(b.no)}, ${b.nominal}: sonuç`}><option value="">Seçin</option><option value="gecer">Geçer</option><option value="gecmez">Geçmez</option></select>
        : <input {...ortak} inputMode="decimal" autoComplete="off" aria-label={`Ölçü ${String(b.no)}, ${b.nominal}: ölçülen`} />;
    } },
    { anahtar: 'sonuc', baslik: 'Sonuç', kartta: true, hucre: ({ balon: b }) => {
      const o = olcuyuOku(b, yaziOku(b.id)), [son, ...eski] = olculen.get(b.id) ?? [];
      return (
        <span className="km-ek-h">
          {o.hata !== null ? <span className="km-ek-hata">{o.hata}</span> : o.uygun === null ? <span className="km-ek-soluk">Bekliyor</span> : <Rozet ton={o.uygun ? 'tamam' : 'hata'}>{o.uygun ? 'Uygun' : 'Sınır dışı'}</Rozet>}
          {o.oneri !== null && taslak[b.id] !== undefined && !kilitli && <button type="button" className="km-ek-oneri" onClick={() => { taslakYaz({ ...taslak, [b.id]: ondalikYazi(o.oneri!) }); }}>{ondalikYazi(o.oneri)} mı?</button>}
          {son !== undefined && taslak[b.id] === undefined && <small>{son.kisi ?? KAYNAK_ADI[son.kaynak]}, {tarihSaatMetni(son.zaman)}</small>}
          {eski.length > 0 && <small>Önce {eski.map(olculenMetni).join(', ')}</small>}
        </span>
      );
    } },
  ];

  const gorunen = gorunenNumuneler(parti.numuneler, numune.sira, telefon && !hepsi);
  const olculmus = parti.numuneler.filter((n) => n.hal === 'tamam' && n.sira !== numune.sira).length;
  const resim = (odak === null ? undefined : satirlar.find((s) => s.balon.no === odak.id)?.resim) ?? satirlar[0]?.resim ?? null;
  const resimdekiler = useMemo(() => [...olculer.values()].filter((o) => o.resim.id === resim?.id && adim.balonlar.includes(o.balon.id)).map((o) => cizimBalonu(o.balon)), [olculer, resim, adim.balonlar]);
  // Resim, tablodaki değerleri gösterir: kaydedilmiş ya da yazılmakta olan.
  const resimOlcumleri: Record<number, Olcum> = {};
  for (const s of satirlar) {
    const yazi = yaziOku(s.balon.id), { uygun } = olcuyuOku(s.balon, yazi);
    if (s.resim.id === resim?.id && uygun !== null) resimOlcumleri[s.balon.no] = { v: mastarMi(s.balon) ? (uygun ? 'Geçer' : 'Geçmez') : olcuOku(yazi)!, ok: uygun, at: Date.parse(olculen.get(s.balon.id)?.[0]?.zaman ?? '') || 0 };
  }
  const sayildi = parcaSayildi(adim, parti, numune.sira);
  const durum = engel ?? (hazir ? `${String(numune.sira)}. parça, ${String(satirlar.length)} ölçü.${sayildi ? '' : ' Bu parça henüz sayılmadı.'}` : 'Yükleniyor');
  return (
    <div className="km-ek-olcum" data-resim={resimAcik && resim !== null ? '' : undefined}>
      <div className="km-ek-numuneler" role="group" aria-label="Ölçülecek parçalar">
        {gorunen.map((n) => {
          const taslakli = TASLAKLAR.has(taslakAdi({ ...yer, sira: n.sira })), geldi = parcaSayildi(adim, parti, n.sira);
          return (
            <button key={n.sira} type="button" className="km-ek-numune" aria-pressed={n.sira === numune.sira} data-hal={n.hal} data-eksik={n.eksik > 0 ? '' : undefined} data-soluk={geldi ? undefined : ''} data-taslak={taslakli ? '' : undefined}
              aria-label={`${String(n.sira)}. parça, ${NUMUNE_YAZISI[n.hal]}${geldi ? '' : ', henüz sayılmadı'}${taslakli ? ', kaydedilmemiş değer var' : ''}`} onClick={() => { git(n.sira); }}>{n.sira}</button>
          );
        })}
        {telefon && olculmus > 0 && <Dugme simge={hepsi ? 'up' : 'down'} onClick={() => { hepsiYaz((h) => !h); }}>{hepsi ? 'Ölçülenleri gizle' : `${sayiMetni(olculmus)} parça ölçüldü`}</Dugme>}
        {gorunen.length < parti.numuneler.length && parti.numuneler.length > NUMUNE_SINIRI && (
          <span className="km-ek-git" data-yazi-degil=""><Girdi etiket={`Parçaya git (${sayiMetni(parti.numuneler.length)} parça)`} type="number" inputMode="numeric" min={1} defaultValue=""
            onChange={(o) => { const n = Number(o.target.value); if (parti.numuneler.some((x) => x.sira === n)) git(n); }} /></span>
        )}
      </div>
      {engel === null && secilebilir.length > 0 && (
        <span className="km-ek-alet" data-yazi-degil=""><Secim etiket="Ölçü aleti" value={alet?.id ?? ''} onChange={(o) => { aletSecimiYaz(o.target.value); }}
          secenekler={[{ deger: '', baslik: 'Seçilmedi' }, ...secilebilir.map((a) => ({ deger: a.id, baslik: [a.no, a.type].filter(Boolean).join(' · ') }))]} /></span>
      )}
      {resimAcik && resim !== null && (
        <section className="km-ek-resim" ref={resimKabi} aria-label={`Teknik resim: ${resim.ad}`}>
          <Resim key={resim.id} resim={resim} kontrol={{
            balonlar: resimdekiler, balonlarYaz: () => undefined, olcumler: resimOlcumleri, olcumlerYaz: () => undefined, saltOkunur: true, olcumYok: true, ozellikGizli: true, odak,
            secildi: (no) => { const s = satirlar.find((x) => x.balon.no === no); if (s) alanlar()[satirlar.indexOf(s)]?.focus(); },
          }} />
        </section>
      )}
      <div className="km-ek-tablo" ref={kap} onKeyDown={tus}>
        {kayitlar.isError && !hazir ? <DurumKutusu durum="hata" hata={kayitlar.error} yenile={() => { void kayitlar.refetch(); }} />
          : <Tablo<OlcuYeri> etiket={`${String(numune.sira)}. parçanın ölçüleri`} satirlar={satirlar} sutunlar={sutunlar} satirAnahtari={({ balon }) => balon.id} kip="kayit" sabitSira sikisik />}
      </div>
      <div className="km-ek-eylem">
        {(hata !== null || okunamadi) && <Bant ton="hata" rol="alert" baslik="Kaydedilmedi">{hata ?? 'Okunamayan değer var; düzeltip yeniden kaydedin.'} Yazdıklarınız duruyor.</Bant>}
        <span className="km-ek-soluk" role="status">{durum}</span>
        {resim !== null && <Dugme simge="file" aria-expanded={resimAcik} onClick={() => { resimAcikYaz((a) => !a); }}>{resimAcik ? 'Resmi kapat' : 'Resmi göster'}</Dugme>}
        {engel === null && <Dugme tur="birincil" simge="check" yukleniyor={yaz.isPending} disabled={kilitli || degisen.length === 0} onClick={() => { void kaydet(); }}>Kaydet, sonraki parça</Dugme>}
      </div>
      {!yanYana && !resimAcik && resim === null && <p className="km-ek-soluk"><Simge ad="alert" boyut="k" /> Bu ölçülerin resmi bulunamadı.</p>}
    </div>
  );
}
