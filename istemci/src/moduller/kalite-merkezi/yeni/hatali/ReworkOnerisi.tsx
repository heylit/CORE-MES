import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { KmHataliIncelemeCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { ReworkIsi, ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import { CokSatir, Dugme, KayitHatasi, Pencere, Secim, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../../../ortak/veri/korumali-komut.ts';
import { zamanKisa } from '../bicim.ts';
import { HATALI_KOKU } from './ortak.ts';

type Secenekler = KmHataliIncelemeCevabi['reworkSecenekleri'];
export type OnerilenIs = Pick<ReworkIsi, 'sartnameId' | 'operasyonTipiId'>;
export const BOS_IS: OnerilenIs = { sartnameId: null, operasyonTipiId: null };

// Seçimler isteğe bağlıdır: kalite bilmediğini boş bırakır, planlama doldurur.
export function OnerilenIsAlanlari({ secenekler, deger, yaz }: { secenekler: Secenekler; deger: OnerilenIs; yaz: (d: OnerilenIs) => void }) {
  if (secenekler == null) return null;
  const liste = (l: readonly { id: number; ad: string }[]) => l.map((x) => ({ deger: String(x.id), baslik: x.ad }));
  const kimlik = (d: string) => (d === '' ? null : Number(d));
  return (
    <>
      <Secim
        etiket="Önerilen operasyon (isteğe bağlı)" bosSecenek="Planlama seçsin" secenekler={liste(secenekler.operasyonlar)} value={String(deger.operasyonTipiId ?? '')}
        onChange={(o) => { yaz({ ...deger, operasyonTipiId: kimlik(o.target.value) }); }}
      />
      {secenekler.sablonlar.length > 0 && (
        <Secim
          etiket="Rework şablonu (isteğe bağlı)" bosSecenek="Planlama seçsin" secenekler={liste(secenekler.sablonlar)} value={String(deger.sartnameId ?? '')}
          onChange={(o) => { yaz({ ...deger, sartnameId: kimlik(o.target.value) }); }}
        />
      )}
    </>
  );
}

// Kapanan önerinin nedeni kararı yeniden verecek kişinin önünde durur.
export function GeriVermeNotu({ oneri }: { oneri: ReworkOnerisi | null | undefined }) {
  if (oneri?.durum !== 'geri_verildi') return null;
  return (
    <p className="tc-km1-panel-etki" role="note">
      <b>Planlama rework önerisini geri verdi:</b> {oneri.kapanis?.neden} ({[oneri.kapanis?.kisi.ad, zamanKisa(oneri.kapanis?.zaman)].filter(Boolean).join(', ')})
    </p>
  );
}

export function onerilenIsMetni(o: ReworkOnerisi, secenekler: Secenekler): string {
  const ad = (l: readonly { id: number; ad: string }[] | undefined, id: number | null) => (id === null ? null : l?.find((x) => x.id === id)?.ad ?? null);
  return [ad(secenekler?.operasyonlar, o.operasyonTipiId), ad(secenekler?.sablonlar, o.sartnameId)].filter(Boolean).join(', ') || 'Operasyonu planlama seçsin';
}

function useOneriKomutu<G extends object>(oneri: ReworkOnerisi, komut: 'duzelt' | 'geri-cek', bitince: () => void) {
  const istemci = useQueryClient();
  return useKorumaliKomut<G, unknown>({
    gonder: (g, deneme) => api.post(`/rework-onerileri/${String(oneri.id)}/${komut}`, { ...g, surum: oneri.surum }, deneme),
    onSuccess: bitince,
    onSettled: () => { void istemci.invalidateQueries({ queryKey: HATALI_KOKU }); },
  });
}

// Planlama onaylayana kadar öneri kalitenindir: düzeltir ya da geri çeker.
export function OneriEylemleri({ oneri, adet, secenekler }: { oneri: ReworkOnerisi; adet: number; secenekler: Secenekler }) {
  const { bildir } = useBildirim();
  const [acik, acikYaz] = useState<'duzelt' | 'geri-cek' | null>(null);
  const [is, isYaz] = useState<OnerilenIs>(BOS_IS);
  const [aciklama, aciklamaYaz] = useState('');
  const [neden, nedenYaz] = useState('');
  const kapat = () => { acikYaz(null); };
  const duzelt = useOneriKomutu<ReworkIsi>(oneri, 'duzelt', () => { bildir('tamam', 'Rework önerisi güncellendi, planlama onayını bekliyor'); kapat(); });
  const geri = useOneriKomutu<{ neden: string | null }>(oneri, 'geri-cek', () => { bildir('tamam', `Rework önerisi geri çekildi, ${String(adet)} adet yeniden karar bekliyor`); kapat(); });
  const mesgul = duzelt.isPending || geri.isPending;
  const ac = (hangi: 'duzelt' | 'geri-cek') => {
    if (hangi === 'duzelt') {
      duzelt.reset();
      isYaz({ sartnameId: oneri.sartnameId, operasyonTipiId: oneri.operasyonTipiId });
      aciklamaYaz(oneri.aciklama ?? oneri.not?.slice(0, 300) ?? '');
    } else geri.reset();
    acikYaz(hangi);
  };
  const hata = acik === 'duzelt' ? duzelt.error : geri.error;
  return (
    <>
      <Dugme simge="edit" onClick={() => { ac('duzelt'); }}>Öneriyi düzelt</Dugme>
      <Dugme simge="chev-left" onClick={() => { ac('geri-cek'); }}>Öneriyi geri çek</Dugme>
      <Pencere
        acik={acik !== null} baslik={acik === 'duzelt' ? 'Rework önerisini düzelt' : 'Rework önerisi geri çekilsin mi?'} kapat={() => { if (!mesgul) kapat(); }}
        alt={(
          <>
            <Dugme disabled={mesgul} onClick={kapat}>Vazgeç</Dugme>
            {acik === 'duzelt'
              ? <Dugme tur="birincil" simge="check" yukleniyor={duzelt.isPending} onClick={() => { duzelt.mutate({ ...is, aciklama: aciklama.trim() || null }); }}>Kaydet</Dugme>
              : <Dugme tur="birincil" yukleniyor={geri.isPending} onClick={() => { geri.mutate({ neden: neden.trim() || null }); }}>Geri çek</Dugme>}
          </>
        )}
      >
        <div className="tc-km1-panel">
          {acik === 'duzelt' ? (
            <>
              <OnerilenIsAlanlari secenekler={secenekler} deger={is} yaz={isYaz} />
              <CokSatir etiket="Planlamaya not" rows={2} maxLength={300} value={aciklama} onChange={(o) => { aciklamaYaz(o.target.value); }} />
            </>
          ) : (
            <>
              <p className="tc-km1-panel-etki">{`Rework açılmaz. ${String(adet)} adet yeniden kalite kararı bekler.`}</p>
              <CokSatir etiket="Neden (isteğe bağlı)" rows={2} maxLength={500} value={neden} onChange={(o) => { nedenYaz(o.target.value); }} />
            </>
          )}
          <KayitHatasi ileti={hata === null ? null : hataIletisi(hata, 'Kaydedilemedi; yeniden deneyin.')} />
        </div>
      </Pencere>
    </>
  );
}
