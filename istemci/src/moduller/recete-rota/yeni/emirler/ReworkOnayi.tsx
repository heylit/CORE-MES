import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import type { ReworkOnerisiOnaylaCevabi, ReworkOnerisiOnaylaGovdesi } from '#paylasilan/sozlesme/rework-onerisi-onayi.ts';
import type { ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import { BilgiListesi, CokSatir, Dugme, KayitHatasi, Pencere, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../../../ortak/veri/korumali-komut.ts';
import { zamanMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { BEKLEYEN_ISLER_ONBELLEGI, hataliAlanaGit, URETIM_EMIRLERI_ONBELLEGI } from '../../../uretim-emirleri/disari.ts';
import { anahtarlar, type RrDurumu } from '../veri.ts';
import { useReworkFormu } from './ReworkFormu.tsx';

const adet = (n: number) => `${String(n)} adet`;
type Rework = NonNullable<BekleyenIs['rework']>;

// Planlamanın onayı: kalitenin kararı, rework adımı ve şartnamesi tek istekte yazılır. Öneri geri verilirse karar yazılmaz.
export function ReworkOnayi({ is, rework: r, oneri, durum, kapat }: { is: BekleyenIs; rework: Rework; oneri: ReworkOnerisi; durum: RrDurumu; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const form = useReworkFormu(durum, { ...oneri, aciklama: oneri.aciklama ?? oneri.not?.slice(0, 300) ?? null });
  const kok = useRef<HTMLDivElement>(null);
  const [geri, geriYaz] = useState(false);
  const [neden, nedenYaz] = useState('');
  const [nedenHatasi, nedenHatasiYaz] = useState<string | null>(null);
  // Öneri bu sırada değişmiş ya da geri çekilmiş olabilir: pencere yeniden açılınca yeni hâli gelsin. Emrin öteki okumaları pencere
  // kapanınca yenilenir; önce yenilense pencereyi açan satır kalkar, ret okunamadan pencere kapanırdı.
  const reddedildi = () => { void istemci.invalidateQueries({ queryKey: BEKLEYEN_ISLER_ONBELLEGI }); };
  const vazgec = () => {
    kapat();
    if (onay.isError || geriVer.isError) void istemci.invalidateQueries({ queryKey: URETIM_EMIRLERI_ONBELLEGI });
  };
  const bitti = () => {
    kapat();
    void istemci.invalidateQueries({ queryKey: URETIM_EMIRLERI_ONBELLEGI });
    void istemci.invalidateQueries({ queryKey: anahtarlar.veri });
  };
  const onay = useKorumaliKomut<ReworkOnerisiOnaylaGovdesi, ReworkOnerisiOnaylaCevabi>({
    gonder: (g, deneme) => api.post<ReworkOnerisiOnaylaCevabi>(`/rework-onerileri/${String(oneri.id)}/onayla`, g, deneme),
    onSuccess: (c, g) => {
      bildir('tamam', `${c.hedefEmir.emirNo}: ${adet(is.adet)} için ${!c.isYazildi ? 'rework kararı verildi.' : g.adim.kaynak === null ? 'rework açıldı; makinesi ya da firması seçilince plana girer.' : 'rework açıldı, plana düştü.'}`);
      if (c.uyari !== null) bildir('uyari', c.uyari, { sure: 15_000 });
      bitti();
    },
    onError: reddedildi,
  });
  const geriVer = useKorumaliKomut<string, unknown>({
    gonder: (n, deneme) => api.post(`/rework-onerileri/${String(oneri.id)}/geri-ver`, { surum: oneri.surum, neden: n }, deneme),
    onSuccess: () => { bildir('tamam', `${is.emir.emirNo}: öneri kaliteye geri verildi; ${adet(is.adet)} yeniden karar bekliyor.`); bitti(); },
    onError: reddedildi,
  });
  const mesgul = onay.isPending || geriVer.isPending;
  const hata = geri ? geriVer.error : onay.error;
  const kipSec = (g: boolean) => {
    geriYaz(g);
    nedenHatasiYaz(null);
    if (g) setTimeout(() => { kok.current?.querySelector('textarea')?.focus(); }, 0);
  };
  const onayla = () => {
    const g = form.topla();
    if (g === null) return;
    onay.mutate({
      surum: oneri.surum,
      adim: {
        ad: g.ad, operasyonTipiId: Number(g.operasyonTipiId), kaynak: g.kaynak === null ? null : { tur: g.kaynak.tur, id: Number(g.kaynak.id) },
        ayarSuresiDk: g.ayarSuresiDk, birimSureDk: g.birimSureDk, terminGun: g.terminGun === '' ? null : Number(g.terminGun), aciklama: g.aciklama,
      },
      sartnameler: g.sartname === null ? [] : [g.sartname],
    });
  };
  const gonderGeri = () => {
    if (neden.trim() === '') { nedenHatasiYaz('Nedenini yazın.'); hataliAlanaGit(kok.current); return; }
    geriVer.mutate(neden.trim());
  };
  const operasyon = durum.opdefs?.find((o) => o.id === String(oneri.operasyonTipiId))?.name;
  const onerilen = [operasyon, oneri.aciklama].filter(Boolean).join(': ');
  return (
    <Pencere
      acik kapat={vazgec} baslik={`${is.emir.emirNo} rework önerisi`} tur="yan"
      alt={geri ? (
        <>
          <Dugme onClick={() => { kipSec(false); }} disabled={mesgul}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="back" yukleniyor={geriVer.isPending} onClick={gonderGeri}>Geri ver</Dugme>
        </>
      ) : (
        <>
          <Dugme simge="back" onClick={() => { kipSec(true); }} disabled={mesgul}>Kaliteye geri ver</Dugme>
          <Dugme tur="birincil" simge="check" yukleniyor={onay.isPending} onClick={onayla}>Onayla ve aç</Dugme>
        </>
      )}
    >
      <div ref={kok} className="tc-rr3-bolme">
        <BilgiListesi satirlar={[
          ['Parça', `${is.emir.parcaNo} ${is.emir.parcaAd}`],
          ['Hatalı', <b key="hatali">{adet(is.adet)}, {r.neden}</b>],
          ['Çıktığı yer', `OP ${String(r.opNo)} ${r.opAd}`],
          ...(r.aciklama === null ? [] : [['Operatörün notu', r.aciklama] as const]),
          ['Kalitenin önerisi', onerilen === '' ? 'Operasyonu planlama seçsin' : onerilen],
          ...(oneri.not === null ? [] : [['Kalitenin notu', oneri.not] as const]),
          ['Öneren', [oneri.oneren.ad, zamanMetni(oneri.onerildi)].filter(Boolean).join(', ')],
          ...(r.oncekiGeriVerme === null ? [] : [['Önceki geri verme', r.oncekiGeriVerme] as const]),
          ...(is.emir.bitti ? [['Ana emir', `Bitti; bu ${adet(is.adet)} beklenir`] as const] : []),
        ]} />
        <div hidden={!geri}>
          <CokSatir
            etiket="Geri verme nedeni" required rows={2} maxLength={500} value={neden} hata={nedenHatasi ?? undefined}
            ipucu={`Karar yazılmaz; ${adet(is.adet)} kalitede yeniden karar bekler.`} onChange={(o) => { nedenYaz(o.target.value); nedenHatasiYaz(null); }}
          />
        </div>
        <div hidden={geri}>
          <div className="tc-rr3-bolme">
            <p className="tc-rr3-ipucu">Aynı parça yeniden işlenir; yeni hammadde düşmez. Rework bitince OP {r.opNo} tekrarlanır. Onaylayınca karar, adım ve plan birlikte yazılır.</p>
            {form.alanlar}
          </div>
        </div>
        <KayitHatasi ileti={hata === null ? null : hataIletisi(hata, geri ? 'Öneri geri verilemedi.' : 'Rework açılamadı.')} />
      </div>
    </Pencere>
  );
}
