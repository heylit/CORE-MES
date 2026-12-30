import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { KmKaynaktaMuayeneOnayGovdesi, KmKaynaktaMuayeneSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Dugme, Girdi, Pencere } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { MuayeneBelgeleri, useMuayeneBelgeleri } from '../../../uretim-emirleri/disari.ts';
import { GIRIS_ANAHTARI } from '../bugun/GirisKarari.tsx';
import { YOK, zamanKisa } from '../bicim.ts';
import { SonIs, useAcilisKilidi, useVeSiradaki, useKapatmaSorusu, type PanelAkisi } from '../is-akisi.tsx';
import { muayeneOnayIhlali } from './ortak.ts';

const sayi = (m: string): number => (m.trim() === '' ? 0 : Number(m));

// 3809: kaynağında muayene onayı. Kalite zorunlu belgeleri yükler, sağlam ve red adedini girer, onaylar; adım kapanır ve 3708 kuralı
// yürür (sonraki adım fasonsa aktarım, değilse dönüş muayenenin sağlamıyla sınırlı). Parça kısım kısım gönderildiyse her kısım kendi onayını alır (5529).
export function KaynaktaMuayene({ satir, kapat, bitti }: { satir: KmKaynaktaMuayeneSatiri; kapat: () => void; bitti?: PanelAkisi['bitti'] }) {
  const kilitli = useAcilisKilidi();
  const veSiradaki = useVeSiradaki();
  const istemci = useQueryClient();
  const formKimligi = useId();
  const [saglam, saglamYaz] = useState('');
  const [red, redYaz] = useState('');
  const [kimlik, kimlikYaz] = useState(yeniIstekKimligi);
  const belgeler = useMuayeneBelgeleri(satir.uretimEmriId, satir.muayeneIsEmriId);
  const eksik = belgeler.data?.eksik ?? satir.eksik;
  const s = sayi(saglam);
  const r = sayi(red);
  const ihlal = eksik.length > 0 ? `Zorunlu belge eksik: ${eksik.join(', ')}.` : muayeneOnayIhlali(s, r, satir.bekleyen);
  const kalan = satir.bekleyen - s - r;
  const onayla = useMutation({
    mutationFn: (g: KmKaynaktaMuayeneOnayGovdesi) => tekrarKorumaliGonder(
      (d) => api.post<{ uretimEmriId: number }>(`/kalite-merkezi/kaynakta-muayene/${String(satir.muayeneIsEmriId)}/onay`, g, d), { istekKimligi: kimlik }),
    onSuccess: async (_c, g) => {
      kimlikYaz(yeniIstekKimligi());
      if (bitti !== undefined) { await bitti({ ileti: `${satir.emirNo} · Op ${String(satir.opNo)}: ${String(g.saglam)} sağlam, ${String(g.red)} red` }); return; }
      await istemci.invalidateQueries({ queryKey: GIRIS_ANAHTARI });
      kapat();
    },
    // Başkası onayladıysa ya da parça gittiyse bekleyen adet yenilenir; yazılan adetler durur.
    onError: () => { void istemci.invalidateQueries({ queryKey: GIRIS_ANAHTARI }); },
  });
  const ozetId = `${formKimligi}-ozet`;
  const kapali = ihlal !== null || belgeler.isPending || kilitli;
  const yazildi = saglam.trim() !== '' || red.trim() !== '';
  const cikis = useKapatmaSorusu(yazildi, kapat);
  return (
    <>
    <Pencere
      acik tur="yan" kapat={() => { if (!onayla.isPending) cikis.kapat(); }} yaziSorusu={false}
      baslik={`Kaynağında muayene · ${satir.emirNo} · Op ${String(satir.opNo)}`}
      alt={(
        <Dugme tur="birincil" type="submit" form={formKimligi} yukleniyor={onayla.isPending} disabled={kapali} aria-describedby={ozetId}>
          {veSiradaki('Muayeneyi onayla')}
        </Dugme>
      )}
    >
      <div className="tc-km-gkk-alanlar">
        <SonIs yazildi={yazildi} />
        <dl className="tc-km-gkk-bilgi">
          <div><dt>Parça</dt><dd><b>{satir.parcaNo}</b> {satir.parcaAd}</dd></div>
          <div><dt>Firma</dt><dd>{satir.firmaAdi ?? YOK}</dd></div>
          <div><dt>Firmaya gönderilen</dt><dd><b>{satir.gonderilen} adet</b></dd></div>
          <div><dt>Muayene bekleyen</dt><dd><b>{satir.bekleyen} adet</b></dd></div>
          <div><dt>İlk gidiş</dt><dd>{zamanKisa(satir.ilkGidis)}</dd></div>
          <div><dt>Muayene süresi</dt><dd>{satir.sureSaat === null ? YOK : `${satir.sureSaat} saat`}</dd></div>
        </dl>
        <MuayeneBelgeleri emirId={satir.uretimEmriId} isEmriId={satir.muayeneIsEmriId} opNo={satir.opNo} />
        <form id={formKimligi} className="tc-km-gkk-alanlar" noValidate
          onSubmit={(e) => { e.preventDefault(); if (!kapali && !onayla.isPending) onayla.mutate({ saglam: s, red: r, bekleyen: satir.bekleyen }); }}>
        <p id={ozetId} className={ihlal !== null && (s + r > 0 || eksik.length > 0) ? 'tc-km-gkk-hata' : 'tc-km-gkk-soluk'}>
          {ihlal ?? `${String(s)} sağlam, ${String(r)} red onaylanır; ${kalan === 0 ? 'bekleyen kalmaz' : `${String(kalan)} adet bekler`}.`}
        </p>
        <div className="tc-km-gkk-ikili">
          <Girdi etiket="Sağlam" type="number" inputMode="numeric" min={0} step={1} max={satir.bekleyen} value={saglam}
            disabled={onayla.isPending} onChange={(e) => { saglamYaz(e.target.value); }} />
          <Girdi etiket="Red" type="number" inputMode="numeric" min={0} step={1} max={satir.bekleyen} value={red}
            disabled={onayla.isPending} onChange={(e) => { redYaz(e.target.value); }} />
        </div>
        {onayla.isError && <p className="tc-km-gkk-hata" role="alert">{hataIletisi(onayla.error, 'Muayene onaylanamadı; yeniden deneyin.')}</p>}
        </form>
      </div>
    </Pencere>
    {cikis.soru}
    </>
  );
}
