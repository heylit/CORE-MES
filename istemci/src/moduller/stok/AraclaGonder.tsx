// 5416: Depo işleri'nde işaretlenen gidişler araç ve şoför bir kez seçilerek birlikte gönderilir. Hepsi ya da hiçbiri çıkar; gönderilemeyen
// satır nedenini yanında yazar, çıkarılıp yeniden denenir.
import { useState } from 'react';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import type { AraclaGonderimCevabi, DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { cikistanKalan, gonderilenMiktar, miktarEtiketi, tamMiktar, useFazlaSevkOnayi } from '../sevkiyat/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useAraclaGonderim } from './AraclaSecim.tsx';
import { istasyondanAlinacak, teslimEngeli } from './gonderim.ts';
import { bilgiYolu, cikacakMiktar, hedefi, kalanBirakilir, kalanNotu, kayitHatasi, ilkMiktar, type FasonGonderimi } from './FasonGonder.tsx';

const satirAnahtari = (g: FasonGonderimi): string => g.birak ?? `kalem:${String(g.kalemId)}`;

export function AraclaGonderPenceresi({ gonderimler, kapat }: { gonderimler: readonly FasonGonderimi[]; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [cikan, setCikan] = useState<ReadonlySet<string>>(new Set());
  const [metinler, setMetinler] = useState<Readonly<Record<string, string>>>({});
  const satirlar = gonderimler.map((g) => { const anahtar = satirAnahtari(g), metin = metinler[anahtar] ?? ilkMiktar(g); return { g, anahtar, metin, ...cikacakMiktar(g, metin, true) }; }).filter((x) => !cikan.has(x.anahtar));
  const bilgiler = useQueries({ queries: satirlar.map(({ g }) => ({
    queryKey: [...anahtarlar.hepsi, 'depo-gonderim', g.birak, g.kalemId], queryFn: () => api.get<DepoGonderimBilgisi>(bilgiYolu(g)), staleTime: 0, gcTime: 0, retry: false,
  })) });
  const isIdleri = bilgiler.map((b) => b.data?.is?.id ?? null);
  const [yaziyor, setYaziyor] = useState(false);
  const aracla = useAraclaGonderim({ bilgi: null, etkin: true, secilenIsler: isIdleri, kapali: yaziyor });
  const [gonderilen, setGonderilen] = useState<readonly string[]>([]);
  const nedenler = new Map((aracla.ret?.satirlar ?? []).map((x) => [gonderilen[x.sira] ?? '', x.neden]));
  const cikar = (l: readonly string[]) => setCikan((o) => new Set([...o, ...l]));
  const fazla = useFazlaSevkOnayi('Vazgeçerseniz çıkış yapılmaz.');
  const k = useMutation({
    mutationFn: (): Promise<AraclaGonderimCevabi | null> => {
      setGonderilen(satirlar.map((x) => x.anahtar));
      const govde = satirlar.map((x, i) => ({ ...hedefi(x.g), gorulenIsId: isIdleri[i]!, ...(x.cikacak === null ? {} : gonderilenMiktar(x.cikacak)) }));
      return fazla.sor((fazlaOnayi) => aracla.gonder(govde, fazlaOnayi));
    },
    onMutate: () => { setYaziyor(true); },
    onSuccess: (c) => {
      if (c === null) return;
      bildir('tamam', [`${String(c.kalemIdler.length)} satır gönderildi`, aracla.aracAd].filter(Boolean).join(' · '));
      for (const u of c.uyarilar ?? []) bildir('bilgi', u);
      kapat();
    },
    onError: aracla.reddet,
    onSettled: () => {
      setYaziyor(false);
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      void istemci.invalidateQueries({ queryKey: ['sevkiyat'] });
    },
  });
  const okunamayan = bilgiler.find((b) => b.isError);
  const hazir = bilgiler.every((b) => b.data !== undefined) && satirlar.every((x) => x.hata === null);
  const teslimler = satirlar.map((x, i) => { const b = bilgiler[i]?.data, alinacak = b === undefined ? 0 : istasyondanAlinacak(b, x.cikacak); return { alinacak, engel: b === undefined ? null : teslimEngeli(b, alinacak) }; });
  const engelliler = satirlar.filter((x, i) => nedenler.has(x.anahtar) || teslimler[i]!.engel !== null).map((x) => x.anahtar);
  return (
    <Pencere acik kapat={kapat} baslik={`Araçla gönder (${String(satirlar.length)})`} alt={(
      <>
        {satirlar.length > 0 && aracla.altBilgi}
        <Dugme tur="birincil" simge="truck" yukleniyor={k.isPending} disabled={k.isPending || satirlar.length === 0 || !hazir || teslimler.some((t) => t.engel !== null) || aracla.engel !== null} onClick={() => k.mutate()}>Aracı onayla ve gönder</Dugme>
        {engelliler.length > 0 && engelliler.length < satirlar.length && <Dugme simge="x" disabled={k.isPending} onClick={() => cikar(engelliler)}>{`Gönderilemeyen ${String(engelliler.length)} satırı çıkar`}</Dugme>}
      </>
    )}>
      <div className="tc-stok-form">
        {satirlar.length === 0 ? <p className="tc-stok-bilgi" role="status">Gönderilecek satır kalmadı.</p> : (
          <ul className="tc-stok-yukler tc-stok-yukler-adetli" aria-label="Gönderilecek satırlar">
            {satirlar.map((x, i) => {
              const kalan = x.g.adet === null || x.cikacak === null || !kalanBirakilir(x.g, isIdleri[i] != null) ? null : cikistanKalan(x.cikacak, x.g.adet);
              const ad = [x.g.parca, x.g.emir].filter(Boolean).join(' · ') || 'Kalem', teslim = teslimler[i]!, neden = nedenler.get(x.anahtar) ?? teslim.engel ?? undefined;
              return (
                <li key={x.anahtar} data-engelli={neden === undefined ? undefined : ''}>
                  <span><b>{x.g.parca ?? 'Kalem'}</b><small>{[x.g.firma, x.g.emir].filter(Boolean).join(' · ')}</small></span>
                  {x.adetYazilir ? (
                    <Girdi etiket={miktarEtiketi('Miktar', x.g.birim ?? null)} aria-label={`${ad} miktarı`} inputMode={x.g.siparisKalemi === true ? 'decimal' : 'numeric'} value={x.metin} disabled={yaziyor} hata={x.hata ?? undefined}
                      onChange={(e) => setMetinler((o) => ({ ...o, [x.anahtar]: e.target.value }))} />
                  ) : <b>{x.g.adet === null ? 'Eldeki kadar' : tamMiktar(x.g.adet, x.g.birim ?? null)}</b>}
                  <Dugme simge="x" aria-label={`${ad} satırını çıkar`} title="Bu gönderimden çıkar" disabled={yaziyor} onClick={() => cikar([x.anahtar])} />
                  {kalan !== null && <p className="tc-stok-not">{kalanNotu(kalan, x.g.birim ?? null)}</p>}
                  {teslim.alinacak > 0 && neden === undefined && <p className="tc-stok-not">{`${String(teslim.alinacak)} parça istasyonda; gönderince teslim alınmış yazılır.`}</p>}
                  {neden !== undefined && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{neden}</p>}
                </li>
              );
            })}
          </ul>
        )}
        {okunamayan !== undefined && <DurumKutusu durum="hata" mesaj={kayitHatasi(okunamayan.error)} yenile={() => { for (const b of bilgiler) if (b.isError) void b.refetch(); }} />}
        {aracla.panel}
      </div>
      {fazla.pencere}
    </Pencere>
  );
}
