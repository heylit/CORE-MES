import { useEffect, useRef, useState } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OkutCozCevabi, SepetCevabi, SepetEkleGovdesi, SepetSatiri, SepetTeslimEtCevabi, SepetTeslimEtGovdesi, TasimaGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BaskaIsPenceresi, baskaIsOnayla, SoranSatirlar } from './BaskaIsOnayi.tsx';
import { birimliMiktar, KONUM_ETIKETI, miktarGirdisi, miktarMetni } from './gorunum.ts';
import { birakmaHedefi, ELDEN_NOTU, hedefAdi, kartFazlalari, kisiHedefiMi, sepetTasinir, type OkutHedefi } from './okut-akisi.ts';
import { baskaYere, birakmaBasi, okutarakSec } from './birakma-secimi.ts';
import { hataMetni, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';
import type { IslemSonucu } from './OkutDuzeni.tsx';
import './stok.css';
import { parcasi, turSimgesi } from './malzeme-takibi.ts';
import { Adet, Kalem, kutuyaMiktar, Soz } from './okut-parcalari.tsx';
import { Ayrinti } from './SikSatir.tsx';

// Taşıma sepeti (1338 a): kişinin sunucudaki sepetidir (Soru 133); depo sepetiyle aynı satırlar, aynı önbellek. Art arda okutulan
// malzeme buraya düşer; sepet doluyken okutulan yer bırakma hedefi olur. Sepet stok ayırmaz (1342 a): bırakırken sunucu yeniden denetler.
export const SEPET_ANAHTARI = [...anahtarlar.hepsi, 'sepet'] as const;
// Satır silinirken bırakma başlamaz: hedefi raf olan satırın stoğu taşınır, silinmiş satır yüzünden de "bırakılamadı" denirdi.
const CIKARMA_ANAHTARI = [...SEPET_ANAHTARI, 'cikar'] as const;
export const useSepettenCikariliyor = () => useIsMutating({ mutationKey: CIKARMA_ANAHTARI }) > 0;
export function useTasimaSepeti(acik = true, yenile?: number) {
  return useQuery({ queryKey: SEPET_ANAHTARI, queryFn: () => api.get<SepetCevabi>('/stok/sepet'), enabled: acik, ...(yenile ? { refetchInterval: yenile } : {}) });
}
// Sepet miktarı üç ondalıklıdır; kalan kayan nokta hatası taşımasın diye bindelikle hesaplanır.
const kalanMiktar = (sepette: string, giden: string): string => String(Math.round(Number(sepette) * 1000 - Number(giden) * 1000) / 1000);
// 3085 (Arayüz N1): sonucu okutulan kartı "Sepete eklendi · Geri al" ile söyler; ayrıca bildirim çıkmaz.
export function useSepeteAt(sonra?: () => void) {
  return useStokKomutu((g: SepetEkleGovdesi) => korumaliPost<SepetCevabi>('/stok/sepet/satir-ekle', g), null, sonra);
}

const satirAdi = (s: SepetSatiri): string => s.malzemeAd ?? s.malzemeKod ?? `Malzeme #${s.malzemeId}`;
const hedefMetni = (h: OkutHedefi): string =>
  (kisiHedefiMi(h) ? `${h.alici.ad ?? 'Okutulan kişi'} · ${h.istasyon.ad}` : `${h.ad ?? h.kod} · ${KONUM_ETIKETI[h.tur]}`);

// Sepetim (3339 a, 5768): okuyucunun hemen altında hep açık kart; genişte yanındadır. Ne yapılacağı (nereye, bırakma formu) kartın içindedir:
// `birakmaYeri`ne OkutAlani çizer, form açıkken liste gizlenir (CSS).
const simgesi = (s: SepetSatiri): SimgeAdi => turSimgesi(s.takip?.t.tur);
const kacMetni = (s: SepetSatiri): string => (s.birim ? birimliMiktar(s.miktar, s.birim) : miktarMetni(s.miktar));
const yerVeLot = (s: SepetSatiri) => {
  const lot = s.refakat?.etiket ?? s.partiEtiketi;
  return s.hedef ? <><Simge ad="pin" boyut="k" /> {[s.hedef.ad ?? s.hedef.kod, lot].filter(Boolean).join(' · ')}</> : <><Simge ad="depo-rafi" boyut="k" /> {[s.kaynakKonumKod, lot].filter(Boolean).join(' · ') || 'Yeri yazılı değil'}</>;
};
export function SepetBolmesi({ satirlar: gelen, birakmaYeri }: { satirlar: SepetSatiri[] | undefined; birakmaYeri: (el: HTMLDivElement | null) => void }) {
  const istemci = useQueryClient();
  const cikar = useStokKomutu((g: { id: number }) => api.post<SepetCevabi>(`/stok/sepet/satirlar/${g.id}/sil`, {}).then((c) => { istemci.setQueryData(SEPET_ANAHTARI, c); return c; }), 'Sepetten çıkarıldı.', undefined, undefined, undefined, CIKARMA_ANAHTARI);
  const [ayrinti, setAyrinti] = useState<SepetSatiri | null>(null);
  // Panel açıldıktan sonra eklenen en son satır vurgulanır; açılışta var olanlar vurgulanmaz.
  // `satirlar` yüklenmemişse undefined: açılıştaki en büyük kimlik ilk yüklemede alınır.
  const satirlar = gelen ?? [];
  const enBuyuk = satirlar.reduce((m, s) => Math.max(m, s.id), 0);
  const [ilk, setIlk] = useState<number | null>(gelen === undefined ? null : enBuyuk);
  useEffect(() => { if (ilk === null && gelen !== undefined) setIlk(enBuyuk); }, [ilk, gelen, enBuyuk]);
  const yeniId = ilk !== null && enBuyuk > ilk ? enBuyuk : null;
  // Uzun sepette sona eklenen satır ekranın altında kalmasın.
  const yeniSatir = useRef<HTMLLIElement>(null);
  useEffect(() => { if (yeniId !== null) yeniSatir.current?.scrollIntoView?.({ block: 'nearest' }); }, [yeniId]);
  const sayi = satirlar.length;
  const fazlalar = kartFazlalari(satirlar);
  return (
    <section className="tc-okp tc-okp-kart tc-stok-sepet-bolme" aria-label="Sepetim" {...(sayi === 0 ? { 'data-bos': '' } : {})}>
      <h3><Simge ad="cart" />Sepetim<b>{sayi}</b></h3>
      {sayi > 0 && (
        <ul aria-label="Sepetteki kalemler">
          {satirlar.map((s) => (
            <li key={s.id} {...(s.id === yeniId ? { ref: yeniSatir, 'data-yeni': '' } : {})}>
              <Kalem simge={simgesi(s)} ad={satirAdi(s)} alt={yerVeLot(s)} ac={s.takip && (() => setAyrinti(s))}
                sag={<><b>{kacMetni(s)}</b><Dugme simge="x" aria-label={`${satirAdi(s)} sepetten çıkar`} title="Sepetten çıkar" yukleniyor={cikar.komut.isPending && cikar.komut.variables?.id === s.id} onClick={() => cikar.komut.mutate({ id: s.id })} /></>} />
              <KartFazlasi s={s} fazlalar={fazlalar} />
              {s.id === yeniId && <span className="tc-gizli-etiket" role="status">Az önce eklendi</span>}
            </li>
          ))}
        </ul>
      )}
      <div ref={birakmaYeri} className="tc-okp-birakma-yeri" />
      {ayrinti?.takip && <Ayrinti t={ayrinti.takip.t} parca={parcasi(ayrinti.takip)} kapat={() => setAyrinti(null)} />}
    </section>
  );
}

// 4703: kartın kalanından fazlası geçer, ama görünür.
export function KartFazlasi({ s, fazlalar }: { s: SepetSatiri; fazlalar: ReadonlyMap<number, string> }) {
  const metin = s.refakat && s.kartKalani ? fazlalar.get(s.refakat.id) : undefined;
  return metin === undefined ? null : <span className="tc-stok-not tc-stok-kart-fazlasi">{metin}</span>;
}

// Sepet simgesi ve kalem sayısı (3339 a): bölme başlığında ve üst çubukta aynı işaret.
export function SepetIkonu({ sayi }: { sayi: number }) {
  return (
    <span className="tc-stok-sepet-ikon" aria-hidden="true">
      <Simge ad="cart" />
      {sayi > 0 && <span className="tc-stok-sepet-rozet">{sayi > 99 ? '99+' : sayi}</span>}
    </span>
  );
}

// Bırakma (1338 a): okutulan yer ya da kişi hedeftir; satırlar işaretli ve tam miktarla gelir. İşareti kaldırılan ya da azaltılan
// satırın kalanı sepette kalır (parçalı bırakma). Her satır ayrı kayıttır; biri reddedilirse ötekiler yazılmış kalır ve nedeni söylenir.
interface Secim { secili: boolean; miktar: string }
interface Birakilan { kayitlar: string[]; hatalar: string[]; teslimNolari: string[] }
// 5279: başka iş için getirilmiş malzemeyi taşıyan satırlar yazılmadan kalır; ötekiler gitmiştir. Onaylanınca yalnız bunlar yeniden gider.
type SoranSatir = { govde: SepetTeslimEtGovdesi['satirlar'][number]; ad: string; neden: string };
const tamMiktar = (s: SepetSatiri): string => kutuyaMiktar(s.miktar);
// `okutma` (1919 a): okutulan etiketin eşleştiği satırlar; ilk okutma "hepsi seçili"yi bırakır, sonrakiler ekler.
// `gonder`: Kaydet komutu sayacı; arttıkça seçilenler bırakılır.
// `hemen`: gideceği yer belli olan malzeme sorulmadan bırakılır; form yalnız sunucu soru sorar ya da reddederse iş görür.
export function Birakma({ hedef, satirlar, bitti, vazgec, okutma = null, gonder = 0, hemen = false }: {
  hedef: OkutHedefi; satirlar: SepetSatiri[]; bitti: (sonuc: IslemSonucu) => void; vazgec: () => void; okutma?: { ids: number[]; sira: number } | null; gonder?: number; hemen?: boolean;
}) {
  const depocu = useIslem('stok.transfer');
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  // 4595 a: emre giden kartsız lotun refakat kaydı bırakırken sunucuda açılır; yalnız uyarı varsa söylenir.
  const kartiSoyle = useAcilanKartBildirimi('gidiyor');
  const [secim, setSecim] = useState<Record<number, Secim>>(() => {
    const { secili } = birakmaBasi(satirlar, hedef);
    return Object.fromEntries(satirlar.map((s) => [s.id, { secili: secili.has(s.id), miktar: tamMiktar(s) }]));
  });
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const [reddedilen, setReddedilen] = useState<string[]>([]);
  const [soru, setSoru] = useState<{ once: Birakilan; satirlar: SoranSatir[] } | null>(null);
  const ayar = (id: number, d: Partial<Secim>) => setSecim((x) => ({ ...x, [id]: { ...(x[id] ?? { secili: false, miktar: '' }), ...d } }));
  const secilen = satirlar.filter((s) => secim[s.id]?.secili && (secim[s.id]?.miktar.trim() ?? '') !== '');
  const fazlalar = kartFazlalari(secilen.map((s) => ({ ...s, miktar: miktarGirdisi(secim[s.id]!.miktar) })));
  // 3085: sonuç kartı kalıcıdır; hiçbiri yazılamadıysa form açık kalır ve "Yapılmadı" nedeniyle burada görünür.
  const sonucuSoyle = ({ kayitlar, hatalar, teslimNolari }: Birakilan) => {
    setReddedilen(hatalar);
    if (kayitlar.length === 0) { bildir('hata', 'Bırakılamadı.'); return; }
    const kisiye = kisiHedefiMi(hedef);
    // İstasyona bırakılan teslim karşı taraf alana kadar yoldadır; ara alan, depo içi taşıma ve elden teslim hemen yerindedir.
    const yolda = !kisiye && hedef.tur === 'istasyon' && teslimNolari.length > 0;
    const baslik = kisiye ? `Elden teslim edildi: ${hedefMetni(hedef)}` : yolda ? `Teslim edildi: ${hedefMetni(hedef)}` : `Bırakıldı: ${hedefMetni(hedef)}`;
    bildir(hatalar.length === 0 ? 'tamam' : 'hata', baslik);
    bitti({ ton: yolda ? 'yolda' : 'yapildi', baslik, satirlar: [...kayitlar, ...hatalar.map((h) => `Bırakılamadı: ${h}`)], teslimNolari });
  };
  const birak = useMutation({
    mutationFn: async (onaylanan: typeof soru) => {
      const teslim: SepetTeslimEtGovdesi['satirlar'] = onaylanan?.satirlar.map((x) => x.govde) ?? [];
      const kayitlar = [...onaylanan?.once.kayitlar ?? []], hatalar = [...onaylanan?.once.hatalar ?? []], teslimNolari = [...onaylanan?.once.teslimNolari ?? []];
      const soranlar: SoranSatir[] = [];
      let acilanKartlar: SepetTeslimEtCevabi['acilanKartlar'];
      for (const s of onaylanan === null ? secilen : []) {
        const m = miktarGirdisi(secim[s.id]!.miktar);
        const tamami = m === miktarGirdisi(tamMiktar(s));
        if (kisiHedefiMi(hedef) || !sepetTasinir(depocu, s.refakat != null, hedef) || s.kaynakKonumId === null) {
          teslim.push({ satirId: s.id, hedef: birakmaHedefi(hedef), ...(tamami ? {} : { miktar: m }) });
          continue;
        }
        // Depo içi taşıma onay beklemez (Yerleştir ile aynı uç); sepet satırı sonra düşer ya da azalır.
        try {
          const g: TasimaGovdesi = { malzemeId: s.malzemeId, kaynakKonumId: s.kaynakKonumId, partiId: s.partiId, hedefKonumId: hedef.konumId, miktar: m, aciklama: 'Taşıma sepeti' };
          await korumaliPost('/stok/tasima', g);
          if (tamami) await api.post(`/stok/sepet/satirlar/${s.id}/sil`, {});
          else await api.post(`/stok/sepet/satirlar/${s.id}/degistir`, { miktar: kalanMiktar(s.miktar, m) });
          kayitlar.push(`${satirAdi(s)} · ${miktarMetni(m)}`);
        } catch (h) { hatalar.push(`${satirAdi(s)}: ${hataMetni(h)}`); }
      }
      if (teslim.length > 0) {
        const c = await korumaliPost<SepetTeslimEtCevabi>('/stok/sepet/gonder', {
          satirlar: teslim, kaynakKimligi: kimlik, aliciKodu: kisiHedefiMi(hedef) ? hedef.alici.kod : null,
        } satisfies SepetTeslimEtGovdesi);
        const adi = (id: number): string => { const s = satirlar.find((x) => x.id === id); return onaylanan?.satirlar.find((x) => x.govde.satirId === id)?.ad ?? (s ? satirAdi(s) : 'Kalem'); };
        for (const t of c.teslimler) {
          kayitlar.push(`${adi(t.satirId)} · ${t.teslimNo}`);
          teslimNolari.push(t.teslimNo);
        }
        acilanKartlar = c.acilanKartlar;
        for (const k of c.kalanlar) {
          const govde = teslim.find((x) => x.satirId === k.satirId);
          if (k.baskaIs !== undefined && govde) soranlar.push({ govde: { ...govde, baskaIsOnayi: baskaIsOnayla(k.baskaIs) }, ad: adi(k.satirId), neden: k.neden });
          else hatalar.push(`${adi(k.satirId)}: ${k.neden}`);
        }
      }
      return { kayitlar, hatalar, teslimNolari, acilanKartlar, soranlar };
    },
    onSuccess: ({ soranlar, acilanKartlar, ...sonuc }) => {
      setKimlik(yeniIstekKimligi());
      kartiSoyle(acilanKartlar);
      if (soranlar.length > 0) { setSoru({ once: sonuc, satirlar: soranlar }); return; }
      setSoru(null);
      sonucuSoyle(sonuc);
    },
    onError: (h) => { setReddedilen([hataMetni(h)]); bildir('hata', hataMetni(h)); },
    onSettled: () => istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }),
  });
  // Hedef okutulunca form okuyucunun altında açılır; telefonda ekranın dışında kalıp "bir şey olmadı" sanılıyordu.
  const kok = useRef<HTMLFormElement>(null);
  // Reddedilince neden formun başında yazar ve ekrana gelir; uzun sepette aşağıda kalıp görünmüyordu.
  useEffect(() => { kok.current?.scrollIntoView?.({ block: 'start' }); }, [reddedilen]);
  const okutuldu = useRef(false);
  useEffect(() => {
    if (!okutma) return;
    setSecim((x) => {
      const onceki = new Set(satirlar.filter((s) => x[s.id]?.secili).map((s) => s.id));
      const yeni = okutarakSec({ secili: onceki, okutuldu: okutuldu.current }, okutma.ids).secili;
      return Object.fromEntries(satirlar.map((s) => [s.id, { secili: yeni.has(s.id), miktar: x[s.id]?.miktar ?? tamMiktar(s) }]));
    });
    okutuldu.current = true;
  }, [okutma, satirlar]);
  const cikariliyor = useSepettenCikariliyor();
  const gonderilen = useRef(gonder);
  const beklenenSilme = useRef(new Set<number>());
  useEffect(() => {
    if (gonder === gonderilen.current) return;
    if (cikariliyor) { for (const m of istemci.getMutationCache().findAll({ mutationKey: CIKARMA_ANAHTARI, status: 'pending' })) beklenenSilme.current.add((m.state.variables as { id: number }).id); return; }
    gonderilen.current = gonder;
    // Kaydet silmeyi beklediyse ve satır çıkarılamadıysa istenmeyen satır da giderdi; kişi hatayı görür, yeniden basar.
    const cikmadi = satirlar.some((s) => beklenenSilme.current.has(s.id));
    beklenenSilme.current.clear();
    if (cikmadi) return;
    if (secilen.length > 0 && !birak.isPending && soru === null) birak.mutate(null);
  }, [gonder, secilen.length, birak, soru, cikariliyor, istemci, satirlar]);
  const basladi = useRef(false);
  useEffect(() => { if (hemen && !basladi.current) { basladi.current = true; birak.mutate(null); } }, [hemen, birak]);
  const yerAdi = hedefAdi(hedef), cok = satirlar.length > 1;
  const kalan = satirlar.filter((s) => !secim[s.id]?.secili && baskaYere(s, hedef));
  return (
    <form ref={kok} className="tc-okp-birak tc-stok-birakma" aria-label={`Buraya bırak: ${hedefMetni(hedef)}`} onSubmit={(o) => { o.preventDefault(); if (secilen.length > 0 && !cikariliyor) birak.mutate(null); }}>
      {reddedilen.length > 0 && (
        <section className="tc-stok-sonuc-karti" data-ton="yapilmadi" role="alert" aria-label="İşlem sonucu">
          <div className="tc-stok-sonuc-bas"><Simge ad="alert" boyut="b" /><div><span className="tc-stok-sonuc-etiket">Yapılmadı</span><strong>Bırakılamadı, stok yerinde</strong></div></div>
          <ul className="tc-stok-sonuc-satirlar">{reddedilen.map((h) => <li key={h}>{h}</li>)}</ul>
          <p className="tc-stok-not">Başka yer okutun ya da miktarı düzeltip yeniden deneyin.</p>
        </section>
      )}
      <ul aria-label="Bırakılacaklar">
        {satirlar.map((s) => {
          const x = secim[s.id] ?? { secili: false, miktar: '' }, ad = satirAdi(s);
          const parcali = x.secili && x.miktar.trim() !== '' && Number(miktarGirdisi(x.miktar)) < Number(s.miktar);
          return (
            <li key={s.id} data-secilir={cok ? '' : undefined} data-secili={x.secili ? '' : undefined}>
              {cok && <input type="checkbox" aria-label={`${ad} bırakılsın`} checked={x.secili} onChange={(o) => ayar(s.id, { secili: o.target.checked })} />}
              <div>
                <Kalem simge={simgesi(s)} ad={ad} alt={yerVeLot(s)}
                  sag={x.secili ? <Adet etiket={`${ad} miktarı`} deger={x.miktar} yaz={(m) => ayar(s.id, { miktar: m })} birim={s.birim} enCok={Number(s.miktar)} /> : <b>{kacMetni(s)}</b>} />
                {parcali && <small>Kalanı sepette kalır</small>}
                {x.secili && <KartFazlasi s={s} fazlalar={fazlalar} />}
                {x.secili && baskaYere(s, hedef) && <Soz simge="alert" ton="uyari">Bu malzemenin gideceği yer {s.hedef!.ad ?? s.hedef!.kod}.</Soz>}
              </div>
            </li>
          );
        })}
      </ul>
      {cok && kalan.length > 0 && <Soz simge="pin">İşaretsiz olanın gideceği yer başka; buraya bırakacaksanız işaretleyin.</Soz>}
      {kisiHedefiMi(hedef) && <Soz simge="user">{ELDEN_NOTU(hedef.alici.ad)}</Soz>}
      <div className="tc-okp-birak-son">
        <Dugme simge="x" aria-label="Başka yer seç" title="Başka yer seç" onClick={vazgec} />
        <Dugme tur="birincil" type="submit" simge="check" yukleniyor={birak.isPending} disabled={secilen.length === 0 || cikariliyor}>{yerAdi}: bırak{cok ? ` (${String(secilen.length)})` : ''}</Dugme>
      </div>
      <BaskaIsPenceresi acik={soru !== null} yukleniyor={birak.isPending} onayla={() => birak.mutate(soru)}
        vazgec={() => {
          setSoru(null);
          // Hiçbir şey yazılmadıysa kişi forma döner; vazgeçmek hata değildir.
          if (soru === null || soru.once.kayitlar.length + soru.once.hatalar.length === 0) return;
          sonucuSoyle({ ...soru.once, hatalar: [...soru.once.hatalar, ...soru.satirlar.map((x) => `${x.ad}: ${x.neden}`)] });
        }}>
        <SoranSatirlar satirlar={soru?.satirlar.map((x) => ({ id: Number(x.govde.satirId), ad: x.ad, neden: x.neden })) ?? []} />
      </BaskaIsPenceresi>
    </form>
  );
}

// Başkasının sepetindeki miktar (1342 a): yalnız bilgi, stok ayrılmaz.
export function BaskaSepetler({ c, konumId, malzemeId }: { c: OkutCozCevabi; konumId?: number; malzemeId?: number }) {
  const liste = ('baskaSepetler' in c ? c.baskaSepetler ?? [] : [])
    .filter((x) => (konumId === undefined || x.konumId === konumId) && (malzemeId === undefined || x.malzemeId === malzemeId));
  if (liste.length === 0) return null;
  return (
    <p className="tc-stok-not" role="note">
      {liste.map((x) => <Rozet key={`${x.konumId}-${x.malzemeId}-${x.partiId ?? 0}-${x.kisiAd ?? ''}`} ton="bilgi">{x.kisiAd ?? 'Başka biri'} sepetinde · {miktarMetni(x.miktar)}</Rozet>)}
    </p>
  );
}
