import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { KmIlkParcaBekleyenCevabi, KmIlkParcaCevabi, KmIlkParcaGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { CokSatir, Dugme, OnayPenceresi, Rozet, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { ilkParcaGerekceIster, ilkParcaOlcuOzeti, ilkParcaOnayMetni, ilkParcaPeriyodikBekliyor, PERIYODIK_BEKLER, PERIYODIK_YERI } from '../../ilk-parca-olcusu.ts';
import { parcaRevMetni } from '#paylasilan/sozlesme/emir-durumu.ts';

type Emir = KmIlkParcaBekleyenCevabi['emirler'][number];
type Karar = KmIlkParcaGovdesi['karar'];

export const ILK_PARCA_ANAHTARI = ['kalite-merkezi', 'ilk-parca', 'bekleyenler'] as const;
// Uygulamadaki gibi 15 sn'de bir yenilenir: Arkon'da yeni ilk parça çıkınca liste kendiliğinden gelir.
const YOKLAMA_MS = 15_000;
const OZET_TONU = { iyi: 'tamam', kotu: 'hata', uyari: 'uyari' } as const;
export const ilkParcaGovdesi = (e: Pick<Emir, 'isEmriId'>, karar: Karar, gerekce?: string): KmIlkParcaGovdesi => ({
  karar, ...(e.isEmriId === null ? {} : { isEmriId: e.isEmriId }), ...(gerekce?.trim() ? { gerekce: gerekce.trim() } : {}),
});
const satirAnahtari = (e: Emir): string => `${String(e.uretimEmriId)}:${String(e.isEmriId ?? '')}`;

// 325 a: ilk parça kararı bekleyen açık emirler, 744 a ile adım başına (satırda OP; karar o adıma gider, iş emirsiz eski emirde OP yok).
// Karar onay işlemi ister; liste yalnız onaylayabilen kişide istenir. 4591: satırlar Bugün'ün ortak tablosundadır; kanca satırları,
// kararı ve gerekçe penceresini verir. 4901: ölçüsü tam olan ilk parça tek dokunuşla onaylanır; ötekinde ve rette pencere gerekçe ister.
export type IlkParcaEmri = Emir;
export function useIlkParcaKarari(etkin: boolean) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [acikKarar, acikKararYaz] = useState<{ emir: Emir; secim: Karar } | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const pencereAc = (emir: Emir, secim: Karar) => { gerekceYaz(''); acikKararYaz({ emir, secim }); };
  const liste = useQuery({
    queryKey: ILK_PARCA_ANAHTARI,
    queryFn: () => api.get<KmIlkParcaBekleyenCevabi>('/kalite-merkezi/ilk-parca/bekleyenler'),
    refetchInterval: YOKLAMA_MS, enabled: etkin,
  });
  const karar = useMutation({
    // Karar tekrar korumalıdır: cevabı kaybolan gönderim aynı kimlikle yinelenir, deftere ikinci karar yazılmaz.
    mutationFn: ({ emir, secim, neden }: { emir: Emir; secim: Karar; neden?: string }) => tekrarKorumaliGonder((d) => api.post<KmIlkParcaCevabi>(
      `/kalite-merkezi/ilk-parca/${String(emir.uretimEmriId)}/karar`,
      ilkParcaGovdesi(emir, secim, neden),
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: (cevap, { emir, secim }) => {
      acikKararYaz(null);
      if (cevap.uyari !== undefined) bildir('uyari', cevap.uyari);
      else bildir('tamam', `${secim === 'onay' ? 'İlk parça onaylandı' : 'İlk parça reddedildi'}: ${String(cevap.adet)} adet`);
      istemci.setQueryData<KmIlkParcaBekleyenCevabi>(ILK_PARCA_ANAHTARI, (o) => o && { emirler: o.emirler.filter((e) => satirAnahtari(e) !== satirAnahtari(emir)) });
      void istemci.invalidateQueries({ queryKey: ILK_PARCA_ANAHTARI });
    },
    // Pencere ve yazılan gerekçe açık kalır; liste yenilenir, çünkü ret çoğunlukla ölçünün bu arada değişmesindendir.
    onError: (h) => { bildir('hata', hataIletisi(h, 'Karar verilemedi.')); void istemci.invalidateQueries({ queryKey: ILK_PARCA_ANAHTARI }); },
  });
  const bekleyen = karar.isPending ? satirAnahtari(karar.variables.emir) : null;
  const islem = (e: Emir) => (ilkParcaPeriyodikBekliyor(e) ? null : (
    <span className="tc-km1-gorev-eylem">
      <Dugme tur="ikincil" disabled={bekleyen !== null} yukleniyor={bekleyen === satirAnahtari(e) && karar.variables?.secim === 'onay'}
        onClick={() => { if (ilkParcaGerekceIster(e, 'onay')) pencereAc(e, 'onay'); else karar.mutate({ emir: e, secim: 'onay' }); }}>Onayla</Dugme>
      <Dugme disabled={bekleyen !== null} onClick={() => { pencereAc(e, 'ret'); }}>Reddet</Dugme>
    </span>
  ));
  const olcuRozeti = (e: Emir) => {
    if (ilkParcaPeriyodikBekliyor(e)) return <><Rozet ton="uyari">{PERIYODIK_BEKLER}</Rozet><small className="tc-km1-soluk">{PERIYODIK_YERI}</small></>;
    const ozet = ilkParcaOlcuOzeti(e);
    return ozet && <Rozet ton={OZET_TONU[ozet.ton]}>{ozet.metin}</Rozet>;
  };
  const resimUyarisi = (e: Emir) => (e.resimUyarisi ? (
    <span className="tc-km1-rev-uyari" role="status">
      <Simge ad="alert" boyut="k" />{e.resimUyarisi}
      {e.parcaCizimBelgeId != null && <Link to={`/cizimler/belge/${String(e.parcaCizimBelgeId)}`}>{parcaRevMetni(e.parcaRevizyonu)}&apos;ı aç</Link>}
    </span>
  ) : null);
  // Pencere açıkken liste yenilenirse özet de yenilenir; satır listeden düştüyse açıldığı andaki hâli kalır.
  const secili = acikKarar && (liste.data?.emirler.find((e) => satirAnahtari(e) === satirAnahtari(acikKarar.emir)) ?? acikKarar.emir);
  const ret = acikKarar?.secim === 'ret';
  const pencere = (
    <OnayPenceresi
      acik={acikKarar !== null} baslik={ret ? 'İlk parça reddi' : 'İlk parça onayı'} onayMetni={ret ? 'Reddet' : 'Gerekçeyle onayla'} tehlikeli={ret} yukleniyor={karar.isPending}
      onayla={() => {
        if (acikKarar === null) return;
        if (gerekce.trim() === '') { bildir('hata', 'Gerekçe yazın.'); return; }
        karar.mutate({ ...acikKarar, neden: gerekce });
      }}
      vazgec={() => { acikKararYaz(null); }}
    >
      {secili && (
        <div className="tc-km-form">
          {ret
            ? <p>{secili.emirNo} emrinin{secili.opNo === null ? '' : ` Op ${String(secili.opNo)} adımında`} karar bekleyen {secili.kararBekleyenAdet} adedi reddedilir ve red olarak ayrılır. Bu işlem geri alınamaz.</p>
            : <p>{secili.emirNo}{secili.opNo === null ? '' : ` Op ${String(secili.opNo)}`}. {ilkParcaOnayMetni(secili)}</p>}
          <CokSatir etiket="Gerekçe" required rows={2} maxLength={500} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} />
        </div>
      )}
    </OnayPenceresi>
  );
  return { emirler: liste.data?.emirler ?? [], islem, olcuRozeti, resimUyarisi, pencere, anahtar: satirAnahtari };
}
