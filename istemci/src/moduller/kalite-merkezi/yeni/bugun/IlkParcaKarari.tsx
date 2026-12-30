import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { KmIlkParcaBekleyenCevabi, KmIlkParcaCevabi, KmIlkParcaGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmIlkParcaOlculeriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import type { KmNumuneCevabi, KmNumuneIsteGovdesi, KmOlcumGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { parcaRevMetni } from '#paylasilan/sozlesme/emir-durumu.ts';
import { BilgiListesi, Dugme, Rozet, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { ilkParcaGerekceIster, ilkParcaOlcuOzeti, ilkParcaOnayMetni, ilkParcaPeriyodikBekliyor, PERIYODIK_BEKLER, PERIYODIK_YERI } from '../../ilk-parca-olcusu.ts';
import { useOlcumYaz } from '../../studyo/veri.ts';
import { useTekYazim, type PanelAkisi } from '../is-akisi.tsx';
import { useKararEtiketi } from '../karar-etiketi.tsx';
import { AYIRMALAR_ANAHTARI } from './AyirmaKarari.tsx';
import { OLCUM_ISLERI_ANAHTARI } from './OlcumIsi.tsx';
import { OlcuPaneli } from './OlcuPaneli.tsx';

type Emir = KmIlkParcaBekleyenCevabi['emirler'][number];
type Karar = KmIlkParcaGovdesi['karar'];

export const ILK_PARCA_ANAHTARI = ['kalite-merkezi', 'ilk-parca', 'bekleyenler'] as const;
const OLCULER_ANAHTARI = ['kalite-merkezi', 'ilk-parca', 'olculer'] as const;
// Uygulamadaki gibi 15 sn'de bir yenilenir: Arkon'da yeni ilk parça çıkınca liste kendiliğinden gelir.
const YOKLAMA_MS = 15_000;
const OZET_TONU = { iyi: 'tamam', kotu: 'hata', uyari: 'uyari' } as const;
// Sunucudaki ILK_PARCA_NEDENI: numune bu nedenle ilk parçanın sayılır ve kararıyla kapanır.
const ILK_PARCA_NEDENI = 'İlk parça';
// `gorulen`: ekranda görülen en yeni ölçü. Arada yeni ölçü girildiyse sunucu onayı yazmaz; bilinmiyorsa (adımsız eski emir) gönderilmez.
export const ilkParcaGovdesi = (e: Pick<Emir, 'isEmriId'>, karar: Karar, gerekce?: string, gorulen?: number | null): KmIlkParcaGovdesi => ({
  karar, ...(e.isEmriId === null ? {} : { isEmriId: e.isEmriId }), ...(gerekce?.trim() ? { gerekce: gerekce.trim() } : {}), ...(gorulen === undefined ? {} : { sonOlcumId: gorulen }),
});
export const ilkParcaAnahtari = (e: Emir): string => `${String(e.uretimEmriId)}:${String(e.isEmriId ?? '')}`;

function ResimUyarisi({ e }: { e: Emir }) {
  if (!e.resimUyarisi) return null;
  return (
    <span className="tc-km1-rev-uyari" role="status">
      <Simge ad="alert" boyut="k" />{e.resimUyarisi}
      {e.parcaCizimBelgeId != null && <Link to={`/cizimler/belge/${String(e.parcaCizimBelgeId)}`}>{parcaRevMetni(e.parcaRevizyonu)}&apos;ı aç</Link>}
    </span>
  );
}

// 325 a: ilk parça kararı bekleyen açık emirler, 744 a ile adım başına (satırda OP; karar o adıma gider, iş emirsiz eski emirde OP yok).
// Karar onay işlemi ister; liste yalnız onaylayabilen kişide istenir. 4591: satırlar Bugün'ün ortak tablosundadır; kanca satırları ve
// paneli verir; paneli açan ve sıradakine geçen listedir. 4901: ölçüsü tam olan ilk parça satırdan tek dokunuşla onaylanır; gerekçe isteyen onay ve ret ölçülerin yanında verilir.
export type IlkParcaEmri = Emir;
export const useIlkParcaBekleyenler = (etkin: boolean, aralik = YOKLAMA_MS) => useQuery({
  queryKey: ILK_PARCA_ANAHTARI, queryFn: () => api.get<KmIlkParcaBekleyenCevabi>('/kalite-merkezi/ilk-parca/bekleyenler'), refetchInterval: aralik, enabled: etkin,
});
export function useIlkParcaKarari(etkin: boolean, yazabilir: boolean, ac: (e: Emir) => void) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const tek = useTekYazim();
  const etiket = useKararEtiketi();
  const liste = useIlkParcaBekleyenler(etkin);
  const yenile = () => Promise.all([ILK_PARCA_ANAHTARI, OLCULER_ANAHTARI, OLCUM_ISLERI_ANAHTARI, AYIRMALAR_ANAHTARI].map((queryKey) => istemci.invalidateQueries({ queryKey })));
  const karar = useMutation({
    // Karar tekrar korumalıdır: cevabı kaybolan gönderim aynı kimlikle yinelenir, deftere ikinci karar yazılmaz.
    mutationFn: ({ emir, secim, neden, gorulen }: { emir: Emir; secim: Karar; neden?: string; gorulen?: number | null | undefined; bitti?: PanelAkisi['bitti'] }) => tekrarKorumaliGonder((d) => api.post<KmIlkParcaCevabi>(
      `/kalite-merkezi/ilk-parca/${String(emir.uretimEmriId)}/karar`,
      ilkParcaGovdesi(emir, secim, neden, gorulen),
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: (cevap, { emir, secim, bitti }) => {
      const sonuc = `${secim === 'onay' ? 'İlk parça onaylandı' : 'İlk parça reddedildi'}: ${String(cevap.adet)} adet`;
      if (bitti !== undefined) return bitti({ ileti: cevap.uyari === undefined ? `${emir.emirNo}: ${sonuc}` : `${emir.emirNo}: ${sonuc}. ${cevap.uyari}`, ton: cevap.uyari === undefined ? 'tamam' : 'uyari', ...etiket.panele(cevap.etiketler) });
      etiket.bildirimle(cevap.etiketler);
      if (cevap.uyari !== undefined) bildir('uyari', cevap.uyari);
      else bildir('tamam', sonuc);
      istemci.setQueryData<KmIlkParcaBekleyenCevabi>(ILK_PARCA_ANAHTARI, (o) => o && { emirler: o.emirler.filter((e) => ilkParcaAnahtari(e) !== ilkParcaAnahtari(emir)) });
      void yenile();
      return undefined;
    },
    onSettled: tek.birak,
    // Panel ve yazılan gerekçe açık kalır; liste ve ölçüler yenilenir, çünkü ret çoğunlukla ölçünün bu arada değişmesindendir.
    onError: (h) => { bildir('hata', hataIletisi(h, 'Karar verilemedi.')); void yenile(); },
  });
  const bekleyen = karar.isPending ? ilkParcaAnahtari(karar.variables.emir) : null;
  const islem = (e: Emir) => (ilkParcaPeriyodikBekliyor(e) ? null : (
    <span className="tc-km1-gorev-eylem">
      {!ilkParcaGerekceIster(e, 'onay') && (
        <Dugme tur="ikincil" disabled={bekleyen !== null} yukleniyor={bekleyen === ilkParcaAnahtari(e)}
          onClick={() => { if (tek.al()) karar.mutate({ emir: e, secim: 'onay', gorulen: e.olcu?.sonOlcumId }); }}>Onayla</Dugme>
      )}
      <Dugme disabled={bekleyen !== null} aria-label={`${e.emirNo}${e.opNo === null ? '' : ` Op ${String(e.opNo)}`} ilk parça ölçülerini aç`} onClick={() => { ac(e); }}>Aç</Dugme>
    </span>
  ));
  const olcuRozeti = (e: Emir) => {
    if (ilkParcaPeriyodikBekliyor(e)) return <><Rozet ton="uyari">{PERIYODIK_BEKLER}</Rozet><small className="tc-km1-soluk">{PERIYODIK_YERI}</small></>;
    const ozet = ilkParcaOlcuOzeti(e);
    return ozet && <Rozet ton={OZET_TONU[ozet.ton]}>{ozet.metin}</Rozet>;
  };
  const panel = (e: Emir, akis: PanelAkisi) => (
    <IlkParcaPaneli
      emir={e} yazabilir={yazabilir} yenile={yenile} kapat={akis.kapat} yaziliyor={karar.isPending ? karar.variables.secim : null}
      karar={(secim, neden, gorulen) => { if (tek.al()) karar.mutate({ emir: e, secim, neden, gorulen, bitti: akis.bitti }); }}
    />
  );
  return { liste, emirler: liste.data?.emirler ?? [], islem, olcuRozeti, resimUyarisi: (e: Emir) => <ResimUyarisi e={e} />, panel };
}

function IlkParcaPaneli({ emir: e, yazabilir, yenile, kapat, yaziliyor, karar }: {
  emir: Emir; yazabilir: boolean; yenile: () => Promise<unknown>; kapat: () => void; yaziliyor: Karar | null; karar: (k: Karar, gerekce: string, gorulen: number | null | undefined) => void;
}) {
  const olcumYaz = useOlcumYaz();
  const olculer = useQuery({
    queryKey: [...OLCULER_ANAHTARI, e.uretimEmriId, e.isEmriId],
    queryFn: () => api.get<KmIlkParcaOlculeriCevabi>(`/kalite-merkezi/ilk-parca/${String(e.uretimEmriId)}/olculer?isEmriId=${String(e.isEmriId)}`),
    refetchInterval: YOKLAMA_MS, enabled: e.isEmriId !== null,
  });
  const o = olculer.data;
  // İlk ölçüyle birlikte bir kez istenir: aynı anda giden iki ölçü iki numune açmasın.
  const istenen = useRef<Promise<number> | null>(null);
  const numune = async (): Promise<number | undefined> => {
    if (o === undefined || o.numuneId !== null) return o?.numuneId ?? undefined;
    if (o.opNo === null || o.olculer.length === 0) return undefined;
    const govde: KmNumuneIsteGovdesi = { uretimEmriId: e.uretimEmriId, opNo: o.opNo, balonlar: o.olculer.map((x) => x.balonId), neden: ILK_PARCA_NEDENI };
    istenen.current ??= tekrarKorumaliGonder((d) => api.post<KmNumuneCevabi>(
      '/kalite-merkezi/studyo/numuneler/iste', govde, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )).then((c) => c.numune.id);
    try { return await istenen.current; } catch (h) { istenen.current = null; throw h; }
  };
  const yaz = async (g: KmOlcumGovdesi) => {
    const numuneId = await numune();
    return olcumYaz.mutateAsync({ ...g, ...(numuneId === undefined ? {} : { numuneId }), ...(e.isEmriId === null ? {} : { isEmriId: e.isEmriId }) });
  };
  const ozet = ilkParcaOlcuOzeti(e);
  const gerekceli = ilkParcaGerekceIster(e, 'onay');
  const ayrilacak = o?.onaydaAyrilacak ?? 0;
  return (
    <OlcuPaneli
      baslik={`İlk parça · ${e.emirNo}${e.opNo === null ? '' : ` · Op ${String(e.opNo)}`}`} kapat={kapat}
      bilgi={(
        <>
          <BilgiListesi satirlar={[
            ['Parça', `${e.parcaNo} ${e.parcaAd}`.trim() || null],
            ['Karar bekleyen', `${String(e.kararBekleyenAdet)} adet (emir ${String(e.adet)} adet)`],
            ['Ölçü', ozet && <Rozet ton={OZET_TONU[ozet.ton]}>{ozet.metin}</Rozet>],
            ...(ayrilacak > 0 ? [['Onaydan sonra', `${String(ayrilacak)} adet sağlam sayılmaz; sınır dışı ölçüm aralığında sayıldığı için ayrılan parça olarak karar bekler`] as const] : []),
          ]} />
          <ResimUyarisi e={e} />
        </>
      )}
      olculer={e.isEmriId === null ? [] : o?.olculer} hata={olculer.error} yenile={yenile} bosMesaj="Bu parçanın ölçüsü tanımlı değil."
      kararlar={{
        dugmeler: [{ karar: 'ret', etiket: 'Reddet', gerekceIster: true }, { karar: 'onay', etiket: gerekceli ? 'Gerekçeyle onayla' : 'Onayla', gerekceIster: gerekceli }],
        not: null,
      }}
      etki={(
        <p className="tc-km1-panel-etki">{ilkParcaOnayMetni(e)} Ret, bekleyen {e.kararBekleyenAdet} adedi red olarak ayırır; geri alınamaz.</p>
      )}
      karar={(k, gerekce) => { if (k !== 'sapma') karar(k, gerekce, o?.sonOlcumId); }} yaziliyor={yaziliyor}
      olc={yazabilir && o?.malzemeNo != null ? { malzemeNo: o.malzemeNo, uretimEmriId: e.uretimEmriId, numuneId: o.numuneId ?? undefined, yaz } : null}
    />
  );
}
