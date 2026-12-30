import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HATALI_KURUL_BIRIM_ADLARI } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import type { KmHataliKurulu, KmKurulImzaCevabi, KmKurulSatiri, KmKurullarCevabi } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import { BilgiListesi, CokSatir, Dugme, Pencere, Rozet, type RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { zamanKisa } from '../bicim.ts';
import { HATALI_KOKU, KARAR_ADI, KARAR_TONU } from '../hatali/ortak.ts';
import { telafiAdresi } from '../../../uretim-emirleri/disari.ts';
import { SonIs, useAcilisKilidi, useKapatmaSorusu, useTekYazim, useVeSiradaki, type PanelAkisi } from '../is-akisi.tsx';
import './kurul.css';
import '../bugun/bugun.css';

export const KURULLAR_ANAHTARI = ['kalite-merkezi', 'kurullar'] as const;
const YOKLAMA_MS = 15_000;
// İmza bekleyen ve reddi çözülmemiş kurullar; bir hatalı kaydın kapanmış kurulu yalnız kendi kaydıyla okunur.
export const useKurullar = (aralik = YOKLAMA_MS) => useQuery({
  queryKey: KURULLAR_ANAHTARI, queryFn: () => api.get<KmKurullarCevabi>('/kalite-merkezi/kurullar'), refetchInterval: aralik,
});
export const useHatalininKurullari = (hataliId: number) => useQuery({
  queryKey: [...KURULLAR_ANAHTARI, 'hatali', hataliId], queryFn: () => api.get<KmKurullarCevabi>(`/kalite-merkezi/kurullar?hataliId=${String(hataliId)}`), refetchInterval: YOKLAMA_MS,
});
const gonder = <C,>(kurulId: number, yol: string, govde: object) => tekrarKorumaliGonder((d) => api.post<C>(
  `/kalite-merkezi/kurullar/${String(kurulId)}/${yol}`, govde, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
));
// İmza kararı uygulayabilir: kurullarla birlikte hatalı kayıtlar da eskir.
function useKurulYenile(): () => void {
  const istemci = useQueryClient();
  return () => { for (const queryKey of [KURULLAR_ANAHTARI, HATALI_KOKU]) void istemci.invalidateQueries({ queryKey }); };
}

export const CIDDIYET_TONU: Readonly<Record<KmHataliKurulu['ciddiyet'], RozetTonu>> = { 'Majör': 'uyari', 'Kritik': 'hata' };
const HAL: Readonly<Record<KmKurulSatiri['hal'], { ad: string; ton: RozetTonu }>> = {
  uygun: { ad: 'Uygun', ton: 'tamam' }, 'uygun-degil': { ad: 'Uygun değil', ton: 'hata' }, bekliyor: { ad: 'İmza bekliyor', ton: 'bilgi' },
  sirada: { ad: 'Son imza', ton: 'pasif' }, yetkilisiz: { ad: 'Yetkili kişi yok', ton: 'uyari' }, imzacisiz: { ad: 'İmzalayacak kişi yok', ton: 'hata' }, imzalanmadi: { ad: 'İmzalanmadı', ton: 'pasif' },
};
const KAPANIS: Readonly<Record<Exclude<KmHataliKurulu['hal'], 'bekliyor'>, { ad: string; ton: RozetTonu }>> = {
  onaylandi: { ad: 'Onaylandı', ton: 'tamam' }, reddedildi: { ad: 'Uygun bulunmadı', ton: 'hata' }, geri_cekildi: { ad: 'Geri çekildi', ton: 'pasif' },
};
const onaylayanAdi = (k: KmHataliKurulu): string => { const s = k.satirlar.find((x) => x.onay); return s ? HATALI_KURUL_BIRIM_ADLARI[s.birim] : ''; };
// Geç'te karar yazılırken uygulanmıştır; imza onu durdurmaz.
export const kararUygulandi = (k: Pick<KmHataliKurulu, 'kip' | 'hal'>): boolean => k.kip === 'gec' || k.hal === 'onaylandi';
export const redMetni = (k: KmHataliKurulu): string => `Kurul uygun bulmadı, karar uygulanmıştı. ${onaylayanAdi(k)} gerekçeyle kabul edene ya da bağlı DÖF kapanana dek uygunsuzluk kaydı kapanmaz.`;

export function KurulKutusu({ kurul: k }: { kurul: KmHataliKurulu }) {
  const imzali = k.satirlar.filter((s) => s.imza !== null).length;
  const kapanis = k.hal === 'bekliyor' ? null : KAPANIS[k.hal];
  return (
    <section className="tc-km-kurul" aria-label="Kurul">
      <h3>Kurul <Rozet ton={kapanis?.ton ?? 'bilgi'}>{kapanis?.ad ?? `${String(imzali)}/${String(k.satirlar.length)} imza`}</Rozet></h3>
      <ul>
        {k.satirlar.map((s) => (
          <li key={s.birim}>
            <span className="tc-km-kurul-birim"><b>{HATALI_KURUL_BIRIM_ADLARI[s.birim]}</b>{s.onay && <small>Onaylar</small>}</span>
            <Rozet ton={HAL[s.hal].ton}>{HAL[s.hal].ad}</Rozet>
            {s.imza !== null && <small>{`${s.imza.kisi}, ${zamanKisa(s.imza.zaman)}${s.imza.yerine ? ' (birimin yerine)' : ''}`}</small>}
            {s.imza?.aciklama && <small>{s.imza.aciklama}</small>}
            {s.hal === 'sirada' && <small>Öteki imzalar tamamlanınca açılır.</small>}
            {s.hal === 'imzacisiz' && <small>{`${HATALI_KURUL_BIRIM_ADLARI[s.birim]} rolüne kişi atayın${k.kip === 'gec' ? '.' : ' ya da kararı geri çekin.'}`}</small>}
            {s.hal === 'yetkilisiz' && <small>Sistem yöneticisi gerekçe yazarak imzalar ya da role kişi atar.</small>}
          </li>
        ))}
      </ul>
      {k.hal === 'geri_cekildi' && k.kapanis && <p>{`${k.kapanis.kisi}, ${zamanKisa(k.kapanis.zaman)} geri çekti: ${k.kapanis.gerekce ?? ''}`}</p>}
      {k.redBekliyor && <p>{redMetni(k)}</p>}
      {k.redKabulu && <p>{`${k.redKabulu.kisi}, ${zamanKisa(k.redKabulu.zaman)} kabul etti: ${k.redKabulu.gerekce}`}</p>}
    </section>
  );
}

function KurulDosyalari({ kurul: k }: { kurul: KmHataliKurulu }) {
  if (k.dosyalar.length === 0) return null;
  return (
    <div className="tc-km-ekler">
      <p className="tc-km-ekler-baslik"><b>Fotoğraf ve belgeler</b> <span className="tc-km-soluk">{k.dosyalar.length}</span></p>
      <div className="tc-km-ekler-izgara">
        {k.dosyalar.map((d) => {
          const adres = `/api/kalite-merkezi/kurullar/${String(k.id)}/dosyalar/${encodeURIComponent(d.kimlik)}`;
          return (
            <a key={d.kimlik} className="tc-km-ek" href={adres} target="_blank" rel="noopener" title={d.ad}>
              {d.resim ? <img src={adres} alt={d.ad} /> : <span className="tc-km-ek-pdf">PDF</span>}
              <small>{d.sonradan ? 'Karardan sonra eklendi' : d.ad}</small>
            </a>
          );
        })}
      </div>
    </div>
  );
}

type Is = 'imza' | 'ret' | 'kabul';
export function KurulPaneli({ kurul: k, kapat, bitti }: PanelAkisi & { kurul: KmHataliKurulu }) {
  const kilitli = useAcilisKilidi();
  const veSiradaki = useVeSiradaki();
  const tek = useTekYazim();
  const yenile = useKurulYenile();
  const [ret, retYaz] = useState(false);
  const [gerekce, gerekceYaz] = useState('');
  const hakkim = k.hakkim;
  const yerine = hakkim?.yerine === true;
  const birim = hakkim === null ? '' : HATALI_KURUL_BIRIM_ADLARI[hakkim.birim];
  const is: Is | null = hakkim !== null ? (ret ? 'ret' : 'imza') : k.redKabulEdebilir ? 'kabul' : null;
  const gerekceIster = is === 'ret' || is === 'kabul' || yerine;
  // Kutusu görünmeyen yazı gönderilmez: vazgeçilen ret gerekçesi onay imzasına eklenmez.
  const yazi = gerekceIster ? gerekce.trim() : '';
  const karar = `${KARAR_ADI[k.karar]}: ${String(k.adet)} adet`;
  const uygulandi = kararUygulandi(k);
  const son = k.satirlar.filter((s) => s.imza === null).length === 1;
  const imza = useMutation({
    mutationFn: () => gonder<KmKurulImzaCevabi>(k.id, 'imza', { birim: hakkim?.birim, karar: ret ? 'ret' : 'onay', aciklama: yazi || null }),
    onSuccess: async (c) => {
      yenile();
      const ne = c.hal === 'reddedildi' ? (uygulandi ? 'uygun bulunmadığı kayda geçti' : 'karar kaliteye geri döndü')
        : c.hal === 'onaylandi' ? `imzalar tamam, ${karar}` : `${birim} imzası kaydedildi`;
      await bitti({ ileti: `${k.emirNo}: ${ne}${c.uyari ? `. ${c.uyari}` : ''}`, ...(c.uyari ? { ton: 'uyari' as const } : {}),
        ...(c.telafiEmriId === null ? {} : { ek: { metin: 'Telafi emri aç', simge: 'plus' as const, yol: telafiAdresi(c.telafiEmriId) } }),
      });
    },
    onSettled: tek.birak, onError: yenile,
  });
  const kabul = useMutation({
    mutationFn: () => gonder(k.id, 'ret-kabul', { gerekce: yazi }),
    onSuccess: async () => { yenile(); await bitti({ ileti: `${k.emirNo}: uygun bulunmayan karar gerekçeyle kabul edildi` }); },
    onSettled: tek.birak, onError: yenile,
  });
  const yaz = is === 'kabul' ? kabul : imza;
  const cikis = useKapatmaSorusu(yazi !== '', kapat);
  const eksik = !gerekceIster || yazi !== '' ? null : yerine && is === 'imza' ? `${birim} yerine imzalıyorsunuz; gerekçe yazın.` : 'Gerekçe yazın.';
  const alan = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ret) alan.current?.scrollIntoView({ block: 'center' }); }, [ret]);
  const uygula = () => { if (eksik === null && !kilitli && tek.al()) yaz.mutate(); };
  const durum = is === null ? 'Bu kurulda sizden imza beklenmiyor.'
    : is === 'kabul' ? 'Kabul ederseniz uygunsuzluk kaydı kapatılabilir.'
      : is === 'ret' ? (uygulandi ? 'Karar uygulandı, geri alınmaz; ret kayda geçer.' : 'Karar uygulanmaz, kaliteye geri döner.')
        : son && !uygulandi ? 'Son imza: karar hemen uygulanır ve geri alınamaz.' : `${birim} olarak imzalarsınız; imza geri alınamaz.`;
  const dugmeler: Record<Is, ReactNode> = {
    imza: <><Dugme disabled={yaz.isPending} onClick={() => { retYaz(true); }}>Uygun değil</Dugme><Dugme tur="birincil" simge="check" disabled={eksik !== null || kilitli} yukleniyor={yaz.isPending} onClick={uygula}>{veSiradaki('Uygun')}</Dugme></>,
    ret: <><Dugme disabled={yaz.isPending} onClick={() => { retYaz(false); }}>Vazgeç</Dugme><Dugme tur="tehlike" disabled={eksik !== null || kilitli} yukleniyor={yaz.isPending} onClick={uygula}>{veSiradaki(uygulandi ? 'Uygun değil' : 'Uygun değil, geri gönder')}</Dugme></>,
    kabul: <Dugme tur="birincil" simge="check" disabled={eksik !== null || kilitli} yukleniyor={yaz.isPending} onClick={uygula}>{veSiradaki('Gerekçeyle kabul et')}</Dugme>,
  };
  return (
    <>
      <Pencere
        acik tur="yan" baslik={`${is === 'kabul' ? 'Uygun bulunmayan karar' : 'Kurul imzası'} · ${k.emirNo} · Op ${String(k.opNo)}`} kapat={() => { if (!yaz.isPending) cikis.kapat(); }} yaziSorusu={false}
        alt={<><p className="tc-km1-panel-alt-metin" role="status">{eksik ?? durum}</p>{is === null ? <Dugme onClick={kapat}>Kapat</Dugme> : dugmeler[is]}</>}
      >
        <div className="tc-km1-panel">
          <SonIs yazildi={ret || yazi !== ''} />
          <p className="tc-km-kurul-karar"><Rozet ton={KARAR_TONU[k.karar]}>{karar}</Rozet><Rozet ton={CIDDIYET_TONU[k.ciddiyet]}>{k.ciddiyet}</Rozet>{uygulandi && <Rozet ton="pasif">Uygulandı</Rozet>}</p>
          <BilgiListesi satirlar={[
            ['Parça', `${k.parcaNo} ${k.parcaAd}`],
            ['Hatalı', <b key="h">{k.adet} adet, {k.neden}</b>],
            ['Çıktığı yer', `Op ${String(k.opNo)} ${k.opAd}`],
            ...(k.lot ? [['Lot', k.lot] as const] : []),
            ...(k.inceleme ? [['İnceleme', k.inceleme] as const] : []),
            ['Kararı yazan', `${k.yazan}, ${zamanKisa(k.zaman)}`],
            ...(k.gerekce ? [['Gerekçe', k.gerekce] as const] : []),
          ]} />
          <KurulDosyalari kurul={k} />
          {gerekceIster && (
            <div ref={alan} className="tc-km-kurul-gerekce">
              {yerine && <p className="tc-km1-panel-etki">{`${birim} biriminde yetkili kişi yok; birimin yerine imzalıyorsunuz. Kayıtta ayrı görünür.`}</p>}
              <CokSatir etiket="Gerekçe" rows={2} maxLength={500} required autoFocus={ret} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} />
            </div>
          )}
          <KurulKutusu kurul={k} />
          {yaz.isError && <p className="tc-km-gkk-hata" role="alert">{hataIletisi(yaz.error, 'Kaydedilemedi; yeniden deneyin.')}</p>}
        </div>
      </Pencere>
      {cikis.soru}
    </>
  );
}

export function KurulGeriCek({ kurul: k }: { kurul: KmHataliKurulu }) {
  const yenile = useKurulYenile();
  const [acik, acikYaz] = useState(false);
  const [gerekce, gerekceYaz] = useState('');
  const geri = useMutation({
    mutationFn: () => gonder(k.id, 'geri-cek', { gerekce: gerekce.trim() }),
    onSuccess: () => { acikYaz(false); }, onSettled: yenile,
  });
  return (
    <>
      <Dugme simge="chev-left" onClick={() => { acikYaz(true); }}>Kararı geri çek</Dugme>
      <Pencere
        acik={acik} baslik="Karar geri çekilsin mi?" kapat={() => { if (!geri.isPending) acikYaz(false); }}
        alt={<><Dugme disabled={geri.isPending} onClick={() => { acikYaz(false); }}>Vazgeç</Dugme><Dugme tur="birincil" disabled={gerekce.trim() === ''} yukleniyor={geri.isPending} onClick={() => { geri.mutate(); }}>Geri çek</Dugme></>}
      >
        <div className="tc-km1-panel">
          <p className="tc-km1-panel-etki">{`Kurul kapanır, ${KARAR_ADI[k.karar].toLocaleLowerCase('tr')} uygulanmaz. ${String(k.adet)} adet yeniden karar bekler; verilen imzalar kayıtta kalır.`}</p>
          <CokSatir etiket="Gerekçe" rows={2} maxLength={500} required value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} />
          {geri.isError && <p className="tc-km-gkk-hata" role="alert">{hataIletisi(geri.error, 'Geri çekilemedi; yeniden deneyin.')}</p>}
        </div>
      </Pencere>
    </>
  );
}
