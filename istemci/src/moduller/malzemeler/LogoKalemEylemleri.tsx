import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { LogoEslestirCevabi, LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { LogoMalzemeEkleCevabi } from '#paylasilan/sozlesme/logo.ts';
import { Bant, Dugme, KayitSecici, Pencere, useBildirim, type SecimKaydi } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { useTekGonderim } from '../../ortak/veri/korumali-komut.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { LogoAlmaPenceresi } from './LogoSecimBolumu.tsx';
import type { AlinacakLogoKarti } from './LogoMalzemeGecisi.tsx';

// 4540 (1, karar a): Logo'dan gelen belgenin CORE'da kartı olmayan kalemi için "CORE'a al" (taslak kart, pencerede özet ve onay) ve
// "Eşleştir" (Logo kartını var olan başka kodlu CORE kartına kalıcı bağlar). Kalem yalnız Logo kodunu taşır: kart Logo'da koduyla bulunur,
// seçicideki gibi önce CORE'daki kopyaya yazılır. Yalnız malzemeler.yaz görür; bitti kalemi yeniden değerlendirtir.
type LogoKarti = LogoSeciciAramaCevabi['kartlar'][number];

class LogoKartiHatasi extends Error {}
// Kartın neden bulunamadığı kişiye yazılır; öteki hatalar genel iletiyle.
export const logoKartiHataMetni = (e: unknown): string => (e instanceof LogoKartiHatasi ? e.message : hataIletisi(e, 'Logo kartı hazırlanamadı'));

export async function logoKartiBul(kod: string): Promise<LogoKarti> {
  const c = await api.get<LogoSeciciAramaCevabi>(`/malzeme-secici-logo?${new URLSearchParams({ q: kod }).toString()}`);
  if (c.durum !== 'tamam') throw new LogoKartiHatasi(c.ileti ?? 'Logo\'ya ulaşılamadı.');
  const k = c.kartlar.find((x) => x.kod === kod);
  if (k === undefined) throw new LogoKartiHatasi(`Logo'da ${kod} kodlu kart bulunamadı.`);
  await tekrarKorumaliGonder((deneme) => api.post<LogoMalzemeEkleCevabi>('/logo-gecisi/malzeme-ekle', { kartlar: [k.logoKayitNo] }, deneme));
  return k;
}

export function LogoKalemEylemleri({ kod, bitti }: { kod: string; bitti?: () => void }) {
  const oturum = useOturum();
  const { bildir } = useBildirim();
  const [hazirlanan, hazirlananYaz] = useState<'al' | 'eslestir' | null>(null);
  const [alinan, alinanYaz] = useState<AlinacakLogoKarti | null>(null);
  const [eslenen, eslenenYaz] = useState<LogoKarti | null>(null);
  if (oturum.data?.islemler.includes('malzemeler.yaz') !== true) return null;
  const hazirla = async (ne: 'al' | 'eslestir') => {
    hazirlananYaz(ne);
    try {
      const k = await logoKartiBul(kod);
      if (ne === 'al') alinanYaz(k); else eslenenYaz(k);
    } catch (e) {
      bildir('hata', logoKartiHataMetni(e));
    } finally {
      hazirlananYaz(null);
    }
  };
  return (
    <span className="tc-mk-kalem-eylem">
      <Dugme simge="download" aria-label={`${kod} CORE'a al`} yukleniyor={hazirlanan === 'al'} disabled={hazirlanan !== null} onClick={() => { void hazirla('al'); }}>Kartı CORE'a al</Dugme>
      <Dugme simge="target" aria-label={`${kod} eşleştir`} yukleniyor={hazirlanan === 'eslestir'} disabled={hazirlanan !== null} onClick={() => { void hazirla('eslestir'); }}>Eşleştir</Dugme>
      {alinan && <LogoAlmaPenceresi satir={alinan} kapat={() => alinanYaz(null)} alindiSonra={bitti} />}
      {eslenen && <EslestirPenceresi kart={eslenen} kapat={() => eslenenYaz(null)} bitti={bitti} />}
    </span>
  );
}

function EslestirPenceresi({ kart, kapat, bitti }: { kart: LogoKarti; kapat: () => void; bitti?: (() => void) | undefined }) {
  const [secili, seciliYaz] = useState<SecimKaydi | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const esle = useTekGonderim({
    mutationFn: (stokKodu: string) => api.post<LogoEslestirCevabi>(`/malzeme-logo-kartlari/${String(kart.logoKayitNo)}/eslestir`, { stokKodu }),
    onSuccess: async (c) => {
      bildir('tamam', `${c.logo_kodu} artık ${c.stok_kodu} kartı sayılır.`);
      await istemci.invalidateQueries({ queryKey: ['malzemeler', 'logo-secici'] });
      bitti?.();
      kapat();
    },
  });
  const gonder = (o: FormEvent) => {
    o.preventDefault();
    o.stopPropagation();
    if (secili !== null) esle.mutate(secili.kod);
  };
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik="Logo kartını eşleştir"
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form="logo-eslestir" simge="target" disabled={secili === null} yukleniyor={esle.isPending}>Eşleştir</Dugme>
        </>
      )}
    >
      <form id="logo-eslestir" className="tc-lg-form" onSubmit={gonder}>
        <dl className="tc-lg-kunye">
          <div><dt>Logo kodu</dt><dd>{kart.kod}</dd></div>
          <div><dt>Ad</dt><dd>{kart.ad ?? '—'}</dd></div>
          <div><dt>Malzeme cinsi</dt><dd>{kart.kartTuruAdi ?? '—'}</dd></div>
          <div><dt>Birim seti</dt><dd>{kart.birimSeti ?? '—'}</dd></div>
        </dl>
        <KayitSecici etiket="CORE kartı" deger={secili} sec={seciliYaz} pasifler yol="/malzemeler/secim-ara" simge="box" yerTutucu="Kod ya da ad yazın" />
        <p className="tc-lg-not">Yalnız Logo'ya gönderilmemiş, aktif ya da taslak kart eşleştirilir. Logo'dan gelen belgelerde bu Logo kodu seçilen kart sayılır.</p>
        <Bant ton="uyari" baslik="Bu eşleşme geri alınmaz">Eşleşme sonradan değiştirilemez ve silinemez; kartı doğru seçtiğinizden emin olun.</Bant>
        {esle.isError && <p className="tc-lg-not tc-lg-hata" role="alert">{hataIletisi(esle.error, 'Eşleştirilemedi')}</p>}
      </form>
    </Pencere>
  );
}
